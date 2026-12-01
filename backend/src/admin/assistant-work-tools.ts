import type { AgentTool } from "../ai/harness/responses-harness";
import type { RequestUser } from "../common/types/request-user";
import type { AssistantWorkDraftsService } from "./assistant-work-drafts.service";
import type { AssistantWorkReadService, WorkContext, WorkItem, WorkKind } from "./assistant-work-read.service";

type Preview = Awaited<ReturnType<AssistantWorkDraftsService["preview"]>>;
type ResultSet = Awaited<ReturnType<AssistantWorkReadService["rehearsals"]>>;
export type WorkDraft = { kind: WorkKind; targetId: string; targetLabel: string; body: string; preview: Preview };
const text = (description: string, maxLength = 120) => ({ type: "string" as const, description, maxLength });

/** Each question starts a new set of verified targets. Only the operator sees source text, recipient names and approval data. */
export function workTools(read: AssistantWorkReadService, drafts: AssistantWorkDraftsService, context: WorkContext, user: RequestUser, question: string) {
  let found: ResultSet | undefined;
  let foundKind: WorkKind | undefined;
  let prepared: WorkDraft | undefined;
  let counts: Awaited<ReturnType<AssistantWorkReadService["counts"]>> | undefined;
  let problem = "";
  let previewAttempted = false;
  const requestedDraft = /초안|안내문|안내\s*문구|답변\s*문구|메시지.{0,8}(?:작성|써)|답변.{0,8}(?:작성|써)/i.test(question)
    && !/(?:말아|하지\s*마|쓰지\s*마|필요\s*없|제외)/.test(question);
  const explicitKind: WorkKind | undefined = requestedDraft
    ? context.inquiryId || /신청|상담/.test(question) ? "INQUIRY_REPLY"
      : context.eventId || /리허설|미응답|참석/.test(question) ? "REHEARSAL_REMINDER" : undefined
    : undefined;

  function remember(kind: WorkKind, result: ResultSet) {
    found = result;
    foundKind = kind;
    prepared = undefined;
    return { total: result.total, shown: result.facts.length, items: result.facts };
  }

  const tools: AgentTool[] = [{
    name: "get_operations_counts",
    description: "Read site-wide counts of new performance applications and active members waiting for a production assignment.",
    properties: {},
    execute: async () => { counts = await read.counts(); return counts; }
  }, {
    name: "find_rehearsal_attendance",
    description: "Look up UPCOMING rehearsal attendance (not schedule changes). Only participants who have not answered are counted as pending. An explicitly selected event and current production are enforced by the server.",
    properties: {
      productionQuery: text("Part of the production title or empty; for the current production use empty."),
      query: text("Part of the rehearsal title or empty; do not translate the title."),
      onDate: text("Rehearsal date in Seoul YYYY-MM-DD, or empty.", 10)
    },
    execute: async ({ productionQuery, query, onDate }) => remember("REHEARSAL_REMINDER", await read.rehearsals(context, query, productionQuery, onDate))
  }, {
    name: "find_performance_inquiries",
    description: "Find saved performance requests for consultation. The operator sees the original message; this tool returns only operational facts. Use for applications including missing preferred dates.",
    properties: {
      query: text("Literal part of the applicant organization name, or empty. No personal contacts."),
      status: { ...text("Status or all. Use NEW only when asked for new requests.", 12), enum: ["all", "NEW", "IN_REVIEW", "REPLIED", "CONVERTED", "CLOSED"] },
      timing: { ...text("missing for missing preferred date, otherwise all.", 10), enum: ["all", "missing"] }
    },
    execute: async ({ query, status, timing }) => remember("INQUIRY_REPLY", await read.inquiries(context, query, status, timing))
  }, {
    name: "prepare_work_draft",
    description: "Prepare the operator's editable Korean message for ONE verified rehearsal or inquiry. This only previews. It cannot save or send. Request it only when the operator asks to write a message.",
    properties: {
      kind: { ...text("Message kind.", 24), enum: ["REHEARSAL_REMINDER", "INQUIRY_REPLY"] },
      body: text("Complete Korean message for participants or applicant. Do not include contacts, internal details or fictional dates and promises.", 1600)
    },
    execute: async ({ kind, body }) => {
      previewAttempted = true;
      const type = kind as WorkKind;
      if (explicitKind && type !== explicitKind) {
        problem = "선택한 업무를 확인해 주세요.";
        return { error: "wrong_work_kind" };
      }
      const explicit = type === "INQUIRY_REPLY" ? context.inquiryId : context.eventId;
      if (type !== foundKind && explicit) {
        const data = type === "INQUIRY_REPLY" ? await read.inquiries(context, "", "all", "all") : await read.rehearsals(context, "", "", "");
        remember(type, data);
      }
      if (prepared || !body.trim()) return { error: "review_existing_draft_or_supply_message" };
      if (foundKind !== type || !found || found.total !== 1 || found.items.length !== 1) {
        problem = "안내를 작성할 리허설이나 상담 한 건을 선택해 주세요.";
        return { error: "select_one_saved_record" };
      }
      const item = found.items[0];
      problem = "초안을 준비하지 못했어요. 대상의 최신 상태를 확인해 주세요.";
      const preview = await drafts.preview(type, item.targetId, user);
      if (type === "INQUIRY_REPLY" && found.inquiryRevision !== undefined && found.inquiryRevision !== preview.inquiryRevision) {
        found = await read.inquiries({ ...context, inquiryId: item.targetId }, "", "all", "all");
        prepared = { kind: type, targetId: item.targetId, targetLabel: preview.targetLabel, body: body.trim(), preview };
        problem = "작성 중 상담 내용이 바뀌었어요. 최신 상담 내용과 초안을 다시 확인해 주세요.";
        return { status: "consultation_changed_during_draft" };
      }
      if (type === "REHEARSAL_REMINDER" && !preview.recipientCount) {
        problem = "현재 이 리허설에 참석 응답을 하지 않은 참여자가 없어요.";
        return { status: "no_pending_recipients" };
      }
      prepared = { kind: type, targetId: item.targetId, targetLabel: preview.targetLabel, body: body.trim(), preview };
      problem = "";
      return { status: "editable_draft_ready_for_operator_review" };
    }
  }];
  return {
    tools,
    firstTool: explicitKind && (explicitKind === "INQUIRY_REPLY" ? "find_performance_inquiries" : "find_rehearsal_attendance"),
    nextTool() {
      if (requestedDraft && !previewAttempted && found?.total === 1 && found.items.length === 1) return "prepare_work_draft";
    },
    factualAnswer() {
      if (problem) return problem;
      if (found) return found.total === 1 && found.items[0] ? found.items[0].detail : `조건에 맞는 기록은 ${found.total}건이에요.`;
      if (counts) return `새 공연 신청 ${counts.inquiries}건, 공연 배정 대기 회원 ${counts.unassigned}명이에요.`;
    },
    response() {
      if (!found && !counts && !problem) return null;
      const items: WorkItem[] = found?.items ?? [];
      const answer = problem || (prepared ? "초안을 작성했어요. 대상과 문구를 확인해 주세요."
        : (found && !found.total ? "해당 조건에 맞는 기록이 없어요." : ""));
      return { answer, work: { items, ...(prepared ? { draft: prepared } : {}) } };
    }
  };
}
