<script lang="ts">
  import { untrack } from "svelte";
  import type { ClientSession } from "$lib/api/session";
  import { deleteDraft, formatWorkMail, getPreview, listDrafts, readDraft, type WorkDraft, type WorkSuggestion } from "$lib/api/assistant-work";
  import { formatDateTime } from "$lib/domain/labels";
  import { Button } from "$lib/components/ui/button";
  import { ConfirmDialog, type ConfirmAsk } from "$lib/components/ui/confirm-dialog";

  let { session, revision, onRestore }: {
    session: ClientSession; revision: number; onRestore: (record: WorkDraft, suggestion: WorkSuggestion) => void;
  } = $props();
  let opened = $state(false);
  let loading = $state(false);
  let restoring = $state("");
  let error = $state("");
  let rows = $state<WorkDraft[]>([]);
  let confirmation: { ask: ConfirmAsk };
  let sequence = 0;
  async function list() {
    const current = ++sequence;
    loading = rows.length === 0; error = "";
    try { const result = await listDrafts(session); if (current === sequence) rows = result.items; }
    catch (cause) { if (current === sequence) error = cause instanceof Error ? cause.message : "초안을 불러오지 못했어요."; }
    finally { if (current === sequence) loading = false; }
  }
  $effect(() => { void revision; if (opened) untrack(() => { void list(); }); });
  async function open(row: WorkDraft) {
    if (restoring) return;
    restoring = row.id; error = "";
    try {
      const current = await readDraft(row.id, session);
      if (current.status === "CONFIRMED") { await list(); return; }
      const preview = await getPreview(current, session);
      onRestore(current, { ...current, preview }); opened = false;
    } catch (cause) { error = cause instanceof Error ? cause.message : "초안을 다시 열지 못했어요."; }
    finally { restoring = ""; }
  }
  async function remove(row: WorkDraft) {
    if (restoring || !(await confirmation.ask({ title: "저장한 초안을 삭제할까요?", description: "삭제한 초안은 되돌릴 수 없어요.", confirmLabel: "초안 삭제", destructive: true })).confirmed) return;
    restoring = row.id; error = "";
    try { await deleteDraft(row, session); await list(); }
    catch (cause) { error = cause instanceof Error ? cause.message : "초안을 삭제하지 못했어요."; }
    finally { restoring = ""; }
  }
</script>

<details bind:open={opened} class="rounded-lg border bg-card px-3 text-sm">
  <summary class="cursor-pointer py-3 font-medium">저장한 초안</summary>
  {#if error}<p role="alert" class="text-destructive">{error}</p><Button onclick={list} variant="ghost" size="touch">다시 불러오기</Button>{/if}
  {#if loading}<p role="status" class="pb-3">초안을 불러오고 있어요.</p>
  {:else if rows.length}
    <ul class="divide-y pb-2">
      {#each rows as row (row.id)}
        <li class="min-w-0 py-2">
          <div class="flex items-center justify-between gap-2">
            <span class="min-w-0 break-words">{row.targetLabel}<small class="block text-muted-foreground">{formatDateTime(row.updatedAt)} · {row.status === "CONFIRMED" ? "처리 완료" : "저장됨"}</small></span>
            {#if row.status === "SAVED"}<Button size="touch" variant="outline" disabled={Boolean(restoring)} onclick={() => open(row)}>다시 열기</Button>{/if}
          </div>
          <details>
            <summary class="w-fit cursor-pointer py-2 text-xs underline underline-offset-4">{row.status === "CONFIRMED" ? "처리 결과 보기" : "저장 내용 보기"}</summary>
            <p class="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/50 px-2 py-1">{row.body}</p>
            {#if row.status === "CONFIRMED"}
              <p class="pt-2">메일 발송 요청 {row.emailCount}건</p>
              {#if row.emailCount > 0}<p>{formatWorkMail(row)}</p><Button variant="link" size="touch" onclick={list}>메일 상태 다시 불러오기</Button>{/if}
            {:else}
              <Button size="touch" variant="ghost" disabled={Boolean(restoring)} onclick={() => remove(row)}>저장한 초안 삭제</Button>
            {/if}
          </details>
        </li>
      {/each}
    </ul>
  {:else if !error}<p class="pb-3 text-muted-foreground">저장한 초안이 없어요.</p>{/if}
</details>
<ConfirmDialog bind:this={confirmation} />
