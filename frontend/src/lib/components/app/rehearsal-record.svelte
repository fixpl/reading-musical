<script lang="ts">
  import { untrack } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import { apiRequest } from "$lib/api/client";
  import { Button } from "$lib/components/ui/button";
  import { formatTimelineTime } from "$lib/domain/performance-timeline";

  type RecordState = { source: string; positionMs: number; completedKeys: string[]; notes: Record<string, string>; revision: number };
  let { pid, source, positionMs, unitKey, unitTitle, onresume, ondirty = () => {} }: { pid: string; source: string; positionMs: number; unitKey: string; unitTitle: string; onresume: (timeMs: number) => void; ondirty?: (dirty: boolean) => void } = $props();
  let record = $state<RecordState | null>(null);
  let notes = $state<Record<string, string>>({});
  let completed = $state<string[]>([]);
  let loading = $state(true);
  let saving = $state(false);
  let error = $state("");
  let dirty = $state(false);
  let savedAt = $state("");
  const done = $derived(completed.includes(unitKey));
  $effect(() => { ondirty(dirty); });

  beforeNavigate((navigation) => {
    if (dirty && !window.confirm("개인 메모와 완료 표시가 아직 저장되지 않았습니다. 저장하지 않고 이동할까요?")) navigation.cancel();
  });

  $effect(() => {
    const productionId = pid, selectedSource = source;
    const controller = new AbortController();
    record = null; notes = {}; completed = []; error = ""; loading = true; dirty = false; savedAt = "";
    void reload(productionId, selectedSource, controller.signal);
    return () => controller.abort();
  });

  $effect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  });

  async function reload(productionId = pid, selectedSource = source, signal?: AbortSignal) {
    loading = true; error = "";
    try {
      const rows = await apiRequest<RecordState[]>(`/productions/${productionId}/rehearsal/me`, { signal });
      if (signal?.aborted || productionId !== pid || selectedSource !== source) return;
      record = rows.find((row) => row.source === selectedSource) ?? { source: selectedSource, positionMs: 0, completedKeys: [], notes: {}, revision: 0 };
      notes = { ...record.notes }; completed = [...record.completedKeys]; dirty = false;
    } catch (cause) { if (!signal?.aborted) error = cause instanceof Error ? cause.message : "연습 기록을 읽지 못했습니다."; }
    finally { if (!signal?.aborted && productionId === pid && selectedSource === source) loading = false; }
  }

  async function save() {
    if (!record || saving) return;
    const productionId = pid, selectedSource = source;
    const current = untrack(() => ({ source, positionMs: Math.round(positionMs), completedKeys: [...completed], notes: { ...notes }, expectedRevision: record!.revision }));
    saving = true; error = "";
    try {
      const result = await apiRequest<RecordState>(`/productions/${productionId}/rehearsal/me`, { method: "PUT", body: JSON.stringify(current) });
      if (productionId !== pid || selectedSource !== source) return;
      record = result; dirty = false; savedAt = "저장했습니다";
    } catch (cause) { if (productionId === pid && selectedSource === source) error = cause instanceof Error ? cause.message : "연습 기록을 저장하지 못했습니다."; }
    finally { saving = false; }
  }
</script>

<section class="bg-card space-y-3 rounded-2xl border p-4" aria-label="개인 연습 기록">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 class="text-sm font-bold">내 연습 기록 · {unitTitle}</h2>
    {#if record && record.positionMs > 0}<Button size="sm" variant="outline" onclick={() => onresume(record!.positionMs)}>저장한 {formatTimelineTime(record.positionMs)}부터 이어서</Button>{/if}
  </div>
  <p class="text-muted-foreground text-xs">본인 계정에만 메모·완료 표시·현재 재생 위치를 저장합니다. 다른 기기에서도 이어서 연습할 수 있습니다.</p>
  {#if loading}<p role="status" class="text-sm">연습 기록을 불러오는 중…</p>{/if}
  <label class="grid gap-1 text-sm">개인 연습 메모<textarea class="bg-background min-h-24 w-full rounded-lg border p-3" maxlength="5000" value={notes[unitKey] ?? ""} disabled={loading || saving || !record} oninput={(event) => { notes = { ...notes, [unitKey]: event.currentTarget.value }; dirty = true; savedAt = ""; }} placeholder="등장 타이밍, 발성, 장비 준비 등 다음 연습 때 기억할 내용을 적으세요."></textarea></label>
  <div class="flex flex-wrap items-center gap-3">
    <label class="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={done} disabled={loading || saving || !record} onchange={(event) => { completed = event.currentTarget.checked ? [...completed.filter((key) => key !== unitKey), unitKey] : completed.filter((key) => key !== unitKey); dirty = true; savedAt = ""; }} />이 구간 연습 완료</label>
    <Button class="ms-auto min-h-11" disabled={loading || saving || !record} onclick={save}>{saving ? "저장 중…" : "연습 기록 저장"}</Button>
  </div>
  {#if error}<div role="alert" class="text-destructive space-y-2 text-sm"><p>{error}</p><Button variant="outline" disabled={saving || loading} onclick={() => { if (!dirty || window.confirm("메모를 복사했거나 입력을 버려도 괜찮으면 최신 기록을 불러오세요.")) void reload(); }}>최신 기록 불러오기</Button></div>{/if}
  <p class="text-muted-foreground text-xs" role="status">{dirty ? "저장하지 않은 변경이 있습니다" : savedAt || `${completed.length}개 구간 연습 완료`}</p>
</section>
