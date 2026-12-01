<script lang="ts">
  import { onMount } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import { ApiError, apiRequest } from "$lib/api/client";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import AiSettingsNav from "$lib/components/admin/ai-settings-nav.svelte";
  import SettingsSection from "$lib/components/admin/settings-section.svelte";
  import { Button } from "$lib/components/ui/button";
  import { useAssistantPanel } from "$lib/components/assistant/panel.svelte";
  import { ConfirmDialog } from "$lib/components/ui/confirm-dialog";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { FormField } from "$lib/components/ui/form-field";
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
  type Probe = { ok: boolean; latencyMs: number | null; error: string | null; checks?: { response: boolean; tools: boolean; structured: boolean } };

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
  <AiSettingsNav />
  <PageHeader title="AI 연결 설정" />

  {#if !connection}
    {#if busy}<LoadingBlock lines={5} />
    {:else}<ErrorPanel title="AI 설정을 불러오지 못했어요" message={error} onRetry={() => load()} />{/if}
  {:else}
    {@const current = connection}
    <SettingsSection id="current-ai" title="현재 사용 중인 연결">
      {#snippet status()}
        <StatusBadge tone={current.source === "none" ? "warning" : "neutral"}>
          {current.source === "admin" ? "관리자 설정 사용 중" : current.source === "environment" ? "서버 기본 설정 사용 중" : "연결 정보 없음"}
        </StatusBadge>
      {/snippet}
      {#if connection.hasApiKey}
        <dl class="grid min-w-0 gap-2 text-sm [overflow-wrap:anywhere] sm:gap-3">
          <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">모델 ID</dt><dd class="font-medium">{connection.model}</dd></div>
          <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">연결 주소</dt><dd>{connection.baseUrl}</dd></div>
          {#if connection.updatedAt}
            <div class="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">최근 저장</dt><dd><time datetime={connection.updatedAt}>{formatDateTime(connection.updatedAt)}</time></dd></div>
          {/if}
        </dl>
      {:else}
        <p class="text-muted-foreground text-sm leading-6">아래에서 공급자 정보를 입력하고 응답을 확인해 주세요.</p>
      {/if}
    </SettingsSection>

    <form aria-label="AI 연결 정보" aria-busy={busy !== null} class="grid min-w-0 gap-6"
      onsubmit={(event) => { event.preventDefault(); void submit("save"); }}>
      <SettingsSection id="provider" title="공급자" description="OpenAI 호환 API를 연결할 수 있어요. 공연 정보와 대본을 맡길 수 있는 공급자를 사용해 주세요.">
        <FormField label="연결 주소 (필수)" for="ai-base-url" hint="공급자가 안내한 공개 HTTPS 기본 주소를 입력해 주세요. 요청 경로는 서버에서 붙여요.">
          <Input id="ai-base-url" type="url" inputmode="url" bind:value={baseUrl} oninput={clearResult} maxlength={512} required
            class="h-11 min-w-0 text-base" placeholder="https://provider.example/v1" autocomplete="off" spellcheck="false"
            aria-describedby="ai-base-url-hint" disabled={busy !== null} />
        </FormField>
        <FormField label="모델 ID (필수)" for="ai-model" hint="공급자 화면에 표시된 모델 ID를 그대로 입력해 주세요. AI 도우미와 큐시트 자동 연결에는 도구 호출을 지원하는 모델이 필요해요.">
          <Input id="ai-model" bind:value={model} oninput={clearResult} maxlength={200} required
            class="h-11 min-w-0 text-base" autocomplete="off" spellcheck="false" aria-describedby="ai-model-hint" disabled={busy !== null} />
        </FormField>
      </SettingsSection>

      <SettingsSection id="credential" title="인증">
        <FormField label={`API 키${needsApiKey ? " (필수)" : ""}`} for="ai-api-key"
          hint={`${needsApiKey ? "이 공급자에서 발급한 키를 입력해 주세요." : "키를 바꿀 때만 입력해 주세요."} 키는 암호화해 저장하고 입력란은 비워 둬요.`}>
          <Input id="ai-api-key" type="password" bind:value={apiKey} oninput={clearResult} maxlength={2048} required={needsApiKey}
            class="h-11 min-w-0 text-base" autocomplete="new-password" autocapitalize="off" spellcheck="false"
            aria-describedby="ai-api-key-hint" disabled={busy !== null} />
        </FormField>
      </SettingsSection>

      <SettingsSection id="check" title="연결 확인">
        <div class="grid gap-1 text-sm [overflow-wrap:anywhere]">
          {#if busy === "test"}
            <p role="status" class="text-muted-foreground">모델의 응답과 업무 기능을 확인하고 있어요. 최대 45초 정도 걸릴 수 있어요.</p>
          {:else if probe?.ok}
            <p role="status" class="text-success font-medium">모델 응답과 업무 기능을 확인했어요 ({((probe.latencyMs ?? 0) / 1000).toFixed(1)}초).{dirty ? " 이 연결을 사용하려면 저장해 주세요." : ""}</p>
          {:else if probe}
            <p role="alert" class="text-destructive">{probe.error || "모델이 응답하지 않았어요. 연결 정보를 확인해 주세요."}</p>
          {:else}
            <p class="text-muted-foreground leading-6">실제 공연 자료를 보내지 않고 모델 응답, 업무 도구 호출, 답변 형식을 확인해요. 확인 요청은 공급자의 사용량에 포함될 수 있어요.</p>
          {/if}
          {#if probe?.checks}
            <ul class="mt-2 grid gap-1" aria-label="모델 기능 점검 결과">
              <li>모델 응답: {probe.checks.response ? "확인했어요" : "확인하지 못했어요"}</li>
              <li>업무 도구 호출: {probe.checks.tools ? "확인했어요" : "확인하지 못했어요"}</li>
              <li>답변 형식: {probe.checks.structured ? "확인했어요" : "확인하지 못했어요"}</li>
            </ul>
          {/if}
        </div>

        {#if error}
          <p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]">{error}</p>
          {#if conflict}<div><Button type="button" variant="outline" size="touch" disabled={busy !== null} onclick={() => load(true)}>최신 설정 불러오기</Button></div>{/if}
        {/if}
        {#if feedback}
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border p-3">
            <p role="status" class="text-sm leading-6">{feedback}</p>
            {#if connection.source === "admin" && !dirty}
              <Button type="button" variant="outline" size="touch" onclick={(event) => assistant.show(event.currentTarget)}>AI 도우미 열기</Button>
            {/if}
          </div>
        {/if}

        {#snippet footer()}
          <div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" size="touch" disabled={!ready || busy !== null || conflict} onclick={() => submit("test")}>
              {busy === "test" ? "연결 확인 중…" : "연결 확인"}
            </Button>
            <Button type="submit" size="touch" disabled={!dirty || !ready || busy !== null || conflict}>
              {busy === "save" ? "저장 중…" : "AI 설정 저장"}
            </Button>
          </div>
        {/snippet}
      </SettingsSection>
    </form>

    {#if connection.source === "admin"}
      <SettingsSection id="restore" title="서버 기본 설정" description="서버 기본 설정의 연결을 다시 쓰려면 저장한 관리자 설정을 삭제할 수 있어요.">
        <div>
          <Button type="button" variant="outline" size="touch" disabled={busy !== null || conflict} onclick={restore}>
            {busy === "restore" ? "되돌리는 중…" : "서버 기본 설정으로 되돌리기"}
          </Button>
        </div>
      </SettingsSection>
    {/if}
  {/if}
</AdminPage>

<ConfirmDialog bind:this={confirm} />
