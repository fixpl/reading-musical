<script lang="ts">
  import { onMount } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import ShieldCheck from "@lucide/svelte/icons/shield-check";
  import { ApiError, apiRequest } from "$lib/api/client";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import AiSettingsNav from "$lib/components/admin/ai-settings-nav.svelte";
  import SettingsSection from "$lib/components/admin/settings-section.svelte";
  import { Button } from "$lib/components/ui/button";
  import { ConfirmDialog } from "$lib/components/ui/confirm-dialog";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { FormField } from "$lib/components/ui/form-field";
  import { LoadingBlock } from "$lib/components/ui/loading-block";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { StatusBadge } from "$lib/components/ui/status-badge";
  import { Textarea } from "$lib/components/ui/textarea";
  import { formatDateTime } from "$lib/domain/labels";

  // 내장 지침 본문은 서버 밖으로 나오지 않아요. 이 화면은 기관에 맞는 "추가 지침"만 다뤄요.
  type Prompt = {
    key: string; title: string; usedIn: string; description: string; editable: boolean;
    extra: string; hasExtra: boolean; updatedAt: string | null; limit: number;
  };
  type Snapshot = { revision: string | null; items: Prompt[] };
  type Notice = { key: string; tone: "ok" | "error"; text: string };

  const path = "/admin/ai-prompts";
  const session = captureSession();
  let snapshot = $state<Snapshot | null>(null);
  let drafts = $state<Record<string, string>>({});
  let busy = $state<string | null>("load");
  let notice = $state<Notice | null>(null);
  let conflict = $state(false);
  let loadError = $state("");
  let confirm = $state<ConfirmDialog>();

  const draftOf = (item: Prompt) => drafts[item.key] ?? item.extra;
  const dirty = (item: Prompt) => item.editable && draftOf(item) !== item.extra;
  const anyDirty = $derived(Boolean(snapshot?.items.some(dirty)));
  /** 다른 지침에서 수정 중인 내용은 저장·삭제 뒤에도 지우지 않는다. */
  const pendingOthers = (except: string) => Object.fromEntries(
    (snapshot?.items ?? []).filter((other) => other.key !== except && dirty(other)).map((other) => [other.key, drafts[other.key]])
  );

  beforeNavigate(({ cancel, willUnload }) => {
    if (busy && busy !== "load") { cancel(); return; }
    if (anyDirty && (willUnload || !window.confirm("저장하지 않은 추가 지침이 있어요. 이동할까요?"))) cancel();
  });

  function adopt(value: Snapshot, keepDrafts = false) {
    const previous = drafts;
    snapshot = value;
    drafts = Object.fromEntries(value.items.map((item) => [item.key, keepDrafts && previous[item.key] !== undefined ? previous[item.key] : item.extra]));
  }

  async function load(keepDrafts = false) {
    busy = "load";
    loadError = "";
    try {
      const value = await apiRequest<Snapshot>(path, { session });
      if (!isCurrentSession(session)) return;
      adopt(value, keepDrafts);
      conflict = false;
      if (keepDrafts) notice = { key: "", tone: "ok", text: "최신 내용을 불러왔어요. 수정하던 내용은 그대로 남겨 두었어요." };
    } catch (cause) {
      if (isCurrentSession(session)) loadError = cause instanceof Error && cause.message ? cause.message : "AI 작업 지침을 불러오지 못했어요.";
    } finally {
      busy = null;
    }
  }

  function fail(key: string, cause: unknown) {
    if (!isCurrentSession(session)) return;
    conflict = cause instanceof ApiError && cause.status === 409;
    notice = { key, tone: "error", text: cause instanceof Error && cause.message ? cause.message : "요청을 처리하지 못했어요. 다시 시도해 주세요." };
  }

  async function save(item: Prompt) {
    if (!snapshot || busy || conflict) return;
    const pending = pendingOthers(item.key);
    busy = item.key;
    notice = null;
    try {
      const value = await apiRequest<Snapshot>(`${path}/${item.key}`, {
        method: "PUT", session, body: JSON.stringify({ revision: snapshot.revision, content: draftOf(item) })
      });
      if (!isCurrentSession(session)) return;
      adopt(value);
      Object.assign(drafts, pending);
      notice = { key: item.key, tone: "ok", text: "저장했어요. 다음 AI 작업부터 적용돼요." };
    } catch (cause) {
      fail(item.key, cause);
    } finally {
      busy = null;
    }
  }

  async function clear(item: Prompt) {
    if (!snapshot || busy || conflict || !confirm) return;
    const answer = await confirm.ask({
      title: `‘${item.title}’ 추가 지침을 지울까요?`,
      description: "저장한 추가 지침이 지워지고 기본 지침만 사용해요. 지운 내용은 복구할 수 없어요.",
      confirmLabel: "추가 지침 지우기",
      destructive: true
    });
    if (!answer.confirmed || !isCurrentSession(session)) return;
    const pending = pendingOthers(item.key);
    busy = item.key;
    notice = null;
    try {
      adopt(await apiRequest<Snapshot>(`${path}/${item.key}/reset`, { method: "POST", session, body: JSON.stringify({ revision: snapshot.revision }) }));
      Object.assign(drafts, pending);
      notice = { key: item.key, tone: "ok", text: "추가 지침을 지웠어요." };
    } catch (cause) {
      fail(item.key, cause);
    } finally {
      busy = null;
    }
  }

  function discard(item: Prompt) { drafts[item.key] = item.extra; notice = null; }

  onMount(() => { void load(); });
</script>

<AdminPage narrow>
  <AiSettingsNav />
  <PageHeader title="AI 작업 지침" />

  {#if !snapshot}
    {#if busy}<LoadingBlock lines={6} />{:else}<ErrorPanel title="AI 작업 지침을 불러오지 못했어요" message={loadError} onRetry={() => load()} />{/if}
  {:else}
    <div class="bg-muted/50 flex items-start gap-3 rounded-xl border p-4 text-sm leading-6">
      <ShieldCheck aria-hidden="true" class="text-primary mt-0.5 size-5 shrink-0" />
      <p>기본 지침은 보안을 위해 화면에 표시되지 않아요. 아래 추가 지침은 기본 지침 뒤에 붙어서 쓰이고, 응답 형식과 안전 규칙은 바꾸지 못해요.</p>
    </div>

    {#each snapshot.items as item (item.key)}
      {@const value = draftOf(item)}
      {@const changed = dirty(item)}
      <SettingsSection id={`prompt-${item.key}`} title={item.title} description={item.description} showFooter={item.editable}>
        {#snippet status()}
          {#if !item.editable}<StatusBadge tone="neutral">기관 안내는 따로 관리</StatusBadge>
          {:else if changed}<StatusBadge tone="warning">저장 전</StatusBadge>
          {:else if item.hasExtra}<StatusBadge tone="info">추가 지침 사용 중</StatusBadge>
          {:else}<StatusBadge tone="neutral">기본 지침만 사용</StatusBadge>{/if}
        {/snippet}

        <p class="text-muted-foreground text-xs leading-5">쓰이는 곳 · {item.usedIn}</p>

        {#if item.editable}
          <FormField label="추가 지침" for={`extra-${item.key}`} hint={item.hasExtra && item.updatedAt ? `최근 저장 ${formatDateTime(item.updatedAt)}` : "기관의 용어나 선호를 한두 문장으로 적어 주세요. 비워 두면 기본 지침만 써요."}>
            <Textarea id={`extra-${item.key}`} bind:value={drafts[item.key]} disabled={busy === item.key} rows={5} maxlength={item.limit + 500} spellcheck="false"
              class="min-h-32 text-sm leading-6" oninput={() => { if (notice?.key === item.key) notice = null; }} />
          </FormField>
          <p class={["text-xs", value.length > item.limit ? "text-destructive font-medium" : "text-muted-foreground"]} aria-live="polite">
            {value.length.toLocaleString("ko-KR")} / {item.limit.toLocaleString("ko-KR")}자
          </p>
        {:else}
          <div><Button href="/admin/system/assistant" variant="outline" size="touch">도우미 안내·설정 열기</Button></div>
        {/if}

        {#snippet footer()}
          <div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" size="touch" disabled={busy !== null || !item.hasExtra || conflict} onclick={() => clear(item)}>추가 지침 지우기</Button>
            <Button type="button" variant="outline" size="touch" disabled={busy !== null || !changed} onclick={() => discard(item)}>수정 취소</Button>
            <Button type="button" size="touch" disabled={busy !== null || !changed || conflict || value.length > item.limit || !value.trim()} onclick={() => save(item)}>
              {busy === item.key ? "저장 중…" : "추가 지침 저장"}
            </Button>
          </div>
          {#if notice && notice.key === item.key}
            <p role={notice.tone === "error" ? "alert" : "status"} class={notice.tone === "error" ? "text-destructive text-sm [overflow-wrap:anywhere]" : "text-success text-sm"}>{notice.text}</p>
            {#if conflict && notice.tone === "error"}<div><Button type="button" variant="outline" size="touch" disabled={busy !== null} onclick={() => load(true)}>최신 내용 불러오기</Button></div>{/if}
          {/if}
        {/snippet}
      </SettingsSection>
    {/each}
    {#if notice && notice.key === ""}<p role="status" class="text-sm">{notice.text}</p>{/if}
  {/if}
</AdminPage>

<ConfirmDialog bind:this={confirm} />
