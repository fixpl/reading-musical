import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { EventType, InquiryStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { inquiryRetentionCutoff } from "../inquiries/inquiry-retention";
import { modelText } from "./assistant-model-text";
import { AdminOpsService } from "./admin-ops.service";
import type { AssistantContextDto } from "./dto";
import { isIsoDate } from "./assistant-schedule.service";

const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
const clock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "numeric" });
const visibleInquiry = () => ({ createdAt: { gt: inquiryRetentionCutoff() } });
const statusLabels: Record<InquiryStatus, string> = { NEW: "신규 접수", IN_REVIEW: "검토 중", REPLIED: "답변 등록", CONVERTED: "공연 연결", CLOSED: "상담 종료" };
const eventTypes: Record<EventType, string> = {
  READING: "리딩", MUSIC_PRACTICE: "음악 연습", REHEARSAL: "리허설", ENSEMBLE: "합주", PERFORMANCE: "공연"
};
const pageSize = 8;
const pendingParticipant = { status: "INVITED", membership: { user: { status: "ACTIVE" } } } as const;
export type WorkKind = "REHEARSAL_REMINDER" | "INQUIRY_REPLY";
export type WorkItem = {
  kind: WorkKind;
  targetId: string;
  targetLabel: string;
  detail: string;
  href: string;
  sourceText?: string;
};
export type BriefItem = { label: string; detail: string; href: string; question: string; eventId?: string; inquiryId?: string };
export type WorkResult = { items: WorkItem[]; facts: Record<string, unknown>[]; total: number; inquiryRevision?: number };
export type WorkContext = {
  path: string;
  production: { id: string; title: string } | null;
  eventId?: string;
  inquiryId?: string;
};

@Injectable()
export class AssistantWorkReadService {
  constructor(private readonly db: PrismaService, private readonly ops: AdminOpsService) {}

  async context(input: AssistantContextDto): Promise<WorkContext> {
    const path = input.path.replace(/\/$/, "");
    const routeProduction = /^\/app\/p\/([^/]+)/.exec(path)?.[1];
    const routeInquiry = /^\/admin\/inquiries\/([^/]+)$/.exec(path)?.[1];
    if ((routeProduction && input.productionId && routeProduction !== input.productionId) ||
        (routeInquiry && input.inquiryId && routeInquiry !== input.inquiryId)) {
      throw new BadRequestException("화면과 선택한 업무가 달라요. 대상 화면을 다시 열어 주세요.");
    }
    const productionId = routeProduction || input.productionId;
    const production = productionId ? await this.db.production.findFirst({
      where: { id: productionId, deletedAt: null }, select: { id: true, title: true }
    }) : null;
    if (productionId && !production) throw new NotFoundException("현재 공연을 찾을 수 없어요.");
    return { path, production, eventId: input.eventId, inquiryId: routeInquiry || input.inquiryId };
  }

  async counts() {
    const [inquiries, unassigned] = await Promise.all([
      this.db.inquiry.count({ where: { ...visibleInquiry(), status: "NEW" } }),
      this.db.user.count({ where: { status: "ACTIVE", memberships: { none: { production: { deletedAt: null } } } } })
    ]);
    return { inquiries, unassigned };
  }

  async rehearsals(context: WorkContext, query: string, productionQuery: string, onDate: string): Promise<WorkResult> {
    const now = new Date();
    if (onDate && !isIsoDate(onDate)) throw new BadRequestException("날짜를 확인해 주세요.");
    const from = onDate ? new Date(onDate + "T00:00:00+09:00") : now;
    const where: Prisma.ScheduleEventWhereInput = {
      id: context.eventId, type: "REHEARSAL", productionId: context.production?.id,
      production: { deletedAt: null, archived: false, title: productionQuery ? { contains: productionQuery, mode: "insensitive" } : undefined },
      startAt: { gt: now, gte: from, lt: onDate ? new Date(from.getTime() + 86_400_000) : undefined },
      title: query ? { contains: query, mode: "insensitive" } : undefined
    };
    const [rows, total] = await Promise.all([
      this.db.scheduleEvent.findMany({ where, select: {
        id: true, title: true, startAt: true, productionId: true, production: { select: { title: true } },
        attendances: { where: pendingParticipant, orderBy: { id: "asc" }, take: 40,
          select: { membership: { select: { user: { select: { name: true } } } } } },
        _count: { select: { attendances: { where: pendingParticipant } } }
      }, orderBy: [{ startAt: "asc" }, { id: "asc" }], take: pageSize }),
      this.db.scheduleEvent.count({ where })
    ]);
    return {
      total,
      items: rows.map(row => ({
        kind: "REHEARSAL_REMINDER", targetId: row.id, targetLabel: row.production.title + " · " + row.title,
        detail: clock.format(row.startAt) + " · 참석 미응답 " + row._count.attendances + "명",
        href: `/app/p/${row.productionId}/schedule?date=${day.format(row.startAt)}`,
        ...(total === 1 && row.attendances.length ? { sourceText:
          "미응답 · " + row.attendances.map(a => a.membership.user.name).join(", ") +
          (row._count.attendances > row.attendances.length ? ` 외 ${row._count.attendances - row.attendances.length}명` : "") } : {})
      })),
      facts: rows.map(row => ({ title: modelText(row.title), production: modelText(row.production.title), starts: clock.format(row.startAt), pending: row._count.attendances }))
    };
  }

  async inquiries(context: WorkContext, query: string, status: string, timing: string): Promise<WorkResult> {
    if (status && status !== "all" && !Object.hasOwn(statusLabels, status)) throw new BadRequestException("신청 상태를 확인해 주세요.");
    const where: Prisma.InquiryWhereInput = {
      ...visibleInquiry(), id: context.inquiryId, productionId: context.production?.id,
      orgName: query ? { contains: query, mode: "insensitive" } : undefined,
      status: status && status !== "all" ? status as InquiryStatus : undefined,
      ...(timing === "missing" ? { OR: [{ preferredTiming: null }, { preferredTiming: "" }] } : {})
    };
    const [rows, total] = await Promise.all([
      this.db.inquiry.findMany({ where, select: { id: true, revision: true, orgName: true, status: true, message: true, preferredTiming: true,
        createdAt: true, messages: { where: { public: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 4,
          select: { authorKind: true, body: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: pageSize }),
      this.db.inquiry.count({ where })
    ]);
    return {
      total, inquiryRevision: total === 1 ? rows[0]?.revision : undefined,
      items: rows.map(row => ({
        kind: "INQUIRY_REPLY", targetId: row.id, targetLabel: row.orgName + " 공연 신청",
        detail: statusLabels[row.status] + " · " + day.format(row.createdAt) + " · 희망 시기 " + (row.preferredTiming || "미정"),
        href: "/admin/inquiries/" + row.id,
        ...(total === 1 ? { sourceText: [row.message, ...[...row.messages].reverse().map(msg =>
          (msg.authorKind === "OPERATOR" ? "운영팀" : "신청자") + " · " + msg.body)].join("\n\n") } : {})
      })),
      // The provider sees operational facts. Free-text consultations and contact details stay in the operator's UI.
      facts: rows.map((row, i) => ({ item: i + 1, status: statusLabels[row.status], requestedTimingMissing: !row.preferredTiming,
        received: day.format(row.createdAt), hasPublicReply: row.messages.some(msg => msg.authorKind === "OPERATOR") }))
    };
  }

  async briefing(context: WorkContext) {
    const items: BriefItem[] = [];
    if (context.inquiryId) {
      const { items: inquiries } = await this.inquiries(context, "", "", "");
      if (!inquiries.length) throw new NotFoundException("현재 상담을 찾을 수 없어요.");
      const inquiry = inquiries[0];
      items.push({ label: inquiry.targetLabel, detail: inquiry.detail, href: inquiry.href, inquiryId: inquiry.targetId, question: "이 신청 원문을 확인하고 답변 초안을 만들어 줘" });
    } else if (context.production || context.eventId) {
      const upcoming = await this.db.scheduleEvent.findMany({
        where: { id: context.eventId, productionId: context.production?.id, startAt: { gt: new Date() },
          production: { deletedAt: null, archived: false } },
        orderBy: [{ startAt: "asc" }, { id: "asc" }], take: 3,
        select: { id: true, title: true, type: true, productionId: true, startAt: true,
          _count: { select: { attendances: { where: pendingParticipant } } } }
      });
      for (const event of upcoming) {
        items.push({ label: event.title, detail: `${eventTypes[event.type]} · ${clock.format(event.startAt)} · 참석 미응답 ${event._count.attendances}명`,
          href: `/app/p/${event.productionId}/schedule?date=${day.format(event.startAt)}`, eventId: event.id,
          question: event.type === "REHEARSAL" ? "이 리허설 참석 미응답자를 확인해 줘" : "이 일정 시간과 공연 준비 상황을 확인해 줘" });
      }
      if (context.production) {
        const production = context.production;
        const row = (await this.ops.overview(production.id)).items[0];
        if (row) items.push({ label: "공연 준비 확인", detail: row.attention[0] ?? "공연팀과 대본, 일정 준비 상태를 확인하세요.", href: "/app/p/" + production.id,
          question: "이 공연 준비에서 남은 일을 알려 줘" });
      }
    } else {
      const { inquiries, unassigned } = await this.counts();
      items.push({ label: "새 공연 신청", detail: `${inquiries}건`, href: "/admin/inquiries?status=NEW", question: "새로 접수한 공연 신청을 찾아 줘" },
        { label: "배정 대기 회원", detail: `${unassigned}명`, href: "/admin/members?view=unassigned", question: "아직 공연에 배정되지 않은 회원은 몇 명이야?" });
    }
    return { title: context.inquiryId ? "이 신청에서 할 일" : context.production ? "이 공연에서 할 일" : "운영팀이 챙길 일",
      productionTitle: context.production?.title ?? null, items };
  }
}
