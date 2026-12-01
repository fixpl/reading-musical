<script lang="ts">
  import { page } from "$app/stores";
  import { isAdminPath } from "$lib/domain/admin-navigation";
  import { AI_SETTINGS_TABS } from "$lib/domain/admin-navigation";

  // AI 설정의 세 화면(연결·작업 지침·도우미 안내)을 한 묶음으로 이어 주는 탭이에요.
</script>

<nav aria-label="AI 설정" class="bg-muted inline-flex w-full max-w-full gap-1 overflow-x-auto rounded-lg p-1 sm:w-fit">
  {#each AI_SETTINGS_TABS as tab (tab.href)}
    {@const active = isAdminPath($page.url.pathname, tab.href, true)}
    <a href={tab.href} aria-current={active ? "page" : undefined}
      class={["inline-flex min-h-10 shrink-0 items-center rounded-md px-3.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"]}>{tab.label}</a>
  {/each}
</nav>
