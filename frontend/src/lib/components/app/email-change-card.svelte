<script lang="ts">
  import { onMount, tick } from "svelte";
  import { goto } from "$app/navigation";
  import { toast } from "svelte-sonner";
  import { ApiError, apiRequest } from "$lib/api/client";
  import { logout } from "$lib/api/auth";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import * as Card from "$lib/components/ui/card";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";

  let { currentEmail }: { currentEmail: string } = $props();

  type Challenge = { challengeId: string; expiresAt: string; retryAfterSeconds: number };
  let step = $state<"form" | "code">("form");
  let newEmail = $state("");
  let password = $state("");
  let code = $state("");
  let challenge = $state<Challenge | null>(null);
  let sentTo = $state("");
  let busy = $state<"send" | "confirm" | null>(null);
  let error = $state("");
  let now = $state(Date.now());
  let retryAt = $state(0);
  let codeInput = $state<HTMLInputElement | null>(null);

  const retrySeconds = $derived(Math.max(0, Math.ceil((retryAt - now) / 1000)));
  const remainingSeconds = $derived(challenge ? Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000)) : 0);
  const remainingLabel = $derived(`${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, "0")}`);

  onMount(() => {
    const timer = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(timer);
  });

  function message(cause: unknown, fallback: string) {
    return cause instanceof Error && cause.message ? cause.message : fallback;
  }

  async function sendCode(event?: SubmitEvent) {
    event?.preventDefault();
    const session = captureSession();
    if (busy || !newEmail.trim() || !password) return;
    error = "";
    busy = "send";
    try {
      const result = await apiRequest<Challenge>("/users/me/email/request", {
        method: "POST", session, body: JSON.stringify({ email: newEmail.trim(), password })
      });
      if (!isCurrentSession(session)) return;
      challenge = result;
      sentTo = newEmail.trim();
      retryAt = Date.now() + result.retryAfterSeconds * 1000;
      code = "";
      step = "code";
      await tick();
      codeInput?.focus();
    } catch (cause) {
      if (!isCurrentSession(session)) return;
      if (cause instanceof ApiError && cause.status === 429) retryAt = Date.now() + 60_000;
      error = message(cause, "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      busy = null;
    }
  }

  async function confirm(event: SubmitEvent) {
    event.preventDefault();
    const session = captureSession();
    if (busy || !challenge || !/^\d{6}$/.test(code)) return;
    error = "";
    busy = "confirm";
    try {
      await apiRequest("/users/me/email/confirm", {
        method: "POST", session, body: JSON.stringify({ email: sentTo, challengeId: challenge.challengeId, code })
      });
      toast.success("이메일을 바꿨어요. 새 이메일로 다시 로그인해 주세요.");
      // 서버가 모든 로그인을 끊었어요. 이 기기의 로그인 정보도 정리하고 로그인 화면으로 이동해요.
      await logout();
      await goto("/login");
    } catch (cause) {
      if (!isCurrentSession(session)) return;
      error = message(cause, "이메일을 바꾸지 못했어요. 인증번호를 확인하고 다시 시도해 주세요.");
    } finally {
      busy = null;
    }
  }

  function backToForm() {
    step = "form";
    challenge = null;
    code = "";
    error = "";
    password = "";
  }
</script>

<Card.Root class="mt-4">
  <Card.Header>
    <Card.Title>이메일 변경</Card.Title>
  </Card.Header>
  <Card.Content class="grid gap-4">
    <p class="text-muted-foreground text-sm leading-6">지금 쓰는 이메일은 <span class="text-foreground font-medium [overflow-wrap:anywhere]">{currentEmail}</span>이에요. 새 이메일로 받은 인증번호를 입력하면 바뀌고, 바뀐 뒤에는 새 이메일로 다시 로그인해야 해요.</p>

    {#if step === "form"}
      <form class="grid gap-4" onsubmit={sendCode} aria-busy={busy !== null}>
        <div class="grid gap-2">
          <Label for="newEmail">새 이메일</Label>
          <Input class="min-h-11" id="newEmail" type="email" autocomplete="email" bind:value={newEmail} required maxlength={254} placeholder="name@example.com" disabled={busy !== null} />
        </div>
        <div class="grid gap-2">
          <Label for="emailChangePassword">현재 비밀번호</Label>
          <Input class="min-h-11" id="emailChangePassword" type="password" autocomplete="current-password" bind:value={password} required disabled={busy !== null} />
          <p class="text-muted-foreground text-xs">본인 확인을 위해 입력해 주세요.</p>
        </div>
        {#if error}<p role="alert" class="text-destructive text-sm leading-6">{error}</p>{/if}
        <div class="flex justify-end">
          <Button type="submit" class="min-h-11" disabled={busy !== null || !newEmail.trim() || !password || retrySeconds > 0}>
            {busy === "send" ? "보내는 중…" : retrySeconds > 0 ? `${retrySeconds}초 후 다시 요청` : "인증번호 받기"}
          </Button>
        </div>
      </form>
    {:else}
      <form class="grid gap-4" onsubmit={confirm} aria-busy={busy !== null}>
        <div class="grid gap-2">
          <div class="flex items-center justify-between gap-2">
            <Label for="emailChangeCode">인증번호</Label>
            <span class="text-muted-foreground text-xs tabular-nums" aria-label={`인증번호 남은 시간 ${remainingLabel}`}>{remainingLabel}</span>
          </div>
          <Input class="min-h-11" id="emailChangeCode" bind:ref={codeInput} bind:value={code} inputmode="numeric" autocomplete="one-time-code" maxlength={6} pattern="\d{6}" required disabled={busy !== null} placeholder="6자리 숫자" />
          <p class="text-muted-foreground text-xs leading-5 [overflow-wrap:anywhere]">{sentTo} 주소로 보낸 6자리 번호를 입력해 주세요. 10분 안에 입력해야 해요.</p>
        </div>
        {#if error}<p role="alert" class="text-destructive text-sm leading-6">{error}</p>{/if}
        <div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" class="min-h-11" disabled={busy !== null} onclick={backToForm}>주소 다시 입력</Button>
          <Button type="submit" class="min-h-11" disabled={busy !== null || !/^\d{6}$/.test(code) || remainingSeconds === 0}>
            {busy === "confirm" ? "확인 중…" : "이메일 변경하기"}
          </Button>
        </div>
      </form>
    {/if}
  </Card.Content>
</Card.Root>
