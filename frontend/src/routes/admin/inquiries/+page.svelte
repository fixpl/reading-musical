<script lang="ts">
  import { onDestroy } from "svelte";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import MailReadiness from "$lib/components/admin/MailReadiness.svelte";
  import { page } from "$app/stores";
  import { adminListSearch } from "$lib/domain/admin-list-search";
  import { goto } from "$app/navigation";
  import * as Table from "$lib/components/ui/table";
  import * as Select from "$lib/components/ui/select";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { EmptyState } from "$lib/components/ui/empty-state";
  import { apiRequest } from "$lib/api/client";
  import { INQUIRY_LABELS, type ManagedInquiry } from "$lib/api/inquiries";
  import { displayPolicy, POLICY_LABELS } from "$lib/api/site";
  import { formatRelative } from "$lib/domain/labels";
  import { setNewInquiryCount } from "$lib/stores/admin-badges";
  const listSearch = $derived(adminListSearch("inquiries", $page.url.searchParams));
  let items = $state<ManagedInquiry[]>([]); let total = $state(0); let currentPage = $state(1);
  let q = $state(""); let filter = $state("all"); let loading = $state(true); let error = $state(""); let sequence = 0;
  const linkedProduction = $derived($page.url.searchParams.get("productionId") || "");
  const site = $derived($page.data.site);
  const inquiryPolicies = ["PRIVACY_POLICY", "INQUIRY_PRIVACY"] as const;
  const missingPolicies = $derived(inquiryPolicies.filter((kind) => !displayPolicy(site, kind)));
  $effect(() => { const source = $page.url.search; void load(source); });
  onDestroy(() => { sequence += 1; });
  async function load(search: string) {
    const request = ++sequence; loading = true; error = "";
    const params = new URLSearchParams(search); q = params.get("q") || "";
    const status = params.get("status") || "all"; filter = status in INQUIRY_LABELS ? status : "all";
    if (filter === "all") params.delete("status"); params.set("take", "30");
    try {
      const result = await apiRequest<{ items: ManagedInquiry[]; total: number; page: number; counts: Partial<Record<string, number>> }>(`/admin/inquiries?${params}`);
      if (request !== sequence) return;
      items = result.items; total = result.total; currentPage = result.page;
      if (!params.get("q") && !params.get("productionId")) setNewInquiryCount(result.counts.NEW ?? 0);
    }
    catch (failure) { if (request === sequence) error = failure instanceof Error ? failure.message : "신청 목록을 불러오지 못했어요."; }
    finally { if (request === sequence) loading = false; }
  }
  // 쪽 이동은 입력 중인 검색어가 아니라 주소에 확정된 조건을 그대로 쓰고 page만 바꾼다.
  function movePage(target: number) {
    const params = new URLSearchParams($page.url.searchParams); params.set("page", String(target));
    void goto(`/admin/inquiries?${params}`, { noScroll: true, keepFocus: true }).catch(() => { error = "목록을 이동하지 못했어요. 다시 시도해 주세요."; });
  }
  function search(target = 1) {
    const params = new URLSearchParams(); if (q.trim()) params.set("q", q.trim()); if (filter !== "all") params.set("status", filter);
    if (linkedProduction) params.set("productionId", linkedProduction); params.set("page", String(target));
    void goto(`/admin/inquiries?${params}`, { noScroll: true, keepFocus: true }).catch(() => { error = "목록을 이동하지 못했어요. 다시 시도해 주세요."; });
  }
</script>
<AdminPage>
  <PageHeader title="공연 신청" description="접수된 공연 신청을 열어 답변하거나 공연을 만들 수 있어요.">{#snippet actions()}<Button href="/inquiries/new" target="_blank" rel="noopener noreferrer" variant="outline" size="touch">신청 화면 보기</Button>{/snippet}</PageHeader>
  {#if site}
    <section class="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="intake-status">
      <div class="flex flex-wrap items-center gap-2">
        <h2 id="intake-status" class="text-base font-semibold">공연 신청 접수</h2>
        <Badge variant={site.ready.inquiry ? "secondary" : "outline"}>{site.ready.inquiry ? "접수 중" : "접수 준비 필요"}</Badge>
      </div>
      {#if !site.ready.inquiry}
        <p class="mt-2 text-sm leading-6">아래 문서를 공개하면 신청을 받을 수 있어요.</p>
        <ul class="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          {#each missingPolicies as kind (kind)}
            <li><a href={`/admin/settings?tab=policy&kind=${kind}`} class="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">{POLICY_LABELS[kind]} 문서 열기</a></li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
  <MailReadiness />
  {#if linkedProduction}<p class="text-sm">선택한 공연에 연결된 신청이에요. <a href="/admin/inquiries" class="ml-2 inline-flex min-h-11 items-center underline">전체 신청 보기</a></p>{/if}
  <form onsubmit={(event) => { event.preventDefault(); search(); }} class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-end">
    <div class="grid min-w-0 gap-2">
      <Label for="inquiry-search">기관·담당자·이메일 검색</Label>
      <Input id="inquiry-search" type="search" class="min-h-11" bind:value={q} maxlength={100} />
    </div>
    <div class="grid min-w-0 gap-2">
      <Label for="inquiry-filter">처리 상태</Label>
      <Select.Root type="single" bind:value={filter}>
        <Select.Trigger id="inquiry-filter" class="min-h-11 w-full">{filter === "all" ? "전체" : INQUIRY_LABELS[filter]}</Select.Trigger>
        <Select.Content><Select.Item value="all" label="전체" />{#each Object.entries(INQUIRY_LABELS) as [value, label] (value)}<Select.Item {value} {label} />{/each}</Select.Content>
      </Select.Root>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" size="touch" disabled={loading}>검색</Button>
      <Button type="button" size="touch" variant="outline" disabled={loading} onclick={() => load($page.url.search)}>새로고침</Button>
    </div>
  </form>
  {#if error}<ErrorPanel title="신청 목록을 불러오지 못했어요" message={error} onRetry={() => load($page.url.search)} />{#if items.length}<p class="text-muted-foreground text-xs">아래는 이전에 불러온 신청 목록이에요.</p>{/if}{/if}
  {#if loading}
    <Skeleton class="h-60 w-full" />
  {:else if items.length}
    <ul aria-label="공연 신청 목록" class="divide-y rounded-xl border md:hidden">
      {#each items as item (item.id)}
        {@const detailHref = `/admin/inquiries/${item.id}${listSearch}`}
        <li class="min-w-0 space-y-2 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Badge variant={item.status === "NEW" ? "default" : "secondary"}>{INQUIRY_LABELS[item.status]}</Badge>
            <time datetime={item.createdAt} class="text-xs text-muted-foreground">{formatRelative(item.createdAt)}</time>
          </div>
          <p class="font-medium">{item.orgName}</p>
          <p class="text-xs text-muted-foreground">{item.contactName} · {item.email}</p>
          <p class="text-xs text-muted-foreground">담당 {item.handledBy?.name || "미배정"} · 연결 공연 {item.production?.title || "미연결"}{item.production?.deletedAt ? " · 휴지통" : ""}</p>
          <Button href={detailHref} size="touch" variant="outline" class="w-full" aria-label={`${item.orgName} 내용 확인`}>내용 확인</Button>
        </li>
      {/each}
    </ul>
    <div class="hidden rounded-xl border md:block">
      <Table.Root>
        <Table.Header><Table.Row>
          <Table.Head>상태</Table.Head><Table.Head>기관·담당자</Table.Head><Table.Head>담당 운영자</Table.Head><Table.Head class="hidden lg:table-cell">연결 공연·유입</Table.Head><Table.Head>접수</Table.Head><Table.Head><span class="sr-only">상세</span></Table.Head>
        </Table.Row></Table.Header>
        <Table.Body>
          {#each items as item (item.id)}
            {@const detailHref = `/admin/inquiries/${item.id}${listSearch}`}
            <Table.Row>
              <Table.Cell><Badge variant={item.status === "NEW" ? "default" : "secondary"}>{INQUIRY_LABELS[item.status]}</Badge></Table.Cell>
              <Table.Cell class="whitespace-normal"><a href={detailHref} class="font-medium underline-offset-4 hover:underline">{item.orgName}</a><p class="text-xs text-muted-foreground">{item.contactName} · {item.email}</p></Table.Cell>
              <Table.Cell class="whitespace-normal">{item.handledBy?.name || "미배정"}</Table.Cell>
              <Table.Cell class="hidden whitespace-normal lg:table-cell"><p class="text-sm">{item.production?.title || "미연결"}{item.production?.deletedAt ? " · 휴지통" : ""}</p><p class="text-xs text-muted-foreground">{item.source?.page || "기존 접수"}{item.source?.campaign ? ` · ${item.source.campaign}` : ""}</p></Table.Cell>
              <Table.Cell class="text-xs text-muted-foreground"><time datetime={item.createdAt}>{formatRelative(item.createdAt)}</time></Table.Cell>
              <Table.Cell><Button href={detailHref} size="touch" variant="outline" aria-label={`${item.orgName} 내용 확인`}>내용 확인</Button></Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  {:else if !error}
    <EmptyState title={q || filter !== "all" ? "조건에 맞는 신청이 없어요" : "아직 접수된 공연 신청이 없어요"} description={q || filter !== "all" ? "검색어나 처리 상태를 바꿔 다시 찾아 주세요." : "새 신청이 접수되면 여기에서 확인하고 답변할 수 있어요."}>
      {#snippet action()}{#if q || filter !== "all"}<Button type="button" size="touch" variant="outline" onclick={() => { q = ""; filter = "all"; search(); }}>검색 조건 지우기</Button>{/if}{/snippet}
    </EmptyState>
  {/if}
  <div class="flex flex-wrap items-center justify-between gap-3 text-sm">
    <span>총 {total.toLocaleString()}건</span>
    {#if total > 30 || currentPage > 1}
      <nav class="flex flex-wrap items-center gap-3" aria-label="신청 목록 페이지 이동">
        <Button type="button" size="touch" variant="outline" disabled={loading || currentPage <= 1} onclick={() => movePage(currentPage - 1)}>이전</Button>
        <span>{currentPage} / {Math.max(1, Math.ceil(total / 30))}</span>
        <Button type="button" size="touch" variant="outline" disabled={loading || currentPage * 30 >= total} onclick={() => movePage(currentPage + 1)}>다음</Button>
      </nav>
    {/if}
  </div>
</AdminPage>
