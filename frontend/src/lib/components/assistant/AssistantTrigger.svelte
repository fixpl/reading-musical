<script lang="ts">
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import { Button } from "$lib/components/ui/button";
  import { useAssistantPanel } from "./panel.svelte";
  const panel = useAssistantPanel();
</script>

{#if panel.owner && panel.eligible}
  <Button size="touch" variant="outline" class="ms-auto shrink-0 gap-1.5 px-2.5 sm:px-3"
    aria-label={panel.open ? "AI 도우미 접기" : "AI 도우미 열기"}
    aria-expanded={panel.open} aria-controls="production-assistant"
    aria-haspopup={panel.narrow.current ? "dialog" : undefined}
    onclick={(event) => panel.toggle(event.currentTarget as HTMLElement)}>
    <Sparkles aria-hidden="true" class="size-4" /><span>AI 도우미</span>
  </Button>
{/if}
