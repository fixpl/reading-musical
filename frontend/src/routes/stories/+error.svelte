<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "$lib/components/ui/button";
</script>

<svelte:head><title>공연 이야기 — 아트브릿지</title><meta name="robots" content="noindex" /></svelte:head>
<main id="main-content" tabindex="-1" class="mx-auto min-h-[55vh] max-w-xl scroll-mt-28 px-5 py-14 sm:px-8">
  <h1 class="text-2xl font-semibold">{page.status === 404 ? "공연 이야기를 찾을 수 없어요" : "공연 이야기를 열지 못했어요"}</h1>
  <p class="text-muted-foreground mt-4 leading-7">{page.error?.message}</p>
  <div class="mt-6 flex flex-wrap gap-3">
    {#if page.url.pathname !== "/stories"}<Button href="/stories" class="min-h-11">공연 이야기 목록</Button>{/if}
    {#if page.status !== 404}<Button variant="outline" class="min-h-11" onclick={() => window.location.reload()}>다시 확인</Button>{/if}
  </div>
</main>
