<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { storyDate, storyListPath } from "$lib/api/stories";
  import ShowcaseImage from "$lib/components/showcase/ShowcaseImage.svelte";
  import { Button } from "$lib/components/ui/button";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>공연 이야기 — {data.site?.info.siteName || "아트브릿지"}</title>
  <meta name="description" content="공연 사진과 영상, 무대를 함께 만든 사람들의 이야기를 만나 보세요." />
</svelte:head>

<main id="main-content" tabindex="-1" class="mx-auto min-h-[60vh] max-w-6xl scroll-mt-28 px-5 py-10 sm:px-8 sm:py-14">
  <h1 class="mb-7 text-3xl font-semibold tracking-tight sm:mb-10 sm:text-4xl">공연 이야기</h1>
  {#if data.items.length}
    <ul class="grid gap-x-7 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
      {#each data.items as item, index (item.id)}
        <li class="min-w-0">
          <a href={`/stories/${encodeURIComponent(item.id)}${data.currentPage > 1 ? `?page=${data.currentPage}` : ""}`} data-sveltekit-preload-data="off"
            class="group focus-visible:outline-ring block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4">
            <ShowcaseImage src={item.coverUrl} alt={item.coverAlt || `${item.title} 대표 사진`} class="aspect-[3/2] rounded-lg border" fallback="등록된 대표 사진이 없어요" eager={index === 0} />
            <h2 class="mt-4 text-xl font-semibold leading-snug tracking-tight [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">{item.title}</h2>
            {#if item.summary}<p class="text-muted-foreground mt-2 line-clamp-2 text-sm leading-6 [overflow-wrap:anywhere]">{item.summary}</p>{/if}
            {#if item.publishedAt}<time datetime={item.publishedAt} class="text-muted-foreground mt-3 block text-xs">{storyDate(item.publishedAt)}</time>{/if}
          </a>
        </li>
      {/each}
    </ul>
    {#if data.pageCount > 1}
      <nav aria-label="공연 이야기 페이지" class="mt-10 flex items-center justify-center gap-3 border-t pt-6">
        {#if data.currentPage > 1}<Button href={storyListPath(data.currentPage - 1)} variant="outline" class="min-h-11"><ChevronLeft aria-hidden="true" />이전</Button>{/if}
        <span class="text-muted-foreground text-sm">{data.currentPage} / {data.pageCount} 페이지</span>
        {#if data.currentPage < data.pageCount}<Button href={storyListPath(data.currentPage + 1)} variant="outline" class="min-h-11">다음<ChevronRight aria-hidden="true" /></Button>{/if}
      </nav>
    {/if}
  {:else}
    <div class="space-y-4 rounded-xl border px-6 py-9">
      <p>아직 공개된 공연 이야기가 없어요.</p>
      <Button href="/performances" variant="outline" class="min-h-11">공연 소식 보기</Button>
    </div>
  {/if}
</main>
