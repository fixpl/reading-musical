<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { apiRequest } from "$lib/api/client";
  import { captureSession } from "$lib/api/session";
  import { changeStoryState, storyAdminPath, storyStateLabel, type StoryRow } from "$lib/api/admin-stories";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import { ConfirmDialog, type ConfirmAsk } from "$lib/components/ui/confirm-dialog";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { Button } from "$lib/components/ui/button";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { EmptyState } from "$lib/components/ui/empty-state";
  import { LoadingBlock } from "$lib/components/ui/loading-block";
  import { Input } from "$lib/components/ui/input";
  import { formatDateTime } from "$lib/domain/labels";
  import { Plus, ArrowUpRight } from "@lucide/svelte";
  import { toast } from "svelte-sonner";

  const filters = [{ value: "all", label: "전체" }, { value: "published", label: "공개" }, { value: "draft", label: "비공개" }, { value: "trash", label: "휴지통" }];
  const pageSize = 20;
  const session = captureSession();
  const query = $derived(page.url.searchParams.get("q")?.trim() || "");
  const status = $derived(filters.find((filter) => filter.value === page.url.searchParams.get("status"))?.value || "all");
  const offset = $derived(Math.max(0, Number.parseInt(page.url.searchParams.get("offset") || "0", 10) || 0));
  let confirmation: { ask: ConfirmAsk };
  let refresh = $state(0);
  let listError = $state("");
  let loading = $state(true);
  let working = $state("");
  let items = $state<StoryRow[]>([]);
  let total = $state(0);

  function listUrl(filter: string, search: string, start = 0) {
    const params = new URLSearchParams();
    if (filter !== "all") params.set("status", filter);
    if (search) params.set("q", search);
    if (start) params.set("offset", String(start));
    return storyAdminPath + (params.size ? `?${params}` : "");
  }

  const returnSearch = $derived(new URL(listUrl(status, query, offset), page.url).search);

  $effect(() => {
    void refresh;
    const params = new URLSearchParams({ q: query, status, offset: String(offset), limit: String(pageSize) });
    const controller = new AbortController();
    loading = true;
    listError = "";
    apiRequest<{ items: StoryRow[]; total: number }>(`${storyAdminPath}?${params}`, { session, signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) { items = result.items; total = result.total; } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) listError = cause instanceof Error ? cause.message : "목록을 불러오지 못했어요."; })
      .finally(() => { if (!controller.signal.aborted) loading = false; });
    return () => controller.abort();
  });

  async function move(story: StoryRow) {
    if (working) return;
    const restore = Boolean(story.deletedAt);
    if (!restore) {
      const { confirmed } = await confirmation.ask({ title: "이 이야기를 휴지통으로 옮길까요?", description: `‘${story.title}’은 공개 목록에서 내려가요. 휴지통에서 비공개 초안으로 복구할 수 있어요.`, confirmLabel: "휴지통으로 이동", destructive: true });
      if (!confirmed) return;
    }
    working = story.id;
    try {
      await changeStoryState(story, restore ? "restore" : "trash", session);
      toast.success(restore ? "비공개 초안으로 복구했어요." : "휴지통으로 옮겼어요.");
      if (items.length === 1 && offset > 0) await goto(listUrl(status, query, Math.max(0, offset - pageSize)));
      else refresh += 1;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "상태를 바꾸지 못했어요.");
      refresh += 1;
    } finally { working = ""; }
  }
</script>

<AdminPage>
  <PageHeader title="공연 이야기" description="지난 무대의 사진과 글을 관객에게 전해요.">
    {#snippet actions()}
      <Button href="/stories" variant="outline" size="touch">공개 목록 <ArrowUpRight /></Button>
      <Button href={`/admin/stories/new${returnSearch}`} size="touch"><Plus /> 이야기 쓰기</Button>
    {/snippet}
  </PageHeader>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <nav aria-label="이야기 상태" class="flex flex-wrap gap-1">
      {#each filters as filter (filter.value)}
        <Button href={listUrl(filter.value, query)} variant={status === filter.value ? "secondary" : "ghost"} size="touch" aria-current={status === filter.value ? "page" : undefined}>{filter.label}</Button>
      {/each}
    </nav>
    <form class="flex w-full gap-2 sm:w-auto" role="search" onsubmit={(event) => { event.preventDefault(); const value = new FormData(event.currentTarget).get("q"); void goto(listUrl(status, String(value || "").trim())); }}>
      <Input aria-label="이야기 제목 검색" name="q" value={query} maxlength={120} placeholder="제목 검색" class="min-w-0 h-11" />
      <Button type="submit" size="touch" variant="outline">검색</Button>
    </form>
  </div>
  {#if listError}
    <ErrorPanel message={listError} onRetry={() => { refresh += 1; }} />
  {:else if loading}
    <LoadingBlock class="rounded-xl border bg-card p-6" lines={4} aria-label="이야기를 불러오고 있어요" />
  {:else if !items.length}
    <EmptyState title={query ? "검색한 제목의 이야기가 없어요" : status === "trash" ? "휴지통이 비어 있어요" : status === "all" ? "아직 등록한 이야기가 없어요" : "이 상태의 이야기가 없어요"} description={query || offset ? "검색어나 쪽을 바꿔 다시 찾아 주세요." : undefined}>
      {#snippet action()}{#if query || offset}<Button href={listUrl(status, "")} variant="outline" size="touch">전체 목록 보기</Button>{/if}{/snippet}
    </EmptyState>
  {:else}
    <p class="text-sm text-muted-foreground">이야기 {total}개</p>
    <ul class="divide-y rounded-xl border bg-card">
      {#each items as item (item.id)}
        <li class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
          <div class="min-w-0 flex-1 basis-52">
            <p class="text-xs font-medium text-muted-foreground">{storyStateLabel(item)}</p>
            {#if item.deletedAt}
              <p class="my-1 break-words font-medium">{item.title}</p>
            {:else}
              <a class="my-1 block break-words font-medium underline-offset-4 hover:underline" href={`${storyAdminPath}/${item.id}${returnSearch}`}>{item.title}</a>
            {/if}
            <p class="text-xs text-muted-foreground">{formatDateTime(item.updatedAt)} 수정</p>
          </div>
          {#if !item.deletedAt}<Button href={`${storyAdminPath}/${item.id}${returnSearch}`} variant="outline" size="touch" aria-label={`${item.title} 편집`}>편집</Button>{/if}
          <Button variant="ghost" size="touch" disabled={Boolean(working)} onclick={() => move(item)} aria-label={`${item.title} ${item.deletedAt ? "복구" : "휴지통으로 이동"}`}>{item.deletedAt ? "복구" : "휴지통으로"}</Button>
        </li>
      {/each}
    </ul>
    {#if total > pageSize}
      <nav aria-label="이야기 목록 페이지" class="flex items-center justify-center gap-3">
        <Button href={listUrl(status, query, Math.max(0, offset-pageSize))} variant="outline" size="touch" disabled={offset === 0}>이전</Button>
        <span>{Math.floor(offset / pageSize)+1} / {Math.ceil(total / pageSize)}</span>
        <Button href={listUrl(status, query, offset+pageSize)} variant="outline" size="touch" disabled={offset+items.length >= total}>다음</Button>
      </nav>
    {/if}
  {/if}
</AdminPage>
<ConfirmDialog bind:this={confirmation} />
