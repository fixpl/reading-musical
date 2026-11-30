import { getContext, setContext, tick } from "svelte";
import { page } from "$app/state";
import { pushState } from "$app/navigation";
import { IsMobile } from "$lib/hooks/is-mobile.svelte";
import type { CurrentUser } from "$lib/api/auth";

const key = Symbol("assistant-panel");
const preferenceKey = (account: string) => `artbridge.assistant.expanded.${account}`;

class AssistantPanel {
  owner = $state<string | null>(null);
  expanded = $state(false);
  readonly narrow = new IsMobile(1200);
  readonly eligible = $derived(/^\/admin(?:\/|$)|^\/app\/p\/[^/]+(?:\/|$)/.test(page.url.pathname));
  readonly mobileOpen = $derived(Boolean(this.owner && page.state.assistantOwner === this.owner));
  readonly open = $derived(Boolean(this.owner && this.eligible && (this.narrow.current ? this.mobileOpen : this.expanded)));
  production = $state<{ id: string; title: string } | null>(null);
  private opener: HTMLElement | null = null;

  authorize(user: CurrentUser | null) {
    const owner = user?.platformRole === "SUPER_ADMIN" ? user.id : null;
    if (this.owner === owner) return;
    this.owner = owner;
    this.expanded = false;
    if (owner) {
      try { this.expanded = localStorage.getItem(preferenceKey(owner)) === "true"; } catch { /* storage is optional */ }
    }
  }

  toggle(trigger: HTMLElement) {
    if (!this.owner || !this.eligible) return;
    this.opener = trigger;
    if (this.narrow.current) {
      if (!this.mobileOpen) pushState("", { ...page.state, assistantOwner: this.owner });
      else this.close();
    } else {
      this.setExpanded(!this.expanded);
    }
  }

  show(trigger?: HTMLElement) {
    if (!this.owner || !this.eligible) return;
    if (trigger) this.opener = trigger;
    if (this.narrow.current) {
      if (!this.mobileOpen) pushState("", { ...page.state, assistantOwner: this.owner });
    } else this.setExpanded(true);
  }

  close() {
    if (this.narrow.current && this.mobileOpen) {
      history.back();
    } else {
      this.setExpanded(false);
      this.restoreFocus();
    }
  }

  restoreFocus() {
    void tick().then(() => {
      const trigger = this.opener?.isConnected ? this.opener : document.querySelector<HTMLElement>('[aria-controls="production-assistant"]');
      trigger?.focus({ preventScroll: true });
    });
  }

  private setExpanded(value: boolean) {
    this.expanded = value;
    if (this.owner) {
      try { localStorage.setItem(preferenceKey(this.owner), String(value)); } catch { /* works without persistence */ }
    }
  }
}

export function provideAssistantPanel() { return setContext(key, new AssistantPanel()); }
export function useAssistantPanel() { return getContext<AssistantPanel>(key); }
