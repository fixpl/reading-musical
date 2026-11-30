<script lang="ts">
  import type { AssistantConversation } from "$lib/api/assistant-conversations";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { formatDateTime } from "$lib/domain/labels";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import * as Dialog from "$lib/components/ui/dialog";
  import { ConfirmDialog, type ConfirmAsk } from "$lib/components/ui/confirm-dialog";

  let { rows, selectedId, loading, more, onSelect, onMore, onRename, onDelete, onClose }: {
    rows: AssistantConversation[];
    selectedId: string | null;
    loading: boolean;
    more: boolean;
    onSelect: (row: AssistantConversation) => void;
    onMore: () => void;
    onRename: (row: AssistantConversation, title: string) => Promise<void>;
    onDelete: (row: AssistantConversation) => Promise<void>;
    onClose: () => void;
  } = $props();

  let editing = $state<AssistantConversation | null>(null);
  let title = $state("");
  let busy = $state(false);
  let error = $state("");
  let confirmation: { ask: ConfirmAsk };

  function edit(row: AssistantConversation) {
    editing = row;
    title = row.title;
    error = "";
  }

  async function rename(event: SubmitEvent) {
    event.preventDefault();
    if (!editing || busy || !title.trim()) return;
    busy = true; error = "";
    try { await onRename(editing, title.trim()); editing = null; }
    catch (cause) { error = cause instanceof Error ? cause.message : "대화 이름을 변경하지 못했어요."; }
    finally { busy = false; }
  }

  async function remove(row: AssistantConversation) {
    if (busy || !await confirmation.ask({ title: "대화를 삭제할까요?", description: "이 대화의 질문과 답변을 삭제해요. 저장한 할 일과 업무 초안은 각 목록에서 계속 관리할 수 있어요.", confirmLabel: "대화 삭제", destructive: true }).then((result) => result.confirmed)) return;
    busy = true; error = "";
    try { await onDelete(row); }
    catch (cause) { error = cause instanceof Error ? cause.message : "대화를 삭제하지 못했어요."; }
    finally { busy = false; }
  }
</script>

<section class="grid min-w-0 gap-3 p-3 sm:p-4" aria-label="내 대화 목록">
  <div class="flex items-center gap-1">
    <Button variant="ghost" size="icon-touch" class="shrink-0" aria-label="대화로 돌아가기" onclick={onClose}><ArrowLeft aria-hidden="true" class="size-4" /></Button>
    <h3 class="font-semibold">내 대화</h3>
  </div>
  {#if error && !editing}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
  {#if loading}<p role="status" class="text-sm text-muted-foreground">대화 목록을 불러오고 있어요.</p>{/if}
  {#if !loading && !rows.length}<p class="text-sm text-muted-foreground">아직 저장된 대화가 없어요. 새 대화를 시작해 주세요.</p>{/if}
  <ul class="divide-y">
    {#each rows as row (row.id)}
      <li class="flex min-w-0 items-start gap-1 py-2">
        <Button variant={row.id === selectedId ? "secondary" : "ghost"} class="h-auto min-h-12 min-w-0 flex-1 justify-start whitespace-normal text-start" aria-current={row.id === selectedId ? "true" : undefined} disabled={busy} onclick={() => onSelect(row)}>
          <span class="grid min-w-0 gap-1 break-words"><span>{row.title}</span><span class="text-xs text-muted-foreground">{row.pending ? "답변 생성 중" : formatDateTime(row.updatedAt)}</span></span>
        </Button>
        <Button variant="ghost" size="icon-touch" class="shrink-0" aria-label={`${row.title} 이름 변경`} disabled={busy} onclick={() => edit(row)}><Pencil aria-hidden="true" class="size-4" /></Button>
        <Button variant="ghost" size="icon-touch" class="shrink-0" aria-label={`${row.title} 삭제`} disabled={busy} onclick={() => remove(row)}><Trash2 aria-hidden="true" class="size-4" /></Button>
      </li>
    {/each}
  </ul>
  {#if more}<Button size="touch" variant="outline" disabled={loading || busy} onclick={onMore}>이전 대화 더 보기</Button>{/if}
</section>

<Dialog.Root open={Boolean(editing)} onOpenChange={(open) => { if (!open && !busy) editing = null; }}>
  <Dialog.Content>
    <Dialog.Title>대화 이름 변경</Dialog.Title>
    <Dialog.Description>다시 찾기 쉬운 이름으로 정해 주세요.</Dialog.Description>
    <form class="grid gap-3" onsubmit={rename}>
      <label class="grid gap-1 text-sm font-medium">대화 이름<Input bind:value={title} maxlength={100} required disabled={busy} /></label>
      {#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
      <div class="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onclick={() => editing = null}>취소</Button><Button type="submit" disabled={busy || !title.trim()}>{busy ? "저장 중…" : "이름 저장"}</Button></div>
    </form>
  </Dialog.Content>
</Dialog.Root>
<ConfirmDialog bind:this={confirmation} />
