<script lang="ts">
  import "../app.css";
  import { page } from "$app/stores";
  import SiteFooter from "$lib/components/site/SiteFooter.svelte";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "$lib/components/ui/sonner";

  let { children } = $props();
</script>

<ModeWatcher defaultMode="light" modeStorageKey="artbridge-mode" />
<Toaster position="top-center" richColors />
{@render children()}
{#if !$page.url.pathname.startsWith("/admin") && $page.url.pathname !== "/app" && !$page.url.pathname.startsWith("/app/")}
  <SiteFooter site={$page.data.site ?? null} errorMessage={$page.data.siteError ?? ""} />
{/if}
