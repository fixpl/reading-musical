<script lang="ts">
  import { ArrowRight } from "@lucide/svelte";
  import { storyDate, type PublicStory } from "$lib/api/stories";
  import StoryVideo from "./StoryVideo.svelte";

  let { story, preview = false }: { story: PublicStory; preview?: boolean } = $props();
  let failedUrls = $state<string[]>([]);
</script>

{#snippet picture(url: string, alt: string, eager = false)}
  {#if !url || failedUrls.includes(url)}
    <div class="bg-muted text-muted-foreground rounded-lg px-5 py-8 text-center text-sm" role="img" aria-label={alt}>
      {alt} · 사진을 불러오지 못했어요
    </div>
  {:else}
    <img src={url} {alt} loading={eager ? "eager" : "lazy"} class="mx-auto block h-auto max-h-[80vh] max-w-full rounded-lg object-contain" onerror={() => failedUrls = [...failedUrls, url]} />
  {/if}
{/snippet}

<article class="mx-auto w-full max-w-3xl min-w-0 [overflow-wrap:anywhere]">
  <header class="mb-7 space-y-3 border-b pb-6 sm:mb-9">
    {#if story.publishedAt}<time datetime={story.publishedAt} class="text-muted-foreground text-sm">{storyDate(story.publishedAt)}</time>{/if}
    {#if preview}
      <h2 class="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{story.title || "제목 없음"}</h2>
    {:else}
      <h1 class="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{story.title}</h1>
    {/if}
    {#if story.summary}<p class="text-muted-foreground whitespace-pre-line leading-7">{story.summary}</p>{/if}
  </header>
  {#if story.coverUrl}
    <div class="mb-8">{@render picture(story.coverUrl, story.coverAlt || `${story.title} 대표 사진`, true)}</div>
  {/if}
  <div class="space-y-5 text-base leading-8">
    {#each story.blocks as block, index (index)}
      {#if block.type === "image"}
        {@render picture(block.url, block.alt || `${story.title} 본문 사진`)}
      {:else if block.type === "heading"}
        <svelte:element this={preview ? "h3" : "h2"} class="pt-3 text-xl font-semibold leading-8">{block.text}</svelte:element>
      {:else if block.type === "quote"}
        <blockquote class="border-primary border-l-2 pl-5 whitespace-pre-wrap">{block.text}</blockquote>
      {:else}
        <p class="whitespace-pre-wrap">{block.text}</p>
      {/if}
    {/each}
  </div>
  {#if story.youtubeId}<div class="mt-8"><StoryVideo videoId={story.youtubeId} title={story.title} poster={story.coverUrl} loadPlayer={preview} /></div>{/if}
  {#if story.relatedProduction}
    <div class="mt-8 border-t pt-5">
      <a href={`/performances/${encodeURIComponent(story.relatedProduction.id)}`} class="text-primary inline-flex min-h-11 items-center gap-2 font-medium underline-offset-4 hover:underline">
        {story.relatedProduction.title} 공연 소개<ArrowRight class="size-4 shrink-0" aria-hidden="true" />
      </a>
    </div>
  {/if}
</article>
