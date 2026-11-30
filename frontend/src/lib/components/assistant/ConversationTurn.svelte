<script lang="ts">
  import { isGenerating } from "$lib/api/assistant-conversations";
  import type { AssistantGuidanceItem, WorkReadItem } from "$lib/api/assistant-work";
  import type { AssistantScheduleEvent, AssistantSchedulePreview } from "$lib/api/production-assistant";
  import type { ClientSession } from "$lib/api/session";
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import { Button } from "$lib/components/ui/button";
  import AssistantProductionResult from "./AssistantProductionResult.svelte";
  import AssistantWorkCard from "./AssistantWorkCard.svelte";
  import type { ConversationViewTurn } from "./conversation-state.svelte";

  let { turn, session, busy, restoringDraft, onAsk, onEdit, onScheduleReview, onScheduleSaved, onWorkItem, onGuidance, onRetry, onChanged }: {
    turn: ConversationViewTurn;
    session: ClientSession;
    busy: boolean;
    restoringDraft: boolean;
    onAsk: (text: string, event?: AssistantScheduleEvent | null) => void;
    onEdit: (event: AssistantScheduleEvent) => void;
    onScheduleReview: (preview: AssistantSchedulePreview) => void;
    onScheduleSaved: (token: string) => void;
    onWorkItem: (item: WorkReadItem) => void;
    onGuidance: (item: AssistantGuidanceItem) => void;
    onRetry: () => void;
    onChanged: () => void;
  } = $props();

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(copyTimer));

  async function copyAnswer() {
    if (!turn.answer) return;
    try {
      await navigator.clipboard.writeText(turn.answer.answer);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { copied = false; }, 2000);
    } catch { copied = false; }
  }
</script>

<article class="grid min-w-0 gap-3 border-t pt-4" aria-label="업무 대화">
  {#if turn.contextLabel}<p class="text-xs text-muted-foreground">{turn.contextLabel}</p>{/if}
  <p class="ms-6 w-fit max-w-[94%] justify-self-end whitespace-pre-wrap rounded-xl bg-muted px-3 py-2 text-sm">{turn.question}</p>
  <h3 class="sr-only">AI 도우미 답변</h3>
  {#if turn.answer}
    <div class="flex min-w-0 items-start gap-2">
      <Sparkles aria-hidden="true" class="mt-1 size-4 shrink-0 text-muted-foreground" />
      <p class="min-w-0 whitespace-pre-wrap text-sm leading-6">{turn.answer.answer}</p>
    </div>
    <AssistantProductionResult answer={turn.answer} asked={turn.question} {session} {busy} alreadySaved={turn.scheduleSaved}
      {onAsk} {onEdit} {onScheduleReview} {onScheduleSaved} />
    {#if turn.answer.work?.items.length}
      <ul class="grid gap-2">
        {#each turn.answer.work.items as item (item.kind + item.targetId)}
          <li class="min-w-0 space-y-1 rounded-lg border p-3 text-sm">
            <a href={item.href} class="font-medium underline underline-offset-4">{item.targetLabel}</a>
            <p>{item.detail}</p>
            {#if item.sourceText}
              <details>
                <summary class="cursor-pointer py-2">{item.kind === "INQUIRY_REPLY" ? "신청 원문 보기" : "미응답자 명단 보기"}</summary>
                <p class="max-h-52 overflow-auto whitespace-pre-wrap">{item.sourceText}</p>
              </details>
            {/if}
            {#if turn.answer.work.draft?.targetId !== item.targetId}
              <Button variant="outline" size="touch" disabled={busy} onclick={() => onWorkItem(item)}>이 대상으로 초안 작성</Button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if turn.answer.guidance}
      <section class="grid gap-2 text-sm" aria-label={turn.answer.guidance.title}>
        {#if turn.answer.guidance.source?.kind === "PROGRAM_MANUAL"}
          <p class="text-xs text-muted-foreground">사용 안내</p>
        {:else if turn.answer.guidance.source?.kind === "OPERATIONS"}
          <p class="text-xs text-muted-foreground">현재 기록을 조회한 업무 안내</p>
        {/if}
        <h4 class="font-medium">{turn.answer.guidance.title}</h4>
        <ul class="grid gap-2">
          {#each turn.answer.guidance.items as item, index (index)}
            <li class="grid min-w-0 gap-1 rounded-lg border p-3">
              <p class="font-medium">{item.label}</p>
              <p class="whitespace-pre-line text-muted-foreground">{item.detail}</p>
              <div class="flex flex-wrap gap-2">
                {#if item.href}<Button href={item.href} size="touch" variant="outline">해당 화면 열기</Button>{/if}
                {#if item.question}<Button size="touch" variant="outline" disabled={busy} onclick={() => onGuidance(item)}>이 일 물어보기</Button>{/if}
                {#if item.draftId}<Button size="touch" variant="outline" disabled={restoringDraft} onclick={() => onGuidance(item)}>초안 다시 열기</Button>{/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    {#if turn.answer.run?.receipts?.length}
      <details class="text-xs text-muted-foreground">
        <summary class="cursor-pointer py-2">확인한 자료</summary>
        <ul class="grid gap-1 pb-2">
          {#each turn.answer.run.receipts as receipt, index (index)}
            <li>{receipt.label || "자료 확인"} · {receipt.outcome === "ok" ? "조회·검토 완료" : "확인하지 못했어요"}</li>
          {/each}
        </ul>
      </details>
    {/if}
    {#if turn.answer.work?.draft}<AssistantWorkCard suggestion={turn.answer.work.draft} clientRequestId={turn.id} {session} {onChanged} />{/if}
    <div class="flex items-center">
      <Button variant="ghost" size="icon-touch" aria-label="답변 복사" onclick={copyAnswer}>
        {#if copied}<Check aria-hidden="true" class="size-4" />{:else}<Copy aria-hidden="true" class="size-4" />{/if}
      </Button>
      <span role="status" class="sr-only">{copied ? "복사했어요" : ""}</span>
    </div>
  {:else if isGenerating(turn)}
    <p role="status" class="text-sm text-muted-foreground">{turn.status === "QUEUED" ? "순서를 기다리고 있어요…" : "답변을 만들고 있어요…"}</p>
  {:else if turn.status === "FAILED"}
    <div class="grid gap-2 text-sm">
      <p role="alert">{turn.error || "답변을 마치지 못했어요."}</p>
      <Button class="w-fit" size="touch" variant="outline" disabled={busy} onclick={onRetry}>이 질문 다시 요청</Button>
    </div>
  {:else if turn.status === "CANCELLED"}
    <p class="text-sm text-muted-foreground">답변 생성을 중단했어요.</p>
  {/if}
</article>
