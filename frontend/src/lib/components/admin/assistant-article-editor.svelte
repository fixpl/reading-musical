<script lang="ts">
  import { NativeSelect } from "$lib/components/ui/native-select";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { Button } from "$lib/components/ui/button";
  import { FormField } from "$lib/components/ui/form-field";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import { ASSISTANT_DESTINATIONS, type ArticleDraft } from "$lib/domain/assistant-settings-draft";

  // 도우미 운영 안내 한 건을 고치는 카드예요. 제목·찾을 말·요약·순서·함께 열 화면을 한 묶음으로 보여 줘요.
  let { article = $bindable(), index, onRemove }: { article: ArticleDraft; index: number; onRemove: (id: string) => void } = $props();

  const destinationIndex = $derived(ASSISTANT_DESTINATIONS.findIndex(item => item.path === article.path && item.production === article.production));

  function chooseDestination(value: string) {
    const destination = ASSISTANT_DESTINATIONS[Number(value)];
    if (destination) { article.path = destination.path; article.production = destination.production; }
  }
</script>

<section class="bg-card grid gap-4 rounded-xl border p-4 sm:p-5" aria-labelledby={`article-heading-${article.id}`}>
  <div class="flex items-center justify-between gap-3">
    <h3 id={`article-heading-${article.id}`} class="font-semibold">운영 안내 {index + 1}</h3>
    <Button type="button" variant="ghost" size="touch" aria-label={`${article.title || `운영 안내 ${index + 1}`} 초안에서 빼기`} onclick={() => onRemove(article.id)}>
      <Trash2 aria-hidden="true" class="size-4" />빼기
    </Button>
  </div>
  <FormField label="제목 (필수)" for={`article-title-${article.id}`}>
    <Input id={`article-title-${article.id}`} bind:value={article.title} maxlength={100} required class="h-11 text-base" placeholder="예: 첫 리허설 준비물" />
  </FormField>
  <FormField label="이 안내를 찾을 말 (필수)" for={`article-keywords-${article.id}`} hint="질문에 자주 쓸 말을 쉼표로 구분해 주세요. 12개까지 넣을 수 있어요.">
    <Input id={`article-keywords-${article.id}`} bind:value={article.keywordText} maxlength={500} required class="h-11 text-base"
      aria-describedby={`article-keywords-${article.id}-hint`} placeholder="예: 리허설 준비물, 첫 연습, 준비물" />
  </FormField>
  <FormField label="먼저 알려 줄 내용 (필수)" for={`article-summary-${article.id}`}>
    <Textarea id={`article-summary-${article.id}`} bind:value={article.summary} maxlength={500} required rows={2} class="text-base md:text-base" />
  </FormField>
  <FormField label="안내 순서 (필수)" for={`article-steps-${article.id}`} hint="한 줄에 한 단계씩 적어 주세요. 12줄까지 넣을 수 있어요.">
    <Textarea id={`article-steps-${article.id}`} bind:value={article.stepsText} maxlength={6012} required rows={4} class="min-h-28 text-base md:text-base"
      aria-describedby={`article-steps-${article.id}-hint`} />
  </FormField>
  <FormField label="함께 열어 줄 화면" for={`article-destination-${article.id}`}>
    <NativeSelect id={`article-destination-${article.id}`} value={destinationIndex} onchange={(event) => chooseDestination(event.currentTarget.value)}
      class="bg-background focus-visible:outline-ring min-h-11 w-full rounded-lg border px-3 text-base focus-visible:outline-2">
      {#each ASSISTANT_DESTINATIONS as destination, position (position)}
        <option value={position}>{destination.production ? "현재 공연의 " : ""}{destination.label}</option>
      {/each}
    </NativeSelect>
  </FormField>
</section>
