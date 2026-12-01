<script lang="ts">
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { fetchCurrentUser, type CurrentUser } from "$lib/api/auth";
  import { captureSession, isCurrentSession, subscribeSession, type ClientSession } from "$lib/api/session";
  import BrandMark from "$lib/components/ui/brand-mark.svelte";
  import { Button } from "$lib/components/ui/button";

  const siteName = $derived(page.data.site?.info.siteName || "아트브릿지");
  const onStories = $derived(page.url.pathname === "/stories" || page.url.pathname.startsWith("/stories/"));
  const onHome = $derived(page.url.pathname === "/");
  const onPerformances = $derived(page.url.pathname === "/performances" || page.url.pathname.startsWith("/performances/"));
  const onInquiry = $derived(page.url.pathname.startsWith("/inquiries/"));
  let user = $state<CurrentUser | null>(null);

  onMount(() => {
    let mounted = true;
    function updateUser(session: ClientSession) {
      user = null;
      if (!session.owner) return;
      void fetchCurrentUser().then((current) => {
        if (mounted && isCurrentSession(session)) user = current;
      }).catch(() => {});
    }
    updateUser(captureSession());
    const unsubscribe = subscribeSession(updateUser);
    return () => {
      mounted = false;
      unsubscribe();
    };
  });
</script>

<a href="#main-content" class="bg-background focus:ring-ring sr-only rounded-lg p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:ring-2">본문으로 바로가기</a>
<header class="bg-background/95 sticky top-0 z-30 border-b">
  <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-3 px-5 py-2 sm:px-8 md:flex-nowrap md:py-3">
    <a href="/" class="flex min-h-11 shrink-0 items-center gap-2.5 font-semibold tracking-tight" aria-label={`${siteName} 홈`}>
      <BrandMark size={30} />
      <span>{siteName}</span>
    </a>
    <nav class="text-muted-foreground order-last flex w-full flex-wrap items-center gap-x-3 text-sm sm:gap-x-5 md:order-none md:w-auto md:gap-x-6" aria-label="서비스 소개">
      <a class="inline-flex min-h-11 items-center hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground" href="/performances" aria-current={onPerformances ? "page" : undefined} data-sveltekit-preload-data="off">공연 소식</a>
      <a class="inline-flex min-h-11 items-center hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground" href="/stories" aria-current={onStories ? "page" : undefined} data-sveltekit-preload-data="off">공연 이야기</a>
      <a class="inline-flex min-h-11 items-center hover:text-foreground" href={onHome ? "#inside" : "/#inside"}>사용 예시</a>
      <a class="inline-flex min-h-11 items-center hover:text-foreground" href={onHome ? "#join" : "/#join"}>참여 방법</a>
      {#if page.data.site?.ready.inquiry}
      <a class="inline-flex min-h-11 items-center hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground" href="/inquiries/new" aria-current={onInquiry ? "page" : undefined}>공연 신청</a>
      {/if}
    </nav>
    <div class="flex items-center gap-1 sm:gap-2">
      {#if user}
        {#if user.platformRole === "SUPER_ADMIN"}<Button href="/admin" variant="ghost" class="min-h-11 px-3">관리자</Button>{/if}
        <Button href="/app" class="min-h-11 px-3 sm:px-4">내 공연</Button>
      {:else}
        <Button href="/login" variant="ghost" class="min-h-11 px-3">로그인</Button>
        <Button href="/register" class="min-h-11 px-3 sm:px-4">회원가입</Button>
      {/if}
    </div>
  </div>
</header>
