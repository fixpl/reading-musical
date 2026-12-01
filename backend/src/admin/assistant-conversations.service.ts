import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type AssistantConversationTurn } from "@prisma/client";
import type { RequestUser } from "../common/types/request-user";
import { PrismaService } from "../prisma/prisma.service";
import { AssistantWorkReadService } from "./assistant-work-read.service";
import { ProductionAssistantService } from "./production-assistant.service";
import type { AssistantContextDto, ProductionAssistantDto } from "./dto";
import type { CreateAssistantConversationTurnDto } from "./assistant-conversations.dto";
import { assistantInquiriesLive, assistantInquiryIds, assistantJson, conversationContextKey, conversationPending, purgeExpiredAssistantTurns, serializeAssistantTurn, visibleAssistantAnswer } from "./assistant-conversations-data";
import { smallTalkReply } from "./assistant-small-talk";
import { isPromptProbe, PROMPT_PROBE_REPLY } from "./assistant-leak-guard";
import { AssistantSettingsService } from "./assistant-settings.service";
import { isOperatorManualQuestion, operatorManualReply } from "./assistant-operator-manual";
import { guidanceIntent } from "./assistant-guidance";

type Tx = Prisma.TransactionClient;
const PAGE_SIZE = 50;
const LEASE_MS = 180_000;
const MAX_ATTEMPTS = 3;
const conversationInclude = { turns: { where: conversationPending, take: 1, select: { id: true } } } as const;
const summary = (row: { id: string; title: string; createdAt: Date; updatedAt: Date; turns: { id: string }[] }) => ({
  id: row.id, title: row.title, createdAt: row.createdAt, updatedAt: row.updatedAt, pending: row.turns.length > 0
});
const pending = (row: AssistantConversationTurn) => row.status === "QUEUED" || row.status === "RUNNING";

@Injectable()
export class AssistantConversationsService {
  constructor(private readonly prisma: PrismaService, private readonly assistant: ProductionAssistantService, private readonly work: AssistantWorkReadService,
    private readonly settings?: AssistantSettingsService) {}

  async list(user: RequestUser, cursor?: string) {
    this.assertOperator(user);
    return this.prisma.$transaction(async tx => {
      await purgeExpiredAssistantTurns(tx, undefined, user.id);
      if (cursor) await this.owned(tx, cursor, user);
      const rows = await tx.assistantConversation.findMany({
        where: { ownerId: user.id }, include: conversationInclude,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: PAGE_SIZE + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})
      });
      return { items: rows.slice(0, PAGE_SIZE).map(summary), nextCursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null };
    });
  }

  async create(user: RequestUser, title?: string) {
    this.assertOperator(user);
    const row = await this.prisma.assistantConversation.create({ data: { ownerId: user.id, title: this.title(title ?? "새 대화") }, include: conversationInclude });
    return summary(row);
  }

  async detail(id: string, user: RequestUser, before?: string) {
    this.assertOperator(user);
    return this.prisma.$transaction(async tx => {
      await purgeExpiredAssistantTurns(tx, undefined, user.id);
      const conversation = await this.owned(tx, id, user);
      if (before && !await tx.assistantConversationTurn.count({ where: { id: before, conversationId: id } })) {
        throw new NotFoundException("이전 대화 기록을 찾을 수 없어요.");
      }
      const rows = await tx.assistantConversationTurn.findMany({
        where: { conversationId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PAGE_SIZE + 1,
        ...(before ? { cursor: { id: before }, skip: 1 } : {})
      });
      const page = rows.slice(0, PAGE_SIZE);
      return { conversation: summary(conversation), turns: page.reverse().map(serializeAssistantTurn), olderCursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null };
    });
  }

  async rename(id: string, title: string, user: RequestUser) {
    this.assertOperator(user);
    return this.prisma.$transaction(async tx => {
      await this.lockOwned(tx, id, user);
      return summary(await tx.assistantConversation.update({ where: { id }, data: { title: this.title(title) }, include: conversationInclude }));
    });
  }

  async remove(id: string, user: RequestUser) {
    this.assertOperator(user);
    return this.prisma.$transaction(async tx => {
      await this.lockOwned(tx, id, user);
      // Cascaded turns invalidate active leases. Separate work drafts and saved tasks
      // have their own lifecycle and are intentionally independent of conversations.
      await tx.assistantConversation.delete({ where: { id } });
      return { deleted: true };
    });
  }

  async enqueue(id: string, dto: CreateAssistantConversationTurnDto, user: RequestUser) {
    this.assertOperator(user);
    const question = dto.question.trim();
    if (question.length < 2 || question.length > 1000) throw new BadRequestException("질문을 2~1,000자로 입력해 주세요.");
    const requestHash = createHash("sha256").update(JSON.stringify([question, dto.context.path, dto.context.productionId ?? null, dto.context.eventId ?? null, dto.context.inquiryId ?? null, dto.eventId ?? null, dto.previousRequest?.trim() ?? null])).digest("hex");
    return this.prisma.$transaction(async tx => {
      await purgeExpiredAssistantTurns(tx, undefined, user.id);
      const conversation = await this.lockOwned(tx, id, user);
      const existing = await tx.assistantConversationTurn.findUnique({ where: { conversationId_clientRequestId: { conversationId: id, clientRequestId: dto.clientRequestId } } });
      if (existing) {
        if (existing.requestHash !== requestHash) throw new ConflictException({ code: "ASSISTANT_REQUEST_REUSED", message: "다른 내용에 사용된 전송 요청이에요. 질문을 다시 확인해 주세요." });
        return serializeAssistantTurn(existing);
      }
      if (await tx.assistantConversationTurn.count({ where: { conversationId: id, ...conversationPending } })) {
        throw new ConflictException({ code: "ASSISTANT_CONVERSATION_BUSY", message: "이 대화의 답변을 기다려 주세요. 다른 대화에서는 새 질문을 보낼 수 있어요." });
      }
      const context = await this.normalizedContext(dto);
      const published = await this.settings?.getPublished() ?? null;
      // 내장 지침·도구·기반 모델을 캐묻는 질문은 모델과 조회 없이 서버가 바로 거절한다.
      const probe = isPromptProbe(question);
      const manualQuestion = !probe && isOperatorManualQuestion(question, published);
      // 인사·감사만 담긴 말은 모델 없이 바로 답한다. 업무 기록과 섞이지 않게 대화 범위를 따로 둔다.
      const talk = probe ? PROMPT_PROBE_REPLY : manualQuestion ? null : smallTalkReply(question);
      const guidanceQuestion = !manualQuestion && talk === null ? guidanceIntent(question) : undefined;
      const instant = manualQuestion || talk !== null || Boolean(guidanceQuestion);
      const contextKey = manualQuestion ? "PROGRAM_MANUAL|" + context.path : talk ? "SMALL_TALK|" + context.path : conversationContextKey(context);
      const previous = instant ? [] : await tx.assistantConversationTurn.findMany({
        where: { conversationId: id, contextKey, status: "SUCCEEDED" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 4
      });
      const history = previous.slice().reverse().flatMap(row => {
        const answer = visibleAssistantAnswer(row.answer);
        return typeof answer?.answer === "string" ? [{ role: "user", text: row.question.slice(0, 1000) }, { role: "assistant", text: answer.answer.slice(0, 1000) }] : [];
      });
      const inquiryIds = [...new Set([...(context.inquiryId ? [context.inquiryId] : []), ...previous.flatMap(row => row.inquiryIds)])];
      if (!await assistantInquiriesLive(tx, inquiryIds)) throw new NotFoundException("보관 기간이 지난 신청이에요. 현재 업무를 다시 확인해 주세요.");
      const current = await this.work.context(context);
      const manual = manualQuestion ? operatorManualReply(question, context.path, current.production?.id, published)
        : talk ? { answer: talk, draft: null, evidence: null, run: null }
        : guidanceQuestion ? await this.assistant.guidanceReply(question, current, user, published) : null;
      const latest = previous[0];
      const priorAnswer = visibleAssistantAnswer(latest?.answer);
      const focus = (priorAnswer?.schedule as { focus?: { id?: string } } | undefined)?.focus;
      const previousRequest = context.eventId && focus?.id === context.eventId ? latest.question : undefined;
      const turn = await tx.assistantConversationTurn.create({ data: {
        conversationId: id, clientRequestId: dto.clientRequestId, requestHash, question,
        context: assistantJson(context), contextKey, contextLabel: manual ? (manualQuestion ? "프로그램 사용 안내" : probe ? "보안 안내" : talk ? "인사" : current.production?.title ?? "현재 화면 업무 안내") : current.production?.title ?? (context.inquiryId ? "공연 신청 상담" : "전체 공연 업무"),
        history: assistantJson(history), previousRequest, inquiryIds,
        ...(manual ? { status: "SUCCEEDED", answer: assistantJson(manual), completedAt: new Date() } : {})
      } });
      await tx.assistantConversation.update({ where: { id }, data: {
        updatedAt: new Date(), ...(conversation.title === "새 대화" && !await tx.assistantConversationTurn.count({ where: { conversationId: id, id: { not: turn.id } } }) ? { title: inquiryIds.length ? "공연 신청 상담" : question.slice(0, 60) } : {})
      } });
      return serializeAssistantTurn(turn);
    });
  }

  async cancel(id: string, turnId: string, user: RequestUser) {
    this.assertOperator(user);
    return this.prisma.$transaction(async tx => {
      await this.lockOwned(tx, id, user);
      const row = await tx.assistantConversationTurn.findFirst({ where: { id: turnId, conversationId: id } });
      if (!row) throw new NotFoundException("대화 기록을 찾을 수 없어요.");
      if (!pending(row)) return serializeAssistantTurn(row);
      await tx.assistantConversationTurn.updateMany({ where: { id: turnId, conversationId: id, ...conversationPending }, data: {
        status: "CANCELLED", completedAt: new Date(), leaseToken: null, leaseUntil: null, error: null
      } });
      return serializeAssistantTurn(await tx.assistantConversationTurn.findUniqueOrThrow({ where: { id: turnId } }));
    });
  }

  async processNext(signal?: AbortSignal) {
    if (signal?.aborted) return false;
    const job = await this.claim();
    if (!job) return false;
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    let checking = false;
    const heartbeat = setInterval(() => {
      if (checking) return;
      checking = true;
      void this.renew(job.id, job.leaseToken!).then(live => { if (!live) controller.abort(); }, () => controller.abort()).finally(() => { checking = false; });
    }, 1500);
    heartbeat.unref();
    try {
      if (controller.signal.aborted) { await this.requeueClaim(job); return true; }
      const owner = job.conversation.owner;
      if (owner.platformRole !== "SUPER_ADMIN" || owner.status !== "ACTIVE") {
        await this.cancelClaim(job);
        return true;
      }
      const context = job.context as unknown as AssistantContextDto;
      const history = job.history as unknown as ProductionAssistantDto["history"];
      const result = await this.assistant.ask(job.question, owner, controller.signal, context.eventId, job.previousRequest ?? undefined, context, history);
      if (controller.signal.aborted) {
        if (signal?.aborted) await this.requeueClaim(job);
        return true;
      }
      await this.restoreSchedulePreview(result, job);
      const sourceIds = assistantInquiryIds(result);
      const draftIds = this.draftIds(result);
      if (draftIds.length) {
        const drafts = await this.prisma.assistantWorkDraft.findMany({ where: { id: { in: draftIds }, ownerId: owner.id }, select: { inquiryId: true } });
        sourceIds.push(...drafts.flatMap(draft => draft.inquiryId ? [draft.inquiryId] : []));
      }
      await this.finish(job, result, [...new Set([...job.inquiryIds, ...sourceIds])]);
    } catch (cause) {
      if (signal?.aborted) await this.requeueClaim(job);
      else if (!controller.signal.aborted) await this.fail(job, cause);
    } finally {
      clearInterval(heartbeat);
      signal?.removeEventListener("abort", stop);
    }
    return true;
  }

  private async claim() {
    return this.prisma.$transaction(async tx => {
      await purgeExpiredAssistantTurns(tx);
      await tx.assistantConversationTurn.updateMany({ where: { status: "RUNNING", leaseUntil: { lt: new Date() }, attempts: { gte: MAX_ATTEMPTS } },
        data: { status: "FAILED", completedAt: new Date(), error: "답변을 마치지 못했어요. 다시 요청해 주세요.", leaseToken: null, leaseUntil: null } });
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM assistant_conversation_turns
        WHERE attempts < ${MAX_ATTEMPTS} AND (
          (status = 'QUEUED' AND next_attempt_at <= NOW()) OR
          (status = 'RUNNING' AND lease_until < NOW())
        )
        ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
      `;
      if (!rows.length) return null;
      return tx.assistantConversationTurn.update({ where: { id: rows[0].id }, data: {
        status: "RUNNING", attempts: { increment: 1 }, error: null, leaseToken: randomUUID(), leaseUntil: new Date(Date.now() + LEASE_MS)
      }, include: { conversation: { include: { owner: { select: { id: true, email: true, name: true, status: true, platformRole: true } } } } } });
    });
  }

  private async renew(id: string, leaseToken: string) {
    const count = await this.prisma.assistantConversationTurn.updateMany({ where: {
      id, leaseToken, status: "RUNNING", conversation: { owner: { status: "ACTIVE", platformRole: "SUPER_ADMIN" } }
    }, data: { leaseUntil: new Date(Date.now() + LEASE_MS) } });
    return count.count === 1;
  }

  private async finish(job: AssistantConversationTurn, answer: unknown, inquiryIds: string[]) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM assistant_conversations WHERE id = ${job.conversationId} FOR UPDATE`;
      const live = await tx.assistantConversationTurn.findFirst({ where: this.claimWhere(job) });
      if (!live) return;
      if (!await assistantInquiriesLive(tx, inquiryIds)) {
        await tx.assistantConversationTurn.deleteMany({ where: this.claimWhere(job) });
        await tx.assistantConversation.updateMany({ where: { id: job.conversationId }, data: { title: "정리된 대화" } });
        return;
      }
      const resolved = await this.resolvedContext(tx, job, answer);
      const result = await tx.assistantConversationTurn.updateMany({ where: this.claimWhere(job), data: {
        status: "SUCCEEDED", answer: assistantJson(answer), inquiryIds,
        context: assistantJson(resolved.context), contextKey: conversationContextKey(resolved.context), contextLabel: resolved.label, completedAt: new Date(), error: null, leaseToken: null, leaseUntil: null
      } });
      if (result.count) await tx.assistantConversation.updateMany({ where: { id: job.conversationId }, data: { updatedAt: new Date() } });
    });
  }

  private async resolvedContext(tx: Tx, job: AssistantConversationTurn, value: unknown) {
    const context = job.context as unknown as AssistantContextDto;
    const answer = value as { schedule?: { focus?: { id: string } }; work?: { draft?: { kind: string; targetId: string } } };
    const draft = answer.work?.draft;
    const eventId = answer.schedule?.focus?.id ?? (draft?.kind === "REHEARSAL_REMINDER" ? draft.targetId : undefined);
    if (eventId) {
      const event = await tx.scheduleEvent.findFirst({ where: {
        id: eventId, productionId: context.productionId, production: { deletedAt: null, archived: false }
      }, select: { productionId: true, production: { select: { title: true } } } });
      if (event) return { context: { ...context, productionId: event.productionId, eventId }, label: event.production.title };
    }
    if (draft?.kind === "INQUIRY_REPLY") {
      const inquiry = await tx.inquiry.findFirst({ where: { id: draft.targetId, productionId: context.productionId }, select: { id: true } });
      if (inquiry) return { context: { ...context, inquiryId: inquiry.id }, label: "공연 신청 상담" };
    }
    return { context, label: job.contextLabel };
  }

  private claimWhere(job: AssistantConversationTurn) {
    return { id: job.id, leaseToken: job.leaseToken, status: "RUNNING" as const,
      conversation: { owner: { status: "ACTIVE" as const, platformRole: "SUPER_ADMIN" as const } } };
  }

  private async fail(job: AssistantConversationTurn, cause: unknown) {
    const body = cause instanceof HttpException ? cause.getResponse() : null;
    const response = typeof body === "object" && body !== null ? body as { retryable?: boolean; code?: string } : null;
    const status = cause instanceof HttpException ? cause.getStatus() : 500;
    const retry = job.attempts < MAX_ATTEMPTS && (response?.retryable === true || (!response && status >= 500));
    await this.prisma.assistantConversationTurn.updateMany({ where: this.claimWhere(job), data: {
      status: retry ? "QUEUED" : "FAILED", nextAttemptAt: new Date(Date.now() + job.attempts * 3000),
      completedAt: retry ? null : new Date(), leaseToken: null, leaseUntil: null,
      error: response?.code === "AI_PROVIDER_CONFIGURATION" ? "AI 연결 설정을 확인한 뒤 다시 요청해 주세요." : "답변을 마치지 못했어요. 잠시 후 다시 요청해 주세요."
    } });
  }

  private async cancelClaim(job: AssistantConversationTurn) {
    await this.prisma.assistantConversationTurn.updateMany({ where: { id: job.id, leaseToken: job.leaseToken, status: "RUNNING" },
      data: { status: "CANCELLED", completedAt: new Date(), leaseToken: null, leaseUntil: null } });
  }

  private async requeueClaim(job: AssistantConversationTurn) {
    await this.prisma.assistantConversationTurn.updateMany({ where: { id: job.id, leaseToken: job.leaseToken, status: "RUNNING" },
      data: { status: "QUEUED", attempts: { decrement: 1 }, nextAttemptAt: new Date(), leaseToken: null, leaseUntil: null } });
  }

  private async restoreSchedulePreview(value: unknown, job: AssistantConversationTurn) {
    if (!value || typeof value !== "object") return;
    const answer = value as { answer: string; schedule?: { reviewRequested?: boolean; focus?: { id: string }; preview?: unknown } };
    const schedule = answer.schedule;
    if (!schedule?.reviewRequested || schedule.preview || !schedule.focus) return;
    const rows = await this.prisma.assistantConversationTurn.findMany({
      where: { conversationId: job.conversationId, contextKey: job.contextKey, status: "SUCCEEDED", id: { not: job.id },
        createdAt: { lte: job.createdAt } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 4
    });
    for (const row of rows) {
      const old = visibleAssistantAnswer(row.answer) as { schedule?: { focus?: { id: string }; preview?: { approvalToken?: string | null } } } | null;
      if (old?.schedule?.focus?.id !== schedule.focus.id || !old.schedule.preview) continue;
      schedule.preview = old.schedule.preview;
      answer.answer = old.schedule.preview.approvalToken ? "변경할 시간과 대상자를 확인한 뒤 저장해 주세요." : "이전에 확인한 변경안이에요. 현재 일정을 다시 확인한 뒤 저장해 주세요.";
      return;
    }
    answer.answer = "바꿀 시간을 알려 주시면 변경 내용을 다시 확인해 드릴게요.";
  }

  private draftIds(value: unknown): string[] {
    if (!value || typeof value !== "object") return [];
    const object = value as Record<string, unknown>;
    return [...new Set([...(typeof object.draftId === "string" ? [object.draftId] : []), ...Object.values(object).flatMap(item =>
      Array.isArray(item) ? item.flatMap(v => this.draftIds(v)) : this.draftIds(item))])];
  }

  private async normalizedContext(dto: CreateAssistantConversationTurnDto): Promise<AssistantContextDto> {
    if (dto.context.eventId && dto.eventId && dto.context.eventId !== dto.eventId) throw new BadRequestException("선택한 일정이 달라요. 다시 확인해 주세요.");
    const current = await this.work.context({ ...dto.context, eventId: dto.context.eventId ?? dto.eventId });
    if (current.eventId && !await this.prisma.scheduleEvent.count({ where: { id: current.eventId, productionId: current.production?.id, production: { deletedAt: null } } })) {
      throw new NotFoundException("현재 일정을 찾을 수 없어요.");
    }
    return { path: current.path, ...(current.production ? { productionId: current.production.id } : {}),
      ...(current.eventId ? { eventId: current.eventId } : {}), ...(current.inquiryId ? { inquiryId: current.inquiryId } : {}) };
  }

  private title(value: string) {
    const title = value.trim();
    if (!title || title.length > 120) throw new BadRequestException("대화 이름을 1~120자로 입력해 주세요.");
    return title;
  }

  private assertOperator(user: RequestUser) {
    if (user.platformRole !== "SUPER_ADMIN") throw new ForbiddenException("운영 관리자만 사용할 수 있어요.");
  }

  private async owned(tx: Tx, id: string, user: RequestUser) {
    const row = await tx.assistantConversation.findFirst({ where: { id, ownerId: user.id }, include: conversationInclude });
    if (!row) throw new NotFoundException("대화를 찾을 수 없어요.");
    return row;
  }

  private async lockOwned(tx: Tx, id: string, user: RequestUser) {
    await tx.$queryRaw`SELECT id FROM assistant_conversations WHERE id = ${id} AND owner_id = ${user.id} FOR UPDATE`;
    return this.owned(tx, id, user);
  }
}
