<script lang="ts">
  import { NativeSelect } from "$lib/components/ui/native-select";
  import { goto } from "$app/navigation";
  import { koreanDate, policyHref } from "$lib/api/site";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  const doc = $derived(data.legal.document);
  const history = $derived(data.legal.history);
  const isPrivacy = $derived(doc.kind === "PRIVACY_POLICY");
  const isPrevious = $derived(isPrivacy && history.length > 0 && history[0].id !== doc.id);
  const privacyDate = new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeZone: "Asia/Seoul" });
</script>
<svelte:head><title>{doc.title} — {data.site?.info.siteName || "아트브릿지"}</title><meta name="robots" content="noindex,follow" /></svelte:head>
<main id="main-content" tabindex="-1" class="mx-auto min-h-[65vh] max-w-3xl scroll-mt-28 px-5 py-10 sm:py-16 [word-break:keep-all] [overflow-wrap:anywhere]">
  <nav class="flex gap-5 text-sm text-muted-foreground" aria-label="문서 탐색"><a href="/" class="inline-flex min-h-11 items-center">홈</a><a href="/support" class="inline-flex min-h-11 items-center">고객센터 문의</a></nav>
  <h1 class="mt-8 text-3xl font-bold tracking-tight">{doc.title}</h1>
  <p class="mt-3 text-sm text-muted-foreground">
    시행일 <time datetime={doc.effectiveAt}>{isPrivacy ? privacyDate.format(new Date(doc.effectiveAt)) : koreanDate(doc.effectiveAt)}</time>
  </p>
  {#if isPrevious}
    <p class="mt-4 text-sm">
      이전에 적용된 방침이에요. <a class="inline-flex min-h-11 items-center font-medium underline underline-offset-4" href="/legal/privacy">현재 처리방침 보기</a>
    </p>
  {:else if !isPrivacy && history.length > 1}
    <label class="mt-6 grid gap-2 text-sm">
      이전 내용 보기
      <NativeSelect value={doc.id} onchange={(event) => goto(policyHref({ kind: doc.kind, id: event.currentTarget.value }))}>
        {#each history as item (item.id)}<option value={item.id}>{koreanDate(item.effectiveAt)} 시행</option>{/each}
      </NativeSelect>
    </label>
  {/if}
  {#if doc.purpose}<dl class="mt-8 grid gap-4 rounded-xl border bg-muted/30 p-5 text-sm leading-7">{#each [["목적", doc.purpose], ["항목", doc.items], ["보유·이용 기간", doc.retention], ["동의 거부권 및 영향", doc.refusal]] as [label, content] (label)}<div><dt class="text-muted-foreground">{label}</dt><dd class="whitespace-pre-wrap font-semibold">{content}</dd></div>{/each}</dl>{/if}
  <article class="mt-8 whitespace-pre-wrap text-sm leading-8" aria-label="문서 본문">{doc.body}</article>
  {#if isPrivacy && history.length > 1}
    <details class="mt-10 border-t pt-3 text-sm">
      <summary class="min-h-11 cursor-pointer py-3 font-medium">이전 처리방침 보기</summary>
      <ul class="space-y-1">
        {#each history.slice(1) as item, index (item.id)}
          <li>
            <a class="block min-h-11 py-3 leading-6 underline underline-offset-4" href={policyHref({ kind: doc.kind, id: item.id })} aria-current={item.id === doc.id ? "page" : undefined}>
              <time datetime={item.effectiveAt}>{koreanDate(item.effectiveAt)}</time>부터
              <time datetime={history[index].effectiveAt}>{koreanDate(history[index].effectiveAt)}</time> 전까지
            </a>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</main>
