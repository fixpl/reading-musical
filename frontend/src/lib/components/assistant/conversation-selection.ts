import type { AssistantContext } from "$lib/api/assistant-work";
import type { AssistantConversationTurn } from "$lib/api/assistant-conversations";

export type AssistantSelection = { label: string; eventId?: string; inquiryId?: string };
export type ConversationQuestionOrigin = { conversationId: string; pageScope: string };

export function resolvedConversationSelection(
  turn: AssistantConversationTurn,
  origin: ConversationQuestionOrigin | undefined,
  conversationId: string | null,
  pageScope: string
): { target: AssistantSelection; context: AssistantContext } | null {
  if (!origin || origin.conversationId !== conversationId || origin.pageScope !== pageScope || turn.status !== "SUCCEEDED") return null;
  const focus = turn.answer?.schedule?.focus;
  if (focus) {
    return {
      target: { label: focus.productionTitle + " · " + focus.title, eventId: focus.id },
      context: { ...turn.context, productionId: focus.productionId, eventId: focus.id }
    };
  }
  const draft = turn.answer?.work?.draft;
  if (!draft) return null;
  const target = draft.kind === "INQUIRY_REPLY" ? { inquiryId: draft.targetId } : { eventId: draft.targetId };
  return { target: { label: draft.targetLabel, ...target }, context: { ...turn.context, ...target } };
}
