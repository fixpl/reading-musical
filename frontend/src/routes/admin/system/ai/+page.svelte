<script lang="ts">
  import { onMount } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import { ApiError, apiRequest } from "$lib/api/client";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import { Button } from "$lib/components/ui/button";
  import { useAssistantPanel } from "$lib/components/assistant/panel.svelte";
  import { ConfirmDialog } from "$lib/components/ui/confirm-dialog";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { Input } from "$lib/components/ui/input";
  import { LoadingBlock } from "$lib/components/ui/loading-block";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { StatusBadge } from "$lib/components/ui/status-badge";
  import { formatDateTime } from "$lib/domain/labels";

  type Connection = {
    source: "admin" | "environment" | "none";
    baseUrl: string;
    model: string;
    hasApiKey: boolean;
    revision: string | null;
    updatedAt: string | null;
  };
  type Probe = { ok: boolean; latencyMs: number | null; error: string | null };

  const path = "/admin/ai-connection";
  const session = captureSession();
  const assistant = useAssistantPanel();
  let connection = $state<Connection | null>(null);
  let baseUrl = $state("");
  let model = $state("");
  let apiKey = $state("");
  let busy = $state<"load" | "save" | "test" | "restore" | null>("load");
  let feedback = $state("");
  let error = $state("");
  let conflict = $state(false);
  let probe = $state<Probe | null>(null);
  let confirm = $state<ConfirmDialog>();
  const address = $derived(baseUrl.trim().replace(/\/+$/, ""));
  const needsApiKey = $derived(connection?.source !== "admin" || address !== connection.baseUrl);
  const dirty = $derived(Boolean(connection && (address !== connection.baseUrl || model.trim() !== connection.model || apiKey)));
  const ready = $derived(Boolean(connection && baseUrl.trim() && model.trim() && (!needsApiKey || apiKey.trim())));

  beforeNavigate(({ cancel, willUnload }) => {
    if (busy === "save" || busy === "restore") { cancel(); return; }
    if (dirty && (willUnload || !window.confirm("저장하지 않은 내용이 있어요. 이동할까요?"))) cancel();
  });

  function sync(value: Connection) {
    connection = value;
    baseUrl = value.baseUrl;
    model = value.model;
    apiKey = "";
  }

  function showError(cause: unknown) {
    if (!isCurrentSession(session)) return;
    conflict = cause instanceof ApiError && cause.status === 409;
    error = cause instanceof Error && cause.message ? cause.message : "AI 설정 요청을 처리하지 못했어요. 다시 시도해 주세요.";
  }

  async function load(keepDraft = false) {
    busy = "load";
    error = "";
    feedback = "";
    probe = null;
    try {
      const value = await apiRequest<Connection>(path, { session });
      if (!isCurrentSession(session)) return;
      if (keepDraft) {
        connection = value;
        apiKey = "";
        feedback = "최신 설정을 불러왔어요. 아래에 남은 주소와 모델을 확인해 주세요.";
      } else {
        sync(value);
      }
      conflict = false;
    } catch (cause) {
      showError(cause);
    } finally {
      busy = null;
    }
  }

  function clearResult() {
    feedback = "";
    probe = null;
    if (!conflict) error = "";
  }

  async function submit(action: "save" | "test") {
    if (!connection || !ready || busy || conflict) return;
    clearResult();
    busy = action;
    const body = JSON.stringify({
      revision: connection.revision,
      baseUrl: address,
      model: model.trim(),
      apiKey: apiKey.trim() || undefined
    });
    try {
      if (action === "test") {
        probe = await apiRequest<Probe>(`${path}/test`, { method: "POST", body, session });
      } else {
        sync(await apiRequest<Connection>(path, { method: "PUT", body, session }));
        feedback = "AI 연결 설정을 저장했어요. 이제 이 모델을 사용해요.";
      }
    } catch (cause) {
      showError(cause);
    } finally {
      busy = null;
    }
  }

  async function restore() {
    if (!connection?.revision || busy || conflict || !confirm) return;
    const revision = connection.revision;
    const result = await confirm.ask({
      title: "서버 기본 설정으로 되돌릴까요?",
      description: "관리자 화면에 저장된 API 키가 삭제돼요. 서버 기본 설정에 연결 정보가 없으면 AI 기능이 중지돼요.",
      confirmLabel: "설정 되돌리기",
      destructive: true
    });
    if (!result.confirmed || !isCurrentSession(session)) return;
    clearResult();
    busy = "restore";
    try {
      sync(await apiRequest<Connection>(`${path}/restore`, { method: "POST", body: JSON.stringify({ revision }), session }));
      feedback = connection?.source === "environment"
        ? "서버 기본 설정의 연결로 돌아왔어요."
        : "저장한 관리자 설정을 삭제했어요. 현재 사용할 연결이 없어요.";
    } catch (cause) {
      showError(cause);
    } finally {
      busy = null;
    }
  }

  onMount(() => { void load(); });
</script>

<AdminPage narrow>
  <PageHeader title="AI 연결 설정" description="대본 분석과 AI 도우미에서 사용할 모델을 관리해요.">
    {#snippet actions()}<Button href="/admin/system" variant="outline" size="touch">시스템 점검</Button>{/snippet}
  </PageHeader>

  {#if !connection}
    {#if busy}<LoadingBlock lines={5} />
    {:else}<ErrorPanel title="AI 설정을 불러오지 못했어요" message={error} onRetry={() => load()} />{/if}
  {:else}
    <section aria-labelledby="current-ai" class="bg-card grid min-w-0 gap-4 rounded-xl border p-4 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="current-ai" class="text-base font-semibold">현재 사용 중인 연결</h2>
        <StatusBadge tone={connection.source === "none" ? "warning" : "neutral"}>
          {connection.source === "admin" ? "관리자 설정 사용 중" : connection.source === "environment" ? "서버 기본 설정 사용 중" : "연결 정보 없음"}
        </StatusBadge>
      </div>
      {#if connection.hasApiKey}
        <dl class="grid min-w-0 gap-2 border-t pt-3 text-sm [overflow-wrap:anywhere] sm:gap-3">
          <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">모델 ID</dt><dd class="font-medium">{connection.model}</dd></div>
          <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">연결 주소</dt><dd>{connection.baseUrl}</dd></div>
          {#if connection.updatedAt}
            <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">최근 저장</dt><dd><time datetime={connection.updatedAt}>{formatDateTime(connection.updatedAt)}</time></dd></div>
          {/if}
        </dl>
      {:else}
        <p class="text-muted-foreground text-sm leading-6">아래에서 공급자 정보를 입력하고 응답을 확인해 주세요.</p>
      {/if}
    </section>

    <form aria-label="AI 연결 정보" aria-busy={busy !== null} class="bg-card min-w-0 space-y-5 rounded-xl border p-4 sm:p-5"
      onsubmit={(event) => { event.preventDefault(); void submit("save"); }}>
      <div class="space-y-1">
        <h2 class="text-base font-semibold">연결 정보 입력</h2>
        <p class="text-muted-foreground text-sm leading-6">OpenAI 호환 API를 연결할 수 있어요. 공연 정보와 대본을 맡길 수 있는 공급자를 사용해 주세요.</p>
      </div>

      <div class="grid gap-1.5">
        <label for="ai-base-url" class="text-sm font-medium">연결 주소 (필수)</label>
        <Input id="ai-base-url" type="url" inputmode="url" bind:value={baseUrl} oninput={clearResult} maxlength={512} required
          class="h-11 min-w-0 text-base" placeholder="https://provider.example/v1" autocomplete="off" spellcheck="false"
          aria-describedby="ai-base-url-help" disabled={busy !== null} />
        <p id="ai-base-url-help" class="text-muted-foreground text-xs leading-5">공급자가 안내한 공개 HTTPS 기본 주소를 입력해 주세요. 요청 경로는 서버에서 붙여요.</p>
      </div>

      <div class="grid gap-1.5">
        <label for="ai-model" class="text-sm font-medium">모델 ID (필수)</label>
        <Input id="ai-model" bind:value={model} oninput={clearResult} maxlength={200} required
          class="h-11 min-w-0 text-base" autocomplete="off" spellcheck="false" aria-describedby="ai-model-help" disabled={busy !== null} />
        <p id="ai-model-help" class="text-muted-foreground text-xs leading-5">공급자 화면에 표시된 모델 ID를 그대로 입력해 주세요. AI 도우미와 큐시트 자동 연결에는 도구 호출을 지원하는 모델이 필요해요.</p>
      </div>

      <div class="grid gap-1.5">
        <label for="ai-api-key" class="text-sm font-medium">API 키{needsApiKey ? " (필수)" : ""}</label>
        <Input id="ai-api-key" type="password" bind:value={apiKey} oninput={clearResult} maxlength={2048} required={needsApiKey}
          class="h-11 min-w-0 text-base" autocomplete="new-password" autocapitalize="off" spellcheck="false"
          aria-describedby="ai-api-key-help" disabled={busy !== null} />
        <p id="ai-api-key-help" class="text-muted-foreground text-xs leading-5">
          {needsApiKey ? "이 공급자에서 발급한 키를 입력해 주세요." : "키를 바꿀 때만 입력해 주세요."}
          키는 암호화해 저장하고 입력란은 비워 둬요.
        </p>
      </div>

      {#if error}
        <p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]">{error}</p>
        {#if conflict}<Button type="button" variant="outline" size="touch" disabled={busy !== null} onclick={() => load(true)}>최신 설정 불러오기</Button>{/if}
      {/if}
      {#if feedback}
        <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border p-3">
          <p role="status" class="text-sm leading-6">{feedback}</p>
          {#if connection.source === "admin" && !dirty}
            <Button variant="outline" size="touch" onclick={(event) => assistant.show(event.currentTarget)}>AI 도우미 열기</Button>
          {/if}
        </div>
      {/if}
      <div class="grid min-w-0 gap-3 border-t pt-4">
        <div class="grid gap-1 [overflow-wrap:anywhere]">
          <h3 class="text-sm font-medium">입력값 연결 확인</h3>
          {#if busy === "test"}
            <p role="status" class="text-muted-foreground text-sm">입력한 모델의 응답을 기다리고 있어요.</p>
          {:else if probe?.ok}
            <p role="status" class="text-success text-sm font-medium">입력한 모델이 응답했어요 ({((probe.latencyMs ?? 0) / 1000).toFixed(1)}초).{dirty ? " 이 연결을 사용하려면 저장해 주세요." : ""}</p>
          {:else if probe}
            <p role="alert" class="text-destructive text-sm">{probe.error || "모델이 응답하지 않았어요. 연결 정보를 확인해 주세요."}</p>
          {:else}
            <p class="text-muted-foreground text-sm leading-6">설정을 바꾸기 전에 짧은 요청으로 모델 응답을 확인할 수 있어요.</p>
          {/if}
        </div>
        <div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" size="touch" disabled={!ready || busy !== null || conflict} onclick={() => submit("test")}>
            {busy === "test" ? "연결 확인 중…" : "연결 확인"}
          </Button>
          <Button type="submit" size="touch" disabled={!dirty || !ready || busy !== null || conflict}>
            {busy === "save" ? "저장 중…" : "AI 설정 저장"}
          </Button>
        </div>
      </div>
    </form>

    {#if connection.source === "admin"}
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 sm:p-5">
        <p class="text-muted-foreground text-sm leading-6">서버 기본 설정의 연결을 다시 쓰려면 저장한 관리자 설정을 삭제할 수 있어요.</p>
        <Button variant="outline" size="touch" disabled={busy !== null || conflict} onclick={restore}>
          {busy === "restore" ? "되돌리는 중…" : "서버 기본 설정으로 되돌리기"}
        </Button>
      </div>
    {/if}
  {/if}
</AdminPage>

<ConfirmDialog bind:this={confirm} />
