import { ApiError } from "$lib/api/client";
import { captureSession, isCurrentSession } from "$lib/api/session";
import {
  cancelConversationQuestion, createConversation, deleteConversation, isGenerating,
  listConversations, readConversation, renameConversation, sendConversationQuestion,
  type AssistantConversation, type AssistantConversationDetail, type AssistantConversationTurn,
  type SendAssistantQuestion
} from "$lib/api/assistant-conversations";
import type { AssistantContext, WorkDraft, WorkSuggestion } from "$lib/api/assistant-work";
import { loadConversationState, storeConversationState } from "./conversation-storage";

export type ConversationViewTurn = AssistantConversationTurn & { originalAnswer: string; scheduleSaved?: boolean };
export type ConversationView = Omit<AssistantConversationDetail, "turns"> & { turns: ConversationViewTurn[] };
export type RestoredAssistantWork = { id: string; record: WorkDraft; suggestion: WorkSuggestion };

// 생성 중에는 2.5초, 유휴일 때는 15초→30초→60초로 늘려 요청 수를 줄인다.
const ACTIVE_POLL_MS = 2500;
const IDLE_POLL_MS = [15000, 30000, 60000];
const QUIET_POLL_MS = 5000;

export class AssistantConversations {
  readonly session = captureSession();
  selectedId = $state<string | null>(null);
  rows = $state<AssistantConversation[]>([]);
  details = $state<ConversationView[]>([]);
  nextCursor = $state<string | null>(null);
  question = $state("");
  loading = $state(true);
  listing = $state(false);
  creating = $state(false);
  stopping = $state(false);
  olderLoading = $state(false);
  error = $state("");
  restored = $state<Record<string, RestoredAssistantWork[]>>({});
  onUpdated: ((id: string) => void) | undefined;
  onSubmitted: ((id: string, request: SendAssistantQuestion, pageScope: string) => void) | undefined;

  private drafts: Record<string, string> = {};
  private sending = $state<string[]>([]);
  private retries = new Map<string, SendAssistantQuestion>();
  private removed = new Set<string>();
  private lifetime = new AbortController();
  private detailRequest: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private version = 0;
  private selectionVersion = 0;
  private pagesLoaded = 1;
  private initialized = false;
  private stopped = false;
  private polling = false;
  private visible = false;
  private idleStep = 0;
  private onVisibility = () => { if (!this.hidden()) this.kick(); };

  get active() { return this.details.find((detail) => detail.conversation.id === this.selectedId); }
  get pending() { return this.active?.turns.find(isGenerating); }
  private hidden() { return typeof document !== "undefined" && document.hidden; }
  private generating() { return this.rows.some((row) => row.pending) || Boolean(this.pending); }
  // 다음 폴링 간격. 생성 중이면 빠르게, 유휴면 단계적으로 늘린다.
  private nextDelay() {
    if (!this.visible || this.hidden()) return QUIET_POLL_MS;
    if (this.generating()) { this.idleStep = 0; return ACTIVE_POLL_MS; }
    return IDLE_POLL_MS[Math.min(this.idleStep++, IDLE_POLL_MS.length - 1)];
  }
  // 대화 선택 같은 사용자 동작에서 유휴 간격을 처음으로 되돌린다.
  private resetIdle() {
    this.idleStep = 0;
    if (!this.initialized || this.stopped || this.polling) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.poll(); }, this.nextDelay());
  }
  get busy() { return this.creating || this.sending.includes(this.selectedId ?? "new") || Boolean(this.pending); }

  private valid() { return !this.stopped && isCurrentSession(this.session); }
  private persist() {
    if (this.valid()) storeConversationState(this.session.owner, this.selectedId, this.drafts);
  }
  setQuestion(value: string) {
    this.question = value;
    this.drafts[this.selectedId ?? "new"] = value;
    this.persist();
  }
  setVisible(value: boolean) {
    this.visible = value;
    if (value) this.kick();
    else this.idleStep = 0;
  }
  private upsert(row: AssistantConversation) {
    if (this.removed.has(row.id)) return;
    const current = this.rows.find((item) => item.id === row.id);
    if (current && current.updatedAt > row.updatedAt) return;
    this.rows = [...this.rows.filter((item) => item.id !== row.id), row]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
  }
  private merge(result: AssistantConversationDetail, keepOlder = false, notify = false) {
    const id = result.conversation.id;
    if (!this.valid() || this.removed.has(id)) return;
    const old = this.details.find((detail) => detail.conversation.id === id);
    const turns = result.turns.map((turn): ConversationViewTurn => {
      const previous = old?.turns.find((item) => item.id === turn.id);
      const originalAnswer = JSON.stringify(turn.answer);
      return previous?.status === turn.status && previous.originalAnswer === originalAnswer
        ? { ...turn, answer: previous.answer, scheduleSaved: previous.scheduleSaved, originalAnswer }
        : { ...turn, originalAnswer };
    });
    const first = turns[0];
    const older = keepOlder && first ? old?.turns.filter((turn) => turn.createdAt < first.createdAt || (turn.createdAt === first.createdAt && turn.id < first.id)) ?? [] : [];
    const changed = old?.turns.at(-1)?.id !== turns.at(-1)?.id || old?.turns.at(-1)?.status !== turns.at(-1)?.status;
    this.details = [...this.details.filter((detail) => detail.conversation.id !== id), {
      ...result, turns: [...older, ...turns], olderCursor: older.length ? old?.olderCursor ?? null : result.olderCursor
    }];
    this.upsert(result.conversation);
    const retry = this.retries.get(id);
    if (retry && turns.some((turn) => turn.clientRequestId === retry.clientRequestId)) {
      if (this.drafts[id]?.trim() === retry.question) {
        this.drafts[id] = "";
        if (this.selectedId === id) this.question = "";
      }
      this.retries.delete(id);
      this.persist();
    }
    if (changed && notify) this.onUpdated?.(id);
  }
  private forget(id: string) {
    this.removed.add(id);
    this.rows = this.rows.filter((row) => row.id !== id);
    this.details = this.details.filter((detail) => detail.conversation.id !== id);
    this.retries.delete(id);
    delete this.drafts[id];
    delete this.restored[id];
    if (this.selectedId === id) {
      this.selectionVersion++;
      this.selectedId = null;
      this.question = this.drafts.new ?? "";
      this.loading = false;
      this.detailRequest?.abort();
    }
    this.persist();
  }
  private applyRows(result: { items: AssistantConversation[]; nextCursor: string | null }, append = false) {
    if (!append && result.nextCursor === null) {
      this.rows = result.items.filter((row) => !this.removed.has(row.id));
      this.pagesLoaded = 1;
    } else for (const row of result.items) this.upsert(row);
    if (append || this.pagesLoaded === 1) this.nextCursor = result.nextCursor;
    if (append) this.pagesLoaded++;
  }

  async start() {
    const saved = loadConversationState(this.session.owner);
    this.drafts = saved.drafts;
    this.selectedId = saved.selectedId;
    this.question = this.drafts[saved.selectedId ?? "new"] ?? "";
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
    try {
      const result = await listConversations(this.session, this.lifetime.signal);
      if (!this.valid()) return;
      this.applyRows(result);
      const id = saved.selectedId ?? this.rows[0]?.id;
      if (id) await this.choose(id);
    } catch (cause) { this.failure(cause, "대화 목록을 불러오지 못했어요."); }
    finally { this.loading = false; this.initialized = true; this.kick(); }
  }
  dispose() {
    this.stopped = true;
    this.version++;
    this.selectionVersion++;
    clearTimeout(this.timer);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
    this.lifetime.abort();
    this.detailRequest?.abort();
  }
  private failure(cause: unknown, fallback: string) {
    if (this.valid() && !(cause instanceof DOMException && cause.name === "AbortError")) {
      this.error = cause instanceof Error ? cause.message : fallback;
    }
  }
  async choose(id: string) {
    this.selectedId = id;
    this.question = this.drafts[id] ?? "";
    this.error = "";
    this.persist();
    this.resetIdle();
    const current = ++this.version;
    const selection = ++this.selectionVersion;
    this.detailRequest?.abort();
    const ctrl = new AbortController();
    this.detailRequest = ctrl;
    this.loading = !this.details.some((detail) => detail.conversation.id === id);
    try {
      const result = await readConversation(id, this.session, ctrl.signal);
      if (current === this.version && selection === this.selectionVersion && !ctrl.signal.aborted && this.selectedId === id) {
        const wasPending = this.details.find((detail) => detail.conversation.id === id)?.turns.some(isGenerating);
        this.merge(result, false, Boolean(wasPending));
      }
    } catch (cause) {
      if (ctrl.signal.aborted || selection !== this.selectionVersion) return;
      if (cause instanceof ApiError && cause.status === 404) this.forget(id);
      this.failure(cause, "대화를 불러오지 못했어요.");
    } finally {
      if (this.detailRequest === ctrl) this.detailRequest = null;
      if (selection === this.selectionVersion) this.loading = false;
    }
  }
  async create(question = "") {
    if (this.creating || !this.valid()) return null;
    this.creating = true;
    this.error = "";
    const originId = this.selectedId;
    const originSelection = this.selectionVersion;
    this.version++;
    try {
      const row = await createConversation(this.session);
      if (!this.valid()) return null;
      this.upsert(row);
      this.details = [...this.details, { conversation: row, turns: [], olderCursor: null }];
      if (question && this.drafts.new?.trim() === question.trim()) delete this.drafts.new;
      if (this.restored.new) { this.restored[row.id] = this.restored.new; delete this.restored.new; }
      this.drafts[row.id] = question;
      if (this.selectedId === originId && this.selectionVersion === originSelection) {
        this.version++;
        this.selectionVersion++;
        this.selectedId = row.id;
        this.question = question;
        this.loading = false;
      }
      this.persist();
      return row.id;
    } catch (cause) { this.failure(cause, "새 대화를 만들지 못했어요."); return null; }
    finally { this.creating = false; }
  }
  async rename(row: AssistantConversation, title: string) {
    if (this.selectedId === row.id) this.version++;
    const updated = await renameConversation(row.id, title, this.session);
    if (!this.valid()) return;
    if (this.selectedId === row.id) this.version++;
    this.upsert(updated);
    const detail = this.details.find((item) => item.conversation.id === row.id);
    if (detail) detail.conversation = updated;
  }
  async remove(row: AssistantConversation) {
    if (this.selectedId === row.id) this.version++;
    await deleteConversation(row.id, this.session);
    if (!this.valid()) return;
    if (this.selectedId === row.id) this.version++;
    this.forget(row.id);
  }
  async more() {
    if (!this.nextCursor || this.listing) return;
    this.listing = true;
    try {
      const result = await listConversations(this.session, this.lifetime.signal, this.nextCursor);
      if (this.valid()) this.applyRows(result, true);
    } catch (cause) { this.failure(cause, "대화 목록을 불러오지 못했어요."); }
    finally { this.listing = false; }
  }
  async older() {
    const detail = this.active;
    if (!detail?.olderCursor || this.olderLoading) return;
    this.olderLoading = true;
    try {
      const result = await readConversation(detail.conversation.id, this.session, this.lifetime.signal, detail.olderCursor);
      if (!this.valid() || this.removed.has(detail.conversation.id)) return;
      const ids = new Set(detail.turns.map((turn) => turn.id));
      detail.turns = [...result.turns.filter((turn) => !ids.has(turn.id)).map((turn) => ({ ...turn, originalAnswer: JSON.stringify(turn.answer) })), ...detail.turns];
      detail.olderCursor = result.olderCursor;
    } catch (cause) { this.failure(cause, "이전 문답을 불러오지 못했어요."); }
    finally { this.olderLoading = false; }
  }
  async send(question: string, context: AssistantContext, pageScope = "") {
    if (this.busy || this.loading || !this.valid()) return;
    const id = this.selectedId ?? await this.create(question);
    if (!id || !this.valid()) return;
    const previous = this.retries.get(id);
    const payload = previous?.question === question && JSON.stringify(previous.context) === JSON.stringify(context)
      ? previous : { clientRequestId: crypto.randomUUID(), question, context, eventId: context.eventId };
    this.retries.set(id, payload);
    this.onSubmitted?.(id, payload, pageScope);
    this.sending = [...this.sending, id];
    this.error = "";
    if (this.selectedId === id) this.version++;
    try {
      const turn = await sendConversationQuestion(id, payload, this.session);
      if (!this.valid() || this.removed.has(id)) return;
      if (this.selectedId === id) this.version++;
      const detail = this.details.find((item) => item.conversation.id === id);
      if (detail && !detail.turns.some((item) => item.id === turn.id)) detail.turns.push({ ...turn, originalAnswer: JSON.stringify(turn.answer) });
      const row = this.rows.find((item) => item.id === id);
      if (row) this.upsert({ ...row, pending: isGenerating(turn), updatedAt: turn.createdAt });
      this.retries.delete(id);
      this.drafts[id] = "";
      if (this.selectedId === id) this.question = "";
      this.persist();
      this.onUpdated?.(id);
    } catch (cause) { this.failure(cause, "질문을 접수하지 못했어요. 다시 시도해 주세요."); }
    finally { this.sending = this.sending.filter((item) => item !== id); this.kick(); }
  }
  async cancel() {
    const id = this.selectedId;
    const pending = this.pending;
    if (!id || !pending || this.stopping) return;
    this.stopping = true;
    this.version++;
    try {
      const result = await cancelConversationQuestion(id, pending.id, this.session);
      if (!this.valid()) return;
      if (this.selectedId === id) this.version++;
      const detail = this.details.find((item) => item.conversation.id === id);
      if (detail) detail.turns = detail.turns.map((turn) => turn.id === result.id ? { ...result, originalAnswer: JSON.stringify(result.answer) } : turn);
      const row = this.rows.find((item) => item.id === id);
      if (row) this.upsert({ ...row, pending: false });
      this.error = "";
    } catch (cause) { this.failure(cause, "생성을 중단하지 못했어요."); }
    finally { this.stopping = false; this.kick(); }
  }
  kick() {
    this.idleStep = 0;
    if (!this.initialized || this.stopped || this.polling) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.poll(); }, 0);
  }
  private async refreshLoadedHistory(result: AssistantConversationDetail, oldest: AssistantConversationTurn) {
    let cursor = result.olderCursor;
    let turns = result.turns;
    // 이미 읽은 과거 페이지도 서버의 파기·삭제 결과를 반영한다.
    while (cursor && turns[0] && (turns[0].createdAt > oldest.createdAt || (turns[0].createdAt === oldest.createdAt && turns[0].id > oldest.id))) {
      let page: AssistantConversationDetail;
      try { page = await readConversation(result.conversation.id, this.session, this.lifetime.signal, cursor); }
      catch (cause) {
        if (cause instanceof ApiError && cause.status === 404) {
          return readConversation(result.conversation.id, this.session, this.lifetime.signal);
        }
        throw cause;
      }
      turns = [...page.turns, ...turns];
      if (page.olderCursor === cursor) break;
      cursor = page.olderCursor;
    }
    return { ...result, turns, olderCursor: cursor };
  }
  private async poll() {
    if (!this.valid() || this.polling) return;
    this.polling = true;
    const current = this.version;
    const id = this.selectedId;
    let readingDetail = false;
    try {
      if (!this.visible && !this.rows.some((row) => row.pending)) return;
      if (this.hidden()) return;
      const list = await listConversations(this.session, this.lifetime.signal);
      if (current !== this.version || !this.valid()) return;
      this.applyRows(list);
      if (!id || id !== this.selectedId) return;
      const cached = this.details.find((item) => item.conversation.id === id);
      const row = this.rows.find((item) => item.id === id);
      // 유휴 상태에서 목록의 updatedAt이 캐시와 같으면 상세를 다시 읽지 않는다.
      // 목록에 없으면(삭제 가능성) 상세로 확인한다.
      if (cached && row && !row.pending && !cached.turns.some(isGenerating) && cached.conversation.updatedAt === row.updatedAt) return;
      readingDetail = true;
      let detail = await readConversation(id, this.session, this.lifetime.signal);
      const historyChanged = cached && cached.conversation.updatedAt !== detail.conversation.updatedAt;
      if (historyChanged && cached.turns.length > detail.turns.length && cached.turns[0]) {
        detail = await this.refreshLoadedHistory(detail, cached.turns[0]);
      }
      if (current === this.version && id === this.selectedId) this.merge(detail, !historyChanged, true);
    } catch (cause) {
      if (current !== this.version) return;
      if (cause instanceof ApiError && cause.status === 404 && id && readingDetail) this.forget(id);
      this.failure(cause, "대화 상태를 확인하지 못했어요.");
    } finally {
      this.polling = false;
      // 이미 예약된 다음 확인이 있으면 지우고 하나만 남긴다(폴링 체인이 겹치지 않게).
      clearTimeout(this.timer);
      if (!this.stopped) this.timer = setTimeout(() => { void this.poll(); }, this.nextDelay());
    }
  }
}
