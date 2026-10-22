<script lang="ts">
  import { onMount } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import { Badge } from "$lib/components/ui/badge";
  import { apiRequest } from "$lib/api/client";
  import { peek, remember } from "$lib/api/swr";
  import { INQUIRY_STATUS_LABELS, PHASE_LABELS, formatRelative } from "$lib/domain/labels";

  type Stats = { users: number; blockedUsers: number; profileIncompleteUsers: number; productions: number; publishedProductions: number; thisMonthEvents: number };
  type Inquiry = { id: string; orgName: string; contactName: string; status: string; message: string; createdAt: string };
  type Step = { key: string; label: string; done: boolean; detail: string };
  type Readiness = { id: string; title: string; currentPhase: string; venue: string | null; steps: Step[]; progress: number; attention: string[]; nextEventAt: string | null; lastActivityAt: string | null };
  type Dashboard = { stats: Stats; inquiries: Inquiry[]; newCount: number; readiness: Readiness[]; waiting: number };

  // 메뉴를 오가도 빈 화면이 번쩍이지 않게, 받아 둔 값을 먼저 보여 주고 뒤에서 새로 받는다.
  let data = $state<Dashboard | null>(peek<Dashboard>("admin:dashboard") ?? null);
  let error = $state("");
  let refreshing = $state(false);
  onMount(() => void load());

  async function load() {
    refreshing = true; error = "";
    try {
      const [stats, inbox, ready, members] = await Promise.all([
        apiRequest<Stats>("/admin/stats"),
        apiRequest<{ items: Inquiry[]; counts: Partial<Record<string, number>> }>("/admin/inquiries?take=5"),
        apiRequest<{ items: Readiness[] }>("/admin/overview"),
        apiRequest<{ counts: { unassigned: number } }>("/admin/members/search?take=1&assigned=no&status=ACTIVE")
      ]);
      data = remember("admin:dashboard", { stats, inquiries: inbox.items, newCount: inbox.counts.NEW ?? 0, readiness: ready.items, waiting: members.counts.unassigned });
    } catch (cause) { error = cause instanceof Error ? cause.message : "운영 정보를 불러오지 못했습니다"; }
    finally { refreshing = false; }
  }

  const today = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long" }).format(new Date());
  const attention = $derived(data?.readiness.filter((item) => item.attention.length) ?? []);
  const stepLink = (id: string, key: string) => ({ members: `/app/p/${id}/manage/members`, script: `/app/p/${id}/composition`, video: `/app/p/${id}/composition?tab=videos`, cues: `/app/p/${id}/cuesheet`, schedule: `/app/p/${id}/schedule` } as Record<string, string>)[key];
</script>

<svelte:head><title>운영 현황 — 운영 콘솔</title></svelte:head>
<div class="mx-auto w-full min-w-0 max-w-6xl space-y-8">
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <p class="text-muted-foreground text-xs">{today}</p>
      <h1 class="mt-1 text-2xl font-bold tracking-tight">운영 현황</h1>
    </div>
    <div class="flex items-center gap-2">
      {#if refreshing && data}<span class="text-muted-foreground text-xs" role="status">갱신 중…</span>{/if}
      <Button href="/admin/productions" class="min-h-10">공연 만들기</Button>
    </div>
  </header>

  {#if error}
    <section role="alert" class="bg-card rounded-xl border p-5"><p class="text-sm">{error} {data ? "아래 내용은 이전 조회 결과입니다." : ""}</p><Button variant="outline" class="mt-3" onclick={load}>다시 불러오기</Button></section>
  {/if}
  {#if !data && !error}
    <div class="space-y-4" aria-hidden="true"><div class="grid grid-cols-2 gap-3 lg:grid-cols-4">{#each Array(4) as _, index (index)}<div class="bg-muted/40 h-24 animate-pulse rounded-xl"></div>{/each}</div><div class="bg-muted/40 h-64 animate-pulse rounded-xl"></div></div>
  {:else if data}
    <!-- 숫자 네 개: 지금 손이 가야 하는 순서 -->
    <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
      {#each [
        { label: "배정 대기 회원", value: data.waiting, note: "어느 공연에도 아직 없음", href: "/admin/members?view=unassigned", hot: data.waiting > 0 },
        { label: "새 공연 문의", value: data.newCount, note: "답을 기다리는 문의", href: "/admin/inquiries", hot: data.newCount > 0 },
        { label: "진행 중인 공연", value: data.stats.productions, note: `공개 ${data.stats.publishedProductions}편`, href: "/admin/productions", hot: false },
        { label: "이번 달 일정", value: data.stats.thisMonthEvents, note: `전체 회원 ${data.stats.users}명`, href: "/admin/members", hot: false }
      ] as item (item.label)}
        <a href={item.href} class="bg-card hover:bg-muted/40 group block p-4 transition-colors sm:p-5">
          <dt class="text-muted-foreground text-xs">{item.label}</dt>
          <dd class={["mt-2 text-3xl font-bold tabular-nums tracking-tight", item.hot && "text-primary"]}>{item.value.toLocaleString()}</dd>
          <p class="text-muted-foreground mt-1 text-xs">{item.note}</p>
        </a>
      {/each}
    </dl>

    {#if attention.length}
      <section aria-labelledby="attention-title">
        <h2 id="attention-title" class="text-sm font-semibold">먼저 살펴볼 곳 <span class="text-muted-foreground font-normal">{attention.length}개 공연</span></h2>
        <ul class="mt-3 divide-y rounded-xl border bg-card">
          {#each attention.slice(0, 5) as item (item.id)}
            <li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-3 text-sm">
              <a href={`/app/p/${item.id}`} class="font-semibold hover:underline">{item.title}</a>
              <span class="text-muted-foreground min-w-0 flex-1 break-words">{item.attention[0]}{item.attention.length > 1 ? ` (외 ${item.attention.length - 1}건)` : ""}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section aria-labelledby="prod-title">
      <div class="flex items-baseline justify-between gap-2"><h2 id="prod-title" class="text-sm font-semibold">공연 준비 현황</h2><a href="/admin/productions" class="text-muted-foreground hover:text-foreground text-xs">전체 공연 →</a></div>
      {#if data.readiness.length === 0}
        <p class="text-muted-foreground mt-3 rounded-xl border border-dashed p-8 text-center text-sm">아직 공연이 없습니다. ‘공연 만들기’로 첫 공연을 등록하세요.</p>
      {:else}
        <ul class="mt-3 grid gap-3 md:grid-cols-2">
          {#each data.readiness.slice(0, 8) as show (show.id)}
            <li class="bg-card min-w-0 rounded-xl border p-4">
              <div class="flex flex-wrap items-center gap-2"><a href={`/app/p/${show.id}`} class="min-w-0 break-words font-semibold hover:underline">{show.title}</a><Badge variant="secondary">{PHASE_LABELS[show.currentPhase] ?? show.currentPhase}</Badge></div>
              {#if show.venue}<p class="text-muted-foreground mt-0.5 text-xs">{show.venue}</p>{/if}
              <div class="mt-3 flex items-center gap-2" role="img" aria-label={`준비도 ${show.progress}%`}><div class="bg-muted h-1.5 flex-1 overflow-hidden rounded-full"><div class="bg-primary h-full rounded-full" style={`width:${show.progress}%`}></div></div><span class="text-xs font-semibold tabular-nums">{show.progress}%</span></div>
              <div class="mt-3 flex flex-wrap gap-1.5">
                {#each show.steps as step (step.key)}
                  <a href={stepLink(show.id, step.key)} title={step.detail} class={["rounded-md border px-2 py-1 text-xs transition-colors hover:bg-muted", step.done ? "text-muted-foreground" : "border-amber-500/50 bg-amber-500/10 font-medium"]}>{step.done ? "✓" : "·"} {step.label}{step.key === "schedule" ? "" : ` ${step.detail}`}</a>
                {/each}
              </div>
              {#if show.attention.length}<p class="text-muted-foreground mt-2.5 text-xs leading-5">{show.attention[0]}</p>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section aria-labelledby="inq-title">
      <div class="flex items-baseline justify-between gap-2"><h2 id="inq-title" class="text-sm font-semibold">최근 공연 문의</h2><a href="/admin/inquiries" class="text-muted-foreground hover:text-foreground text-xs">문의 전체 →</a></div>
      <ul class="mt-3 divide-y rounded-xl border bg-card">
        {#each data.inquiries as inquiry (inquiry.id)}
          <li><a href="/admin/inquiries" class="hover:bg-muted/40 flex min-w-0 flex-wrap items-center gap-3 px-4 py-3 transition-colors">
            <Badge variant={inquiry.status === "NEW" ? "default" : "secondary"}>{INQUIRY_STATUS_LABELS[inquiry.status] ?? inquiry.status}</Badge>
            <div class="min-w-0 flex-1"><p class="break-words text-sm font-medium">{inquiry.orgName} · {inquiry.contactName}</p><p class="text-muted-foreground line-clamp-1 break-words text-xs">{inquiry.message}</p></div>
            <span class="text-muted-foreground text-xs">{formatRelative(inquiry.createdAt)}</span>
          </a></li>
        {:else}<li class="text-muted-foreground px-4 py-8 text-center text-sm">접수된 문의가 없습니다.</li>{/each}
      </ul>
    </section>
  {/if}
</div>
