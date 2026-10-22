<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { toast } from "svelte-sonner";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { Textarea } from "$lib/components/ui/textarea";
  import { apiRequest } from "$lib/api/client";
  import { peek, remember } from "$lib/api/swr";
  import { PROFILE_TYPE_LABELS, USER_STATUS_LABELS, formatDate } from "$lib/domain/labels";

  type Member = {
    id: string;
    email: string;
    name: string;
    phone: string | null;
    profileType: string;
    profileComplete: boolean;
    status: string;
    platformRole: string;
    createdAt: string;
    memberships: Array<{
      id: string;
      primaryRole: string;
      production: { id: string; title: string };
    }>;
  };

  type Result = { total: number; skip: number; take: number; items: Member[]; counts: { all: number; unassigned: number; incomplete: number; blocked: number } };

  // 검색·필터·페이지는 주소에 담는다 — 새로고침이나 뒤로 가기, 링크 공유에도 같은 목록이 나온다.
  const params = $derived($page.url.searchParams);
  const q = $derived(params.get("q") ?? "");
  const type = $derived(params.get("type") ?? "");
  const view = $derived(params.get("view") ?? "all"); // all | unassigned | incomplete | blocked
  const size = $derived([20, 50, 100].includes(Number(params.get("size"))) ? Number(params.get("size")) : 30);
  const current = $derived(Math.max(1, Number(params.get("page")) || 1));

  let result = $state<Result | null>(peek<Result>("admin:members") ?? null);
  let loading = $state(true);
  let error = $state("");
  let queryInput = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  let statusTarget = $state<Member | null>(null);
  let statusReason = $state("");
  let statusSaving = $state(false);

  const key = $derived(JSON.stringify([q, type, view, size, current]));
  $effect(() => { void key; void load(); });
  $effect(() => { queryInput = q; });
  onMount(() => () => clearTimeout(timer));

  async function load() {
    const mine = ++seq;
    loading = true; error = "";
    try {
      const query = new URLSearchParams({ take: String(size), skip: String((current - 1) * size) });
      if (q) query.set("q", q);
      if (type) query.set("profileType", type);
      if (view === "unassigned") { query.set("assigned", "no"); query.set("status", "ACTIVE"); }
      if (view === "incomplete") query.set("profileComplete", "false");
      if (view === "blocked") query.set("status", "BLOCKED");
      const next = await apiRequest<Result>(`/admin/members/search?${query}`);
      if (mine !== seq) return;
      result = next;
      if (key === JSON.stringify(["", "", "all", 30, 1])) remember("admin:members", next);
    } catch (cause) { if (mine === seq) error = cause instanceof Error ? cause.message : "회원 목록을 불러오지 못했습니다."; }
    finally { if (mine === seq) loading = false; }
  }

  function setParams(changes: Record<string, string | number | null>, resetPage = true) {
    const next = new URLSearchParams($page.url.searchParams);
    for (const [name, value] of Object.entries(changes)) {
      if (value === null || value === "" || (name === "page" && value === 1) || (name === "view" && value === "all")) next.delete(name); else next.set(name, String(value));
    }
    if (resetPage && !("page" in changes)) next.delete("page");
    void goto(`?${next}`, { replaceState: true, keepFocus: true, noScroll: true });
  }
  function onQuery(value: string) {
    queryInput = value;
    clearTimeout(timer);
    timer = setTimeout(() => setParams({ q: value.trim() }), 350);
  }

  const total = $derived(result?.total ?? 0);
  const pages = $derived(Math.max(1, Math.ceil(total / size)));
  const firstShown = $derived(total ? (current - 1) * size + 1 : 0);
  const lastShown = $derived(Math.min(total, current * size));
  const pageButtons = $derived.by(() => {
    const set = new Set([1, pages, current, current - 1, current + 1, current - 2, current + 2].filter((n) => n >= 1 && n <= pages));
    const out: Array<number | "…"> = [];
    for (const n of [...set].sort((a, b) => a - b)) { if (out.length && typeof out.at(-1) === "number" && n - (out.at(-1) as number) > 1) out.push("…"); out.push(n); }
    return out;
  });
  const tabs = $derived([
    { id: "all", label: "전체", count: result?.counts.all },
    { id: "unassigned", label: "배정 대기", count: result?.counts.unassigned, hint: "아직 어느 공연에도 배정되지 않은 회원" },
    { id: "incomplete", label: "프로필 미완성", count: result?.counts.incomplete },
    { id: "blocked", label: "차단", count: result?.counts.blocked }
  ]);

  function nextStatus(member: Member) {
    return member.status === "BLOCKED" ? "ACTIVE" : "BLOCKED";
  }

  async function changeStatus() {
    if (!statusTarget) return;
    statusSaving = true;
    try {
      await apiRequest(`/admin/users/${statusTarget.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus(statusTarget), reason: statusReason.trim() })
      });
      toast.success(nextStatus(statusTarget) === "BLOCKED" ? "계정을 차단했습니다" : "계정을 복구했습니다");
      statusTarget = null;
      statusReason = "";
      await load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "상태를 변경하지 못했습니다");
    } finally {
      statusSaving = false;
    }
  }
  const selectClass = "bg-background h-10 min-w-0 rounded-md border px-2.5 text-sm";
</script>

<svelte:head><title>회원 · 매칭 — 운영 콘솔</title></svelte:head>
<div class="mx-auto w-full max-w-6xl space-y-5">
  <header>
    <h1 class="text-2xl font-bold tracking-tight">회원 · 매칭</h1>
    <p class="text-muted-foreground mt-1 max-w-2xl text-sm leading-6">가입한 배우·스태프·연출가를 찾아 프로필과 가능한 일정을 보고, 맞는 공연에 배정합니다. ‘배정 대기’는 아직 어느 공연에도 들어가지 않은 회원이에요.</p>
  </header>

  <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="회원 보기">
    {#each tabs as tab (tab.id)}
      <button type="button" role="tab" aria-selected={view === tab.id} title={tab.hint} class={["min-h-10 rounded-full border px-4 text-sm transition-colors", view === tab.id ? "bg-foreground text-background border-transparent font-semibold" : "hover:bg-muted"]} onclick={() => setParams({ view: tab.id })}>
        {tab.label}{#if tab.count !== undefined}<span class={["ms-1.5 tabular-nums", view === tab.id ? "opacity-80" : "text-muted-foreground"]}>{tab.count.toLocaleString()}</span>{/if}
      </button>
    {/each}
  </div>

  <form class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto]" role="search" onsubmit={(event) => { event.preventDefault(); clearTimeout(timer); setParams({ q: queryInput.trim() }); }}>
    <Input value={queryInput} oninput={(event) => onQuery(event.currentTarget.value)} placeholder="이름·이메일·연락처로 찾기" aria-label="회원 검색" />
    <select class={selectClass} value={type} aria-label="직군" onchange={(event) => setParams({ type: event.currentTarget.value })}>
      <option value="">모든 직군</option>
      {#each Object.entries(PROFILE_TYPE_LABELS) as [value, label] (value)}<option {value}>{label}</option>{/each}
    </select>
    <Button type="submit" class="min-h-10">검색</Button>
  </form>

  <div class="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
    <p class="text-muted-foreground">{#if result}{total ? `총 ${total.toLocaleString()}명 중 ${firstShown.toLocaleString()}–${lastShown.toLocaleString()}번째` : "조건에 맞는 회원이 없습니다"}{#if loading} · 불러오는 중…{/if}{:else}불러오는 중…{/if}</p>
    <label class="text-muted-foreground flex items-center gap-2 text-xs">한 번에
      <select class={selectClass + " h-9"} value={size} onchange={(event) => setParams({ size: event.currentTarget.value })}>{#each [20, 30, 50, 100] as n (n)}<option value={n}>{n}명</option>{/each}</select>
    </label>
  </div>
  {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}

  {#if result?.items.length}
    <div class={["bg-card overflow-hidden rounded-xl border transition-opacity", loading && "opacity-60"]}>
      <table class="w-full text-sm">
        <thead class="bg-muted/50 text-muted-foreground text-left text-xs">
          <tr><th class="px-4 py-2.5 font-medium">이름</th><th class="hidden px-4 py-2.5 font-medium md:table-cell">직군</th><th class="hidden px-4 py-2.5 font-medium lg:table-cell">참여 공연</th><th class="px-4 py-2.5 font-medium">프로필</th><th class="px-4 py-2.5 font-medium">상태</th><th class="hidden px-4 py-2.5 font-medium sm:table-cell">가입일</th><th class="px-4 py-2.5"></th></tr>
        </thead>
        <tbody class="divide-y">
          {#each result.items as member (member.id)}
            <tr class="hover:bg-muted/30 cursor-pointer" onclick={(event) => { if (!(event.target as Element).closest("a")) void goto(`/admin/members/${member.id}`); }}>
              <td class="px-4 py-3">
                <p class="font-medium"><a href={`/admin/members/${member.id}`} class="hover:underline">{member.name}</a>{#if member.platformRole !== "MEMBER"}<Badge variant="outline" class="ms-1.5">운영자</Badge>{/if}</p>
                <p class="text-muted-foreground text-xs">{member.email}</p>
              </td>
              <td class="hidden px-4 py-3 md:table-cell">{PROFILE_TYPE_LABELS[member.profileType] ?? member.profileType}</td>
              <td class="text-muted-foreground hidden px-4 py-3 text-xs lg:table-cell">
                {#if member.memberships.length === 0}<span class="rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300">배정 대기</span>
                {:else}<span class="block max-w-[320px] truncate">{member.memberships.map((m) => m.production.title).join(", ")}</span><span class="text-[11px]">{member.memberships.length}개 공연</span>{/if}
              </td>
              <td class="px-4 py-3"><Badge variant={member.profileComplete ? "secondary" : "outline"}>{member.profileComplete ? "완성" : "미완성"}</Badge></td>
              <td class="px-4 py-3"><Badge variant={member.status === "BLOCKED" ? "destructive" : "secondary"}>{USER_STATUS_LABELS[member.status] ?? member.status}</Badge></td>
              <td class="text-muted-foreground hidden px-4 py-3 text-xs sm:table-cell">{formatDate(member.createdAt)}</td>
              <td class="px-4 py-3 text-right">
                {#if member.platformRole === "MEMBER"}
                  <Button variant="ghost" size="sm" onclick={(event) => { event.stopPropagation(); statusTarget = member; statusReason = ""; }}>{member.status === "BLOCKED" ? "복구" : "차단"}</Button>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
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
    <div class="bg-card rounded-xl border p-10 text-center"><p class="text-sm font-medium">조건에 맞는 회원이 없습니다.</p>{#if q || type || view !== "all"}<Button variant="outline" class="mt-4" onclick={() => goto("?", { replaceState: true, noScroll: true })}>조건 지우기</Button>{/if}</div>
  {:else if !result}
    <div class="bg-card space-y-px overflow-hidden rounded-xl border" aria-hidden="true">{#each Array(6) as _, index (index)}<div class="bg-muted/30 h-14 animate-pulse"></div>{/each}</div>
  {/if}
</div>

<Dialog.Root open={statusTarget !== null} onOpenChange={(open) => !open && (statusTarget = null)}>
  <Dialog.Content class="sm:max-w-md">
    {#if statusTarget}
      <Dialog.Header>
        <Dialog.Title>
          {statusTarget.name} 계정 {nextStatus(statusTarget) === "BLOCKED" ? "차단" : "복구"}
        </Dialog.Title>
        <Dialog.Description>운영 기록에 남길 사유를 입력해 주세요.</Dialog.Description>
      </Dialog.Header>
      <div class="grid gap-2">
        <Label for="statusReason">사유</Label>
        <Textarea id="statusReason" bind:value={statusReason} rows={3} placeholder="예: 본인 요청으로 계정 정지" />
      </div>
      <Dialog.Footer>
        <Button variant="ghost" onclick={() => (statusTarget = null)}>취소</Button>
        <Button
          variant={nextStatus(statusTarget) === "BLOCKED" ? "destructive" : "default"}
          onclick={changeStatus}
          disabled={statusSaving || !statusReason.trim()}
        >
          {statusSaving ? "처리 중..." : nextStatus(statusTarget) === "BLOCKED" ? "차단" : "복구"}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
