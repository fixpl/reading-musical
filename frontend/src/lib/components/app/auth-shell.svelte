<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<div class="mx-auto grid w-full max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
  <main id="main-content" tabindex="-1" class="flex min-h-[32rem] min-w-0 scroll-mt-28 items-center justify-center px-5 py-10 sm:px-10 sm:py-14">
    <div class="w-full max-w-sm">{@render children()}</div>
  </main>
  <aside class="hidden min-w-0 flex-col justify-center border-s bg-muted/25 px-12 py-16 lg:flex xl:px-16" aria-labelledby="auth-participation">
    <h2 id="auth-participation" class="max-w-md text-2xl font-semibold tracking-tight">공연에 참여하는 방법</h2>
    <dl class="mt-6 max-w-md divide-y border-y text-sm">
      <div class="py-4"><dt class="font-semibold">운영팀에서 배정받았다면</dt><dd class="text-muted-foreground mt-1 leading-6">로그인 후 ‘내 공연’에서 배정된 공연을 열어요.</dd></div>
      <div class="py-4"><dt class="font-semibold">초대 링크를 받았다면</dt><dd class="text-muted-foreground mt-1 leading-6">링크를 열고 초대받은 이메일로 로그인하거나 가입해요.</dd></div>
    </dl>
  </aside>
</div>
