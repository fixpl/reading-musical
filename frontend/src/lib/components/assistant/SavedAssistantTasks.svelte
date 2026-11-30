<script lang="ts">
  import { tick } from "svelte";
  import { apiRequest } from "$lib/api/client";
  import { ASSISTANT_PATH, type AssistantContext } from "$lib/api/assistant-work";
  import type { ClientSession } from "$lib/api/session";
  import { Button } from "$lib/components/ui/button";

  let { context, session }: { context: AssistantContext; session: ClientSession } = $props();
  type Task = { id: string; label: string; href: string };
  const endpoint = ASSISTANT_PATH + "/saved-tasks";
  let items = $state<Task[]>([]);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  let notice = $state("");
  let label = $state("");
  let editor = $state<{ id: string; context: AssistantContext } | null>(null);
  let field = $state<HTMLInputElement>();
  let loadSequence = 0;
  const editingHere = $derived(editor && context.path === editor.context.path &&
    context.eventId === editor.context.eventId && context.productionId === editor.context.productionId);

  async function load() {
    const sequence = ++loadSequence;
    loading = true;
    error = "";
    try {
      const result = await apiRequest<{ items: Task[] }>(endpoint, { session });
      if (sequence === loadSequence) items = result.items;
    } catch (cause) {
      if (sequence === loadSequence) error = cause instanceof Error ? cause.message : "할 일을 불러오지 못했어요.";
    } finally {
      if (sequence === loadSequence) loading = false;
    }
  }

  async function start() {
    editor = { id: crypto.randomUUID(), context: { ...context } };
    label = ""; notice = ""; error = "";
    await tick();
    field?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!editor || !editingHere || busy || !label.trim()) return;
    busy = true; error = ""; notice = "";
    try {
      await apiRequest<Task>(endpoint + "/" + editor.id, {
        method: "PUT", session, body: JSON.stringify({ ...editor.context, label: label.trim() })
      });
      editor = null;
      notice = "할 일을 저장했어요.";
      await load();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "할 일을 저장하지 못했어요.";
    } finally { busy = false; }
  }

  async function complete(task: Task) {
    if (busy) return;
    busy = true; error = ""; notice = "";
    try {
      await apiRequest(endpoint + "/" + task.id, { method: "DELETE", session });
      notice = "할 일을 완료했어요.";
      await load();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "완료 상태를 저장하지 못했어요.";
    } finally { busy = false; }
  }
</script>

<details class="rounded-lg border bg-card px-3 text-sm" ontoggle={(event) => { if (event.currentTarget.open) void load(); }}>
  <summary class="cursor-pointer py-3 font-medium">내가 남긴 일</summary>
  {#if loading}
    <p class="pb-2 text-muted-foreground" role="status">할 일을 불러오고 있어요.</p>
  {:else if items.length}
    <ul class="divide-y">
      {#each items as task (task.id)}
        <li class="flex items-center justify-between gap-2 py-1">
          <a class="min-w-0 break-words py-2 underline underline-offset-4" href={task.href}>{task.label}</a>
          <Button variant="ghost" size="touch" disabled={busy} aria-label={task.label + " 완료"} onclick={() => complete(task)}>완료</Button>
        </li>
      {/each}
    </ul>
  {:else if !error}
    <p class="pb-2 text-muted-foreground">다음에 이어서 할 일을 이 화면과 함께 저장해 둘 수 있어요.</p>
  {/if}
  {#if error}<p role="alert" class="text-destructive">{error} <button class="min-h-11 underline" onclick={load}>다시 불러오기</button></p>{/if}
  {#if notice}<p role="status" class="text-muted-foreground">{notice}</p>{/if}
  {#if editingHere}
    <form onsubmit={save} class="grid gap-2 py-2">
      <label class="grid gap-1">할 일 이름
        <input class="min-w-0 rounded-md border bg-background px-3 py-2" bind:this={field} bind:value={label} maxlength="120" required />
      </label>
      <div class="flex gap-1">
        <Button type="submit" size="touch" disabled={busy || !label.trim()}>할 일 저장</Button>
        <Button type="button" variant="ghost" size="touch" disabled={busy} onclick={() => { editor = null; }}>취소</Button>
      </div>
    </form>
  {:else}
    <Button variant="outline" size="touch" class="mb-2" disabled={busy} onclick={start}>할 일 남기기</Button>
  {/if}
</details>
