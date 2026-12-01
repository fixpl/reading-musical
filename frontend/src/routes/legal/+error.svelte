<script lang="ts">
  import { page } from "$app/state";
  import { POLICY_LABELS, POLICY_SLUGS, type LegalKind } from "$lib/api/site";

  const kind = $derived((Object.keys(POLICY_SLUGS) as LegalKind[])
    .find((item) => POLICY_SLUGS[item] === page.params.kind));
  const title = $derived(kind ? POLICY_LABELS[kind] : "약관 안내");
</script>

<svelte:head>
  <title>{title} — 아트브릿지</title>
  <meta name="robots" content="noindex,follow" />
</svelte:head>

<main id="main-content" tabindex="-1" class="mx-auto min-h-[65vh] max-w-3xl scroll-mt-28 px-5 py-10 sm:py-16">
  <h1 class="text-3xl font-bold tracking-tight">{title}</h1>
  <p class="mt-4 text-sm leading-7 text-muted-foreground">{page.error?.message}</p>
  <nav class="mt-5 flex flex-wrap gap-x-5 text-sm" aria-label="문서 안내">
    <a href="/" class="inline-flex min-h-11 items-center underline underline-offset-4">홈으로</a>
    <a href="/support" class="inline-flex min-h-11 items-center underline underline-offset-4">고객센터 문의</a>
  </nav>
</main>
