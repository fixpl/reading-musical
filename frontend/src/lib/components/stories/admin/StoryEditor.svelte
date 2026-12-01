<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { page } from "$app/state";
  import { beforeNavigate, goto } from "$app/navigation";
  import { toast } from "svelte-sonner";
  import { ChevronLeft, Eye } from "@lucide/svelte";
  import { apiRequest, ApiError } from "$lib/api/client";
  import { captureSession } from "$lib/api/session";
  import { createPendingShowcaseImage, revokePendingShowcaseImage, type PendingShowcaseImage } from "$lib/api/showcase-image-upload";
  import {
    loadAdminStory, saveAdminStory, changeStoryState, newStoryDraft, storyAdminPath, storyPhotoIds,
    storyPreview, storyStateLabel, uploadStoryPhotos, type AdminStory, type StoryDraft
  } from "$lib/api/admin-stories";
  import { youtubeVideoId } from "$lib/api/stories";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { Textarea } from "$lib/components/ui/textarea";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { ConfirmDialog, type ConfirmAsk } from "$lib/components/ui/confirm-dialog";
  import * as Select from "$lib/components/ui/select";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import ImageDropzone from "$lib/components/showcase/image-dropzone.svelte";
  import StoryArticle from "$lib/components/stories/StoryArticle.svelte";
  import StoryVideoField from "./StoryVideoField.svelte";
  import StoryBlocks from "./StoryBlocks.svelte";

  let { id }: { id: string } = $props();
  const session = captureSession();
  const pending = new Map<string, PendingShowcaseImage>();
  let existing = $state<AdminStory | null>(null);
  let draft = $state<StoryDraft>(newStoryDraft());
  let baseline = $state(JSON.stringify(newStoryDraft()));
  let urls = $state<Record<string, string>>({});
  let shows = $state<{ id: string; title: string }[]>([]);
  let showError = $state("");
  let mediaError = $state("");
  let busy = $state<"load" | "save" | "publish" | "unpublish" | "">("load");
  let loadError = $state("");
  let error = $state("");
  let feedback = $state("");
  let conflict = $state(false);
  let preview = $state(false);
  let confirmation: { ask: ConfirmAsk };
  let alive = true;
  const listHref = $derived(storyAdminPath + page.url.search);
  const dirty = $derived(JSON.stringify(draft) !== baseline);
  const rendered = $derived(storyPreview(draft, urls, youtubeVideoId(draft.youtubeUrl)));

  function discardSelections() {
    for (const image of pending.values()) revokePendingShowcaseImage(image);
    pending.clear();
  }
  onDestroy(() => { alive = false; discardSelections(); });
  onMount(() => { void load(); void loadProductions(); });
  beforeNavigate(({ cancel, willUnload }) => {
    if (busy === "save" || busy === "publish" || busy === "unpublish") { cancel(); return; }
    if (dirty && (willUnload || !window.confirm("저장하지 않은 내용이 있어요. 이동할까요?"))) cancel();
  });

  function adopt(story: AdminStory) {
    existing = story;
    draft = structuredClone(story.draft);
    baseline = JSON.stringify(draft);
    conflict = false;
  }
  async function loadPhotos() {
    const snapshot = draft;
    mediaError = "";
    const ids = storyPhotoIds(snapshot).filter((assetId) => !assetId.startsWith("local:"));
    await Promise.all(ids.map(async (assetId) => {
      try {
        const result = await apiRequest<{ url: string }>(`/assets/${encodeURIComponent(assetId)}/url`, { session });
        if (alive && draft === snapshot) urls[assetId] = result.url;
      } catch {
        if (alive && draft === snapshot) mediaError = "일부 사진을 불러오지 못했어요.";
      }
    }));
  }
  async function load() {
    busy = "load"; loadError = ""; error = ""; feedback = "";
    try {
      if (id !== "new") {
        const story = await loadAdminStory(id, session);
        if (!alive) return;
        adopt(story);
        discardSelections();
        urls = {};
        void loadPhotos();
      }
    } catch (e) {
      if (alive) loadError = e instanceof Error ? e.message : "이야기를 불러오지 못했어요.";
    } finally { if (alive) busy = ""; }
  }
  async function loadProductions() {
    try {
      showError = "";
      const result = await apiRequest<{ id: string; title: string }[]>("/productions", { session });
      if (alive) shows = result;
    } catch { if (alive) showError = "연결할 공연 목록을 불러오지 못했어요."; }
  }
  function selectPhoto(file: File | undefined, cover: boolean) {
    if (!file || busy) return;
    if (!cover && draft.blocks.length >= 100) { error = "본문에는 항목을 100개까지 넣을 수 있어요."; return; }
    if ((!cover || !draft.coverAssetId) && storyPhotoIds(draft).length >= 12) { error = "한 이야기에 사진을 12장까지 넣을 수 있어요."; return; }
    try {
      const image = createPendingShowcaseImage(file, session);
      pending.set(image.id, image);
      urls[image.id] = image.previewUrl;
      if (cover) draft.coverAssetId = image.id;
      else draft.blocks.push({ type: "image", assetId: image.id, alt: "" });
      error = "";
    } catch (e) { error = e instanceof Error ? e.message : "사진을 선택하지 못했어요."; }
  }
  function cleaned(): StoryDraft {
    return {
      ...$state.snapshot(draft), title: draft.title.trim(), summary: draft.summary.trim(),
      coverAlt: draft.coverAssetId ? draft.coverAlt.trim() : "", youtubeUrl: draft.youtubeUrl.trim(),
      blocks: draft.blocks.filter((block) => block.type === "image" || block.text.trim())
    };
  }
  function showFailure(cause: unknown) {
    conflict = cause instanceof ApiError && cause.status === 409;
    error = conflict ? "다른 창에서 이야기를 수정했어요. 입력한 글을 복사한 뒤 최신 초안을 불러와 주세요."
      : cause instanceof Error ? cause.message : "변경 내용을 저장하지 못했어요.";
  }
  async function save() {
    if (busy || conflict) return;
    const next = cleaned();
    feedback = ""; error = "";
    if (!next.title) { error = "이야기의 제목을 입력해 주세요."; document.getElementById("story-title")?.focus(); return; }
    if (next.youtubeUrl && !youtubeVideoId(next.youtubeUrl)) { error = "YouTube 영상 주소를 확인해 주세요."; return; }
    if (next.blocks.some((b) => b.type !== "image" && b.text.length > 5000)) { error = "한 문단은 5,000자까지 입력할 수 있어요. 긴 글은 문단을 나눠 주세요."; return; }
    busy = "save";
    try {
      const resolved = await uploadStoryPhotos(next, pending, session);
      const story = await saveAdminStory(existing, resolved, session);
      if (!alive) return;
      adopt(story);
      feedback = story.publishedAt ? "수정 초안을 저장했어요. 공개본에 반영하면 관객에게 보여요." : "비공개 초안을 저장했어요.";
      toast.success(feedback);
      if (id === "new") {
        busy = "";
        await goto(`${storyAdminPath}/${story.id}${page.url.search}`, { replaceState: true, noScroll: true });
      } else {
        await loadPhotos();
        discardSelections();
      }
    } catch (e) { if (alive) showFailure(e); }
    finally { if (alive) busy = ""; }
  }
  async function publishChange(action: "publish" | "unpublish") {
    if (!existing || dirty || busy || conflict) return;
    if (action === "unpublish" && !(await confirmation.ask({
      title: "이야기를 비공개로 바꿀까요?", description: "관객에게 공개한 글을 내려요. 저장한 초안은 계속 편집할 수 있어요.", confirmLabel: "비공개로 전환"
    })).confirmed) return;
    busy = action; error = ""; feedback = "";
    try {
      const story = await changeStoryState(existing, action, session);
      if (!alive) return;
      adopt(story);
      feedback = action === "publish" ? "관객에게 이야기를 공개했어요." : "비공개로 전환했어요.";
      toast.success(feedback);
    } catch (e) { if (alive) showFailure(e); }
    finally { if (alive) busy = ""; }
  }
</script>

<AdminPage narrow class="pb-12">
  <a class="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground" href={listHref}><ChevronLeft class="size-4" /> 이야기 목록</a>
  <PageHeader title={id === "new" ? "이야기 쓰기" : "이야기 편집"}>
    {#snippet actions()}
      {#if existing && !loadError}
        <span class="rounded-full border px-3 py-1 text-sm">{storyStateLabel(existing)}</span>
        {#if existing.publishedAt}<Button variant="outline" href={`/stories/${existing.id}`} target="_blank" rel="noopener noreferrer">공개 글 보기</Button>{/if}
      {/if}
    {/snippet}
  </PageHeader>
  {#if loadError}
    <ErrorPanel message={loadError} onRetry={load} />
  {:else if busy === "load"}
    <p role="status" class="text-sm text-muted-foreground">초안을 불러오고 있어요.</p>
  {:else if existing?.deletedAt}
    <div class="space-y-3 rounded-xl border p-5"><p>휴지통에 있는 이야기예요. 복구한 뒤 편집할 수 있어요.</p><Button href="/admin/stories?status=trash" variant="outline">휴지통 보기</Button></div>
  {:else}
    <div class="flex items-center justify-between gap-2 border-b pb-3">
      <p class="text-sm text-muted-foreground" role="status">{dirty ? "저장하지 않은 변경이 있어요." : existing ? "저장한 초안" : "새 글"}</p>
      <Button variant="outline" size="touch" disabled={Boolean(busy)} onclick={() => preview = !preview} aria-expanded={preview}><Eye /> {preview ? "편집으로 돌아가기" : "미리보기"}</Button>
    </div>
    {#if preview}
      <section aria-label="공개 화면 미리보기" class="rounded-xl border bg-card p-4 sm:p-8"><StoryArticle story={rendered} preview /></section>
    {:else}
      <fieldset disabled={Boolean(busy)} class="min-w-0 space-y-7 rounded-xl border bg-card p-4 sm:p-7">
        <div class="space-y-2">
          <Label for="story-title">제목 (필수)</Label>
          <Input id="story-title" maxlength={120} bind:value={draft.title} required class="h-11" />
        </div>
        <div class="space-y-2">
          <Label for="story-summary">짧은 소개</Label>
          <Textarea id="story-summary" rows={2} bind:value={draft.summary} maxlength={300} />
        </div>
        <div class="space-y-3">
          <h2 class="text-base font-semibold">대표 이미지</h2>
          {#if draft.coverAssetId}
            {#if urls[draft.coverAssetId]}<img src={urls[draft.coverAssetId]} alt={draft.coverAlt || "선택한 대표 이미지"} class="max-h-64 w-auto max-w-full rounded-lg object-contain" />{/if}
            <Label for="story-cover-alt">대표 이미지 설명</Label>
            <Input id="story-cover-alt" maxlength={200} bind:value={draft.coverAlt} placeholder="사진에 담긴 장면" />
            <Button variant="ghost" onclick={() => { draft.coverAssetId = null; draft.coverAlt = ""; }}>대표 이미지 삭제</Button>
          {/if}
          <ImageDropzone label="대표 이미지" disabled={Boolean(busy)} onFiles={(files) => selectPhoto(files[0], true)} />
        </div>
        {#if mediaError}<ErrorPanel message={mediaError} onRetry={loadPhotos} />{/if}
        <StoryBlocks bind:blocks={draft.blocks} {urls} disabled={Boolean(busy)} onImage={(file) => selectPhoto(file,false)} />
        <StoryVideoField bind:value={draft.youtubeUrl} disabled={Boolean(busy)} />
        <div class="space-y-2">
          <Label for="story-production">관련 공연 (선택)</Label>
          <Select.Root type="single" disabled={Boolean(showError)} value={draft.relatedProductionId || "none"} onValueChange={(value) => draft.relatedProductionId = value === "none" ? null : value}>
            <Select.Trigger id="story-production" class="min-h-11 w-full min-w-0">{draft.relatedProductionId ? (shows.find((show) => show.id === draft.relatedProductionId)?.title ?? "연결된 공연") : "연결하지 않음"}</Select.Trigger>
            <Select.Content>
              <Select.Item value="none" label="연결하지 않음" />
              {#if draft.relatedProductionId && !shows.some((show) => show.id === draft.relatedProductionId)}<Select.Item value={draft.relatedProductionId} label="연결된 공연" />{/if}
              {#each shows as show (show.id)}<Select.Item value={show.id} label={show.title} />{/each}
            </Select.Content>
          </Select.Root>
          {#if showError}<p role="status" class="text-sm text-muted-foreground">{showError} <button type="button" class="min-h-11 underline" onclick={loadProductions}>다시 불러오기</button></p>{/if}
        </div>
      </fieldset>
    {/if}
    <div class="rounded-xl border bg-card p-4 sm:p-5">
      <p class="mb-3 text-sm text-muted-foreground">{existing?.publishedAt ? "수정한 초안은 ‘공개본에 반영’을 눌러야 관객에게 보입니다." : "초안을 저장한 뒤 공개하면 공연 이야기 목록에 실려요."}</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="touch" disabled={!dirty || Boolean(busy) || conflict} onclick={save}>{busy === "save" ? "저장 중…" : "초안 저장"}</Button>
        <Button size="touch" disabled={!existing || dirty || Boolean(busy) || conflict || Boolean(existing.publishedAt && !existing.hasDraftChanges)} onclick={() => publishChange("publish")}>{existing?.publishedAt ? "공개본에 반영" : "공개하기"}</Button>
        {#if existing?.publishedAt}<Button variant="ghost" size="touch" disabled={dirty || Boolean(busy) || conflict} onclick={() => publishChange("unpublish")}>비공개로 전환</Button>{/if}
      </div>
      {#if feedback}<p role="status" class="mt-3 text-sm">{feedback}</p>{/if}
      {#if error}<p role="alert" class="mt-3 text-sm text-destructive">{error}</p>{/if}
      {#if conflict}<Button variant="outline" size="touch" class="mt-2" onclick={async () => { if ((await confirmation.ask({ title: "최신 초안으로 바꿀까요?", description: "작성 중인 내용은 사라지고 저장된 최신 초안으로 바뀌어요.", confirmLabel: "최신 초안 불러오기" })).confirmed) await load(); }}>최신 초안 불러오기</Button>{/if}
    </div>
  {/if}
</AdminPage>
<ConfirmDialog bind:this={confirmation} />
