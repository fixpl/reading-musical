<script lang="ts">
  import { NativeSelect } from "$lib/components/ui/native-select";
  import { onMount } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import BookOpen from "@lucide/svelte/icons/book-open";
  import Plus from "@lucide/svelte/icons/plus";
  import { ApiError } from "$lib/api/client";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import { loadAssistantSettings, saveAssistantSettings, publishAssistantSettings, type AssistantSettings } from "$lib/api/assistant-settings";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import AiSettingsNav from "$lib/components/admin/ai-settings-nav.svelte";
  import AssistantArticleEditor from "$lib/components/admin/assistant-article-editor.svelte";
  import SettingsSection from "$lib/components/admin/settings-section.svelte";
  import { Button } from "$lib/components/ui/button";
  import { ConfirmDialog } from "$lib/components/ui/confirm-dialog";
  import { ErrorPanel } from "$lib/components/ui/error-panel";
  import { FormField } from "$lib/components/ui/form-field";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import { LoadingBlock } from "$lib/components/ui/loading-block";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { StatusBadge } from "$lib/components/ui/status-badge";
  import { EMPTY_SETTINGS_DRAFT, MAX_ARTICLES, newArticleDraft, toContent, toDraft, validateContent, type SettingsDraft } from "$lib/domain/assistant-settings-draft";
  import { formatDateTime } from "$lib/domain/labels";

  const session = captureSession();
  let record = $state<AssistantSettings | null>(null);
  let draft = $state<SettingsDraft>(structuredClone(EMPTY_SETTINGS_DRAFT));
  let baseline = $state("");
  let busy = $state<"load" | "save" | "publish" | null>("load");
  let error = $state("");
  let feedback = $state("");
  let conflict = $state(false);
  let confirm = $state<ConfirmDialog>();
  const dirty = $derived(Boolean(record && JSON.stringify(draft) !== baseline));
  const unpublished = $derived(Boolean(record?.revision && JSON.stringify(record.draft) !== JSON.stringify(record.published?.content)));
  const saveStatus = $derived(
    dirty ? "저장하지 않은 내용이 있어요."
      : !record?.revision ? "안내를 추가한 뒤 초안을 저장해 주세요."
      : unpublished ? "초안을 저장했어요. 게시하면 도우미에 적용돼요."
      : "게시한 안내와 같은 내용이에요."
  );

  function sync(value: AssistantSettings, keepDraft = false) {
    record = value;
    baseline = JSON.stringify(toDraft(value.draft));
    if (!keepDraft) draft = toDraft(value.draft);
  }
  function showError(cause: unknown) {
    if (!isCurrentSession(session)) return;
    conflict = cause instanceof ApiError && cause.status === 409;
    error = cause instanceof Error ? cause.message : "안내서를 저장하지 못했어요. 입력 내용은 남아 있어요.";
  }
  function editing() {
    feedback = "";
    if (!conflict) error = "";
  }
  async function load(keepDraft = false) {
    busy = "load"; error = ""; feedback = "";
    try {
      const value = await loadAssistantSettings(session);
      if (!isCurrentSession(session)) return;
      sync(value, keepDraft); conflict = false;
      if (keepDraft) feedback = "최신 게시 상태를 불러왔어요. 입력한 내용은 유지했어요. 저장하면 현재 초안을 이 내용으로 바꿔요.";
    } catch (cause) { showError(cause); }
    finally { busy = null; }
  }
  async function save() {
    if (!record || busy || conflict || !dirty) return;
    const value = toContent(draft);
    error = validateContent(value); feedback = "";
    if (error) return;
    busy = "save";
    try {
      const result = await saveAssistantSettings(record.revision, value, session);
      if (!isCurrentSession(session)) return;
      sync(result); feedback = "초안을 저장했어요. 도우미에 적용하려면 안내서 게시를 눌러 주세요.";
    } catch (cause) { showError(cause); }
    finally { busy = null; }
  }
  async function publish() {
    if (!record?.revision || busy || dirty || conflict || !unpublished || !confirm) return;
    const revision = record.revision;
    const result = await confirm.ask({ title: "이 안내서를 도우미에 적용할까요?", description: "지금 저장한 운영 안내와 응답 방식을 새 질문부터 사용해요. 이전 대화의 답변은 그대로 남아요.", confirmLabel: "안내서 게시" });
    if (!result.confirmed || !isCurrentSession(session) || record.revision !== revision || dirty) return;
    busy = "publish"; error = ""; feedback = "";
    try {
      const value = await publishAssistantSettings(revision, session);
      if (!isCurrentSession(session)) return;
      sync(value); feedback = "안내서를 게시했어요. 새 질문으로 적용 내용을 확인해 주세요.";
    } catch (cause) { showError(cause); }
    finally { busy = null; }
  }
  function addArticle() {
    if (busy || draft.articles.length >= MAX_ARTICLES) return;
    editing();
    const article = newArticleDraft();
    draft.articles.push(article);
    requestAnimationFrame(() => document.getElementById(`article-title-${article.id}`)?.focus());
  }
  async function removeArticle(id: string) {
    if (busy || !confirm) return;
    const article = draft.articles.find(item => item.id === id);
    if (!article) return;
    const result = await confirm.ask({ title: "이 안내를 초안에서 뺄까요?", description: article.title || "아직 제목을 입력하지 않은 안내예요.", confirmLabel: "초안에서 빼기", destructive: true });
    if (result.confirmed && isCurrentSession(session) && !busy) { editing(); draft.articles = draft.articles.filter(item => item.id !== id); }
  }
  beforeNavigate(({ cancel, willUnload }) => {
    if (busy === "save" || busy === "publish") { cancel(); return; }
    if (dirty && (willUnload || !window.confirm("저장하지 않은 안내가 있어요. 이동할까요?"))) cancel();
  });
  onMount(() => { void load(); });
</script>

<AdminPage class="max-w-4xl">
  <AiSettingsNav />
  <PageHeader title="도우미 안내·설정" />

  {#if !record}
    {#if busy}<LoadingBlock lines={5} />{:else}<ErrorPanel title="도우미 설정을 불러오지 못했어요" message={error} onRetry={() => load()} />{/if}
  {:else}
    {@const current = record}
    <SettingsSection id="published-guide" title="지금 도우미가 참고하는 안내">
      {#snippet status()}
        <StatusBadge tone={current.published ? "success" : "neutral"}>{current.published ? "운영 안내 적용 중" : "기본 사용 안내 사용 중"}</StatusBadge>
      {/snippet}
      <dl class="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt class="text-muted-foreground">기본 사용 안내 버전</dt><dd class="mt-1 font-medium">{current.builtinVersion}</dd></div>
        <div><dt class="text-muted-foreground">운영 안내 최근 게시</dt><dd class="mt-1 font-medium">{current.published ? formatDateTime(current.published.publishedAt) : "아직 게시하지 않았어요"}</dd></div>
      </dl>
      {#if current.published}
        {@const published = current.published.content}
        <details class="border-t pt-3 text-sm">
          <summary class="min-h-11 cursor-pointer py-2 font-medium">현재 게시한 안내 확인</summary>
          <div class="grid gap-3 pt-2 pb-2">
            <p>응답 방식: {published.responseStyle === "guided" ? "차근차근 안내" : "핵심부터 안내"}</p>
            {#if published.instructions}<p class="leading-6 whitespace-pre-wrap">{published.instructions}</p>{/if}
            {#each published.articles as article (article.id)}
              <div class="border-t pt-3">
                <h3 class="font-semibold">{article.title}</h3>
                <p class="mt-1 leading-6">{article.summary}</p>
                <ol class="mt-2 list-decimal space-y-1 ps-5">{#each article.steps as step, index (index)}<li>{step}</li>{/each}</ol>
              </div>
            {/each}
            {#if !published.articles.length}<p class="text-muted-foreground">추가한 운영 안내는 없어요.</p>{/if}
          </div>
        </details>
      {/if}
    </SettingsSection>

    <form aria-label="도우미 운영 안내" aria-busy={busy !== null} oninput={editing} onchange={editing} onsubmit={(event) => { event.preventDefault(); void save(); }} class="grid gap-6">
      <fieldset disabled={busy !== null} class="grid min-w-0 gap-6 disabled:opacity-70">
        <SettingsSection id="response-style" title="어떻게 안내할까요?" description="운영자·관리자만 대화할 수 있어요. 일반 회원에게는 채팅이 보이지 않아요.">
          <FormField label="기관 이름" for="assistant-org" hint="도우미가 운영 안내를 설명할 때 참고할 이름이에요.">
            <Input id="assistant-org" bind:value={draft.organizationName} maxlength={80} class="h-11 text-base" autocomplete="organization" aria-describedby="assistant-org-hint" />
          </FormField>
          <FormField label="응답 방식" for="assistant-style">
            <NativeSelect id="assistant-style" bind:value={draft.responseStyle} class="w-full text-base">
              <option value="guided">차근차근 안내 — 할 일과 화면을 순서대로</option>
              <option value="concise">핵심부터 안내 — 지금 필요한 내용만 짧게</option>
            </NativeSelect>
          </FormField>
          <FormField label="응대 참고사항" for="assistant-instructions" hint="안내 말투와 기관 업무의 주의사항을 적어 주세요. 실제 일정이나 인원은 현재 기록을 확인해요. 저장·발송 전 확인 절차와 접근 권한은 바뀌지 않아요.">
            <Textarea id="assistant-instructions" bind:value={draft.instructions} maxlength={2000} rows={4} class="min-h-32 text-base md:text-base"
              aria-describedby="assistant-instructions-hint" placeholder="예: 화면의 메뉴 이름을 그대로 쓰고, 한 번에 한 가지씩 안내해 주세요." />
          </FormField>
        </SettingsSection>

        <section class="grid gap-4" aria-labelledby="manual-articles-title">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="grid gap-1">
              <h2 id="manual-articles-title" class="text-base font-semibold">우리 기관의 운영 안내</h2>
              <p class="text-muted-foreground text-sm leading-6">공연 준비물, 신청 상담 절차처럼 반복해서 알려 줄 내용을 적어 주세요.</p>
            </div>
            <Button type="button" variant="outline" size="touch" disabled={draft.articles.length >= MAX_ARTICLES} onclick={addArticle}><Plus aria-hidden="true" class="size-4" />안내 추가</Button>
          </div>
          {#if !draft.articles.length}
            <div class="bg-card rounded-xl border border-dashed px-5 py-7">
              <p class="font-medium">아직 추가한 안내가 없어요.</p>
              <p class="text-muted-foreground mt-2 text-sm leading-6">‘안내 추가’를 눌러 제목과 순서를 적어 주세요. 추가 안내가 없어도 기본 사용 방법은 물어볼 수 있어요.</p>
            </div>
          {/if}
          {#each draft.articles as article, index (article.id)}
            <AssistantArticleEditor bind:article={draft.articles[index]} {index} onRemove={removeArticle} />
          {/each}
        </section>
      </fieldset>

      <div class="bg-card sticky bottom-0 z-10 grid gap-3 rounded-xl border p-4 shadow-sm">
        {#if error}<p role="alert" class="text-destructive text-sm leading-6">{error}</p>{/if}
        {#if conflict}<Button type="button" variant="outline" size="touch" disabled={busy !== null} onclick={() => load(true)}>내 입력을 유지하고 최신 상태 확인</Button>{/if}
        {#if feedback}<p role="status" class="text-sm leading-6">{feedback}</p>{/if}
        <div class="flex flex-wrap items-center justify-between gap-3">
          {#if !feedback}<p class="text-muted-foreground text-sm">{saveStatus}</p>{/if}
          <div class="flex w-full flex-col gap-2 sm:ms-auto sm:w-auto sm:flex-row">
            <Button type="submit" variant="outline" size="touch" disabled={!dirty || busy !== null || conflict}>{busy === "save" ? "저장 중…" : "초안 저장"}</Button>
            <Button type="button" size="touch" disabled={!record.revision || dirty || !unpublished || busy !== null || conflict} onclick={publish}>{busy === "publish" ? "게시 중…" : "안내서 게시"}</Button>
          </div>
        </div>
      </div>
    </form>
  {/if}
</AdminPage>
<ConfirmDialog bind:this={confirm} />
