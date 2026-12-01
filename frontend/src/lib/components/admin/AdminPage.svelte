<script lang="ts">
  import type { Snippet } from "svelte";
  import { PageContainer } from "$lib/components/ui/page-container";
  import { cn } from "$lib/utils";

  // 운영 콘솔 화면의 루트 래퍼예요. 폭·세로 간격·줄바꿈을 한 곳에서 맞춰요.
  let { narrow = false, class: className, children }: { narrow?: boolean; class?: string; children?: Snippet } = $props();
</script>
<PageContainer size="wide" class={cn("space-y-6 text-sm [word-break:keep-all] [overflow-wrap:anywhere]", narrow && "max-w-3xl", className)}>
  {@render children?.()}
</PageContainer>
