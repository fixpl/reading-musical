import { apiRequest } from "./client";
import { ASSISTANT_PATH, type AssistantContext, type ChatAnswer } from "./assistant-work";
import type { ClientSession } from "./session";

const path = ASSISTANT_PATH + "/conversations";

export type AssistantConversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pending: boolean;
};

export type AssistantConversationTurn = {
  id: string;
  clientRequestId: string;
  question: string;
  context: AssistantContext;
  contextLabel: string;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  answer: ChatAnswer | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
};

export type AssistantConversationDetail = {
  conversation: AssistantConversation;
  turns: AssistantConversationTurn[];
  olderCursor: string | null;
};

export type AssistantConversationPage = { items: AssistantConversation[]; nextCursor: string | null };
export type SendAssistantQuestion = {
  clientRequestId: string;
  question: string;
  context: AssistantContext;
  eventId?: string;
  previousRequest?: string;
};

export function isGenerating(turn: AssistantConversationTurn) {
  return turn.status === "QUEUED" || turn.status === "RUNNING";
}

export function listConversations(session: ClientSession, signal: AbortSignal, cursor?: string | null) {
  const query = cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
  return apiRequest<AssistantConversationPage>(path + query, { session, signal });
}

export function createConversation(session: ClientSession) {
  return apiRequest<AssistantConversation>(path, { method: "POST", body: "{}", session });
}

export function readConversation(id: string, session: ClientSession, signal: AbortSignal, before?: string | null) {
  const query = before ? "?before=" + encodeURIComponent(before) : "";
  return apiRequest<AssistantConversationDetail>(path + "/" + encodeURIComponent(id) + query, { session, signal });
}

export function renameConversation(id: string, title: string, session: ClientSession) {
  return apiRequest<AssistantConversation>(path + "/" + encodeURIComponent(id), {
    method: "PATCH", body: JSON.stringify({ title }), session
  });
}

export function deleteConversation(id: string, session: ClientSession) {
  return apiRequest<{ deleted: true }>(path + "/" + encodeURIComponent(id), { method: "DELETE", session });
}

export function sendConversationQuestion(id: string, payload: SendAssistantQuestion, session: ClientSession) {
  return apiRequest<AssistantConversationTurn>(path + "/" + encodeURIComponent(id) + "/turns", {
    method: "POST", body: JSON.stringify(payload), session
  });
}

export function cancelConversationQuestion(id: string, turnId: string, session: ClientSession) {
  return apiRequest<AssistantConversationTurn>(path + "/" + encodeURIComponent(id) + "/turns/" + encodeURIComponent(turnId) + "/cancel", {
    method: "POST", session
  });
}
