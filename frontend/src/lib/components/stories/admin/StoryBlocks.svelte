<script lang="ts">
  import { tick } from "svelte";
  import { ArrowDown, ArrowUp, Trash2, ImagePlus } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import type { DraftBlock } from "$lib/api/admin-stories";
  import type { StoryTextBlock } from "$lib/api/stories";

  let { blocks = $bindable(), urls, disabled, onImage }: {
    blocks: DraftBlock[]; urls: Record<string, string>; disabled: boolean; onImage: (file: File) => void;
  } = $props();
  const formats: { type: StoryTextBlock["type"]; label: string }[] = [
    { type: "paragraph", label: "문단" }, { type: "heading", label: "소제목" }, { type: "quote", label: "인용" }
  ];
  let fileInput: HTMLInputElement;

  async function add(type: StoryTextBlock["type"]) {
    if (disabled || blocks.length >= 100) return;
    blocks = [...blocks, { type, text: "" }];
    await tick();
    document.getElementById(`story-block-${blocks.length - 1}`)?.focus();
  }
  function move(index: number, delta: number) {
    const next = [...blocks];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    blocks = next;
  }
</script>

<section aria-labelledby="story-body-label" class="min-w-0 space-y-3">
  <h2 class="text-base font-semibold" id="story-body-label">본문</h2>
  <div class="overflow-hidden rounded-xl border">
    <div class="flex flex-wrap items-center gap-1 border-b bg-muted/30 p-2" role="group" aria-label="본문에 추가">
      {#each formats as option (option.type)}
        <Button variant="ghost" class="min-h-11" disabled={disabled || blocks.length >= 100} onclick={() => add(option.type)}>{option.label} 추가</Button>
      {/each}
      <Button variant="ghost" class="min-h-11" disabled={disabled || blocks.length >= 100} onclick={() => fileInput.click()}><ImagePlus /> 사진 삽입</Button>
      <input type="file" aria-label="본문 사진" bind:this={fileInput} class="sr-only" {disabled}
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onchange={(e) => { const f = e.currentTarget.files?.[0]; if (f) onImage(f); e.currentTarget.value = ""; }} />
    </div>
    <div class="divide-y">
      {#each blocks as block, i (block)}
        <div class="p-3 sm:p-5">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-1">
            <span class="text-xs text-muted-foreground">{i + 1}. {block.type === "image" ? "사진" : formats.find((f) => f.type === block.type)?.label}</span>
            <div class="flex gap-1">
              <Button aria-label={`${i+1}번째 항목 위로`} variant="ghost" size="icon-touch" disabled={disabled || i === 0} onclick={() => move(i,-1)}><ArrowUp /></Button>
              <Button aria-label={`${i+1}번째 항목 아래로`} variant="ghost" size="icon-touch" disabled={disabled || i === blocks.length-1} onclick={() => move(i,1)}><ArrowDown /></Button>
              <Button aria-label={`${i+1}번째 항목 삭제`} variant="ghost" size="icon-touch" {disabled} onclick={() => blocks = blocks.filter((_,index) => index !== i)}><Trash2 /></Button>
            </div>
          </div>
          {#if block.type === "image"}
            {#if urls[block.assetId]}<img class="max-h-96 max-w-full rounded-md object-contain" src={urls[block.assetId]} alt={block.alt || "삽입한 사진"} />{/if}
            <Label class="mt-3 mb-1.5" for={`story-block-${i}`}>사진 설명</Label>
            <Input id={`story-block-${i}`} bind:value={block.alt} maxlength={200} placeholder="사진에 담긴 장면" {disabled} />
          {:else}
            <div id={`story-block-${i}`} role="textbox" aria-multiline="true" aria-label={`${i + 1}번째 ${formats.find((f) => f.type === block.type)?.label}`}
              aria-readonly={disabled} tabindex={disabled ? -1 : 0} inert={disabled} contenteditable="plaintext-only" bind:innerText={block.text}
              class={`story-text min-h-14 whitespace-pre-wrap break-words rounded-md p-2 outline-offset-2 focus-visible:outline-primary ${block.type === "heading" ? "text-xl font-semibold" : block.type === "quote" ? "border-s-4 ps-4 italic text-muted-foreground" : "leading-7"}`}
            ></div>
          {/if}
        </div>
      {/each}
    </div>
    {#if !blocks.length}<p class="p-4 text-sm text-muted-foreground">문단이나 사진을 추가해 이야기를 시작해 주세요.</p>{/if}
  </div>
</section>

<style>
  .story-text:empty::before { content: "여기에 입력해 주세요"; color: var(--muted-foreground); font-weight: normal; font-style: normal; pointer-events: none; }
</style>
