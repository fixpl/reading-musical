<script lang="ts">
  import { ExternalLink, Play } from "@lucide/svelte";

  let { videoId, title = "공연 영상", loadPlayer = false, poster = null }: {
    videoId: string;
    title?: string;
    loadPlayer?: boolean;
    poster?: string | null;
  } = $props();
  let openedId = $state("");
  const valid = $derived(/^[\w-]{11}$/.test(videoId));
</script>

{#if valid}
  <div class="min-w-0">
    {#if loadPlayer || openedId === videoId}
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${videoId}`}
        title={`${title || "공연 영상"} · YouTube`}
        class="aspect-video w-full rounded-lg border bg-black"
        loading="lazy"
        referrerpolicy="strict-origin-when-cross-origin"
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowfullscreen
      ></iframe>
    {:else}
      <button
        type="button"
        class="relative isolate flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-lg bg-zinc-900 px-5 text-white hover:bg-zinc-800 focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-4"
        onclick={() => openedId = videoId}
      >
        {#if poster}
          <img src={poster} alt="" loading="lazy" class="absolute inset-0 -z-20 size-full object-cover" />
          <span class="absolute inset-0 -z-10 bg-black/65" aria-hidden="true"></span>
        {/if}
        <Play aria-hidden="true" class="size-8" />
        <span class="font-semibold">YouTube 영상 불러오기</span>
      </button>
    {/if}
    <div class="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 text-sm">
      {#if loadPlayer || openedId === videoId}<span>재생되지 않으면</span>{/if}
      <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center gap-1.5 text-sm underline-offset-4 hover:underline">
        YouTube에서 보기<ExternalLink aria-hidden="true" class="size-4" /><span class="sr-only"> (새 창)</span>
      </a>
    </div>
  </div>
{/if}
