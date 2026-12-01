import { apiRequest } from "./client";
import type { ClientSession } from "./session";
import type { ProductionAssistantAnswer } from "./production-assistant";

export const ASSISTANT_PATH = "/admin/production-assistant";
const draftsPath = ASSISTANT_PATH + "/work-drafts";

export type WorkKind = "REHEARSAL_REMINDER" | "INQUIRY_REPLY";
export type WorkTarget = { kind: WorkKind; targetId: string; targetLabel: string };
export type WorkPreview = WorkTarget & {
  previewKey: string; recipientCount: number; emailCount: number;
  recipients: { id: string; label: string }[]; context: string; eventAt: string | null; inquiryRevision: number | null;
};
export type WorkDraft = WorkTarget & {
  id: string; body: string; revision: number; status: "SAVED" | "CONFIRMED"; previewKey: string;
  recipientCount: number; emailCount: number; updatedAt: string; confirmedAt: string | null;
  mailStatus: Record<"queued" | "processing" | "sent" | "failed" | "skipped" | "untracked",number> | null;
};
const mailLabels = {queued:"발송 대기", processing:"발송 중", sent:"전송 완료", failed:"발송 실패", skipped:"발송 제외", untracked:"결과 확인 불가"} as const;
export function formatWorkMail(record: WorkDraft) {
  const counts = record.mailStatus;
  if (!counts) return "";
  return (Object.keys(mailLabels) as Array<keyof typeof mailLabels>)
    .filter((key) => counts[key] > 0)
    .map((key) => `${mailLabels[key]} ${counts[key]}건`).join(" · ");
}
export type WorkSuggestion = WorkTarget & { body: string; preview: WorkPreview };
export type WorkReadItem = WorkTarget & { detail: string; href: string; sourceText?: string };
export type AssistantContext = { path: string; productionId?: string; eventId?: string; inquiryId?: string };
export type BriefingItem = { label: string; detail: string; href: string; question: string; eventId?: string; inquiryId?: string };
export type Briefing = { title: string; productionTitle: string | null; items: BriefingItem[] };
export type AssistantGuidanceItem = {
  label: string; detail: string; href?: string; question?: string;
  eventId?: string; inquiryId?: string; draftId?: string;
  source?: { kind: "PROGRAM_MANUAL" | "OPERATOR_MANUAL"; version?: string; publishedAt?: string };
};
export type ChatAnswer = ProductionAssistantAnswer & {
  work?: { items: WorkReadItem[]; draft?: WorkSuggestion | null };
  guidance?: { title: string; items: AssistantGuidanceItem[]; presentation?: "guided" | "concise"; source?: { kind: "PROGRAM_MANUAL" | "OPERATOR_MANUAL" | "OPERATIONS"; version?: string; publishedAt?: string; builtinVersion?: string } };
  run?: {
    id: string; skill: string; model: string; calls: string[];
    operatorManual?: { version: string; publishedAt: string };
    receipts?: { name: string; label?: string; outcome: string; ms: number }[];
  } | null;
};

export function loadBriefing(context: AssistantContext, session: ClientSession, signal: AbortSignal) {
  const query = new URLSearchParams();
  for (const [key,value] of Object.entries(context)) if (value) query.set(key,value);
  return apiRequest<Briefing>(`${ASSISTANT_PATH}/briefing?${query}`, {session, signal});
}
export function getPreview(target: WorkTarget, session: ClientSession) {
  return apiRequest<WorkPreview>(draftsPath + "/preview", {
    method: "POST", body: JSON.stringify({ kind: target.kind, targetId: target.targetId }), session
  });
}
export function listDrafts(session: ClientSession) {
  return apiRequest<{ items: WorkDraft[] }>(draftsPath, { session });
}
export function readDraft(id: string, session: ClientSession) {
  return apiRequest<WorkDraft>(`${draftsPath}/${encodeURIComponent(id)}`, {session});
}
export function readDraftByRequest(clientRequestId: string, session: ClientSession) {
  return apiRequest<WorkDraft>(`${draftsPath}/by-request/${encodeURIComponent(clientRequestId)}`, { session });
}
export function persistDraft(existing: WorkDraft | null, preview: WorkPreview, body: string, clientRequestId: string, session: ClientSession) {
  const fields = { body, previewKey: preview.previewKey };
  return apiRequest<WorkDraft>(existing ? `${draftsPath}/${encodeURIComponent(existing.id)}` : draftsPath, {
    method: existing ? "PATCH" : "POST", session,
    body: JSON.stringify(existing ? { ...fields, revision: existing.revision } : {
      ...fields, kind: preview.kind, targetId: preview.targetId, clientRequestId
    })
  });
}
export function confirmDraft(draft: WorkDraft, session: ClientSession) {
  return apiRequest<WorkDraft>(`${draftsPath}/${encodeURIComponent(draft.id)}/confirm`, {
    method: "POST", body: JSON.stringify({ revision: draft.revision }), session
  });
}
export function deleteDraft(draft: WorkDraft, session: ClientSession) {
  return apiRequest<{ ok: boolean }>(`${draftsPath}/${encodeURIComponent(draft.id)}?revision=${draft.revision}`, {method:"DELETE",session});
}
