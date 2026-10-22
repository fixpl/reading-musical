<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { apiRequest } from "$lib/api/client";
  import { peek, remember } from "$lib/api/swr";
  import { actionLabel, ENTITY_LABELS } from "$lib/domain/activity";
  import { formatDateTime } from "$lib/domain/labels";

  type Log = {
    id: string; action: string; entity: string; entityId: string; reason: string | null; createdAt: string;
    actor: { id: string; name: string; email: string } | null; production: { id: string; title: string } | null;
    beforeJson: unknown; afterJson: unknown;
  };
  type Result = { total: number; skip: number; take: number; items: Log[]; actions: Array<{ action: string; count: number }>; productions: Array<{ id: string; title: string }> };

  // 검색 조건은 주소에 담아 둔다 — 새로고침·뒤로 가기·링크 공유에도 같은 목록이 나온다.
  const params = $derived($page.url.searchParams);
  const q = $derived(params.get("q") ?? "");
  const action = $derived(params.get("action") ?? "");
  const production = $derived(params.get("production") ?? "");
  const from = $derived(params.get("from") ?? "");
  const to = $derived(params.get("to") ?? "");
  const size = $derived([20, 50, 100].includes(Number(params.get("size"))) ? Number(params.get("size")) : 30);
  const current = $derived(Math.max(1, Number(params.get("page")) || 1));

  let result = $state<Result | null>(peek<Result>("admin:activity:facets") ?? null);
  let loading = $state(true);
  let error = $state("");
  let openId = $state<string | null>(null);
  let queryInput = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const key = $derived(JSON.stringify([q, action, production, from, to, size, current]));
  $effect(() => { void key; void load(); });
  $effect(() => { queryInput = q; });

  async function load() {
    const mine = ++seq;
    loading = true; error = "";
    try {
      const query = new URLSearchParams({ take: String(size), skip: String((current - 1) * size) });
      if (q) query.set("q", q);
      if (action) query.set("action", action);
      if (production) query.set("productionId", production);
      if (from) query.set("from", from);
      if (to) query.set("to", to);
      const next = await apiRequest<Result>(`/admin/activity-logs/search?${query}`);
      if (mine !== seq) return;
      result = next;
      remember("admin:activity:facets", { ...next, items: [] });
    } catch (cause) { if (mine === seq) error = cause instanceof Error ? cause.message : "활동 기록을 불러오지 못했습니다."; }
    finally { if (mine === seq) loading = false; }
  }

  function setParams(changes: Record<string, string | number | null>, resetPage = true) {
    const next = new URLSearchParams($page.url.searchParams);
    for (const [name, value] of Object.entries(changes)) {
      if (value === null || value === "" || (name === "page" && value === 1)) next.delete(name); else next.set(name, String(value));
    }
    if (resetPage && !("page" in changes)) next.delete("page");
    void goto(`?${next}`, { replaceState: true, keepFocus: true, noScroll: true });
  }
  function onQuery(value: string) {
    queryInput = value;
    clearTimeout(timer);
    timer = setTimeout(() => setParams({ q: value.trim() }), 350);
  }
  onMount(() => () => clearTimeout(timer));

  const total = $derived(result?.total ?? 0);
  const pages = $derived(Math.max(1, Math.ceil(total / size)));
  const firstShown = $derived(total ? (current - 1) * size + 1 : 0);
  const lastShown = $derived(Math.min(total, current * size));
  const pageButtons = $derived.by(() => {
    const set = new Set([1, pages, current, current - 1, current + 1, current - 2, current + 2].filter((n) => n >= 1 && n <= pages));
    const sorted = [...set].sort((a, b) => a - b);
    const out: Array<number | "…"> = [];
    for (const n of sorted) { if (out.length && typeof out.at(-1) === "number" && n - (out.at(-1) as number) > 1) out.push("…"); out.push(n); }
    return out;
  });
  const hasFilter = $derived(Boolean(q || action || production || from || to));
  const reset = () => { clearTimeout(timer); void goto("?", { replaceState: true, keepFocus: true, noScroll: true }); };
  const selectClass = "bg-background h-10 min-w-0 rounded-md border px-2.5 text-sm";
</script>

<svelte:head><title>활동 기록 — 운영 콘솔</title></svelte:head>
<div class="mx-auto w-full max-w-6xl space-y-5">
  <header>
    <h1 class="text-2xl font-bold tracking-tight">활동 기록</h1>
    <p class="text-muted-foreground mt-1 text-sm leading-6">누가 언제 무엇을 바꿨는지 최근 순으로 남습니다. 회원 정보 수정, 공연 삭제, 초대처럼 되돌리기 어려운 일을 확인할 때 쓰세요.</p>
  </header>

  <form class="bg-card grid gap-3 rounded-xl border p-3 sm:p-4 md:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,1fr))]" role="search" aria-label="활동 기록 검색" onsubmit={(event) => { event.preventDefault(); clearTimeout(timer); setParams({ q: queryInput.trim() }); }}>
    <label class="grid gap-1 text-xs font-medium md:col-span-1">검색어
      <Input value={queryInput} oninput={(event) => onQuery(event.currentTarget.value)} placeholder="이름·이메일·이유·대상 번호" aria-label="검색어" />
    </label>
    <label class="grid gap-1 text-xs font-medium">동작
      <select class={selectClass} value={action} onchange={(event) => setParams({ action: event.currentTarget.value })}>
        <option value="">전체 동작</option>
        {#each result?.actions ?? [] as item (item.action)}<option value={item.action}>{actionLabel(item.action)} · {item.count}</option>{/each}
      </select>
    </label>
    <label class="grid gap-1 text-xs font-medium">공연
      <select class={selectClass} value={production} onchange={(event) => setParams({ production: event.currentTarget.value })}>
        <option value="">전체 공연</option>
        {#each result?.productions ?? [] as item (item.id)}<option value={item.id}>{item.title}</option>{/each}
      </select>
    </label>
    <div class="grid grid-cols-2 gap-3 md:col-span-2">
      <label class="grid gap-1 text-xs font-medium">시작일<input type="date" class={selectClass} value={from} max={to || undefined} onchange={(event) => setParams({ from: event.currentTarget.value })} /></label>
      <label class="grid gap-1 text-xs font-medium">끝나는 날<input type="date" class={selectClass} value={to} min={from || undefined} onchange={(event) => setParams({ to: event.currentTarget.value })} /></label>
    </div>
    <div class="flex items-end gap-2">
      <Button type="submit" class="min-h-10 flex-1">검색</Button>
      <Button type="button" variant="ghost" class="min-h-10" disabled={!hasFilter} onclick={reset}>조건 지우기</Button>
    </div>
  </form>

  <div class="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
    <p class="text-muted-foreground">{#if error}{:else if result}{total ? `총 ${total.toLocaleString()}건 중 ${firstShown.toLocaleString()}–${lastShown.toLocaleString()}번째` : "조건에 맞는 기록이 없습니다"}{#if loading} · 불러오는 중…{/if}{:else}불러오는 중…{/if}</p>
    <label class="text-muted-foreground flex items-center gap-2 text-xs">한 번에
      <select class={selectClass + " h-9"} value={size} onchange={(event) => setParams({ size: event.currentTarget.value })}>{#each [20, 30, 50, 100] as n (n)}<option value={n}>{n}개</option>{/each}</select>
    </label>
  </div>

  {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}

  {#if result?.items.length}
    <div class={["bg-card overflow-hidden rounded-xl border transition-opacity", loading && "opacity-60"]}>
      <table class="hidden w-full text-sm md:table">
        <thead class="bg-muted/50 text-muted-foreground text-left text-xs"><tr><th class="w-44 px-4 py-2.5 font-medium">시각</th><th class="w-44 px-4 py-2.5 font-medium">누가</th><th class="px-4 py-2.5 font-medium">무엇을</th><th class="w-52 px-4 py-2.5 font-medium">공연</th></tr></thead>
        <tbody class="divide-y">
          {#each result.items as log (log.id)}
            <tr class="hover:bg-muted/30 cursor-pointer align-top" onclick={() => (openId = openId === log.id ? null : log.id)}>
              <td class="text-muted-foreground px-4 py-3 text-xs tabular-nums">{formatDateTime(log.createdAt)}</td>
              <td class="px-4 py-3"><span class="font-medium">{log.actor?.name ?? "알 수 없음"}</span></td>
              <td class="px-4 py-3"><button type="button" class="text-start hover:underline" aria-expanded={openId === log.id} onclick={(event) => { event.stopPropagation(); openId = openId === log.id ? null : log.id; }}><span class="text-muted-foreground text-xs">{ENTITY_LABELS[log.entity] ?? log.entity} · </span>{actionLabel(log.action)}</button>{#if log.reason}<span class="text-muted-foreground block text-xs">{log.reason}</span>{/if}
                {#if openId === log.id}{@render detail(log)}{/if}</td>
              <td class="text-muted-foreground px-4 py-3 text-xs">{log.production?.title ?? "—"}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <ul class="divide-y md:hidden">
        {#each result.items as log (log.id)}
          <li class="p-3.5">
            <button type="button" class="w-full text-start" aria-expanded={openId === log.id} onclick={() => (openId = openId === log.id ? null : log.id)}>
              <p class="text-muted-foreground flex justify-between gap-2 text-xs"><span class="tabular-nums">{formatDateTime(log.createdAt)}</span><span class="truncate">{log.production?.title ?? ""}</span></p>
              <p class="mt-1 text-sm"><strong>{log.actor?.name ?? "알 수 없음"}</strong> · {ENTITY_LABELS[log.entity] ?? log.entity} — {actionLabel(log.action)}</p>
            </button>
            {#if openId === log.id}{@render detail(log)}{/if}
          </li>
        {/each}
      </ul>
    </div>

    {#if pages > 1}
      <nav class="flex flex-wrap items-center justify-center gap-1.5" aria-label="페이지 이동">
        <Button variant="outline" size="sm" class="min-h-10" disabled={current <= 1} onclick={() => setParams({ page: current - 1 }, false)}>이전</Button>
        {#each pageButtons as item, index (index)}
          {#if item === "…"}<span class="text-muted-foreground px-1">…</span>
          {:else}<Button variant={item === current ? "default" : "ghost"} size="sm" class="min-h-10 min-w-10 tabular-nums" aria-current={item === current ? "page" : undefined} onclick={() => setParams({ page: item }, false)}>{item}</Button>{/if}
        {/each}
        <Button variant="outline" size="sm" class="min-h-10" disabled={current >= pages} onclick={() => setParams({ page: current + 1 }, false)}>다음</Button>
      </nav>
    {/if}
  {:else if result && !loading}
    <div class="bg-card rounded-xl border p-10 text-center"><p class="text-sm font-medium">조건에 맞는 기록이 없습니다.</p>{#if hasFilter}<p class="text-muted-foreground mt-1 text-xs">검색어나 기간을 넓혀 보세요.</p><Button variant="outline" class="mt-4" onclick={reset}>조건 지우기</Button>{/if}</div>
  {:else if !result}
    <div class="bg-card space-y-px overflow-hidden rounded-xl border" aria-hidden="true">{#each Array(6) as _, index (index)}<div class="bg-muted/30 h-12 animate-pulse"></div>{/each}</div>
  {/if}
</div>

{#snippet detail(log: Log)}
  <div class="bg-muted/40 mt-2 space-y-1.5 rounded-lg p-3 text-xs" onclick={(event) => event.stopPropagation()} role="presentation">
    <p class="text-muted-foreground break-all">동작 <code>{log.action}</code> · 대상 {ENTITY_LABELS[log.entity] ?? log.entity} <code>{log.entityId}</code>{log.actor ? ` · ${log.actor.email}` : ""}</p>
    {#if log.beforeJson}<pre class="overflow-x-auto whitespace-pre-wrap break-words"><strong>이전</strong> {JSON.stringify(log.beforeJson, null, 1)}</pre>{/if}
    {#if log.afterJson}<pre class="overflow-x-auto whitespace-pre-wrap break-words"><strong>이후</strong> {JSON.stringify(log.afterJson, null, 1)}</pre>{/if}
  </div>
{/snippet}
