<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { ApiError } from "$lib/api/client";
  import { formatDateTime } from "$lib/domain/labels";
  import type { WorkPreview } from "$lib/api/assistant-work";
  import type { ClientSession } from "$lib/api/session";
  import { confirmDraft, deleteDraft, formatWorkMail, getPreview, persistDraft, readDraft, readDraftByRequest, type WorkDraft, type WorkSuggestion } from "$lib/api/assistant-work";
  import { Button } from "$lib/components/ui/button";
  import { Textarea } from "$lib/components/ui/textarea";
  import { ConfirmDialog, type ConfirmAsk } from "$lib/components/ui/confirm-dialog";

  let { suggestion, restored = null, clientRequestId, session, onChanged }: {
    suggestion: WorkSuggestion; restored?: WorkDraft | null; session: ClientSession;
    clientRequestId?: string;
    onChanged: () => void;
  } = $props();
  let record = $state<WorkDraft | null>(untrack(() => restored));
  let preview = $state(untrack(() => suggestion.preview));
  let body = $state(untrack(() => restored?.body ?? suggestion.body));
  let changed = $state(untrack(() => Boolean(restored && restored.previewKey !== suggestion.preview.previewKey)));
  let priorTarget = $state<WorkPreview | null>(null);
  let obsolete = $state(false);
  let unavailable = $state(false);
  let canceled = $state(false);
  let reviewing = $state(false);
  let busy = $state(false);
  let message = $state("");
  let error = $state("");
  const requestId = untrack(() => clientRequestId ?? crypto.randomUUID());
  let recovering = $state(untrack(() => Boolean(clientRequestId && !restored)));
  let recoveryFailed = $state(false);
  let confirmation: { ask: ConfirmAsk };
  const label = $derived(suggestion.kind === "INQUIRY_REPLY" ? "답변 확인" : "연습 안내 확인");
  const valid = $derived(body.trim().length > 0 && body.trim().length <= 5000 && preview.recipientCount > 0);
  const dirty = $derived(!record || body.trim() !== record.body || preview.previewKey !== record.previewKey);

  onMount(() => { if (recovering) void recover(); });

  async function recover() {
    recovering = true;
    recoveryFailed = false;
    error = "";
    let existing: WorkDraft;
    try {
      existing = await readDraftByRequest(requestId, session);
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 404)) {
        recoveryFailed = true;
        error = failure instanceof Error ? failure.message : "저장된 처리 상태를 확인하지 못했어요.";
      }
      recovering = false;
      return;
    }
    record = existing;
    body = existing.body;
    obsolete = false;
    if (existing.status === "SAVED") {
      try {
        preview = await getPreview(existing, session);
        changed = preview.previewKey !== existing.previewKey;
      } catch (failure) {
        unavailable = true;
        error = failure instanceof Error ? failure.message : "대상 정보를 확인하지 못했어요.";
      }
    }
    recovering = false;
  }

  async function refreshTarget() {
    const latest = await getPreview(suggestion, session);
    priorTarget ??= preview;
    preview = latest;
    unavailable = false;
    changed = true;
    reviewing = false;
  }

  async function reloadTarget() {
    busy = true; error = "";
    try { await refreshTarget(); }
    catch (failure) { unavailable = true; error = failure instanceof Error ? failure.message : "대상을 확인하지 못했어요."; }
    finally { busy = false; }
  }

  async function handleFailure(failure: unknown) {
    reviewing = false;
    if (failure instanceof ApiError && failure.code === "WORK_TARGET_CHANGED") {
      changed = true;
      try { await refreshTarget(); }
      catch { unavailable = true; }
      error = unavailable ? "대상 정보를 다시 불러오지 못했어요. 원래 화면에서 일정을 확인해 주세요." : "";
      return;
    }
    if (failure instanceof ApiError && failure.status === 409) obsolete = true;
    if (failure instanceof ApiError && failure.status === 409 && clientRequestId && !record) {
      await recover();
      if (record) return;
    }
    error = failure instanceof Error ? failure.message : "처리하지 못했어요. 내용을 확인한 뒤 다시 시도해 주세요.";
  }

  async function reloadSaved() {
    if (!record || busy) return;
    if (body.trim() !== record.body && !(await confirmation.ask({ title: "최신 초안으로 바꿀까요?", description: "작성 중인 내용은 사라지고 저장한 최신 초안으로 바뀌어요.", confirmLabel: "최신 초안 불러오기" })).confirmed) return;
    busy = true; error = "";
    try {
      const latest = await readDraft(record.id, session);
      const latestPreview = latest.status === "SAVED" ? await getPreview(latest, session) : null;
      record = latest; body = latest.body; obsolete = false; unavailable = false;
      if (latestPreview) { preview = latestPreview; changed = preview.previewKey !== latest.previewKey; }
      message = "저장한 최신 내용을 불러왔어요.";
    } catch (failure) { await handleFailure(failure); }
    finally { busy = false; }
  }

  async function write(send = false) {
    if (busy || recovering || recoveryFailed || !valid || obsolete || unavailable || (send && (changed || !reviewing))) return;
    busy = true; error = ""; message = "";
    try {
      if (!record || dirty || changed) {
        record = await persistDraft(record, preview, body.trim(), requestId, session);
        body = record.body;
        changed = false; priorTarget = null; onChanged();
      }
      if (send && record.status !== "CONFIRMED") {
        record = await confirmDraft(record, session);
        reviewing = false; onChanged();
      } else if (!send) message = "초안을 저장했어요. ‘저장한 초안’에서 다시 열 수 있어요.";
    } catch (failure) { await handleFailure(failure); }
    finally { busy = false; }
  }

  async function reloadMail() {
    if (!record || busy) return;
    busy = true; error = "";
    try { record = await readDraft(record.id, session); }
    catch (failure) { error = failure instanceof Error ? failure.message : "발송 상태를 확인하지 못했어요."; }
    finally { busy = false; }
  }

  async function remove() {
    if (!record || busy) return;
    if (!(await confirmation.ask({ title: "저장한 초안을 삭제할까요?", description: "삭제한 초안은 되돌릴 수 없어요.", confirmLabel: "초안 삭제", destructive: true })).confirmed) return;
    busy = true; error = "";
    try { await deleteDraft(record, session); canceled = true; onChanged(); }
    catch (failure) { await handleFailure(failure); } finally { busy = false; }
  }
</script>

<section class="mt-3 grid min-w-0 gap-3 rounded-xl border bg-background p-3 sm:p-4" aria-label={label}>
  <h3 class="font-semibold">{label}</h3>
  <p class="break-words text-sm font-medium">{preview.targetLabel}</p>
  {#if recovering}
    <p role="status" class="text-sm text-muted-foreground">저장된 초안과 처리 상태를 확인하고 있어요.</p>
  {:else if recoveryFailed}
    <p role="alert" class="text-sm text-destructive">{error}</p>
    <Button class="w-fit" size="touch" variant="outline" onclick={recover}>처리 상태 다시 불러오기</Button>
  {:else if canceled}
    <p role="status" class="text-sm text-muted-foreground">이 초안을 닫았어요.</p>
  {:else if record?.status === "CONFIRMED"}
    <p role="status" class="text-sm font-medium">{record.kind === "INQUIRY_REPLY" ? "상담 답변을 등록했어요." : `${record.recipientCount}명에게 연습 알림을 등록했어요.`} 메일 발송 요청 {record.emailCount}건</p>
    {#if record.emailCount > 0}
      <div class="flex flex-wrap items-center gap-2">
        <p class="text-sm" role="status">{formatWorkMail(record)}</p>
        <Button size="touch" variant="outline" disabled={busy} onclick={reloadMail}>{busy ? "불러오는 중…" : "메일 상태 다시 불러오기"}</Button>
      </div>
      {#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
    {/if}
    <p class="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 text-sm">{record.body}</p>
  {:else}
    {#if changed}
      <div role="status" class="rounded-lg border border-primary/40 p-3 text-sm">
        <h4 class="font-semibold">변경된 대상 확인</h4>
        <p>최신 대상과 내용을 확인한 뒤 초안을 갱신해 주세요.</p>
        {#if priorTarget}
          <p class="mt-1">확인 당시 · {priorTarget.targetLabel} · 대상 {priorTarget.recipientCount}명 · 메일 {priorTarget.emailCount}건</p>
          {#if priorTarget.eventAt}<p>기존 일정 · {formatDateTime(priorTarget.eventAt)}</p>{/if}
          {#if priorTarget.context !== preview.context}<p class="line-clamp-3 whitespace-pre-wrap">기존 내용 · {priorTarget.context}</p>{/if}
        {:else if record}<p class="mt-1">저장 당시 · {record.targetLabel} · 대상 {record.recipientCount}명 · 메일 {record.emailCount}건</p>{/if}
      </div>
    {/if}
    {#if preview.eventAt}<p class="text-sm font-medium">연습 일시 · {formatDateTime(preview.eventAt)}</p>{/if}
    {#if preview.context}<p class="max-h-44 overflow-y-auto whitespace-pre-wrap break-words text-sm text-muted-foreground">{preview.context}</p>{/if}
    <div class="text-sm">
      <p>{suggestion.kind === "INQUIRY_REPLY" ? "답변 대상" : "연습 안내 대상"} {preview.recipientCount}명 · 메일 발송 예정 {preview.emailCount}건</p>
      {#if preview.recipients?.length}
        <details class="mt-1"><summary class="w-fit cursor-pointer py-2 underline underline-offset-4">받는 사람 확인</summary>
          <p class="max-h-28 overflow-y-auto break-words">{preview.recipients.map((r) => r.label).join(", ")}</p>
        </details>
      {/if}
    </div>
    <label class="grid gap-1 text-sm font-medium">보낼 내용
      <Textarea bind:value={body} rows={4} maxlength={5000} readonly={reviewing} disabled={busy} />
    </label>
    {#if reviewing}
      <p class="text-sm font-medium">{suggestion.kind === "INQUIRY_REPLY" ? "이 내용을 신청자에게 답변으로 보낼까요?" : "이 내용으로 연습 안내를 보낼까요?"}</p>
      <div class="flex flex-wrap gap-2">
        <Button size="touch" disabled={busy || !valid} onclick={() => write(true)}>확인하고 보내기</Button>
        <Button size="touch" variant="outline" disabled={busy} onclick={() => reviewing = false}>다시 수정</Button>
      </div>
    {:else}
      <div class="flex flex-wrap gap-2">
        {#if unavailable}<Button size="touch" variant="outline" disabled={busy} onclick={reloadTarget}>대상 다시 불러오기</Button>
        {:else if obsolete && record}<Button size="touch" variant="outline" disabled={busy} onclick={reloadSaved}>최신 초안 불러오기</Button>
        {:else}
          <Button size="touch" variant="outline" disabled={busy || !valid || obsolete || (!dirty && !changed)} onclick={() => write(false)}>{changed ? "새 대상으로 초안 갱신" : "초안 저장"}</Button>
          <Button size="touch" disabled={busy || !valid || changed || obsolete} onclick={() => { error = ""; message = ""; reviewing = true; }}>발송 확인</Button>
        {/if}
        <Button size="touch" variant="ghost" disabled={busy} onclick={() => canceled = true}>{record ? "닫기" : "취소"}</Button>
        {#if record}<Button size="touch" variant="ghost" disabled={busy} onclick={remove}>저장한 초안 삭제</Button>{/if}
      </div>
    {/if}
    {#if busy}<p role="status" class="text-sm">요청을 처리하고 있어요.</p>{/if}
    {#if message}<p role="status" class="text-sm">{message}</p>{/if}
    {#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
  {/if}
</section>
<ConfirmDialog bind:this={confirmation} />
