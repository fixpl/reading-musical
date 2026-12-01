<script lang="ts">
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { apiRequest } from "$lib/api/client";
  import { youtubeVideoId } from "$lib/api/stories";
  import StoryVideo from "$lib/components/stories/StoryVideo.svelte";

  let { value = $bindable(""), disabled }: { value: string; disabled: boolean } = $props();
  const videoId = $derived(youtubeVideoId(value));
  let title = $state("");
  let thumbnailUrl = $state("");
  let metadataUnavailable = $state(false);
  let loading = $state(false);
  $effect(() => {
    const id = videoId;
    title = "";
    thumbnailUrl = "";
    metadataUnavailable = false;
    loading = Boolean(id);
    if (!id) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}` });
    apiRequest<{ title: string | null; thumbnailUrl: string | null }>(`/admin/stories/youtube?${params}`, { signal: controller.signal })
      .then((info) => {
        if (controller.signal.aborted) return;
        title = info.title || "";
        thumbnailUrl = info.thumbnailUrl || "";
        metadataUnavailable = !title;
      })
      .catch(() => { if (!controller.signal.aborted) metadataUnavailable = true; })
      .finally(() => { if (!controller.signal.aborted) loading = false; });
    return () => controller.abort();
  });
</script>

<div class="space-y-2">
  <Label for="story-video">YouTube 영상 주소 (선택)</Label>
  <Input id="story-video" type="url" bind:value {disabled} maxlength={2048} placeholder="https://youtu.be/…" aria-invalid={Boolean(value.trim() && !videoId)} />
  {#if value.trim() && !videoId}
    <p class="text-sm text-destructive" role="alert">YouTube에서 영상의 공유 주소를 복사해 입력해 주세요.</p>
  {:else if videoId}
    <div class="max-w-lg">
      {#if loading}
        <p role="status" class="py-2 text-sm text-muted-foreground">영상 정보를 확인하고 있어요.</p>
      {:else}
        <StoryVideo {videoId} title={title || "첨부 영상"} poster={thumbnailUrl || null} loadPlayer={!thumbnailUrl} />
      {/if}
      {#if metadataUnavailable}<p class="mt-1 text-sm text-muted-foreground">영상 정보를 가져오지 못했어요. 주소는 그대로 저장할 수 있어요.</p>{/if}
      {#if title}<p class="mt-1 text-sm">{title}</p>{/if}
    </div>
  {/if}
</div>
