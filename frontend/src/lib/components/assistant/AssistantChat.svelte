<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { page } from "$app/state";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import X from "@lucide/svelte/icons/x";
  import { getPreview, loadBriefing, readDraft, type AssistantContext, type AssistantGuidanceItem, type Briefing, type BriefingItem, type WorkDraft, type WorkReadItem, type WorkSuggestion } from "$lib/api/assistant-work";
  import type { AssistantConversation } from "$lib/api/assistant-conversations";
  import type { AssistantScheduleEvent, AssistantSchedulePreview } from "$lib/api/production-assistant";
  import { isCurrentSession } from "$lib/api/session";
  import { Button } from "$lib/components/ui/button";
  import AssistantComposer from "./AssistantComposer.svelte";
  import AssistantWorkCard from "./AssistantWorkCard.svelte";
  import ConversationList from "./ConversationList.svelte";
  import ConversationTurn from "./ConversationTurn.svelte";
  import SavedWork from "./SavedWork.svelte";
  import SavedAssistantTasks from "./SavedAssistantTasks.svelte";
  import { useAssistantPanel } from "./panel.svelte";
  import { AssistantConversations, type ConversationViewTurn } from "./conversation-state.svelte";
  import { resolvedConversationSelection, type AssistantSelection, type ConversationQuestionOrigin } from "./conversation-selection";

  let { productionId, visible }: { productionId?: string; visible: boolean } = $props();
  const panel = useAssistantPanel();
  const conversations = new AssistantConversations();
  const session = conversations.session;
  function queryId(value: string | null) {
    return value && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) ? value : undefined;
  }
  const context = $derived.by((): AssistantContext => {
    const path = page.url.pathname;
    const inquiryId = queryId(/^\/admin\/inquiries\/([\w-]+)\/?$/.exec(path)?.[1] ?? null);
    const eventId = productionId && /\/schedule\/?$/.test(path) ? queryId(page.url.searchParams.get("eventId")) : undefined;
    const scopedProduction = productionId || (/^\/admin\/inquiries\/?$/.test(path) ? queryId(page.url.searchParams.get("productionId")) : undefined);
    return { path, productionId: scopedProduction, inquiryId, eventId };
  });
  const pageScope = $derived([context.path, context.productionId, context.eventId, context.inquiryId].join("|"));
  let selected = $state<AssistantSelection | null>(null);
  let selectedScope = $state("");
  let selectedSource = $state<AssistantContext | null>(null);
  let listOpened = $state(false);
  let input = $state<HTMLTextAreaElement | null>(null);
  let transcript = $state<HTMLDivElement | null>(null);
  let nearBottom = $state(true);
  let newAnswer = $state(false);
  let brief = $state<Briefing | null>(null);
  let briefingError = $state("");
  let refreshing = $state(false);
  let refresh = $state(0);
  let draftRevision = $state(0);
  let restoringDraft = $state(false);
  const scrollPositions = new Map<string, number>();
  const questionOrigins = new Map<string, ConversationQuestionOrigin>();
  const currentTarget = $derived(selectedScope === pageScope ? selected : null);
  const inputScope = $derived([session.owner, conversations.selectedId ?? "new", pageScope, currentTarget?.eventId, currentTarget?.inquiryId].join("|"));
  const examples = $derived(productionId
    ? ["이 공연에서 먼저 할 일을 알려 줘", "리허설 참석 미응답자를 찾아 줘", "이 화면 사용 방법 알려 줘"]
    : ["공연을 처음 만들려면 뭘 해야 해?", "지금 먼저 할 일을 알려 줘", "AI 도우미가 할 수 있는 일을 알려 줘"]);

  onMount(() => {
    conversations.onSubmitted = (conversationId, request, originPage) => {
      questionOrigins.set(request.clientRequestId, { conversationId, pageScope: originPage });
    };
    conversations.onUpdated = (id) => {
      if (id !== conversations.selectedId) return;
      const latest = conversations.active?.turns.at(-1);
      if (latest) {
        const resolved = resolvedConversationSelection(latest, questionOrigins.get(latest.clientRequestId), conversations.selectedId, pageScope);
        if (resolved) {
          selectedScope = pageScope;
          selectedSource = resolved.context;
          selected = resolved.target;
        }
        if (latest.status === "SUCCEEDED" || latest.status === "FAILED" || latest.status === "CANCELLED") questionOrigins.delete(latest.clientRequestId);
      }
      const follow = nearBottom && !listOpened;
      void tick().then(() => {
        if (id !== conversations.selectedId) return;
        if (follow && !listOpened) scrollToLatest(); else newAnswer = true;
      });
    };
    void conversations.start();
    return () => conversations.dispose();
  });
  $effect(() => { conversations.setVisible(visible); });
  $effect(() => {
    const ctx = context;
    void refresh;
    if (!visible) return;
    const ctrl = new AbortController();
    untrack(() => { void fetchBrief(ctx, ctrl); });
    return () => ctrl.abort();
  });

  async function fetchBrief(ctx: AssistantContext, ctrl: AbortController) {
    refreshing = true;
    brief = null;
    briefingError = "";
    try {
      const result = await loadBriefing(ctx, session, ctrl.signal);
      if (!ctrl.signal.aborted) brief = result;
    } catch (cause) {
      if (!ctrl.signal.aborted) briefingError = cause instanceof Error ? cause.message : "현재 화면의 할 일을 불러오지 못했어요.";
    } finally { if (!ctrl.signal.aborted) refreshing = false; }
  }
  function trackScroll() {
    if (!transcript) return;
    nearBottom = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 64;
    if (nearBottom) newAnswer = false;
  }
  function scrollToLatest() {
    if (transcript) {
      transcript.scrollTop = transcript.scrollHeight;
      const chat = transcript.closest<HTMLElement>(".assistant-chat");
      if (chat && chat.scrollHeight > chat.clientHeight + 1) transcript.scrollIntoView({ block: "nearest" });
    }
    nearBottom = true;
    newAnswer = false;
  }
  async function chooseConversation(row: AssistantConversation) {
    if (transcript && conversations.selectedId) scrollPositions.set(conversations.selectedId, transcript.scrollTop);
    selected = null;
    newAnswer = false;
    listOpened = false;
    await conversations.choose(row.id);
    await tick();
    if (transcript) transcript.scrollTop = scrollPositions.get(row.id) ?? transcript.scrollHeight;
    trackScroll();
  }
  async function newConversation() {
    if (transcript && conversations.selectedId) scrollPositions.set(conversations.selectedId, transcript.scrollTop);
    const id = await conversations.create();
    if (!id || conversations.selectedId !== id) return;
    selected = null;
    listOpened = false;
    await tick();
    scrollToLatest();
    if (visible) input?.focus();
  }
  async function closeList() {
    listOpened = false;
    await tick();
    document.getElementById("assistant-conversation-list")?.focus();
  }
  async function olderTurns() {
    const id = conversations.selectedId;
    const top = transcript?.scrollTop ?? 0;
    const height = transcript?.scrollHeight ?? 0;
    await conversations.older();
    await tick();
    if (transcript && conversations.selectedId === id) transcript.scrollTop = top + transcript.scrollHeight - height;
  }
  function linkedTarget(target: WorkReadItem): AssistantSelection {
    return { label: target.targetLabel, ...(target.kind === "INQUIRY_REPLY" ? { inquiryId: target.targetId } : { eventId: target.targetId }) };
  }
  function briefingQuestion(item: BriefingItem) {
    const target = item.eventId || item.inquiryId ? { label: item.label, eventId: item.eventId, inquiryId: item.inquiryId } : null;
    void send(item.question, target);
  }
  function choose(candidate: AssistantScheduleEvent, turn: ConversationViewTurn) {
    selectedScope = pageScope;
    selectedSource = { ...turn.context, productionId: candidate.productionId };
    selected = { label: candidate.productionTitle + " · " + candidate.title, eventId: candidate.id };
    input?.focus();
  }
  function submitSchedule(text: string, turn: ConversationViewTurn, candidate?: AssistantScheduleEvent | null) {
    const target = candidate ? { label: candidate.title, eventId: candidate.id } : null;
    void send(text, target, candidate ? { ...turn.context, productionId: candidate.productionId } : turn.context);
  }
  async function send(raw: string, target: AssistantSelection | null = currentTarget, source = context) {
    const question = raw.trim();
    if (question.length < 2 || question.length > 1000 || !isCurrentSession(session)) return;
    const ctx: AssistantContext = {
      ...source,
      ...(target?.eventId ? { eventId: target.eventId } : {}),
      ...(target?.inquiryId ? { inquiryId: target.inquiryId } : {})
    };
    await conversations.send(question, ctx, pageScope);
  }
  function updateSchedule(turn: ConversationViewTurn, preview: AssistantSchedulePreview) {
    if (turn.answer?.schedule) {
      turn.answer.schedule.preview = preview;
      turn.answer.schedule.focus = preview.event;
    }
  }
  function savedSchedule(token: string) {
    for (const detail of conversations.details) {
      for (const turn of detail.turns) {
        if (turn.answer?.schedule?.preview?.approvalToken === token) turn.scheduleSaved = true;
      }
    }
    refresh++;
  }
  function restore(record: WorkDraft, suggestion: WorkSuggestion, id = conversations.selectedId ?? "new") {
    if (id !== "new" && !conversations.rows.some((row) => row.id === id)) return;
    conversations.restored[id] = [...(conversations.restored[id] ?? []), { id: crypto.randomUUID(), record, suggestion }];
    void tick().then(scrollToLatest);
  }
  async function openGuidance(item: AssistantGuidanceItem) {
    if (!item.draftId) {
      if (item.question) await send(item.question, item.eventId || item.inquiryId ? { label: item.label, eventId: item.eventId, inquiryId: item.inquiryId } : null);
      return;
    }
    if (restoringDraft) return;
    const originConversation = conversations.selectedId ?? "new";
    restoringDraft = true;
    try {
      const record = await readDraft(item.draftId, session);
      if (record.status === "CONFIRMED") {
        conversations.error = "이미 처리한 초안이에요. ‘저장한 초안’에서 결과를 확인해 주세요.";
        return;
      }
      const preview = await getPreview(record, session);
      if (isCurrentSession(session)) restore(record, { ...record, preview }, originConversation);
    } catch (cause) {
      if (isCurrentSession(session)) conversations.error = cause instanceof Error ? cause.message : "초안을 다시 열지 못했어요.";
    } finally { restoringDraft = false; }
  }
  function changed() { draftRevision++; refresh++; }
</script>

{#snippet briefItems(limit: number)}
  {#if briefingError}
    <p role="alert" class="text-sm">{briefingError}<Button variant="link" onclick={() => refresh++}>다시 확인</Button></p>
  {:else if refreshing}
    <p role="status" class="text-xs text-muted-foreground">할 일을 확인하고 있어요.</p>
  {:else if brief?.items.length}
    <ul class="grid gap-1 text-start text-sm">
      {#each brief.items.slice(0, limit) as item (item.href + item.label)}
        <li class="flex min-w-0 flex-wrap items-center justify-between gap-x-2 border-b py-1 last:border-0">
          <div class="min-w-0 flex-1 py-2"><a href={item.href} class="font-medium underline-offset-4 hover:underline">{item.label}</a><p class="text-xs text-muted-foreground">{item.detail}</p></div>
          <Button variant="ghost" size="touch" disabled={conversations.busy} aria-label={item.label + " 물어보기"} onclick={() => briefingQuestion(item)}>이 일 물어보기</Button>
        </li>
      {/each}
    </ul>
  {:else if brief}
    <p class="text-xs text-muted-foreground">이 화면에서 바로 확인할 일이 없어요.</p>
  {/if}
{/snippet}

<div class="assistant-chat flex h-full min-h-0 min-w-0 flex-col [overflow-wrap:anywhere]" class:large-text={panel.largeText}>
  <header class="flex min-h-14 shrink-0 items-center gap-1 border-b ps-4 pe-2">
    <div class="min-w-0 flex-1">
      <h2 class="flex items-center gap-2 font-semibold"><Sparkles class="size-4 shrink-0 text-primary" aria-hidden="true" />AI 도우미</h2>
      {#if conversations.active?.conversation.title}<p class="truncate text-xs text-muted-foreground">{conversations.active.conversation.title}</p>{/if}
    </div>
    <Button variant="ghost" size="icon-touch" aria-label="AI 도우미 닫기" onclick={() => panel.close()}><X aria-hidden="true" /></Button>
  </header>
  <div class="flex shrink-0 flex-wrap items-center gap-1 border-b bg-muted/30 px-2 py-1.5" aria-label="대화 도구">
    <Button id="assistant-conversation-list" variant={listOpened ? "secondary" : "ghost"} size="touch" class="px-2.5" aria-label="대화 목록" aria-expanded={listOpened} aria-controls="assistant-conversations" onclick={() => listOpened = !listOpened}>이전 대화</Button>
    <Button variant="ghost" size="touch" class="px-2.5" disabled={conversations.creating || conversations.loading} onclick={() => { void newConversation(); }}>새 대화</Button>
    <Button variant={panel.largeText ? "secondary" : "ghost"} size="touch" class="ms-auto px-2.5" aria-pressed={panel.largeText} onclick={() => panel.toggleTextSize()}>큰 글씨</Button>
  </div>
  {#if conversations.error}
    <div role="alert" class="shrink-0 border-b px-3 py-2 text-sm text-destructive">
      {conversations.error}
      <Button type="button" variant="link" size="sm" onclick={() => { conversations.error = ""; conversations.kick(); }}>다시 확인</Button>
    </div>
  {/if}
  <div class="chat-messages relative min-h-0 min-w-0 flex-1">
    <div id="assistant-conversations" hidden={!listOpened} class="h-full overflow-y-auto overscroll-contain">
      <ConversationList rows={conversations.rows} selectedId={conversations.selectedId} loading={conversations.listing} more={Boolean(conversations.nextCursor)}
        onSelect={(row) => { void chooseConversation(row); }} onMore={() => { void conversations.more(); }}
        onRename={(row, title) => conversations.rename(row, title)} onDelete={(row) => conversations.remove(row)} onClose={() => { void closeList(); }} />
    </div>
    <div bind:this={transcript} hidden={listOpened} onscroll={trackScroll} class="h-full min-w-0 overflow-y-auto overscroll-contain">
      <div class="mx-auto grid w-full min-w-0 max-w-3xl gap-4 p-3 sm:p-4">
        {#if conversations.loading}<p role="status" class="text-sm text-muted-foreground">대화를 불러오고 있어요.</p>{/if}
        {#if conversations.active?.olderCursor}<Button variant="outline" size="touch" disabled={conversations.olderLoading} onclick={() => { void olderTurns(); }}>{conversations.olderLoading ? "불러오는 중…" : "이전 문답 더 보기"}</Button>{/if}
        {#each conversations.details as detail (detail.conversation.id)}
          <div style:display={detail.conversation.id !== conversations.selectedId ? "none" : undefined} class="grid min-w-0 gap-4">
            {#each detail.turns as turn (turn.id)}
              <ConversationTurn {turn} {session} busy={conversations.busy} {restoringDraft}
                onAsk={(text, event) => submitSchedule(text, turn, event)} onEdit={(event) => choose(event, turn)}
                onScheduleReview={(preview) => updateSchedule(turn, preview)} onScheduleSaved={savedSchedule}
                onWorkItem={(item) => { void send(item.kind === "INQUIRY_REPLY" ? "이 신청의 답변 초안을 만들어 줘" : "이 리허설 미응답자에게 보낼 안내 초안을 만들어 줘", linkedTarget(item), turn.context); }}
                onGuidance={(item) => { void openGuidance(item); }} onRetry={() => { void send(turn.question, null, turn.context); }} onChanged={changed} />
            {/each}
          </div>
        {/each}
        {#each conversations.restored[conversations.selectedId ?? "new"] ?? [] as item (item.id)}
          <AssistantWorkCard suggestion={item.suggestion} restored={item.record} {session} onChanged={changed} />
        {/each}
        {#if !conversations.loading && !conversations.active?.turns.length}
          <div class="grid justify-items-center gap-4 py-4 text-center">
            <p class="text-base font-semibold">무엇을 도와드릴까요?</p>
            {#if briefingError || refreshing || brief}
              <div class="grid w-full gap-1">
                {#if brief?.items.length}<p class="text-start text-xs font-medium text-muted-foreground">{brief.title || "현재 화면에서 할 일"}</p>{/if}
                {@render briefItems(3)}
              </div>
            {/if}
            <div class="grid w-full gap-2">
              {#each examples as example (example)}
                <Button size="touch" variant="outline" class="h-auto min-h-12 w-full justify-start whitespace-normal py-3 text-start text-sm leading-6" disabled={conversations.busy || conversations.loading || Boolean(conversations.question.trim())} onclick={() => { void send(example, null); }}>{example}</Button>
              {/each}
            </div>
            <div class="grid w-full gap-2 text-start">
              <SavedAssistantTasks {context} {session} />
              <SavedWork {session} revision={draftRevision} onRestore={restore} />
            </div>
          </div>
        {/if}
      </div>
    </div>
    {#if !listOpened && (!nearBottom || newAnswer)}
      <div class="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center"><Button variant="secondary" size="sm" class="pointer-events-auto shadow-sm" onclick={scrollToLatest}>{newAnswer ? "새 답변으로 이동 ↓" : "최신 답변으로 ↓"}</Button></div>
    {/if}
  </div>
  <div style:display={listOpened ? "none" : undefined} class="grid shrink-0 gap-2 border-t bg-background p-3 sm:p-4">
    {#if conversations.active?.turns.length}
      <details class="rounded-lg border px-3 text-sm">
        <summary class="cursor-pointer py-2 font-medium">{brief?.items.length ? `이 화면에서 할 일 ${brief.items.length}건` : "이 화면에서 할 일"}</summary>
        <div class="grid max-h-[40dvh] gap-3 overflow-y-auto pb-3">
          {@render briefItems(Infinity)}
          <SavedAssistantTasks {context} {session} />
          <SavedWork {session} revision={draftRevision} onRestore={restore} />
        </div>
      </details>
    {/if}
    {#if currentTarget}
      <div class="flex min-w-0 items-center gap-1 text-xs">
        <span class="min-w-0 break-words rounded-full border px-2 py-1 text-muted-foreground">질문 대상 · {currentTarget.label}</span>
        <Button variant="ghost" size="sm" disabled={conversations.busy} aria-label="질문 대상 선택 해제" onclick={() => selected = null}><X aria-hidden="true" class="size-3" />선택 해제</Button>
      </div>
    {/if}
    <AssistantComposer bind:ref={input} value={conversations.question} scope={inputScope} visible={visible && !listOpened}
      disabled={conversations.busy || conversations.loading} pending={conversations.pending?.status === "QUEUED" ? "QUEUED" : conversations.pending ? "RUNNING" : undefined}
      stopping={conversations.stopping} onValue={(text) => conversations.setQuestion(text)}
      onSend={(text) => send(text, currentTarget, currentTarget && selectedSource ? selectedSource : context)}
      onCancel={() => { void conversations.cancel(); }} />
  </div>
</div>

<style>
  .assistant-chat :global(.assistant-prose) { font-size: 0.875rem; line-height: 1.75; }
  .assistant-chat.large-text :global(.assistant-prose) { font-size: 1.125rem; line-height: 1.8; }
  @container assistant-panel (max-height: 40rem) {
    .assistant-chat { overflow-y: auto; overscroll-behavior-y: contain; }
    .chat-messages { min-height: 12rem; flex-shrink: 0; }
  }
</style>
