<script lang="ts">
  import { onMount } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import { ApiError, apiRequest } from "$lib/api/client";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import SettingsNav from "$lib/components/admin/settings-nav.svelte";
  import SettingsSection from "$lib/components/admin/settings-section.svelte";
  import { Button } from "$lib/components/ui/button";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { FormField } from "$lib/components/ui/form-field";
  import { Input } from "$lib/components/ui/input";
  import { LoadingBlock } from "$lib/components/ui/loading-block";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { StatusBadge } from "$lib/components/ui/status-badge";
  import { formatDateTime } from "$lib/domain/labels";

  type MailSettings = {
    source: "admin" | "environment" | "none";
    fromEmail: string;
    replyTo: string;
    hasApiKey: boolean;
    revision: string | null;
    updatedAt: string | null;
    applied: boolean;
    sendingEnabled: boolean;
  };
  type TestResult = { ok: boolean; error: string | null; latencyMs?: number | null; sentTo?: string };

  const path = "/admin/mail-settings";
  const session = captureSession();
  let settings = $state<MailSettings | null>(null);
  let fromEmail = $state("");
  let replyTo = $state("");
  let apiKey = $state("");
  let busy = $state<"load" | "save" | "test" | null>("load");
  let feedback = $state("");
  let error = $state("");
  let conflict = $state(false);
  let result = $state<TestResult | null>(null);

  // 저장한 설정이 없으면(환경변수를 쓰는 중이어도) 처음 저장할 때 키를 입력해야 해요.
  const needsApiKey = $derived(settings?.source !== "admin");
  const dirty = $derived(Boolean(settings && (fromEmail.trim() !== settings.fromEmail || replyTo.trim() !== settings.replyTo || apiKey)));
  const ready = $derived(Boolean(settings && fromEmail.trim() && (!needsApiKey || apiKey.trim())));

  beforeNavigate(({ cancel, willUnload }) => {
    if (busy === "save") { cancel(); return; }
    if (dirty && (willUnload || !window.confirm("저장하지 않은 내용이 있어요. 이동할까요?"))) cancel();
  });

  function sync(value: MailSettings) {
    settings = value;
    fromEmail = value.fromEmail;
    replyTo = value.replyTo;
    apiKey = "";
  }

  function showError(cause: unknown) {
    if (!isCurrentSession(session)) return;
    conflict = cause instanceof ApiError && cause.status === 409;
    error = cause instanceof Error && cause.message ? cause.message : "메일 설정 요청을 처리하지 못했어요. 다시 시도해 주세요.";
  }

  function clearResult() {
    feedback = "";
    result = null;
    if (!conflict) error = "";
  }

  async function load(keepDraft = false) {
    busy = "load";
    error = "";
    feedback = "";
    result = null;
    try {
      const value = await apiRequest<MailSettings>(path, { session });
      if (!isCurrentSession(session)) return;
      if (keepDraft) {
        settings = value;
        apiKey = "";
        feedback = "최신 설정을 불러왔어요. 아래에 남은 주소를 확인해 주세요.";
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

  async function submit(action: "save" | "test") {
    if (!settings || !ready || busy || conflict) return;
    clearResult();
    busy = action;
    const body = JSON.stringify({
      revision: settings.revision,
      fromEmail: fromEmail.trim(),
      ...(replyTo.trim() ? { replyTo: replyTo.trim() } : {}),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {})
    });
    try {
      if (action === "test") {
        result = await apiRequest<TestResult>(`${path}/test`, { method: "POST", body, session });
      } else {
        sync(await apiRequest<MailSettings>(path, { method: "PUT", body, session }));
        feedback = "메일 설정을 저장했어요. 다음 발송부터 이 설정을 사용해요.";
      }
    } catch (cause) {
      showError(cause);
    } finally {
      busy = null;
    }
  }

  onMount(() => { void load(); });
</script>

<AdminPage narrow>
  <SettingsNav />
  <PageHeader title="메일 발송 설정" />

  {#if !settings}
    {#if busy}<LoadingBlock lines={5} />
    {:else}<ErrorPanel title="메일 설정을 불러오지 못했어요" message={error} onRetry={() => load()} />{/if}
  {:else}
    {@const current = settings}
    <SettingsSection id="current-mail" title="현재 사용 중인 설정">
      {#snippet status()}
        <StatusBadge tone={current.source === "none" || !current.sendingEnabled ? "warning" : "neutral"}>
          {!current.sendingEnabled ? "발송 일시 중지" : current.source === "admin" ? "관리자 설정 사용 중" : current.source === "environment" ? "서버 설정 사용 중" : "설정 없음"}
        </StatusBadge>
      {/snippet}
      {#if current.hasApiKey}
        <dl class="grid min-w-0 gap-2 text-sm [overflow-wrap:anywhere] sm:gap-3">
          <div class="grid grid-cols-[6rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">보내는 주소</dt><dd>{current.fromEmail}</dd></div>
          {#if current.replyTo}<div class="grid grid-cols-[6rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">답장 받을 주소</dt><dd>{current.replyTo}</dd></div>{/if}
          {#if current.updatedAt}
            <div class="grid grid-cols-[6rem_minmax(0,1fr)] gap-2"><dt class="text-muted-foreground">최근 저장</dt><dd><time datetime={current.updatedAt}>{formatDateTime(current.updatedAt)}</time></dd></div>
          {/if}
        </dl>
      {:else}
        <p class="text-muted-foreground text-sm leading-6">아래에서 Resend 정보를 입력하고 테스트 메일을 확인해 주세요. 설정하기 전에는 회원가입 인증 메일과 안내 메일이 나가지 않아요.</p>
      {/if}
      {#if current.source === "admin" && !current.applied}
        <p class="text-muted-foreground text-sm leading-6">이 서버는 개발 환경이라 저장한 설정으로 실제 메일을 보내지 않아요. 운영 서버에서만 적용돼요.</p>
      {/if}
    </SettingsSection>

    <form aria-label="메일 발송 정보" aria-busy={busy !== null} class="grid min-w-0 gap-6"
      onsubmit={(event) => { event.preventDefault(); void submit("save"); }}>
      <SettingsSection id="sender" title="보내는 사람" description="회원가입 인증번호, 이메일 변경, 공연 안내 메일이 이 주소로 나가요. Resend에서 인증한 도메인의 주소를 써야 해요.">
        <FormField label="보내는 주소 (필수)" for="mail-from" hint="예: 아트브릿지 <no-reply@example.com> 또는 no-reply@example.com">
          <Input id="mail-from" bind:value={fromEmail} oninput={clearResult} maxlength={200} required
            class="h-11 min-w-0" placeholder="아트브릿지 <no-reply@example.com>" autocomplete="off" spellcheck="false"
            aria-describedby="mail-from-hint" disabled={busy !== null} />
        </FormField>
        <FormField label="답장 받을 주소 (선택)" for="mail-reply" hint="받는 사람이 답장을 누르면 이 주소로 가요. 비워 두면 보내는 주소로 가요.">
          <Input id="mail-reply" type="email" bind:value={replyTo} oninput={clearResult} maxlength={200}
            class="h-11 min-w-0" placeholder="help@example.com" autocomplete="off" spellcheck="false"
            aria-describedby="mail-reply-hint" disabled={busy !== null} />
        </FormField>
      </SettingsSection>

      <SettingsSection id="credential" title="Resend API 키" description="resend.com에서 API 키를 만들어 붙여 넣어 주세요. 발송 권한만 있는 키를 쓰면 더 안전해요.">
        <FormField label={`API 키${needsApiKey ? " (필수)" : ""}`} for="mail-api-key"
          hint={`${needsApiKey ? "re_로 시작하는 키를 입력해 주세요." : "키를 바꿀 때만 입력해 주세요."} 키는 암호화해 저장하고 다시 보여 주지 않아요.`}>
          <Input id="mail-api-key" type="password" bind:value={apiKey} oninput={clearResult} maxlength={512} required={needsApiKey}
            class="h-11 min-w-0" autocomplete="new-password" autocapitalize="off" spellcheck="false"
            aria-describedby="mail-api-key-hint" disabled={busy !== null} />
        </FormField>
        <p class="text-muted-foreground text-xs leading-5">Resend 무료 요금제는 하루 100통, 한 달 3,000통까지 보낼 수 있어요(Resend 요금 안내 기준). 회원가입 인증번호도 이 한도에 포함돼요.</p>
      </SettingsSection>

      <SettingsSection id="check" title="테스트 메일">
        <div class="grid gap-1 text-sm [overflow-wrap:anywhere]">
          {#if busy === "test"}
            <p role="status" class="text-muted-foreground">테스트 메일을 보내고 있어요.</p>
          {:else if result?.ok}
            <p role="status" class="text-success font-medium">{result.sentTo} 주소로 테스트 메일을 보냈어요. 받은편지함을 확인해 주세요.{dirty ? " 이 설정을 사용하려면 저장해 주세요." : ""}</p>
          {:else if result}
            <p role="alert" class="text-destructive">{result.error || "메일을 보내지 못했어요. 입력한 정보를 확인해 주세요."}</p>
          {:else}
            <p class="text-muted-foreground leading-6">지금 로그인한 관리자 이메일로 테스트 메일 한 통을 보내요. 저장하기 전에 먼저 확인할 수 있고, 무료 한도에서 1통이 쓰여요.</p>
          {/if}
        </div>

        {#if error}
          <p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]">{error}</p>
          {#if conflict}<div><Button type="button" variant="outline" size="touch" disabled={busy !== null} onclick={() => load(true)}>최신 설정 불러오기</Button></div>{/if}
        {/if}
        {#if feedback}<p role="status" class="rounded-lg border p-3 text-sm leading-6">{feedback}</p>{/if}

        {#snippet footer()}
          <div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" size="touch" disabled={!ready || busy !== null || conflict} onclick={() => submit("test")}>
              {busy === "test" ? "보내는 중…" : "테스트 메일 보내기"}
            </Button>
            <Button type="submit" size="touch" disabled={!dirty || !ready || busy !== null || conflict}>
              {busy === "save" ? "저장 중…" : "메일 설정 저장"}
            </Button>
          </div>
        {/snippet}
      </SettingsSection>
    </form>
  {/if}
</AdminPage>
