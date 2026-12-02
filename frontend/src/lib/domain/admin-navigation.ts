export const ADMIN_SITE_LINKS = [
  { href: "/admin/settings", label: "사이트·약관 설정" },
  { href: "/admin/faq", label: "자주 묻는 질문 관리" },
  { href: "/admin/support", label: "고객센터 문의" }
] as const;

/** "설정" 대메뉴에 속한 화면. 사이드바에는 "설정" 하나만 두고 화면 위의 탭으로 오가요. */
export const SETTINGS_TABS = [
  { href: "/admin/settings", label: "사이트·약관" },
  { href: "/admin/system/ai", label: "AI 연결" },
  { href: "/admin/system/prompts", label: "AI 작업 지침" },
  { href: "/admin/system/assistant", label: "도우미 안내" },
  { href: "/admin/system/mail", label: "메일 발송" }
] as const;

export const ADMIN_PRODUCTIONS = "/admin/productions";
export const ADMIN_PRODUCTION_TRASH = `${ADMIN_PRODUCTIONS}?view=trash`;

export function isAdminProductionTrash(url: URL): boolean {
  return url.pathname === ADMIN_PRODUCTIONS && url.searchParams.get("view") === "trash";
}

export function isSettingsPath(pathname: string): boolean {
  return SETTINGS_TABS.some(tab => isAdminPath(pathname, tab.href));
}

export function isAdminPath(pathname: string, target: string, exact = false): boolean {
  return pathname === target || (!exact && pathname.startsWith(`${target}/`));
}
export function settingsTab(search: string): "site" | "policy" {
  return new URLSearchParams(search).get("tab") === "policy" ? "policy" : "site";
}
export function settingsTabHref(search: string, value: string): string {
  const params = new URLSearchParams(search);
  params.set("tab", value === "policy" ? "policy" : "site");
  return `/admin/settings?${params}`;
}
