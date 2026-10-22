<script lang="ts">
  import { toast } from "svelte-sonner";
  import { page } from "$app/stores";
  import { invalidate } from "$app/navigation";
  import PolicyConsent from "$lib/components/site/PolicyConsent.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { Textarea } from "$lib/components/ui/textarea";
  import { apiRequest } from "$lib/api/client";

  let orgName = $state("");
  let contactName = $state("");
  let email = $state("");
  let phone = $state("");
  let preferredTiming = $state("");
  let audience = $state("");
  let message = $state("");
  let submitting = $state(false);
  let statusMessage = $state("");
  let receipt = $state<{ id: string; createdAt: string } | null>(null);
  async function copyReceipt() {
    if (!receipt) return;
    try { await navigator.clipboard.writeText(receipt.id); toast.success("접수번호를 복사했습니다."); }
    catch { toast.error("접수번호를 직접 선택하여 복사해 주세요."); }
  }
  let privacyConsent = $state(false);
  let age14 = $state(false);
  let website = $state("");
  const site = $derived($page.data.site);
  const inquiryPolicy = $derived(site?.policies.find((item) => item.kind === "INQUIRY_PRIVACY"));
  let policyId = "";
  $effect(() => {
    const next = inquiryPolicy?.id || "";
    if (policyId !== next) { policyId = next; privacyConsent = false; }
  });

  async function submitInquiry(event: SubmitEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!site?.ready.inquiry || !inquiryPolicy || !privacyConsent || !age14) {
      statusMessage = "문의 개인정보 수집·이용 동의와 만 14세 이상 여부를 확인해 주세요.";
      return;
    }
    if (![orgName, contactName, email, message].every((value) => value.trim())) {
      statusMessage = "기관·단체명, 담당자 성함, 이메일, 문의 내용을 입력해 주세요.";
      return;
    }
    submitting = true;
    statusMessage = "";
    try {
      let referrerHost: string | undefined;
      try { referrerHost = document.referrer ? new URL(document.referrer).hostname : undefined; } catch { /* No usable referrer. */ }
      receipt = await apiRequest<{ id: string; createdAt: string }>("/inquiries", {
        method: "POST",
        body: JSON.stringify({ sourcePage: $page.url.pathname, sourceCampaign: $page.url.searchParams.get("utm_campaign") || undefined, referrerHost, privacyConsent, privacyDocumentId: inquiryPolicy.id, age14, website, orgName: orgName.trim(), contactName: contactName.trim(), email: email.trim(), phone: phone.trim() || undefined, preferredTiming: preferredTiming.trim() || undefined, audience: audience.trim() || undefined, message: message.trim() })
      });
      statusMessage = "신청이 접수되었습니다. 담당자가 확인 후 남겨주신 이메일로 연락드리겠습니다.";
      toast.success("신청이 접수되었습니다");
      orgName = contactName = email = phone = preferredTiming = audience = message = "";
      privacyConsent = age14 = false;
    } catch (error) {
      statusMessage = error instanceof Error ? error.message : "신청을 접수하지 못했습니다. 다시 시도해 주세요.";
      toast.error(statusMessage);
      if (error && typeof error === "object" && "code" in error && error.code === "POLICY_CHANGED") {
        privacyConsent = false;
        await invalidate("site:public");
      }
    } finally { submitting = false; }
  }
</script>

<div class="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm"><p class="text-muted-foreground">회원가입 없이 신청할 수 있습니다.</p><a href="/inquiries/lookup" class="font-medium underline underline-offset-4">접수한 공연 신청 확인</a></div>
{#if receipt}<section aria-label="접수 완료" class="mb-6 space-y-3 rounded-xl border bg-muted/30 p-5"><h3 class="font-semibold">공연 신청이 접수되었습니다.</h3><p class="text-sm">접수번호 <code class="select-all break-all">{receipt.id}</code></p><p class="text-xs leading-6 text-muted-foreground">접수번호를 보관해 주세요. 등록한 이메일로 인증하면 진행 상태와 답변을 확인할 수 있습니다.</p><div class="flex flex-wrap gap-3"><Button type="button" variant="outline" onclick={copyReceipt}>접수번호 복사</Button><Button href={`/inquiries/lookup?id=${encodeURIComponent(receipt.id)}`}>신청 확인</Button></div></section>{/if}
<form class="grid gap-5" onsubmit={submitInquiry} aria-busy={submitting}>
  <div class="grid gap-5 sm:grid-cols-2">
    <div class="grid gap-2"><Label for="orgName">기관·단체명 <span class="text-destructive">*</span></Label><Input id="orgName" name="orgName" autocomplete="organization" bind:value={orgName} required maxlength={120} placeholder="예: ○○문화재단" /></div>
    <div class="grid gap-2"><Label for="contactName">담당자 성함 <span class="text-destructive">*</span></Label><Input id="contactName" name="contactName" autocomplete="name" bind:value={contactName} required maxlength={60} /></div>
    <div class="grid gap-2"><Label for="email">이메일 <span class="text-destructive">*</span></Label><Input id="email" name="email" type="email" autocomplete="email" bind:value={email} required maxlength={160} placeholder="name@example.org" /></div>
    <div class="grid gap-2"><Label for="phone">연락처 <span class="text-muted-foreground text-xs">선택</span></Label><Input id="phone" name="phone" type="tel" autocomplete="tel" bind:value={phone} maxlength={40} placeholder="010-0000-0000" /></div>
    <div class="grid gap-2"><Label for="preferredTiming">희망 시기 <span class="text-muted-foreground text-xs">선택</span></Label><Input id="preferredTiming" name="preferredTiming" bind:value={preferredTiming} maxlength={60} placeholder="예: 11월 중" /></div>
    <div class="grid gap-2"><Label for="audience">관람 대상 <span class="text-muted-foreground text-xs">선택</span></Label><Input id="audience" name="audience" bind:value={audience} maxlength={120} placeholder="예: 임직원 80명" /></div>
  </div>
  <div class="grid gap-2"><Label for="message">문의 내용 <span class="text-destructive">*</span></Label><Textarea id="message" name="message" bind:value={message} required maxlength={2000} rows={5} placeholder="공연 목적, 준비 중인 프로젝트, 공간 여건이나 궁금한 운영 방식을 알려주세요." /></div>
  <div hidden aria-hidden="true"><label>웹사이트<input name="website" bind:value={website} tabindex="-1" autocomplete="off" /></label></div>
  <label class="flex items-start gap-3 text-sm leading-6"><input type="checkbox" class="mt-1 size-4" bind:checked={age14} required /><span>[필수] 만 14세 이상입니다.</span></label>
  <PolicyConsent doc={inquiryPolicy} label="문의 개인정보 수집·이용에 동의합니다." bind:checked={privacyConsent} required />
  <a href="/legal/privacy" target="_blank" rel="noopener noreferrer" class="text-sm font-semibold underline underline-offset-4">개인정보 처리방침 (새 창)</a>
  {#if !site?.ready.inquiry}<p class="text-sm leading-6" role="status">현재 신청을 접수할 수 없습니다. 잠시 후 다시 시도해 주세요. <button type="button" class="underline" onclick={() => invalidate("site:public")}>다시 확인</button></p>{/if}
  <p class="text-muted-foreground min-h-5 text-sm leading-relaxed" role="status" aria-live="polite">{statusMessage}</p>
  <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><p class="text-muted-foreground text-xs leading-relaxed">남겨주신 정보는 문의 상담 목적으로만 사용합니다.</p><Button type="submit" disabled={submitting || !site?.ready.inquiry} class="shrink-0">{submitting ? "접수 중..." : "신청 보내기"}</Button></div>
</form>
