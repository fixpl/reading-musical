<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import AssistantWorkspace from "$lib/components/assistant/AssistantWorkspace.svelte";
  import SiteFooter from "$lib/components/site/SiteFooter.svelte";
  import SiteHeader from "$lib/components/site/SiteHeader.svelte";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "$lib/components/ui/sonner";
  import { flushSync, onMount } from "svelte";
  import { captureSession, subscribeSession, watchSession } from "$lib/api/session";

  let { children } = $props();
  const pathname = $derived(page.url.pathname);
  const isConsentPage = $derived(pathname === "/app/privacy" || pathname.startsWith("/app/privacy/"));
  const isWorkspace = $derived(
    ((pathname === "/app" || pathname.startsWith("/app/")) && !isConsentPage) ||
    pathname === "/admin" || pathname.startsWith("/admin/")
  );
  const isGuestReading = $derived(page.route.id?.startsWith("/(legacy)/") ?? false);
  let sessionGeneration = $state(captureSession().generation);
  onMount(() => {
    sessionGeneration = captureSession().generation;
    // 인증 경계 변경은 미저장 초안보다 우선한다. 기존 화면과 socket을 같은 flush에서 폐기한다.
    const unsubscribe = subscribeSession((session) => {
      const reset = () => { sessionGeneration = session.generation; };
      if ($effect.tracking()) reset();
      else flushSync(reset);
    });
    const stop = watchSession();
    return () => { unsubscribe(); stop(); };
  });
</script>

<ModeWatcher defaultMode="light" modeStorageKey="artbridge-mode" />
<Toaster position="top-center" richColors />
{#if isWorkspace}
  {#key sessionGeneration}
    <AssistantWorkspace>{@render children()}</AssistantWorkspace>
  {/key}
{:else}
  <div class="flex min-h-dvh flex-col">
    {#if !isGuestReading}<SiteHeader />{/if}
    <div class="min-w-0 flex-1">
      {#key sessionGeneration}{@render children()}{/key}
    </div>
    <SiteFooter site={page.data.site ?? null} errorMessage={page.data.siteError ?? ""} />
  </div>
{/if}
