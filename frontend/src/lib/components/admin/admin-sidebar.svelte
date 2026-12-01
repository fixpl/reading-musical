<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/stores";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import AdminUserMenu from "./admin-user-menu.svelte";
  import BrandMark from "$lib/components/ui/brand-mark.svelte";
  import { ADMIN_PRODUCTIONS, ADMIN_PRODUCTION_TRASH, AI_SETTINGS_TABS, isAdminPath, isAdminProductionTrash, isAiSettingsPath } from "$lib/domain/admin-navigation";
  import type { CurrentUser } from "$lib/api/auth";
  import LayoutDashboardIcon from "@lucide/svelte/icons/layout-dashboard";
  import InboxIcon from "@lucide/svelte/icons/inbox";
  import UsersIcon from "@lucide/svelte/icons/users";
  import TheaterIcon from "@lucide/svelte/icons/theater";
  import HeartPulseIcon from "@lucide/svelte/icons/heart-pulse";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import ImagesIcon from "@lucide/svelte/icons/images";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import MessagesSquareIcon from "@lucide/svelte/icons/messages-square";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import CpuIcon from "@lucide/svelte/icons/cpu";

  let { user, inquiryBadge = 0 }: { user: CurrentUser | null; inquiryBadge?: number } = $props();
  const sidebar = Sidebar.useSidebar();
  afterNavigate(() => { sidebar.setOpenMobile(false); });
  // 메뉴는 하는 일별로 묶어요. AI 관련 세 화면은 "AI 설정" 하나로 두고 화면 위 탭으로 오가요.
  const groups = [
    { title: "공연 운영", items: [
      { title: "운영 현황", url: "/admin", icon: LayoutDashboardIcon, exact: true },
      { title: "공연 관리", url: ADMIN_PRODUCTIONS, icon: TheaterIcon, exact: false },
      { title: "공연 휴지통", url: ADMIN_PRODUCTION_TRASH, icon: Trash2Icon, exact: true },
      { title: "회원", url: "/admin/members", icon: UsersIcon, exact: false }
    ] },
    { title: "접수·문의", items: [
      { title: "공연 신청", url: "/admin/inquiries", icon: InboxIcon, exact: false },
      { title: "고객센터 문의", url: "/admin/support", icon: MessagesSquareIcon, exact: false }
    ] },
    { title: "사이트·콘텐츠", items: [
      { title: "공연 이야기", url: "/admin/stories", icon: ImagesIcon, exact: false },
      { title: "자주 묻는 질문 관리", url: "/admin/faq", icon: CircleHelpIcon, exact: false },
      { title: "사이트·약관 설정", url: "/admin/settings", icon: SettingsIcon, exact: false }
    ] },
    { title: "시스템", items: [
      { title: "AI 설정", url: AI_SETTINGS_TABS[0].href, icon: CpuIcon, exact: false },
      { title: "활동 기록", url: "/admin/activity", icon: HistoryIcon, exact: false },
      { title: "시스템 점검", url: "/admin/system", icon: HeartPulseIcon, exact: true }
    ] }
  ];
  function isActive(item: { url: string; exact: boolean }, url: URL) {
    if (item.url === ADMIN_PRODUCTION_TRASH) return isAdminProductionTrash(url);
    if (item.url === AI_SETTINGS_TABS[0].href) return isAiSettingsPath(url.pathname);
    return isAdminPath(url.pathname, item.url, item.exact) && (item.url !== ADMIN_PRODUCTIONS || !isAdminProductionTrash(url));
  }
</script>
<Sidebar.Root variant="inset">
  <Sidebar.Header><Sidebar.Menu><Sidebar.MenuItem><Sidebar.MenuButton size="lg">
    {#snippet child({ props })}<a href="/admin" {...props}><BrandMark size={32} class="shrink-0" /><div class="grid flex-1 text-start text-sm leading-tight"><span class="truncate font-semibold">{$page.data.site?.info.siteName || "아트브릿지"}</span><span class="truncate text-xs">관리자 콘솔</span></div></a>{/snippet}
  </Sidebar.MenuButton></Sidebar.MenuItem></Sidebar.Menu></Sidebar.Header>
  <Sidebar.Content>
    {#each groups as group (group.title)}
      <Sidebar.Group><Sidebar.GroupLabel>{group.title}</Sidebar.GroupLabel><Sidebar.Menu>
        {#each group.items as item (item.url)}
          {@const active = isActive(item, $page.url)}
          <Sidebar.MenuItem><Sidebar.MenuButton isActive={active}>
            {#snippet child({ props })}<a href={item.url} {...props} aria-current={active ? "page" : undefined}><item.icon aria-hidden="true" /><span>{item.title}</span></a>{/snippet}
          </Sidebar.MenuButton>
          {#if item.url === "/admin/inquiries" && inquiryBadge > 0}<Sidebar.MenuBadge class="rounded-full bg-primary px-1.5 text-primary-foreground">{inquiryBadge}</Sidebar.MenuBadge>{/if}
          </Sidebar.MenuItem>
        {/each}
      </Sidebar.Menu></Sidebar.Group>
    {/each}
  </Sidebar.Content>
  <Sidebar.Footer><AdminUserMenu {user} /></Sidebar.Footer>
</Sidebar.Root>
