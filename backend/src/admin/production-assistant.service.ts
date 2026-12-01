import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { PlatformRole } from "@prisma/client";
import { runResponses, type AgentTool } from "../ai/harness/responses-harness";
import { LlmConfigService } from "../ai/llm-config.service";
import type { RequestUser } from "../common/types/request-user";
import type { AssistantContextDto, ProductionAssistantDto } from "./dto";
import { AssistantWorkReadService, type WorkContext } from "./assistant-work-read.service";
import { AssistantWorkDraftsService } from "./assistant-work-drafts.service";
import { workTools } from "./assistant-work-tools";
import { modelText } from "./assistant-model-text";
import { guardCompletionClaims } from "./assistant-claim-guard";
import { guardPromptLeak, isPromptProbe, PROMPT_PROBE_REPLY } from "./assistant-leak-guard";
import { AssistantSavedTasksService } from "./assistant-saved-tasks.service";
import { AssistantSettingsService, type PublishedAssistantSettings } from "./assistant-settings.service";
import { isOperatorManualQuestion, operatorManualReply, operatorModelReference } from "./assistant-operator-manual";
import { selectOperationPlaybooks } from "../ai/harness/playbooks";
import { hasManualMatch } from "./assistant-program-manual";
import { assistantCapabilities, assistantToolLabels, guidanceIntent, guidanceTools } from "./assistant-guidance";
import { AdminOpsService } from "./admin-ops.service";
import { AssistantScheduleService, isIsoDate, seoulScheduleTime } from "./assistant-schedule.service";

type ProductionDraft = { title: string; venue: string; startDate: string; synopsis: string };
const clarificationReplies = {
  production_title: "등록할 공연 이름을 알려 주세요. 장소와 날짜는 정해진 것만 알려 주셔도 돼요.",
  production: "어느 공연을 확인할까요? 공연 이름을 알려 주시거나 공연 화면을 열어 주세요.",
  event: "어느 일정을 바꿀까요? 기존 일정의 제목이나 날짜를 알려 주세요.",
  time: "바꾸려는 날짜와 시작 시간을 알려 주세요. 오전·오후도 함께 알려 주시면 돼요.",
  inquiry: "어느 공연 신청의 답변을 준비할까요? 신청한 기관 이름을 알려 주시거나 해당 신청을 열어 주세요.",
  work_type: "공연 등록, 준비 현황 확인, 일정 변경, 신청 답변 중 어떤 일을 도와드릴까요?"
} as const;
type Clarification = keyof typeof clarificationReplies;
type AssistantAnswer = { answer: string; draft: ProductionDraft | null; scheduleQuestion?: boolean; reviewRequested?: boolean; clarification?: Clarification | null };
type ProductionSnapshot = Awaited<ReturnType<AdminOpsService["overview"]>>;
type ScheduleMatch = Awaited<ReturnType<AssistantScheduleService["findEvents"]>>["items"][number];
type SchedulePreview = Awaited<ReturnType<AssistantScheduleService["preview"]>>;
const dateInSeoul = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const timeInSeoul = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function modelTime(time: Date | string) {
  return timeInSeoul.format(new Date(time)).replace(" ", "T") + "+09:00";
}

function scheduleReviewMessage(preview: SchedulePreview) {
  if (!preview.timeChanged) return "현재 일정과 같은 시간이에요. 바꿀 시간을 알려 주세요.";
  if (preview.conflicts.length) return "겹치는 일정이 있어요. 아래 시간을 보고 다른 시간을 알려 주세요.";
  return "바뀌는 시간과 다시 응답할 사람을 확인해 주세요.";
}

const textField = { type: "string" };
const answerSchema = {
  type: "object", required: ["answer", "draft", "scheduleQuestion", "reviewRequested", "clarification"], additionalProperties: false,
  properties: {
    answer: textField,
    scheduleQuestion: { type: "boolean" },
    reviewRequested: { type: "boolean" },
    clarification: { anyOf: [{ type: "null" }, { type: "string", enum: Object.keys(clarificationReplies) }] },
    draft: { anyOf: [
      { type: "null" },
      { type: "object", required: ["title", "venue", "startDate", "synopsis"], additionalProperties: false,
        properties: { title: textField, venue: textField, startDate: textField, synopsis: textField } }
    ] }
  }
};

const normalize = (value: string) => value.normalize("NFC").toLowerCase().replace(/\s+/g, "");
function parseAnswer(text: string): AssistantAnswer {
  const value = JSON.parse(text) as AssistantAnswer;
  if (!value || typeof value.answer !== "string" || !value.answer.trim() || value.answer.length > 2_500) throw new Error("invalid answer");
  if (value.clarification != null && !Object.hasOwn(clarificationReplies, value.clarification)) throw new Error("invalid clarification");
  if (value.draft === null) return {
    answer: value.answer.trim(), draft: null, scheduleQuestion: value.scheduleQuestion === true, reviewRequested: value.reviewRequested === true,
    clarification: value.clarification ?? null
  };
  const fields = value.draft;
  if (!fields || typeof fields.title !== "string" || !fields.title.trim() || fields.title.length > 120 ||
      typeof fields.venue !== "string" || fields.venue.length > 120 ||
      typeof fields.synopsis !== "string" || fields.synopsis.length > 200 ||
      typeof fields.startDate !== "string") throw new Error("invalid draft");
  if (fields.startDate && !isIsoDate(fields.startDate)) throw new Error("invalid draft date");
  return {
    answer: value.answer.trim(),
    draft: { title: fields.title.trim(), venue: fields.venue.trim(), startDate: fields.startDate, synopsis: fields.synopsis.trim() }
  };
}

const scopes = ["active", "archived", "all"] as const;
const filters = ["all", "attention", "unregistered_script", "rehearsal_script", "schedule", "cues"] as const;
type ReadinessFilter = typeof filters[number];
type ProductionReadiness = ProductionSnapshot["items"][number];

function attentionFor(item: ProductionReadiness) {
  const hasEmptyScenes = !item.scriptPreparation.hasMaterial && item.steps.some(step => step.key === "script" && step.done);
  const missingCasting = !item.casting.done && item.casting.detail !== "배역 없음";
  return [...item.attention,
    ...(hasEmptyScenes ? ["구성은 있지만 연습할 대본 내용이 없어요."] : []),
    ...(missingCasting ? ["배우를 배정하지 않은 배역이 있어요."] : [])];
}

function summarize(snapshot: ProductionSnapshot, query: string, scope: string, filter: ReadinessFilter, from: string, to: string) {
  const term = normalize(query);
  const matches = snapshot.items.map(item => ({ ...item, attention: attentionFor(item) })).filter(item => {
    if (scope !== "all" && item.archived !== (scope === "archived")) return false;
    if (term && !normalize(item.title).includes(term)) return false;
    if (from || to) {
      const date = item.startDate ? dateInSeoul.format(item.startDate) : "";
      if (!date || (from && date < from) || (to && date > to)) return false;
    }
    if (filter === "all") return true;
    if (filter === "attention") return item.attention.length > 0;
    if (filter === "unregistered_script") return !item.scriptPreparation.hasRegisteredScript;
    if (filter === "rehearsal_script") return !item.scriptPreparation.hasMaterial;
    return item.steps.some(step => step.key === filter && !step.done);
  });
  const ordered = matches.sort((a, b) => {
    const urgency = (item: typeof a) => item.startDate?.getTime() ?? Infinity;
    const exactTitle = Number(normalize(b.title) === term) - Number(normalize(a.title) === term);
    return exactTitle || Number(b.attention.length > 0) - Number(a.attention.length > 0) || urgency(a) - urgency(b);
  });
  return {
    query: query.trim(),
    scope,
    filter,
    from: from || null,
    to: to || null,
    total: matches.length,
    needsAttention: matches.filter(item => item.attention.length > 0).length,
    items: ordered.slice(0, 12).map(item => ({
      id: item.id, title: item.title, archived: item.archived, startDate: item.startDate ? dateInSeoul.format(item.startDate) : null,
      nextEventAt: item.nextEventAt?.toISOString() ?? null, venue: item.venue?.slice(0, 120) ?? null,
      readiness: item.steps.map(step => {
        if (step.key === "script" && !item.scriptPreparation.hasMaterial && step.done) {
          return { ...step, done: false, detail: "구성은 있지만 연습할 대본 없음" };
        }
        return step;
      }),
      casting: item.casting, attention: item.attention
    }))
  };
}

@Injectable()
export class ProductionAssistantService {
  constructor(
    private readonly ops: AdminOpsService,
    private readonly schedules: AssistantScheduleService,
    private readonly llmConfig?: LlmConfigService,
    private readonly workRead?: AssistantWorkReadService,
    private readonly workDrafts?: AssistantWorkDraftsService,
    private readonly savedTasks?: AssistantSavedTasksService,
    private readonly assistantSettings?: AssistantSettingsService
  ) {}

  capabilities() {
    return assistantCapabilities();
  }

  async guidanceReply(question: string, context: WorkContext, user: RequestUser, published: PublishedAssistantSettings | null) {
    if (user.platformRole !== PlatformRole.SUPER_ADMIN) throw new ForbiddenException("운영 관리자만 사용할 수 있어요.");
    if (!this.workRead) return null;
    const intent = isOperatorManualQuestion(question, published) ? "get_program_manual" : guidanceIntent(question);
    const guidance = guidanceTools(this.workRead, this.workDrafts, this.savedTasks, context, user, published);
    const tool = guidance.tools.find(item => item.name === intent);
    if (!tool) return null;
    await tool.execute(tool.name === "list_my_saved_work" ? { kind: "all" } : tool.name === "get_program_manual" ? { query: question } : {}, new AbortController().signal);
    return { ...guidance.response()!, run: null };
  }

  async briefing(context: AssistantContextDto, user: RequestUser) {
    if (user.platformRole !== PlatformRole.SUPER_ADMIN) throw new ForbiddenException("운영 관리자만 사용할 수 있어요.");
    if (!this.workRead) throw new ServiceUnavailableException("업무 안내를 불러오지 못했어요.");
    return this.workRead.briefing(await this.workRead.context(context));
  }

  async ask(question: string, user: RequestUser, signal: AbortSignal, eventId?: string, previousRequest?: string,
    context?: AssistantContextDto, history: ProductionAssistantDto["history"] = []) {
    if (user.platformRole !== PlatformRole.SUPER_ADMIN) throw new ForbiddenException("운영 관리자만 사용할 수 있어요.");
    // 내장 지침·도구·기반 모델을 캐묻는 질문은 모델에 보내지 않고 바로 거절한다.
    if (isPromptProbe(question)) return { answer: PROMPT_PROBE_REPLY, draft: null, evidence: null, run: null };
    let snapshot: Promise<ProductionSnapshot> | undefined;
    let evidence: ReturnType<typeof summarize> | null = null;
    const current = this.workRead ? await this.workRead.context(context ?? { path: "/admin" }) : null;
    const published = await this.assistantSettings?.getPublished() ?? null;
    const work = this.workRead && this.workDrafts && current ? workTools(this.workRead, this.workDrafts, current, user, question) : null;
    const guidance = this.workRead && current ? guidanceTools(this.workRead, this.workDrafts, this.savedTasks, current, user, published) : null;
    const directTool = isOperatorManualQuestion(question, published) ? "get_program_manual" : guidanceIntent(question);
    const direct = guidance?.tools.find(tool => tool.name === directTool);
    if (direct) {
      signal.throwIfAborted();
      await direct.execute(direct.name === "list_my_saved_work" ? { kind: "all" } : direct.name === "get_program_manual" ? { query: question } : {}, signal);
      signal.throwIfAborted();
      return { ...guidance!.response()!, run: null };
    }
    const selectedEvent = current?.eventId ?? eventId;
    const loadedEvent = selectedEvent ? await this.schedules.getFocusedEvent(selectedEvent, user) : null;
    const focusedEvent = current?.production && current.production.id !== loadedEvent?.productionId ? null : loadedEvent;
    const schedule: { focus: ScheduleMatch | null; matches: ScheduleMatch[]; hasMore: boolean; preview: SchedulePreview | null } =
      { focus: focusedEvent, matches: [], hasMore: false, preview: null };
    let lookedUpSchedule = false;
    let scheduleProblem = "";
    const modelEvent = ({ title, productionTitle, startAt, endAt }: ScheduleMatch) => ({
      title: modelText(title), productionTitle: modelText(productionTitle), startAt: modelTime(startAt), endAt: modelTime(endAt)
    });
    const result = await runResponses({
      skill: "production-operations", playbooks: selectOperationPlaybooks(question, { focusedEvent: Boolean(focusedEvent), previousRequest: Boolean(previousRequest) }), firstTool: work?.firstTool, nextTool: work?.nextTool, signal, schema: answerSchema, settings: await this.llmConfig?.resolve(),
      parse: (text): AssistantAnswer => {
        try { return parseAnswer(text); }
        catch (error) {
          const workAnswer = work?.factualAnswer();
          if (workAnswer) return { answer: workAnswer, draft: null };
          if (!evidence) throw error;
          const item = evidence.items[0];
          const nextEvent = item?.nextEventAt ? " 다음 일정은 " + timeInSeoul.format(new Date(item.nextEventAt)) + "(한국 시간)이에요." : "";
          const answer = evidence.total === 1 && item
            ? item.title + " · " + (item.attention.join(" ") || "준비 항목을 모두 갖췄어요.") + nextEvent
            : "조건에 맞는 공연은 " + evidence.total + "개예요.";
          return { answer, draft: null };
        }
      },
      resultAfterTool: (): AssistantAnswer | undefined => {
        if (schedule.preview) return { answer: scheduleReviewMessage(schedule.preview), draft: null, scheduleQuestion: true };
        const review = work?.response();
        if (review?.work.draft) return { answer: review.answer, draft: null };
        const guided = guidance?.response();
        if (guided) return { answer: guided.answer, draft: null };
      },
      // 모델 입력은 오래 바뀌지 않는 것(시간대·화면·대화 기록)부터 두고 이번 질문을 맨 뒤에 둔다.
      // 앞쪽이 같으면 서비스가 같은 앞부분을 다시 계산하지 않아 답변이 빨라진다(프리픽스 캐시).
      input: { timezone: "Asia/Seoul", today: dateInSeoul.format(new Date()),
        operatorReference: operatorModelReference(published),
        currentWork: current ? { screen: current.path.startsWith("/app/p/") ? (current.path.split("/")[4] || "공연 작업") : (current.path.split("/")[2] || "운영 현황"),
          productionTitle: current.production && modelText(current.production.title), selectedInquiry: Boolean(current.inquiryId), selectedEvent: Boolean(focusedEvent) } : null,
        history: history?.slice(-8).map(turn => ({ role: turn.role, text: modelText(turn.text.slice(0, 1_000)) })),
        focusedEvent: focusedEvent ? { ref: "selected", ...modelEvent(focusedEvent) } : null,
        previousRequest: previousRequest && modelText(previousRequest),
        question: modelText(question) },
      tools: ([{
        name: "list_production_readiness",
        description: "Look up saved performance readiness and the next scheduled event for each performance. Filters apply to all saved performances before the first 12 matches are returned. Use for factual questions about existing performances.",
        properties: {
          query: { type: "string", description: "Distinctive words from the performance title, or an empty string.", maxLength: 120 },
          scope: { type: "string", description: "active (default), archived, or all.", maxLength: 8, enum: scopes },
          filter: { type: "string", description: "unregistered_script: no script has been registered (대본이 없는 공연). rehearsal_script: rehearsal material is not ready, including scripts not yet arranged into scenes. schedule: no next event. cues: no cues. attention: any preparation incomplete. all: no readiness filter.", maxLength: 24, enum: filters },
          from: { type: "string", description: "Inclusive start date of the performance itself (the show date), YYYY-MM-DD. Leave empty unless the user names a show date range. Never use it for upcoming-schedule or readiness questions.", maxLength: 10 },
          to: { type: "string", description: "Inclusive end of the show date filter, YYYY-MM-DD. Leave empty unless the user names a show date range.", maxLength: 10 }
        },
        execute: async ({ query, scope, filter, from, to }) => {
          if ((from && !isIsoDate(from)) || (to && !isIsoDate(to)) || (from && to && from > to)) {
            return { error: "invalid_filters" };
          }
          snapshot ??= current?.production ? this.ops.overview(current.production.id) : this.ops.overview();
          const data = summarize(await snapshot, query, scope, filter as ReadinessFilter, from, to);
          evidence = data;
          const { items, ...counts } = data;
          return { ...counts, shown: items.length,
            ...(data.total === 0 && (from || to) ? {
              totalWithoutDateFilter: summarize(await snapshot, query, scope, filter as ReadinessFilter, "", "").total,
              hint: "No performance matched with the show date filter. If the question was not about show dates, call again with from and to empty."
            } : {}),
            items: items.map(({ id: _id, ...item }) => ({
            ...item, title: modelText(item.title), venue: item.venue && modelText(item.venue),
            nextEventAt: item.nextEventAt && modelTime(item.nextEventAt),
            readiness: item.readiness.map(step => step.key === "schedule" && item.nextEventAt
              ? { ...step, detail: modelTime(item.nextEventAt) } : step)
          })) };
        }
      }, {
        name: "find_schedule_events",
        description: "Find existing events for a requested schedule change. Filter by one or more clues about the original event. Results and references are valid only for this request.",
        properties: {
          productionQuery: { type: "string", description: "Distinctive literal words from the existing production title, or empty.", maxLength: 120 },
          eventQuery: { type: "string", description: "Distinctive literal words from the existing event title, or empty.", maxLength: 120 },
          onDate: { type: "string", description: "Original (not proposed) start date in Seoul, YYYY-MM-DD, or empty.", maxLength: 10 }
        },
        execute: async ({ productionQuery, eventQuery, onDate }) => {
          lookedUpSchedule = true;
          const production = productionQuery.trim();
          const event = eventQuery.trim();
          if ((!production && !event && !onDate && !current?.production) || (onDate && !isIsoDate(onDate))) return { error: "need_original_event_clue" };
          const found = await this.schedules.findEvents(production, event, onDate, user, current?.production?.id);
          schedule.matches = found.items;
          schedule.hasMore = found.hasMore;
          return { hasMore: found.hasMore, items: found.items.map((item, index) => ({ ref: `S${index + 1}`, ...modelEvent(item) })) };
        }
      }, {
        name: "preview_schedule_change",
        description: "Prepare a read-only review for an unambiguous existing event. The server renders times, conflicts and who must respond again. This tool never saves or sends notices.",
        properties: {
          eventRef: { type: "string", description: "S1 from a unique lookup, or selected when the request refers to the event explicitly selected in the UI.", maxLength: 8 },
          startAt: { type: "string", description: "New start in Seoul local time (YYYY-MM-DDTHH:mm), or empty to keep it.", maxLength: 16 },
          endAt: { type: "string", description: "New end in Seoul local time (YYYY-MM-DDTHH:mm), or empty. If only the start is given, preserve duration.", maxLength: 16 }
        },
        execute: async ({ eventRef, startAt, endAt }) => {
          lookedUpSchedule = true;
          if (schedule.preview) return { error: "review_already_prepared" };
          const event = eventRef === "selected" ? focusedEvent :
            eventRef === "S1" && !schedule.hasMore && schedule.matches.length === 1 ? schedule.matches[0] : null;
          if (!event) return { error: "select_one_event_first" };
          const start = seoulScheduleTime(startAt);
          const end = seoulScheduleTime(endAt);
          if (start === null || end === null || (!start && !end)) return { error: "invalid_time" };
          try {
            schedule.preview = await this.schedules.preview(event.productionId, event.id, start, end, user);
          } catch (error) {
            if (!(error instanceof BadRequestException)) throw error;
            scheduleProblem = error.message;
            return { error: "invalid_time_range" };
          }
          schedule.focus = schedule.preview.event;
          return { status: !schedule.preview.timeChanged ? "unchanged" : schedule.preview.conflicts.length ? "has_conflicts" : "awaiting_confirmation" };
        }
      }, ...(work?.tools ?? []), ...(guidance?.tools ?? [])] satisfies AgentTool[]).map(tool => ({ ...tool, label: assistantToolLabels[tool.name] }))
    });
    // 이 도우미는 저장·발송·변경을 실행하지 못한다. 모델이 "했어요"라고 쓰면 그 문장을 지우고 안내로 바꾼다.
    const run = published ? { ...result.run, operatorManual: { version: published.version, publishedAt: published.publishedAt } } : result.run;
    result.value.answer = (await guardPromptLeak(guardCompletionClaims(result.value.answer).answer, question)).answer;
    const response = work?.response();
    if (response) return { answer: response.answer || result.value.answer, draft: null, evidence: null, work: response.work, run };
    const guided = guidance?.response();
    if (guided && !evidence && !lookedUpSchedule) return { ...guided, run };
    // 조회 근거가 없는 자유문장은 표시하지 않는다. 부족한 정보는 서버의 질문으로만 확인한다.
    if (!evidence && !lookedUpSchedule && !result.value.draft && result.value.clarification) {
      return { answer: clarificationReplies[result.value.clarification], draft: null, evidence: null, run };
    }
    const reviewRequested = Boolean(focusedEvent && result.value.reviewRequested && !lookedUpSchedule);
    if (lookedUpSchedule || (focusedEvent && result.value.scheduleQuestion) || reviewRequested) {
      const { preview, matches, hasMore } = schedule;
      if (!schedule.focus && matches.length === 1 && !hasMore) schedule.focus = matches[0];
      const requiresSelection = !preview && (hasMore || matches.length > 1);
      let answer = scheduleProblem || result.value.answer;
      if (reviewRequested) answer = "화면 아래에서 변경 내용을 확인하고 저장 버튼을 눌러 주세요.";
      if (requiresSelection) answer = "바꿀 일정을 골라 주세요.";
      if (preview) answer = scheduleReviewMessage(preview);
      return { answer, draft: null, evidence: null, schedule: { ...schedule, reviewRequested }, run };
    }
    const draft = result.value.draft;
    const userSuppliedTitle = draft && [question, ...(history ?? []).filter(turn => turn.role === "user").map(turn => turn.text)]
      .some(text => normalize(text).includes(normalize(draft.title)));
    if (draft && !userSuppliedTitle) {
      return { answer: "등록할 공연 이름을 알려 주세요.", draft: null, evidence, run };
    }
    if (!draft && !evidence) {
      // 조회 근거가 없는 모델 답변은 쓰지 않는다. 대신 사용 안내에서 질문과 맞는 항목을 찾아 보여 준다.
      if (hasManualMatch(question)) {
        const manual = operatorManualReply(question, current?.path ?? "/admin", current?.production?.id, published);
        return { answer: manual.answer, draft: null, evidence: null, guidance: manual.guidance, run };
      }
      return { answer: "그 내용은 제가 확인할 수 있는 안내와 기록에서 찾지 못했어요. 아래에서 도와드릴 수 있는 일을 골라 주세요.",
        draft: null, evidence: null, guidance: assistantCapabilities(), run };
    }
    return { ...result.value, evidence, run };
  }
}
