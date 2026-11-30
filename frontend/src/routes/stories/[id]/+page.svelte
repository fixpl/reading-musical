<script lang="ts">
  import { ArrowLeft } from "@lucide/svelte";
  import { storyListPath } from "$lib/api/stories";
  import StoryArticle from "$lib/components/stories/StoryArticle.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.story.title} — {data.site?.info.siteName || "아트브릿지"}</title>
  <meta name="description" content={data.story.summary || data.story.title} />
  <meta property="og:title" content={data.story.title} />
  {#if data.story.coverUrl}<meta property="og:image" content={data.story.coverUrl} />{/if}
</svelte:head>

<main id="main-content" tabindex="-1" class="mx-auto max-w-3xl scroll-mt-28 px-5 pt-5 pb-14 sm:px-8 sm:pt-8">
  <a href={storyListPath(data.fromPage)} data-sveltekit-preload-data="off" class="text-muted-foreground hover:text-foreground mb-5 inline-flex min-h-11 items-center gap-2 text-sm">
    <ArrowLeft class="size-4" aria-hidden="true" />공연 이야기 목록
  </a>
  {#key data.story.id}<StoryArticle story={data.story} />{/key}
</main>
