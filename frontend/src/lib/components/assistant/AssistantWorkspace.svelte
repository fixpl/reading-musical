<script lang="ts">
  import { page } from "$app/state";
  import { onMount, untrack, type Snippet } from "svelte";
  import { afterNavigate, beforeNavigate, replaceState } from "$app/navigation";
  import * as Dialog from "$lib/components/ui/dialog";
  import AssistantChat from "./AssistantChat.svelte";
  import { provideAssistantPanel } from "./panel.svelte";

  let { children }: { children: Snippet } = $props();
  const panel = provideAssistantPanel();
  const productionId = $derived(page.params.pid);
  const modal = $derived(panel.open && panel.narrow.current);

  $effect(() => {
    if (!panel.owner || page.url.searchParams.get("assistant") !== "open") return;
    untrack(() => {
      panel.show();
      const url = new URL(page.url);
      url.searchParams.delete("assistant");
      replaceState(url, page.state);
    });
  });

  let dock = $state<HTMLElement>();
  let modalHost = $state<HTMLElement>();
  let started = $state(false);
  $effect(() => { if (panel.open) started = true; });
  let content = $state<HTMLElement>();
  let parking = $state<HTMLElement>();
  let viewportHeight = $state<number>();
  let viewportTop = $state(0);
  let mainViewport = $state<HTMLDivElement>();
  let mainContent = $state<HTMLDivElement>();
  const contentPositions = new Map<string, { top: number; left: number }>();
  let restoreObserver: ResizeObserver | undefined;
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;

  function stopRestoring() {
    restoreObserver?.disconnect();
    restoreObserver = undefined;
    clearTimeout(restoreTimer);
  }
  function restorePosition(position: { top: number; left: number }) {
    if (!mainViewport || !mainContent) return;
    const apply = () => {
      mainViewport?.scrollTo({ ...position, behavior: "instant" });
      return mainViewport && Math.abs(mainViewport.scrollTop - position.top) < 1 && Math.abs(mainViewport.scrollLeft - position.left) < 1;
    };
    if (apply()) return;
    // 뒤로 돌아온 화면이 비동기로 내용을 불러오는 동안에는 높이가 아직 부족할 수 있다.
    restoreObserver = new ResizeObserver(() => { if (apply()) stopRestoring(); });
    restoreObserver.observe(mainContent);
    restoreTimer = setTimeout(stopRestoring, 2000);
  }

  beforeNavigate(({ from }) => {
    stopRestoring();
    const fromUrl = from?.url;
    if (mainViewport && fromUrl) contentPositions.set(fromUrl.href, { top: mainViewport.scrollTop, left: mainViewport.scrollLeft });
  });
  afterNavigate(({ from, to, type }) => {
    stopRestoring();
    const toUrl = to?.url;
    if (!mainViewport || !toUrl || toUrl.hash) return;
    const saved = type === "popstate" ? contentPositions.get(toUrl.href) : undefined;
    if (saved) restorePosition(saved);
    // 직접 진입 후 주소만 갱신되는 탐색에는 이전 URL이 없을 수 있다.
    else if (from?.url?.pathname !== toUrl.pathname) mainViewport.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });

  onMount(() => {
    const scroller = mainViewport;
    const interactions = ["wheel", "pointerdown", "keydown"] as const;
    for (const event of interactions) scroller?.addEventListener(event, stopRestoring, { passive: true });
    const viewport = window.visualViewport;
    const updateViewport = () => {
      viewportHeight = viewport?.height ?? window.innerHeight;
      viewportTop = viewport?.offsetTop ?? 0;
    };
    updateViewport();
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    return () => {
      stopRestoring();
      for (const event of interactions) scroller?.removeEventListener(event, stopRestoring);
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
    };
  });

  // Keep one chat (including its pending request and unsent text) at every size and route.
  $effect(() => {
    const node = content;
    const home = parking;
    const host = !panel.open ? home : modal ? modalHost : dock;
    if (!node || !home) return;
    (host ?? home).append(node);
    return () => { home.append(node); };
  });
</script>

<div class="assistant-workspace flex h-dvh min-h-0 min-w-0 overflow-hidden" style:--assistant-viewport-height={viewportHeight ? `${viewportHeight}px` : undefined}>
  <div bind:this={mainViewport} data-workspace-viewport class="h-full min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
    <div bind:this={mainContent} class="min-h-full min-w-0">{@render children()}</div>
  </div>
  <div bind:this={dock}
    class="assistant-dock h-full min-h-0 min-w-0 shrink-0 border-s bg-background"
    hidden={!panel.open || panel.narrow.current}>
  </div>
  <Dialog.Root open={modal} onOpenChange={(open) => { if (!open && modal) panel.close(); }}>
    <Dialog.Content showCloseButton={false}
      class="inset-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-background p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:max-w-none"
      style={viewportHeight ? `height:${viewportHeight}px;top:${viewportTop}px;bottom:auto` : undefined}
      onCloseAutoFocus={(event) => { event.preventDefault(); panel.restoreFocus(); }}>
      <Dialog.Title class="sr-only">AI 도우미</Dialog.Title>
      <Dialog.Description class="sr-only">현재 화면의 공연 업무를 확인하고 대화를 이어 가세요.</Dialog.Description>
      <div class="min-h-0 flex-1" bind:this={modalHost}></div>
    </Dialog.Content>
  </Dialog.Root>
  <div hidden bind:this={parking}>
    {#if panel.owner && started}
      <section id="production-assistant" bind:this={content} aria-label="AI 도우미"
        class="flex h-full min-h-0 min-w-0 flex-col bg-background">
        <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <AssistantChat {productionId} visible={panel.open} />
        </div>
      </section>
    {/if}
  </div>
</div>

<style>
  #production-assistant { container-type: size; container-name: assistant-panel; }
  .assistant-workspace { height: var(--assistant-viewport-height, 100dvh); }
  .assistant-dock { width: clamp(22rem, 30vw, 32rem); }
  .assistant-workspace:has(:global(.manual-fullscreen), :global([aria-label="진행 모드"]), :global(:fullscreen)) .assistant-dock,
  :global(html:fullscreen) .assistant-dock { display: none; }
</style>
