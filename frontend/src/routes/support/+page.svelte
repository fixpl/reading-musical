<script lang="ts">
  import { onMount } from "svelte";
  import { invalidate } from "$app/navigation";
  import { apiRequest, getAccessToken } from "$lib/api/client";
  import type { CurrentUser } from "$lib/api/auth";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import InquiryConsent from "$lib/components/site/InquiryConsent.svelte";
  import { Label } from "$lib/components/ui/label";
  import * as Select from "$lib/components/ui/select";
  import { SUPPORT_CATEGORIES, SUPPORT_STATUSES, koreanDate, type SupportTicket } from "$lib/api/site";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  let member = $state<CurrentUser | null>(null);
  let checking = $state(true);
  let authError = $state("");
  let contactName = $state("");
  let email = $state("");
  let category = $state("GENERAL");
  let subject = $state("");
  let message = $state("");
  let privacyConsent = $state(false);
  let age14 = $state(false);
  let website = $state("");
  let submitting = $state(false);
  let feedback = $state("");
  let submitError = $state("");
  let receipt = $state<{ id: string; guestKey: string | null; expiresAt: string } | null>(null);
  let ticketId = $state("");
  let key = $state("");
  let looking = $state(false);
  let lookupError = $state("");
  let found = $state<SupportTicket | null>(null);
  let myTickets = $state<SupportTicket[]>([]);
  let myPage = $state(1);
  let myTotal = $state(0);
  let historyError = $state("");
  let historyLoading = $state(false);
  const policy = $derived(data.site?.policies.find((item) => item.kind === "INQUIRY_PRIVACY"));
  let consentPolicyId = "";
  $effect(() => { const next = policy?.id || ""; if (next !== consentPolicyId) { consentPolicyId = next; privacyConsent = false; } });

  onMount(() => { void identify(); });
  async function identify() {
    checking = true; authError = "";
    try {
      if (getAccessToken()) {
        member = await apiRequest<CurrentUser>("/auth/me");
        contactName = member.name; email = member.email;
        await loadMine(1);
      }
    } catch { authError = "로그인 상태를 확인하지 못했어요. 다시 로그인하거나 연결 상태를 확인해 주세요."; }
    finally { checking = false; }
  }
  async function loadMine(target: number) {
    historyLoading = true; historyError = "";
    try {
      const result = await apiRequest<{ items: SupportTicket[]; total: number; page: number }>(`/site/support/mine?page=${target}`);
      myTickets = result.items; myTotal = result.total; myPage = result.page;
    } catch (error) { historyError = error instanceof Error ? error.message : "문의 내역을 불러오지 못했어요."; }
    finally { historyLoading = false; }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (submitting || checking || authError) return;
    if (!data.site?.ready.inquiry || !policy || !privacyConsent || !age14) { submitError = "개인정보 동의와 만 14세 확인에 체크해 주세요."; return; }
    submitting = true; feedback = ""; submitError = "";
    try {
      receipt = await apiRequest(member ? "/site/support/member" : "/site/support", { method: "POST", body: JSON.stringify({ contactName, email, category, subject, message, privacyConsent, privacyDocumentId: policy.id, age14, website }) });
      subject = message = ""; privacyConsent = age14 = false;
      feedback = member ? "운영팀 답변은 이 화면의 ‘내 문의’에서 확인할 수 있어요." : "운영팀 답변은 아래 ‘비회원 문의 조회’에서 확인할 수 있어요.";
      if (receipt?.guestKey) { ticketId = receipt.id; key = receipt.guestKey; }
      if (member) await loadMine(1);
    } catch (error) {
      submitError = error instanceof Error ? error.message : "문의를 접수하지 못했어요. 잠시 후 다시 시도해 주세요.";
      if (error && typeof error === "object" && "code" in error && error.code === "POLICY_CHANGED") { privacyConsent = false; await invalidate("site:public"); }
    } finally { submitting = false; }
  }
  async function lookup(event: SubmitEvent) {
    event.preventDefault(); if (looking) return;
    looking = true; lookupError = ""; found = null;
    try { found = await apiRequest<SupportTicket>("/site/support/lookup", { method: "POST", body: JSON.stringify({ ticketId: ticketId.trim(), key: key.trim() }) }); }
    catch (error) { lookupError = error instanceof Error ? error.message : "문의를 조회하지 못했어요."; }
    finally { looking = false; }
  }
  async function copyReceipt() {
    if (!receipt?.guestKey) return;
    try { await navigator.clipboard.writeText(`접수번호: ${receipt.id}\n비회원 조회 키: ${receipt.guestKey}`); feedback = "접수번호와 조회 키를 복사했어요. 다른 사람에게 공유하지 마세요."; }
    catch { feedback = "자동으로 복사하지 못했어요. 접수번호와 조회 키를 직접 선택해 보관해 주세요."; }
  }
</script>
<svelte:head><title>고객센터 문의 — {data.site?.info.siteName || "아트브릿지"}</title><meta name="robots" content="noindex,nofollow" /></svelte:head>
<main id="main-content" tabindex="-1" class="mx-auto max-w-5xl scroll-mt-28 px-5 py-10 sm:py-16 [word-break:keep-all] [overflow-wrap:anywhere]">
  <nav class="flex gap-5 text-sm text-muted-foreground" aria-label="고객센터 탐색"><a href="/" class="inline-flex min-h-11 items-center">홈</a><a href="/faq" class="inline-flex min-h-11 items-center">자주 묻는 질문</a></nav>
  <h1 class="mt-7 text-3xl font-bold tracking-tight">고객센터 문의</h1>
  <p class="mt-3 max-w-2xl text-sm leading-7 text-muted-foreground">아트브릿지 이용, 계정, 대본·연습 기능, 개인정보에 관해 문의할 수 있어요. 주민등록번호나 비밀번호는 보내지 마세요.</p>
  {#if data.site?.info.supportEmail}
    <a class="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4" href={`mailto:${data.site.info.supportEmail}`}>운영팀 이메일 {data.site.info.supportEmail}</a>
  {/if}
  {#if data.site?.info.supportHours}<p class="mt-2 text-sm">운영시간: {data.site.info.supportHours}</p>{/if}
  {#if receipt}
    <section class="mt-7 grid gap-3 rounded-xl border bg-primary/5 p-5" aria-label="문의 접수 결과">
      <h2 class="font-semibold">문의를 접수했어요</h2><p class="text-sm">접수번호: <code class="select-all break-all">{receipt.id}</code></p>
      {#if receipt.guestKey}<p class="text-sm font-semibold">비회원 조회 키를 꼭 보관해 주세요. 이메일이나 이름만으로는 문의를 열 수 없어요.</p><code class="select-all break-all rounded-lg border bg-background p-3 text-xs">{receipt.guestKey}</code><Button type="button" variant="outline" onclick={copyReceipt}>접수번호와 조회 키 복사</Button>{/if}
      <p class="text-xs text-muted-foreground">조회 가능 기한: {koreanDate(receipt.expiresAt)}</p>
    </section>
  {/if}
  <div class="mt-8 grid items-start gap-8 lg:grid-cols-2">
    <section class="rounded-xl border p-5 sm:p-6" aria-labelledby="support-form-title">
      <h2 id="support-form-title" class="mb-5 text-lg font-semibold">새 문의 작성</h2>
      {#if authError}<p role="alert" class="mb-4 text-sm leading-6">{authError} <a href="/login" class="inline-flex min-h-11 items-center underline">로그인</a> <button type="button" class="ml-2 inline-flex min-h-11 items-center underline" onclick={identify}>다시 확인</button></p>{/if}
      {#if !data.site?.ready.inquiry}
        <p role="status" class="text-sm leading-6">현재 웹 문의를 받지 않고 있어요.{#if data.site?.info.supportEmail} 운영팀 이메일로 연락해 주세요.{/if} <button type="button" class="inline-flex min-h-11 items-center underline" onclick={() => invalidate("site:public")}>다시 확인</button></p>
      {:else}
      <form onsubmit={submit} class="grid gap-4" aria-busy={submitting}>
        <fieldset disabled={checking || submitting || Boolean(authError)} class="grid gap-4">
          <label class="grid gap-2 text-sm">이름<Input bind:value={contactName} required maxlength={60} autocomplete="name" readonly={Boolean(member)} /></label>
          <label class="grid gap-2 text-sm">이메일<Input type="email" bind:value={email} required maxlength={160} autocomplete="email" readonly={Boolean(member)} /></label>
          {#if member}<p class="text-xs text-muted-foreground">현재 로그인한 회원 정보로 문의를 접수해요.</p>{:else}<p class="text-xs text-muted-foreground">비회원으로 문의해요. 접수한 뒤 발급되는 조회 키로 답변을 확인할 수 있어요.</p>{/if}
          <div class="grid gap-2 text-sm"><Label for="support-category">문의 유형</Label>
            <Select.Root type="single" bind:value={category}>
              <Select.Trigger id="support-category" class="h-11 w-full data-[size=default]:h-11">{SUPPORT_CATEGORIES[category] ?? category}</Select.Trigger>
              <Select.Content>{#each Object.entries(SUPPORT_CATEGORIES) as [value, label] (value)}<Select.Item {value} {label} />{/each}</Select.Content>
            </Select.Root>
          </div>
          <label class="grid gap-2 text-sm">제목<Input bind:value={subject} required maxlength={150} /></label>
          <label class="grid gap-2 text-sm">내용<Textarea bind:value={message} required maxlength={5000} rows={7} placeholder="궁금한 점이나 발생한 문제를 알려 주세요." /><span class="text-right text-xs text-muted-foreground">{message.length.toLocaleString()} / 5,000</span></label>
          <div hidden aria-hidden="true"><label>웹사이트<input bind:value={website} tabindex="-1" autocomplete="off" /></label></div>
          <InquiryConsent doc={policy} bind:age14 bind:privacyConsent />
          {#if data.site}<p class="text-xs leading-6 text-muted-foreground">문의 내용은 접수일부터 {data.site.info.supportRetentionDays}일 동안 보관하고, 그 뒤에는 조회할 수 없어요.</p>{/if}
          <Button type="submit">{submitting ? "접수 중…" : "문의 접수"}</Button>
        </fieldset>
        {#if submitError}<p role="alert" class="text-sm leading-6 text-destructive">{submitError}</p>{/if}
        <p role="status" class="text-sm leading-6">{feedback}</p>
      </form>
      {/if}
    </section>
    <div class="grid gap-6">
      {#if member}
        <section class="rounded-xl border p-5 sm:p-6" aria-labelledby="my-support-title">
          <h2 id="my-support-title" class="text-lg font-semibold">내 문의 <span class="text-sm text-muted-foreground">{myTotal}</span></h2>
          {#if historyError}<p role="alert" class="mt-3 text-sm">{historyError} <button type="button" class="inline-flex min-h-11 items-center underline" onclick={() => loadMine(myPage)}>다시 불러오기</button></p>{/if}
          <div class="mt-4 divide-y">{#each myTickets as ticket (ticket.id)}<details class="py-4"><summary class="cursor-pointer text-sm font-semibold">{ticket.subject} <span class="ml-2 text-xs text-muted-foreground">{SUPPORT_STATUSES[ticket.status] || ticket.status}</span></summary><p class="mt-3 text-xs text-muted-foreground">{koreanDate(ticket.createdAt)}</p><p class="mt-3 whitespace-pre-wrap text-sm leading-7">{ticket.message}</p><div class="mt-4 rounded-lg bg-muted/40 p-4"><h3 class="text-sm font-semibold">운영팀 답변</h3><p class="mt-2 whitespace-pre-wrap text-sm leading-7">{ticket.answer || "아직 등록된 답변이 없어요."}</p></div></details>{:else}<p class="py-6 text-sm text-muted-foreground">{historyLoading ? "문의 내역을 불러오고 있어요." : "접수한 문의가 없어요."}</p>{/each}</div>
          <div class="mt-4 flex items-center justify-between gap-3"><Button type="button" variant="outline" disabled={myPage <= 1 || historyLoading} onclick={() => loadMine(myPage - 1)}>이전</Button><span class="text-xs">{myPage} / {Math.max(1, Math.ceil(myTotal / 20))}</span><Button type="button" variant="outline" disabled={myPage * 20 >= myTotal || historyLoading} onclick={() => loadMine(myPage + 1)}>다음</Button></div>
        </section>
      {/if}
      <section class="rounded-xl border p-5 sm:p-6" aria-labelledby="lookup-title">
        <h2 id="lookup-title" class="text-lg font-semibold">비회원 문의 조회</h2><p class="mt-2 text-xs leading-6 text-muted-foreground">접수번호와 조회 키를 함께 입력해 주세요. 조회 키는 URL에 넣거나 다른 사람에게 공유하지 마세요.</p>
        <form class="mt-5 grid gap-4" onsubmit={lookup}>
          <label class="grid gap-2 text-sm">접수번호<Input bind:value={ticketId} required maxlength={36} autocomplete="off" /></label>
          <label class="grid gap-2 text-sm">비회원 조회 키<Input type="password" bind:value={key} required minlength={64} maxlength={64} autocomplete="off" /></label>
          <Button type="submit" variant="outline" disabled={looking}>{looking ? "조회 중…" : "문의 및 답변 조회"}</Button>
          {#if lookupError}<p role="alert" class="text-sm text-destructive">{lookupError}</p>{/if}
        </form>
        {#if found}<article class="mt-6 border-t pt-5"><h3 class="font-semibold">{found.subject}</h3><p class="mt-2 text-xs text-muted-foreground">{SUPPORT_STATUSES[found.status]} · {koreanDate(found.createdAt)}</p><p class="mt-4 whitespace-pre-wrap text-sm leading-7">{found.message}</p><div class="mt-5 rounded-lg bg-muted/40 p-4"><h4 class="text-sm font-semibold">운영팀 답변</h4><p class="mt-2 whitespace-pre-wrap text-sm leading-7">{found.answer || "아직 등록된 답변이 없어요."}</p></div></article>{/if}
      </section>
    </div>
  </div>
</main>
