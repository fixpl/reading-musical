import type { AgentTool } from "../ai/harness/responses-harness";
import type { RequestUser } from "../common/types/request-user";
import type { AssistantSavedTasksService } from "./assistant-saved-tasks.service";
import type { AssistantWorkDraftsService } from "./assistant-work-drafts.service";
import type { AssistantWorkReadService, WorkContext } from "./assistant-work-read.service";
import { modelText } from "./assistant-model-text";
import { isProgramManualQuestion } from "./assistant-program-manual";
import { operatorManualReply } from "./assistant-operator-manual";
import type { PublishedAssistantSettings } from "./assistant-settings.service";

export type AssistantGuidanceItem = {
  label: string;
  detail: string;
  href?: string;
  question?: string;
  eventId?: string;
  inquiryId?: string;
  draftId?: string;
  source?: { kind: "PROGRAM_MANUAL" | "OPERATOR_MANUAL"; version?: string; publishedAt?: string };
};
export type AssistantGuidance = { title: string; items: AssistantGuidanceItem[]; presentation?: "guided" | "concise"; source?: { kind: "PROGRAM_MANUAL" | "OPERATOR_MANUAL" | "OPERATIONS"; version?: string; publishedAt?: string; builtinVersion?: string } };

export const assistantToolLabels: Record<string, string> = {
  list_production_readiness: "공연 준비 현황 조회",
  find_schedule_events: "일정 조회",
  preview_schedule_change: "일정 변경 검토",
  get_operations_counts: "운영 현황 조회",
  find_rehearsal_attendance: "리허설 참석 응답 조회",
  find_performance_inquiries: "공연 신청 조회",
  prepare_work_draft: "안내·상담 초안 검토",
  get_assistant_capabilities: "도우미 기능 안내",
  get_program_manual: "프로그램 사용 안내 조회",
  get_current_screen_briefing: "현재 화면 할 일 조회",
  list_my_saved_work: "내가 남긴 일·초안 조회"
};

export function assistantCapabilities(): AssistantGuidance {
  return { title: "도와드릴 수 있는 일", items: [
    { label: "프로그램 사용 안내", detail: "메뉴와 기능을 사용하는 방법을 안내해요. 공연별 준비 현황은 현재 기록을 조회해요.", question: "현재 화면의 메뉴와 사용 방법을 알려 줘" },
    { label: "처음 공연 준비", detail: "공연 등록부터 대본, 멤버와 배역, 일정, 리허설까지 준비 순서를 안내해요.", question: "공연을 만들려면 무엇부터 해야 해?" },
    { label: "지금 챙길 일", detail: "현재 공연이나 관리자 화면에서 먼저 확인할 일을 찾아요.", question: "지금 이 화면에서 먼저 할 일을 알려 줘" },
    { label: "공연 준비 확인", detail: "공연팀·대본·영상·배역·큐·일정의 준비 상태를 조회해요.", question: "공연 준비에서 남은 일을 알려 줘" },
    { label: "리허설 참석 안내", detail: "미응답자를 조회하고 안내 초안을 만들어요. 대상을 확인한 뒤 보낼 수 있어요.", question: "리허설 참석 미응답자를 찾아 줘" },
    { label: "공연 신청 상담", detail: "접수 내용을 찾아 답변 초안을 만들어요. 문구를 확인한 뒤 전달할 수 있어요.", question: "새로 접수한 공연 신청을 찾아 줘" },
    { label: "일정 변경 검토", detail: "기존 일정과 겹치는 시간, 다시 응답할 사람을 확인해요. 저장 전에 변경 내용을 보여드려요.", question: "이 공연의 변경할 수 있는 일정을 찾아 줘" },
    { label: "공연 등록 초안", detail: "알려주신 공연 이름으로 등록 화면에 가져갈 초안을 만들어요.", question: "새 공연 등록을 도와줘" },
    { label: "내가 남긴 일과 초안", detail: "계정에 저장한 할 일과 업무 초안을 찾아 이어가요.", question: "내가 남긴 일과 저장한 초안을 보여 줘" }
  ] };
}

/** Explicit navigation requests can use verified server data without requiring a model connection. */
export function guidanceIntent(question: string): string | undefined {
  if (isProgramManualQuestion(question)) return "get_program_manual";
  if (/도움말|할\s*수\s*있는\s*일|(?:무슨|어떤|뭘|무엇).{0,15}(?:도와|할\s*수)|(?:사용법|사용\s*방법|기능).{0,8}(?:알려|안내|설명)/.test(question)) {
    return "get_assistant_capabilities";
  }
  const saved = /(?:내가|내|저장한|남겨|남긴|어제).{0,15}(?:할\s*일|초안|업무)|저장(?:해\s*둔|된)\s*초안/.test(question);
  if (saved && !/초안.{0,10}(?:작성|만들|써\s*줘)|(?:지워|삭제|완료\s*처리|새로\s*저장|보내)/.test(question)) {
    return "list_my_saved_work";
  }
  if (/(?:초안|안내문|답변).{0,12}(?:작성|만들|써|보내|저장)|(?:저장|발송|삭제|변경).{0,8}(?:해|줘)/.test(question)) return;
  if (/(?:지금|오늘|현재|이\s*화면).{0,18}(?:할\s*일|해야|먼저|챙길)|(?:무엇|뭐|뭘).{0,5}(?:부터|해야)/.test(question)) {
    return "get_current_screen_briefing";
  }
}

export function guidanceTools(
  read: AssistantWorkReadService,
  drafts: AssistantWorkDraftsService | undefined,
  saved: AssistantSavedTasksService | undefined,
  context: WorkContext,
  user: RequestUser,
  published: PublishedAssistantSettings | null = null
) {
  let guidance: AssistantGuidance | undefined;
  let answer = "";
  const tools: AgentTool[] = [{
    name: "get_program_manual", label: assistantToolLabels.get_program_manual,
    description: "Read versioned program/menu instructions, independently of operational records. Use for how-to and menu questions. This is not evidence of any production's current readiness, participants, schedule or inquiry status; use operational tools for those facts.",
    properties: { query: { type: "string", description: "Menu or program usage question.", maxLength: 1000 } },
    execute: ({ query }) => {
      const reply = operatorManualReply(typeof query === "string" ? query : "", context.path, context.production?.id, published);
      guidance = reply.guidance;
      answer = reply.answer;
      return { ...guidance, items: guidance.items.map(item => ({ ...item, label: modelText(item.label), detail: modelText(item.detail) })) };
    }
  }, {
    name: "get_assistant_capabilities", label: assistantToolLabels.get_assistant_capabilities,
    description: "Read the assistant's implemented capabilities and how the operator can use them. Only listed tasks are supported. Changes and sending require operator review.",
    properties: {},
    execute: () => {
      guidance = assistantCapabilities();
      answer = "공연 준비와 일정, 리허설 참석, 공연 신청 상담을 확인하고 초안을 준비할 수 있어요. 할 일을 고르거나 공연 이름과 함께 요청해 주세요.";
      return guidance;
    }
  }, {
    name: "get_current_screen_briefing", label: assistantToolLabels.get_current_screen_briefing,
    description: "Read what needs attention on the CURRENT verified screen and production. Use when asked what to do first or what to take care of today. Returns saved operational facts and suggested next questions.",
    properties: {},
    execute: async () => {
      const briefing = await read.briefing(context);
      guidance = { title: briefing.title, items: briefing.items, source: { kind: "OPERATIONS" } };
      answer = briefing.items.length
        ? (briefing.productionTitle ? briefing.productionTitle + "에서 " : "현재 화면에서 ") + "먼저 확인할 일이에요.\n" + briefing.items.map(item => item.label + " · " + item.detail).join("\n")
        : "현재 화면에서 바로 확인할 일이 없어요. 공연 준비 현황이나 저장한 할 일을 물어보세요.";
      return { title: briefing.title, items: briefing.items.map(item => ({ label: modelText(item.label), detail: modelText(item.detail) })) };
    }
  }];
  if (drafts && saved) tools.push({
    name: "list_my_saved_work", label: assistantToolLabels.list_my_saved_work,
    description: "Read the current operator's saved to-do notes and work drafts. Use for resuming yesterday's work or asking for saved tasks and drafts. This does not mark work complete or send anything.",
    properties: { kind: { type: "string", description: "tasks, drafts, or all.", maxLength: 6, enum: ["tasks", "drafts", "all"] } },
    execute: async ({ kind }) => {
      const [tasks, work] = await Promise.all([
        kind === "drafts" ? { items: [] } : saved.list(user.id),
        kind === "tasks" ? { items: [] } : drafts.list(user)
      ]);
      const unconfirmed = work.items.filter(item => item.status === "SAVED");
      guidance = { title: "내가 남긴 일과 저장한 초안", items: [
        ...tasks.items.slice(0, 8).map(item => {
          const inquiryId = /^\/admin\/inquiries\/([a-f\d-]{36})(?:\?|$)/i.exec(item.href)?.[1];
          return { label: item.label, detail: "내가 남긴 일", href: item.href, ...(inquiryId ? { inquiryId } : {}) };
        }),
        ...unconfirmed.slice(0, 8).map(item => ({ label: item.targetLabel, detail: "저장한 업무 초안", draftId: item.id,
          ...(item.kind === "INQUIRY_REPLY" ? { inquiryId: item.targetId } : { eventId: item.targetId }) }))
      ] };
      answer = tasks.items.length || unconfirmed.length
        ? "조회한 목록에는 할 일 " + tasks.items.length + "개와 확인 전 초안 " + unconfirmed.length + "개가 있어요. 목록에서 이어갈 업무를 열어 주세요." +
          (tasks.items.length > 8 || unconfirmed.length > 8 ? " 더 많은 기록은 ‘내가 남긴 일’과 ‘저장한 초안’에서 확인할 수 있어요." : "")
        : "남겨 둔 할 일과 확인 전 초안이 없어요. 현재 화면에서 할 일을 확인하거나 새 초안을 요청해 주세요.";
      return { tasks: tasks.items.length, drafts: unconfirmed.length,
        items: guidance.items.map(item => ({ label: modelText(item.label), detail: item.detail })) };
    }
  });
  return { tools, response: () => guidance ? { answer, draft: null, evidence: null, guidance } : undefined };
}
