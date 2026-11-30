type StoredConversationState = { selectedId: string | null; drafts: Record<string, string> };
// 전송은 1000자까지다. 길이를 줄여야 하는 음성 문장도 편집·복원할 수 있도록 별도로 보관한다.
export const MAX_ASSISTANT_DRAFT_LENGTH = 100_000;

export function loadConversationState(owner: string | null): StoredConversationState {
  if (!owner) return { selectedId: null, drafts: {} };
  try {
    const value: unknown = JSON.parse(localStorage.getItem("artbridge.assistant.conversations." + owner) || "null");
    if (!value || typeof value !== "object") return { selectedId: null, drafts: {} };
    const record = value as Partial<StoredConversationState>;
    const drafts = Object.fromEntries(Object.entries(record.drafts ?? {}).filter(([, text]) => typeof text === "string" && text.length <= MAX_ASSISTANT_DRAFT_LENGTH));
    return { selectedId: typeof record.selectedId === "string" ? record.selectedId : null, drafts };
  } catch {
    return { selectedId: null, drafts: {} };
  }
}

export function storeConversationState(owner: string | null, selectedId: string | null, drafts: Record<string, string>) {
  if (!owner) return;
  try {
    localStorage.setItem("artbridge.assistant.conversations." + owner, JSON.stringify({ selectedId, drafts }));
  } catch {
    // 대화 기록은 서버에 남는다. 브라우저 저장소가 차 있어도 질문을 계속할 수 있다.
  }
}
