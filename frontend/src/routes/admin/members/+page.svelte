<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { adminListSearch } from "$lib/domain/admin-list-search";
  import { onMount } from "svelte";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import * as Select from "$lib/components/ui/select";
  import * as Tabs from "$lib/components/ui/tabs";
  import * as Table from "$lib/components/ui/table";
  import { Pagination } from "$lib/components/ui/pagination";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import MemberStatusDialog from "$lib/components/app/member-status-dialog.svelte";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { EmptyState } from "$lib/components/ui/empty-state";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { apiRequest } from "$lib/api/client";
  import { peek, remember } from "$lib/api/swr";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import { PLATFORM_ROLE_LABELS, PROFILE_TYPE_LABELS, USER_STATUS_LABELS, formatDate } from "$lib/domain/labels";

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

  const listSearch = $derived(adminListSearch("members", $page.url.searchParams));
  let result = $state<Result | null>(peek<Result>("admin:members") ?? null);
  let loading = $state(true);
  let error = $state("");
  let queryInput = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let typing = false; // 디바운스 대기 중에는 주소의 q로 입력창을 덮어쓰지 않는다
  let seq = 0;

  let statusTarget = $state<Member | null>(null);

  const key = $derived(JSON.stringify([q, type, view, size, current]));
  $effect(() => { void key; void load(); });
  $effect(() => { const next = q; if (!typing) queryInput = next; });
  onMount(() => () => clearTimeout(timer));

  async function load() {
    const mine = ++seq;
    const session = captureSession();
    const active = () => mine === seq && isCurrentSession(session);
    loading = true; error = "";
    try {
      const query = new URLSearchParams({ take: String(size), skip: String((current - 1) * size) });
      if (q) query.set("q", q);
      if (type) query.set("profileType", type);
      if (view === "unassigned") { query.set("assigned", "no"); query.set("status", "ACTIVE"); }
      if (view === "incomplete") query.set("profileComplete", "false");
      if (view === "blocked") query.set("status", "BLOCKED");
      const next = await apiRequest<Result>(`/admin/members/search?${query}`);
      if (!active()) return;
      result = next;
      if (key === JSON.stringify(["", "", "all", 30, 1])) remember("admin:members", next, session);
    } catch (cause) { if (active()) error = cause instanceof Error ? cause.message : "회원 목록을 불러오지 못했어요."; }
    finally { if (active()) loading = false; }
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
    typing = true;
    clearTimeout(timer);
    timer = setTimeout(() => { typing = false; setParams({ q: value.trim() }); }, 350);
  }

  const total = $derived(result?.total ?? 0);
  const pages = $derived(Math.max(1, Math.ceil(total / size)));
  const firstShown = $derived(total ? (current - 1) * size + 1 : 0);
  const lastShown = $derived(Math.min(total, current * size));
  const tabs = $derived([
    { id: "all", label: "전체", count: result?.counts.all },
    { id: "unassigned", label: "배정 대기", count: result?.counts.unassigned, hint: "아직 어느 공연에도 배정되지 않은 회원" },
    { id: "incomplete", label: "프로필 미완성", count: result?.counts.incomplete },
    { id: "blocked", label: "차단", count: result?.counts.blocked }
  ]);
</script>

<AdminPage>
  <PageHeader title="회원" description="회원의 프로필과 일정을 확인해요. 배정은 공연의 ‘멤버·역할 관리’에서 해요.">
    {#snippet actions()}<Button href="/admin/productions" variant="outline" size="touch">공연에서 배정하기</Button>{/snippet}
  </PageHeader>

  <Tabs.Root value={view} onValueChange={(value) => setParams({ view: value })}>
    <Tabs.List aria-label="회원 보기" class="h-auto flex-wrap">
      {#each tabs as tab (tab.id)}
        <Tabs.Trigger value={tab.id} title={tab.hint} class="min-h-11">
          {tab.label}{#if tab.count !== undefined}<span class="text-muted-foreground tabular-nums">{tab.count.toLocaleString()}</span>{/if}
        </Tabs.Trigger>
      {/each}
    </Tabs.List>
  </Tabs.Root>

  <form class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto]" role="search" onsubmit={(event) => { event.preventDefault(); clearTimeout(timer); typing = false; setParams({ q: queryInput.trim() }); }}>
    <Input value={queryInput} oninput={(event) => onQuery(event.currentTarget.value)} placeholder="이름·이메일·연락처로 찾기" aria-label="회원 검색" class="min-h-11" />
    <Select.Root type="single" value={type || "all"} onValueChange={(value) => setParams({ type: value === "all" ? "" : value })}>
      <Select.Trigger class="min-h-11 w-full" aria-label="직군">{type ? PROFILE_TYPE_LABELS[type] ?? type : "모든 직군"}</Select.Trigger>
      <Select.Content><Select.Item value="all" label="모든 직군" />{#each Object.entries(PROFILE_TYPE_LABELS) as [value, label] (value)}<Select.Item {value} {label} />{/each}</Select.Content>
    </Select.Root>
    <Button type="submit" class="min-h-11">검색</Button>
  </form>

  <div class="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
    <p class="text-muted-foreground">{#if result}{total ? `총 ${total.toLocaleString()}명 중 ${firstShown.toLocaleString()}–${lastShown.toLocaleString()}번째` : "조건에 맞는 회원이 없어요"}{#if loading} · 불러오는 중…{/if}{:else}불러오는 중…{/if}</p>
    <div class="text-muted-foreground flex items-center gap-2 text-xs"><span id="members-size-label">한 번에</span>
      <Select.Root type="single" value={String(size)} onValueChange={(value) => setParams({ size: value })}>
        <Select.Trigger class="min-h-11 w-28" aria-labelledby="members-size-label">{size}명</Select.Trigger>
        <Select.Content>{#each [20, 30, 50, 100] as n (n)}<Select.Item value={String(n)} label={`${n}명`} />{/each}</Select.Content>
      </Select.Root>
    </div>
  </div>
  {#if error}<ErrorPanel title="회원 목록을 불러오지 못했어요" message={error} onRetry={load} />{/if}

  {#if result?.items.length}
    <div class={["@container bg-card overflow-hidden rounded-xl border transition-opacity", loading && "opacity-60"]}>
      <Table.Root class="table-fixed">
        <Table.Header>
          <Table.Row class="bg-muted/50 text-muted-foreground text-xs"><Table.Head class="px-4">이름</Table.Head><Table.Head class="hidden w-28 px-4 @2xl:table-cell">직군</Table.Head><Table.Head class="hidden w-56 px-4 @4xl:table-cell">참여 공연</Table.Head><Table.Head class="hidden w-24 px-4 @lg:table-cell">프로필</Table.Head><Table.Head class="hidden w-24 px-4 @lg:table-cell">상태</Table.Head><Table.Head class="hidden w-28 px-4 @lg:table-cell">가입일</Table.Head><Table.Head class="w-24 px-4"><span class="sr-only">계정 관리</span></Table.Head></Table.Row>
        </Table.Header>
        <Table.Body>
          {#each result.items as member (member.id)}
            <Table.Row>
              <Table.Cell class="min-w-0 px-4 py-3 whitespace-normal">
                <div class="flex flex-wrap items-center gap-x-1.5"><a href={`/admin/members/${member.id}${listSearch}`} class="inline-flex min-h-11 items-center font-medium break-words hover:underline">{member.name}</a>{#if member.platformRole !== "MEMBER"}<Badge variant="outline">{PLATFORM_ROLE_LABELS[member.platformRole] ?? "운영자"}</Badge>{/if}</div>
                <p class="text-muted-foreground truncate text-xs" title={member.email}>{member.email}</p>
                <p class="text-muted-foreground mt-1 text-xs @2xl:hidden">{PROFILE_TYPE_LABELS[member.profileType] ?? member.profileType}</p>
                <p class="text-muted-foreground mt-1 text-xs @4xl:hidden">{member.memberships.length ? `참여 공연 · ${member.memberships[0].production.title}${member.memberships.length > 1 ? ` 외 ${member.memberships.length - 1}개` : ""}` : "배정 대기"}</p>
                <div class="mt-1 flex flex-wrap gap-1 @lg:hidden"><Badge variant="outline">프로필 {member.profileComplete ? "완성" : "미완성"}</Badge><Badge variant={member.status === "BLOCKED" ? "destructive" : "secondary"}>{USER_STATUS_LABELS[member.status] ?? member.status}</Badge></div>
              </Table.Cell>
              <Table.Cell class="hidden px-4 py-3 @2xl:table-cell">{PROFILE_TYPE_LABELS[member.profileType] ?? member.profileType}</Table.Cell>
              <Table.Cell class="text-muted-foreground hidden px-4 py-3 text-xs @4xl:table-cell">
                {#if member.memberships.length === 0}<span class="rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300">배정 대기</span>
                {:else}<span class="block truncate">{member.memberships.map((m) => m.production.title).join(", ")}</span><span class="text-xs">{member.memberships.length}개 공연</span>{/if}
              </Table.Cell>
              <Table.Cell class="hidden px-4 py-3 @lg:table-cell"><Badge variant={member.profileComplete ? "secondary" : "outline"}>{member.profileComplete ? "완성" : "미완성"}</Badge></Table.Cell>
              <Table.Cell class="hidden px-4 py-3 @lg:table-cell"><Badge variant={member.status === "BLOCKED" ? "destructive" : "secondary"}>{USER_STATUS_LABELS[member.status] ?? member.status}</Badge></Table.Cell>
              <Table.Cell class="text-muted-foreground hidden px-4 py-3 text-xs @lg:table-cell">{formatDate(member.createdAt)}</Table.Cell>
              <Table.Cell class="px-2 py-3 text-right sm:px-4">
                {#if member.platformRole === "MEMBER"}
                  <Button variant="ghost" size="touch" aria-label={`${member.name} ${member.status === "BLOCKED" ? "복구" : "차단"}`} onclick={(event) => { event.stopPropagation(); statusTarget = member; }}>{member.status === "BLOCKED" ? "복구" : "차단"}</Button>
                {/if}
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
    <Pagination {current} {pages} onchange={(next) => setParams({ page: next }, false)} />
  {:else if result && !loading && !error}
    <EmptyState title="조건에 맞는 회원이 없어요" description="검색어나 직군을 바꿔 다시 찾아 주세요.">
      {#snippet action()}{#if q || type || view !== "all"}<Button variant="outline" size="touch" onclick={() => goto("?", { replaceState: true, noScroll: true })}>조건 지우기</Button>{/if}{/snippet}
    </EmptyState>
  {:else if !result && !error}
    <div class="bg-card space-y-px overflow-hidden rounded-xl border" aria-hidden="true">{#each Array(6) as _, index (index)}<div class="bg-muted/30 h-14 animate-pulse"></div>{/each}</div>
  {/if}
</AdminPage>

<MemberStatusDialog member={statusTarget} onclose={() => (statusTarget = null)} onchanged={load} />
