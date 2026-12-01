import { apiRequest } from "./client";
import type { ClientSession } from "./session";

export type AssistantArticle = {
  id: string;
  title: string;
  keywords: string[];
  summary: string;
  steps: string[];
  path: string;
  production: boolean;
};
export type AssistantSettingsContent = {
  organizationName: string;
  responseStyle: "guided" | "concise";
  instructions: string;
  articles: AssistantArticle[];
};
export type PublishedAssistantSettings = { version: string; publishedAt: string; content: AssistantSettingsContent };
export type AssistantSettings = {
  revision: string | null;
  draft: AssistantSettingsContent;
  published: PublishedAssistantSettings | null;
  updatedAt: string | null;
  builtinVersion: string;
};

const path = "/admin/assistant-settings";
export function loadAssistantSettings(session: ClientSession, signal?: AbortSignal) {
  return apiRequest<AssistantSettings>(path, { session, signal });
}
export function saveAssistantSettings(revision: string | null, content: AssistantSettingsContent, session: ClientSession) {
  return apiRequest<AssistantSettings>(path, { method: "PUT", body: JSON.stringify({ revision, content }), session });
}
export function publishAssistantSettings(revision: string, session: ClientSession) {
  return apiRequest<AssistantSettings>(path + "/publish", { method: "POST", body: JSON.stringify({ revision }), session });
}
