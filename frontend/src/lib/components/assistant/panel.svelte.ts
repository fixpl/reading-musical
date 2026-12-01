import { getContext, setContext, tick } from "svelte";
import { page } from "$app/state";
import { pushState, replaceState } from "$app/navigation";
import { IsMobile } from "$lib/hooks/is-mobile.svelte";
import type { CurrentUser } from "$lib/api/auth";

const key = Symbol("assistant-panel");
const preferenceKey = (account: string) => `artbridge.assistant.expanded.${account}`;

class AssistantPanel {
  owner = $state<string | null>(null);
  expanded = $state(false);
  largeText = $state(true);
  readonly narrow = new IsMobile(1200);
  readonly eligible = $derived(/^\/admin(?:\/|$)|^\/app\/p\/[^/]+(?:\/|$)/.test(page.url.pathname));
  readonly mobileOpen = $derived(Boolean(this.owner && page.state.assistantOwner === this.owner));
  readonly open = $derived(Boolean(this.owner && this.eligible && (this.narrow.current ? this.mobileOpen : this.expanded)));
  production = $state<{ id: string; title: string } | null>(null);
  private opener: HTMLElement | null = null;
  private mobileHistoryPath: string | null = null;

  authorize(user: CurrentUser | null) {
    const owner = user?.platformRole === "SUPER_ADMIN" ? user.id : null;
    if (this.owner === owner) return;
    this.owner = owner;
    this.expanded = false;
    this.mobileHistoryPath = null;
    this.largeText = true;
    if (owner) {
      try { this.expanded = localStorage.getItem(preferenceKey(owner)) === "true"; } catch { /* storage is optional */ }
      try { this.largeText = localStorage.getItem(`artbridge.assistant.largeText.${owner}`) !== "false"; } catch { /* storage is optional */ }
    }
  }

  toggleTextSize() {
    this.largeText = !this.largeText;
    if (this.owner) {
      try { localStorage.setItem(`artbridge.assistant.largeText.${this.owner}`, String(this.largeText)); } catch { /* storage is optional */ }
    }
  }

  toggle(trigger: HTMLElement) {
    if (!this.owner || !this.eligible) return;
    this.opener = trigger;
    if (this.narrow.current) {
      if (!this.mobileOpen) this.openMobile();
      else this.close();
    } else {
      this.setExpanded(!this.expanded);
    }
  }

  show(trigger?: HTMLElement) {
    if (!this.owner || !this.eligible) return;
    if (trigger) this.opener = trigger;
    if (this.narrow.current) {
      if (!this.mobileOpen) this.openMobile();
    } else this.setExpanded(true);
  }

  close() {
    const ownMobileEntry = this.narrow.current && this.mobileOpen && this.mobileHistoryPath === page.url.href;
    this.setExpanded(false);
    this.mobileHistoryPath = null;
    if (ownMobileEntry) {
      history.back();
    } else {
      this.restoreFocus();
    }
  }

  private openMobile() {
    this.mobileHistoryPath = page.url.href;
    pushState("", { ...page.state, assistantOwner: this.owner ?? undefined });
  }

  restoreFocus() {
    void tick().then(() => {
      const trigger = this.opener?.isConnected ? this.opener : document.querySelector<HTMLElement>('[aria-controls="production-assistant"]');
      trigger?.focus({ preventScroll: true });
    });
  }

  private setExpanded(value: boolean) {
    this.expanded = value;
    // 큰 화면에서 닫아도 작은 화면의 열림 기록이 남지 않게 한다.
    // 새로고침으로 복원한 창은 이전 페이지로 이동하지 않고 현재 기록만 닫는다.
    if (!value && this.owner && page.state.assistantOwner === this.owner) {
      replaceState("", { ...page.state, assistantOwner: undefined });
    }
    if (!value) this.mobileHistoryPath = null;
    if (this.owner) {
      try { localStorage.setItem(preferenceKey(this.owner), String(value)); } catch { /* works without persistence */ }
    }
  }
}

export function provideAssistantPanel() { return setContext(key, new AssistantPanel()); }
export function useAssistantPanel() { return getContext<AssistantPanel>(key); }
