<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "$lib/utils";

  // 설정 화면의 한 묶음이에요. 제목·설명·상태·본문·하단 동작을 같은 모양으로 맞춰서 화면마다 그룹이 같은 방식으로 읽혀요.
  let { id, title, description, status, footer, showFooter = true, class: className, children }: {
    id: string;
    title: string;
    description?: string;
    /** 제목 오른쪽에 두는 상태 배지 같은 요소 */
    status?: Snippet;
    /** 본문 아래 구분선 뒤에 두는 동작 영역 */
    footer?: Snippet;
    /** false이면 하단 동작 영역을 그리지 않는다(읽기 전용 묶음). */
    showFooter?: boolean;
    class?: string;
    children?: Snippet;
  } = $props();
</script>

<section aria-labelledby={`${id}-title`} class={cn("bg-card grid min-w-0 gap-4 rounded-xl border p-4 sm:p-5", className)}>
  <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
    <div class="grid min-w-0 gap-1">
      <h2 id={`${id}-title`} class="text-base font-semibold">{title}</h2>
      {#if description}<p class="text-muted-foreground text-sm leading-6">{description}</p>{/if}
    </div>
    {@render status?.()}
  </header>
  {@render children?.()}
  {#if footer && showFooter}<div class="grid gap-3 border-t pt-4">{@render footer()}</div>{/if}
</section>
