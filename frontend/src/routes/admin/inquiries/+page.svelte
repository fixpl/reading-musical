<script lang="ts">
  import { onDestroy } from "svelte";
  import MailReadiness from "$lib/components/admin/MailReadiness.svelte";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import * as Table from "$lib/components/ui/table";
  import * as Select from "$lib/components/ui/select";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { apiRequest } from "$lib/api/client";
  import { INQUIRY_LABELS, type ManagedInquiry } from "$lib/api/inquiries";
  import { formatRelative } from "$lib/domain/labels";
  let items = $state<ManagedInquiry[]>([]); let total = $state(0); let currentPage = $state(1);
  let q = $state(""); let filter = $state("all"); let loading = $state(true); let error = $state(""); let sequence = 0;
  const linkedProduction = $derived($page.url.searchParams.get("productionId") || "");
  $effect(() => { const source = $page.url.search; void load(source); });
  onDestroy(() => { sequence += 1; });
  async function load(search: string) {
    const request = ++sequence; loading = true; error = "";
    const params = new URLSearchParams(search); q = params.get("q") || ""; filter = params.get("status") || "all"; params.set("take", "30");
    try { const result = await apiRequest<{ items: ManagedInquiry[]; total: number; page: number }>(`/admin/inquiries?${params}`); if (request !== sequence) return; items = result.items; total = result.total; currentPage = result.page; }
    catch (failure) { if (request === sequence) error = failure instanceof Error ? failure.message : "신청 목록을 불러오지 못했습니다."; }
    finally { if (request === sequence) loading = false; }
  }
  function search(target = 1) {
    const params = new URLSearchParams(); if (q.trim()) params.set("q", q.trim()); if (filter !== "all") params.set("status", filter);
    if (linkedProduction) params.set("productionId", linkedProduction); params.set("page", String(target));
    void goto(`/admin/inquiries?${params}`, { noScroll: true, keepFocus: true }).catch(() => { error = "목록을 이동하지 못했습니다. 다시 시도해 주세요."; });
  }
</script>
<svelte:head><title>공연 신청·상담 — 운영 콘솔</title></svelte:head>
<div class="space-y-6 [word-break:keep-all]">
  <header class="flex flex-wrap items-start justify-between gap-3"><div><h1 class="text-2xl font-bold">공연 신청·상담</h1><p class="mt-2 text-sm leading-7 text-muted-foreground">비회원 신청을 확인하고 답변, 내부 협의, 공연 연결을 관리합니다.</p></div><Button href="/inquiries/new" target="_blank" rel="noopener noreferrer" variant="outline">공개 신청 화면</Button></header>
  <MailReadiness />
  {#if linkedProduction}<p class="text-sm">선택한 공연에 연결된 신청입니다. <a href="/admin/inquiries" class="ml-2 underline">전체 신청 보기</a></p>{/if}
  <form onsubmit={(event) => { event.preventDefault(); search(); }} class="flex flex-wrap items-end gap-3"><div class="grid min-w-48 flex-1 gap-2"><Label for="inquiry-search">기관·담당자·이메일 검색</Label><Input id="inquiry-search" type="search" bind:value={q} maxlength={100} /></div><div class="grid w-44 gap-2"><Label for="inquiry-filter">상태</Label><Select.Root type="single" bind:value={filter}><Select.Trigger id="inquiry-filter" class="w-full">{filter === "all" ? "전체" : INQUIRY_LABELS[filter]}</Select.Trigger><Select.Content><Select.Item value="all" label="전체" />{#each Object.entries(INQUIRY_LABELS) as [value, label] (value)}<Select.Item {value} {label} />{/each}</Select.Content></Select.Root></div><Button type="submit" disabled={loading}>조회</Button><Button type="button" variant="outline" disabled={loading} onclick={() => load($page.url.search)}>새로고침</Button></form>
  {#if error}<p role="alert" class="rounded-lg border p-4 text-sm">{error}</p>{/if}
  {#if loading}<Skeleton class="h-60 w-full" />{:else}<div class="overflow-x-auto rounded-xl border"><Table.Root><Table.Header><Table.Row><Table.Head>상태</Table.Head><Table.Head>기관·담당자</Table.Head><Table.Head class="hidden md:table-cell">담당 운영자</Table.Head><Table.Head class="hidden lg:table-cell">연결 공연·유입</Table.Head><Table.Head>접수</Table.Head><Table.Head><span class="sr-only">상세</span></Table.Head></Table.Row></Table.Header><Table.Body>{#each items as item (item.id)}<Table.Row><Table.Cell><Badge variant={item.status === "NEW" ? "default" : "secondary"}>{INQUIRY_LABELS[item.status]}</Badge></Table.Cell><Table.Cell><a href={`/admin/inquiries/${item.id}`} class="font-medium underline-offset-4 hover:underline">{item.orgName}</a><p class="text-xs text-muted-foreground">{item.contactName} · {item.email}</p></Table.Cell><Table.Cell class="hidden md:table-cell">{item.handledBy?.name || "미배정"}</Table.Cell><Table.Cell class="hidden lg:table-cell"><p class="text-sm">{item.production?.title || "미연결"}{item.production?.deletedAt ? " · 휴지통" : ""}</p><p class="text-xs text-muted-foreground">{item.source?.page || "기존 접수"}{item.source?.campaign ? ` · ${item.source.campaign}` : ""}</p></Table.Cell><Table.Cell class="text-xs text-muted-foreground">{formatRelative(item.createdAt)}</Table.Cell><Table.Cell><Button href={`/admin/inquiries/${item.id}`} size="sm" variant="outline">상세</Button></Table.Cell></Table.Row>{:else}<Table.Row><Table.Cell colspan={6} class="py-12 text-center text-muted-foreground">조건에 맞는 신청이 없습니다.</Table.Cell></Table.Row>{/each}</Table.Body></Table.Root></div>{/if}
  <div class="flex items-center justify-between gap-3 text-sm"><span>총 {total.toLocaleString()}건</span><div class="flex items-center gap-3"><Button type="button" size="sm" variant="outline" disabled={loading || currentPage <= 1} onclick={() => search(currentPage - 1)}>이전</Button><span>{currentPage} / {Math.max(1, Math.ceil(total / 30))}</span><Button type="button" size="sm" variant="outline" disabled={loading || currentPage * 30 >= total} onclick={() => search(currentPage + 1)}>다음</Button></div></div>
</div>
