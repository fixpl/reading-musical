import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AssistantWorkKind, type AssistantWorkDraft, type Prisma } from "@prisma/client";
import type { RequestUser } from "../common/types/request-user";
import { InquiriesService } from "../inquiries/inquiries.service";
import { inquiryRetentionCutoff } from "../inquiries/inquiry-retention";
import { NotificationsGateway } from "../notifications/notifications.gateway";
import { PrismaService } from "../prisma/prisma.service";
import type { CreateAssistantWorkDto, UpdateAssistantWorkDto } from "./assistant-work-drafts.dto";
import { fingerprint, lockWorkTarget, previewOf, workTarget, workTargetChanged } from "./assistant-work-target";

import { workMailStatuses, type AssistantMailStatus } from "./assistant-work-mail-status";

type Tx = Prisma.TransactionClient;
const targetIdOf = (row: AssistantWorkDraft) => (row.eventId ?? row.inquiryId)!;
const serialize = (draft: AssistantWorkDraft, mailStatus: AssistantMailStatus | null = null) => ({
  mailStatus,
  id: draft.id, kind: draft.kind, targetId: targetIdOf(draft), targetLabel: draft.targetLabel, recipientCount: draft.recipientCount,
  emailCount: draft.emailCount, previewKey: draft.previewKey, revision: draft.revision, body: draft.body,
  status: draft.confirmedAt ? "CONFIRMED" as const : "SAVED" as const, confirmedAt: draft.confirmedAt, updatedAt: draft.updatedAt
});
const visible = (): Prisma.AssistantWorkDraftWhereInput => ({ OR: [
  { inquiryId: null }, { inquiry: { createdAt: { gt: inquiryRetentionCutoff() } } }
] });

@Injectable()
export class AssistantWorkDraftsService {
  constructor(private readonly prisma: PrismaService, private readonly inquiries: InquiriesService, private readonly gateway: NotificationsGateway) {}

  async preview(kind: AssistantWorkKind, targetId: string, user: RequestUser) {
    this.assertOperator(user);
    return previewOf(await workTarget(this.prisma, kind, targetId), user.id);
  }

  async list(user: RequestUser) {
    this.assertOperator(user);
    const rows = await this.prisma.assistantWorkDraft.findMany({
      where: { ownerId: user.id, ...visible() }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }]
    });
    const statuses = await workMailStatuses(this.prisma, rows);
    return { items: rows.map(row => serialize(row, statuses.get(row.id))) };
  }

  async get(id: string, user: RequestUser) {
    this.assertOperator(user);
    const row = await this.owned(this.prisma, id, user);
    return this.withMailStatus(this.prisma, row);
  }

  async byRequest(clientRequestId: string, user: RequestUser) {
    this.assertOperator(user);
    const row = await this.prisma.assistantWorkDraft.findFirst({
      where: { ownerId: user.id, clientRequestId, ...visible() }
    });
    if (!row) throw new NotFoundException("업무 초안을 찾을 수 없어요.");
    return this.withMailStatus(this.prisma, row);
  }

  async create(dto: CreateAssistantWorkDto, user: RequestUser) {
    this.assertOperator(user);
    const body = this.cleanBody(dto.body);
    const requestHash = fingerprint([dto.kind, dto.targetId, dto.previewKey, body]);
    return this.prisma.$transaction(async tx => {
      // Serialize an idempotent create even before its row exists.
      const requestKey = user.id + ":" + dto.clientRequestId;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${requestKey}, 0))`;
      const existing = await tx.assistantWorkDraft.findFirst({ where: { ownerId: user.id, clientRequestId: dto.clientRequestId, ...visible() } });
      if (existing) {
        if (existing.requestHash !== requestHash) throw new ConflictException({ code: "WORK_DRAFT_REQUEST_REUSED", message: "다른 내용에 사용된 저장 요청이에요. 초안을 다시 확인해 주세요." });
        return this.withMailStatus(tx, existing);
      }
      await lockWorkTarget(tx, dto.kind, dto.targetId);
      const preview = previewOf(await workTarget(tx, dto.kind, dto.targetId), user.id);
      if (dto.previewKey !== preview.previewKey) throw workTargetChanged();
      return serialize(await tx.assistantWorkDraft.create({ data: {
        ownerId: user.id, clientRequestId: dto.clientRequestId, requestHash, kind: dto.kind, body,
        eventId: dto.kind === "REHEARSAL_REMINDER" ? dto.targetId : null, inquiryId: dto.kind === "INQUIRY_REPLY" ? dto.targetId : null,
        targetLabel: preview.targetLabel, previewKey: preview.previewKey, recipientCount: preview.recipientCount, emailCount: preview.emailCount
      } }));
    });
  }

  async update(id: string, dto: UpdateAssistantWorkDto, user: RequestUser) {
    this.assertOperator(user);
    const body = this.cleanBody(dto.body);
    return this.prisma.$transaction(async tx => {
      const row = await this.lockOwned(tx, id, user, true);
      this.assertEditable(row, dto.revision);
      const preview = previewOf(await workTarget(tx, row.kind, targetIdOf(row)), user.id);
      if (dto.previewKey !== preview.previewKey) throw workTargetChanged();
      return serialize(await tx.assistantWorkDraft.update({ where: { id }, data: {
        body, previewKey: preview.previewKey, targetLabel: preview.targetLabel,
        recipientCount: preview.recipientCount, emailCount: preview.emailCount, revision: { increment: 1 }
      } }));
    });
  }

  async discard(id: string, revision: number, user: RequestUser) {
    this.assertOperator(user);
    return this.prisma.$transaction(async tx => {
      this.assertEditable(await this.lockOwned(tx, id, user, false), revision);
      await tx.assistantWorkDraft.delete({ where: { id } });
      return { ok: true };
    });
  }

  async confirm(id: string, revision: number, user: RequestUser) {
    this.assertOperator(user);
    const result = await this.prisma.$transaction(async tx => {
      const row = await this.lockOwned(tx, id, user, true);
      if (row.confirmedAt) return { draft: row, notify: [] as string[] };
      this.assertEditable(row, revision);
      const target = await workTarget(tx, row.kind, targetIdOf(row));
      const preview = previewOf(target, user.id);
      if (row.previewKey !== preview.previewKey || !preview.recipientCount) throw workTargetChanged();

      if (row.kind === "INQUIRY_REPLY") {
        await this.inquiries.replyWithinTransaction(tx, target.id, { body: row.body, revision: target.inquiryRevision! }, user, id);
      } else {
        await this.queueReminders(tx, target, row);
      }
      const saved = await tx.assistantWorkDraft.update({ where: { id }, data: { confirmedAt: new Date(), revision: { increment: 1 } } });
      await tx.activityLog.create({ data: {
        actorId: user.id, productionId: target.productionId, action: "assistant.work.confirm",
        entity: row.inquiryId ? "Inquiry" : "AssistantWorkDraft", entityId: row.inquiryId ?? id,
        afterJson: { draftId: id, kind: row.kind, recipients: preview.recipientCount, queuedEmails: preview.emailCount }
      } });
      return { draft: saved, notify: target.kind === "REHEARSAL_REMINDER" ? target.recipients.map(r => r.id) : [] };
    });
    // The inbox record is authoritative. Socket delivery is a best-effort refresh after commit.
    await Promise.allSettled(result.notify.map(id => this.gateway.emitSummaryChanged(id)));
    return this.withMailStatus(this.prisma, result.draft);
  }

  private async queueReminders(tx: Tx, target: Awaited<ReturnType<typeof workTarget>>, row: AssistantWorkDraft) {
    const title = target.context + " · " + target.label;
    const payload = { title, eventId: target.id, message: row.body, draftId: row.id };
    await tx.notification.createMany({ data: target.recipients.map(r => ({
      userId: r.id, productionId: target.productionId, type: "schedule.attendance_reminder", payload
    })) });
    const emails = target.recipients.flatMap(r => r.email ? [{ userId: r.id, productionId: target.productionId,
      toEmail: r.email, subject: "[아트브릿지] 리허설 참석 응답 요청", bodyText: row.body,
      templateKey: "schedule.attendance_reminder", metadata: { eventId: target.id, draftId: row.id }
    }] : []);
    if (emails.length) await tx.emailDelivery.createMany({ data: emails });
  }

  private async withMailStatus(tx: Tx, row: AssistantWorkDraft) {
    const statuses = await workMailStatuses(tx, [row]);
    return serialize(row, statuses.get(row.id));
  }

  private async owned(tx: Tx, id: string, user: RequestUser) {
    const row = await tx.assistantWorkDraft.findFirst({ where: { id, ownerId: user.id, ...visible() } });
    if (!row) throw new NotFoundException("업무 초안을 찾을 수 없어요.");
    return row;
  }

  private async lockOwned(tx: Tx, id: string, user: RequestUser, withTarget: boolean) {
    if (withTarget) {
      const found = await this.owned(tx, id, user);
      await lockWorkTarget(tx, found.kind, targetIdOf(found));
    }
    await tx.$queryRaw`SELECT id FROM assistant_work_drafts WHERE id = ${id} AND owner_id = ${user.id} FOR UPDATE`;
    return this.owned(tx, id, user);
  }

  private assertEditable(row: AssistantWorkDraft, revision: number) {
    if (row.confirmedAt) throw new ConflictException({ code: "WORK_DRAFT_ALREADY_CONFIRMED", message: "이미 처리한 업무예요." });
    if (row.revision !== revision) throw new ConflictException({ code: "WORK_DRAFT_CHANGED", message: "저장한 내용이 바뀌었어요. 최신 초안을 확인해 주세요." });
  }

  private assertOperator(user: RequestUser) {
    if (user.platformRole !== "SUPER_ADMIN") throw new ForbiddenException("운영 관리자만 사용할 수 있어요.");
  }

  private cleanBody(value: string) {
    const body = value.trim();
    if (!body || body.length > 5000) throw new BadRequestException("안내 내용을 1~5,000자로 입력해 주세요.");
    return body;
  }
}
