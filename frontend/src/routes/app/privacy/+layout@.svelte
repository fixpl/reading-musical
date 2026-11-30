<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { fetchCurrentUser } from "$lib/api/auth";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import { ErrorPanel } from "$lib/components/ui/error-panel";

  let { children }: { children: Snippet } = $props();
  let checking = $state(true);
  let failed = $state(false);

  onMount(() => {
    let active = true;
    const session = captureSession();
    void (async () => {
      let user: Awaited<ReturnType<typeof fetchCurrentUser>>;
      try {
        user = await fetchCurrentUser({ fresh: true });
      } catch {
        // 일시적인 오류로 로그인 화면으로 보내지 않고 안내만 한다.
        if (active && isCurrentSession(session)) failed = true;
        return;
      }
      if (!active || !isCurrentSession(session)) return;
      if (!user) {
        await goto(`/login?next=${encodeURIComponent(page.url.pathname + page.url.search)}`, { replaceState: true });
        return;
      }
      checking = false;
    })();
    return () => { active = false; };
  });
</script>

<main id="main-content" tabindex="-1" class="mx-auto min-h-[50vh] w-full max-w-3xl scroll-mt-28 px-5 py-10 sm:py-14">
  {#if failed}
    <ErrorPanel message="로그인 상태를 확인하지 못했어요. 잠시 뒤에 다시 시도해 주세요." onRetry={() => location.reload()} />
  {:else if checking}
    <p role="status" class="text-sm leading-7 text-muted-foreground">로그인 상태를 확인하고 있어요.</p>
  {:else}
    {@render children()}
  {/if}
</main>
