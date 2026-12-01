<script lang="ts">
  import type { PolicySummary } from "$lib/api/site";
  import PolicyConsent from "./PolicyConsent.svelte";

  // 공연 신청·고객센터 문의가 함께 쓰는 만 14세 확인과 개인정보 수집·이용 동의 묶음이다.
  let { doc, age14 = $bindable(false), privacyConsent = $bindable(false) }: { doc?: PolicySummary; age14?: boolean; privacyConsent?: boolean } = $props();
</script>

<div class="border-t pt-3">
  <label class="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm leading-6"><input type="checkbox" class="size-4 shrink-0" bind:checked={age14} required /><span><strong>[필수]</strong> 만 14세 이상이에요.</span></label>
  <PolicyConsent {doc} label="문의 개인정보 수집·이용에 동의해요." bind:checked={privacyConsent} required />
</div>
