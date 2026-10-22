<script lang="ts">
  import InquiryForm from "$lib/components/landing/InquiryForm.svelte";
</script>
<svelte:head><title>공연 신청</title></svelte:head>
<main class="mx-auto w-full max-w-3xl px-5 py-12 [word-break:keep-all]">
  <a href="/" class="text-sm text-muted-foreground">홈으로</a>
  <h1 class="mt-6 text-3xl font-bold">공연 신청</h1>
  <p class="mb-8 mt-3 text-sm leading-7 text-muted-foreground">회원가입 없이 기업·기관·단체 공연을 의뢰할 수 있습니다. 접수 후에는 등록한 이메일로 신청 내용을 확인합니다.</p>
  <InquiryForm />
</main>
