<script lang="ts">
  import { onDestroy } from "svelte";
  import { toast } from "svelte-sonner";
  import { apiRequest, streamNdjson, uploadForm, type StreamEvent } from "$lib/api/client";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import type { ImportPreview } from "$lib/domain/composition";
  import { outlineOf } from "$lib/domain/script-outline";
  import { counts, formatMmSs, parseMmSs, pruned, sceneMs, setSceneMs, speakers, totalMs, type Draft } from "$lib/domain/draft-review";

  let { pid, busy, hasSections, dirty = $bindable(false), onPreview, onCompose, onManual, onVideos }: {
    pid: string;
    busy: boolean;
    hasSections: boolean;
    dirty?: boolean;
    onPreview: (source: { scriptId: string }) => Promise<ImportPreview>;
    onCompose: (preview: ImportPreview) => Promise<boolean>;
    onManual: () => void;
    onVideos: () => void;
  } = $props();

  type Step = "input" | "analyzing" | "review" | "done";
  let step = $state<Step>("input");
  let source = $state<"file" | "paste">("file");
  let title = $state("");
  let text = $state("");
  let fileName = $state("");
  let reading = $state(false);
  let dragging = $state(false);
  let draft = $state<Draft | null>(null);
  let progress = $state<{ done: number; total: number } | null>(null);
  let elapsed = $state(0);
  let working = $state(false);
  let error = $state("");
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let limit: ReturnType<typeof setTimeout> | null = null;
  type Applied = { scriptId: string; newRoles: number; cues: number; scenes: number };
  let applied = $state<Applied | null>(null);
  function clearAnalysisTimers() {
    if (timer !== null) clearInterval(timer);
    if (limit !== null) clearTimeout(limit);
    timer = null; limit = null;
  }
  onDestroy(() => { controller?.abort(); clearAnalysisTimers(); });
  // AI가 지금 응답하는지 미리 확인한다(안 되면 기다리지 말고 바로 직접 만들기를 권한다).
  let ai = $state<{ available: boolean; slow?: boolean; reason: string | null } | null>(null);
  $effect(() => {
    void apiRequest<{ available: boolean; slow?: boolean; reason: string | null }>(`/productions/${pid}/ai/status`).then((value) => { ai = value; }).catch(() => { ai = null; });
  });
  let result = $state<{ scenes: number; roles: number; cues: number } | null>(null);

  const ready = $derived(text.trim().length >= 80);
  const outline = $derived(outlineOf(text));
  const summary = $derived(draft ? { ...counts(draft), ms: totalMs(draft), roles: speakers(draft) } : null);
  // 등록을 마친 뒤에는 남은 입력이 없다.
  $effect(() => { dirty = step === "analyzing" || step === "review" || (step === "input" && Boolean(text.trim())); });

  async function readFile(file: File) {
    error = "";
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["docx", "pdf", "txt"].includes(extension)) { error = "docx, pdf, txt 파일만 올릴 수 있어요."; return; }
    if (file.size > 15 * 1024 * 1024) { error = "파일은 15MB 이하여야 해요."; return; }
    reading = true;
    try {
      const form = new FormData();
      form.append("file", file);
      const extracted = await uploadForm<{ text: string; filename: string; chars: number }>(`/productions/${pid}/ai/extract`, form);
      text = extracted.text;
      fileName = file.name; // 브라우저가 아는 원래 이름을 쓴다(서버 응답의 이름은 인코딩이 깨질 수 있다).
      if (!title.trim()) title = fileName.replace(/\.[^.]+$/, "");
    } catch (failure) {
      error = failure instanceof Error ? failure.message : "파일을 읽지 못했어요.";
    } finally { reading = false; }
  }
  function pick(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) void readFile(file);
  }
  function drop(event: DragEvent) {
    event.preventDefault();
    dragging = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) void readFile(file);
  }

  async function analyze() {
    if (!ready || busy || working) return;
    error = ""; working = true; step = "analyzing"; progress = null; elapsed = 0;
    timer = setInterval(() => { elapsed += 1; }, 1000);
    controller = new AbortController();
    limit = setTimeout(() => controller?.abort(), 600_000);
    let finished = false;
    try {
      await streamNdjson(`/productions/${pid}/ai/cue-draft/stream`, { text }, (event: StreamEvent) => {
        if (event.type === "progress") progress = { done: Number(event.done) || 0, total: Number(event.total) || 1 };
        else if (event.type === "error") throw new Error(typeof event.message === "string" ? event.message : "AI 분석에 실패했어요.");
        else if (event.type === "result") {
          draft = event.draft as Draft;
          finished = true;
          if (Number(event.truncatedChunks) > 0) toast.warning("대본이 매우 길어 앞부분만 처리했어요. 나머지는 이어서 한 번 더 등록해 주세요.");
        }
      }, { signal: controller.signal });
      if (!finished || !draft) throw new Error("AI 분석 결과가 비어 있어요. 다시 시도해 주세요.");
      step = "review";
    } catch (failure) {
      step = "input";
      error = failure instanceof DOMException && failure.name === "AbortError"
        ? "분석을 멈췄어요. 대본이 길면 막 단위로 나누어 등록해 보세요."
        : failure instanceof Error && /network|fetch|load failed|terminated|aborted/i.test(failure.message)
          ? "서버와 연결이 끊겨 분석을 마치지 못했어요. 입력한 대본은 그대로 있어요. 다시 눌러 주세요."
          : failure instanceof Error ? failure.message : "AI 분석에 실패했어요.";
    } finally {
      clearAnalysisTimers(); controller = null; working = false; progress = null;
    }
  }
  function cancel() { controller?.abort(); }

  function editTime(scene: Draft["acts"][number]["scenes"][number], value: string, input: HTMLInputElement) {
    const ms = parseMmSs(value);
    if (ms === null) { input.value = formatMmSs(sceneMs(scene)); error = "시간은 3:30 또는 210(초) 형식으로 1초 이상 입력하세요."; return; }
    error = "";
    setSceneMs(scene, ms);
    draft = draft; // 중첩 값이 바뀌었음을 알린다.
    input.value = formatMmSs(sceneMs(scene));
  }
  function removeScene(actIndex: number, sceneIndex: number) {
    if (!draft) return;
    draft.acts[actIndex].scenes.splice(sceneIndex, 1);
    draft = pruned(draft);
  }

  async function register() {
    if (!draft || busy || working) return;
    const finalDraft = pruned(draft);
    if (!applied && !finalDraft.acts.length) { error = "등록할 장면이 없어요."; return; }
    working = true; error = "";
    try {
      // 대본 저장이 끝났다면 구성 반영만 재시도해 같은 대본을 중복 생성하지 않는다.
      applied ??= await apiRequest<Applied>(`/productions/${pid}/ai/cue-draft/apply`, {
        method: "POST", body: JSON.stringify({ scriptTitle: title.trim() || "AI 구성 대본", draft: finalDraft })
      });
      const preview = await onPreview({ scriptId: applied.scriptId });
      if (!(await onCompose(preview))) throw new Error("대본·역할·큐는 등록했지만 장·막 구성에 반영하지 못했어요. '구성 반영 다시 시도'를 누르면 등록한 대본을 그대로 사용해요.");
      result = { scenes: applied.scenes, roles: applied.newRoles, cues: applied.cues };
      step = "done";
    } catch (failure) {
      error = failure instanceof Error ? failure.message : "등록하지 못했어요.";
    } finally { working = false; }
  }
  function reset() { step = "input"; draft = null; applied = null; text = ""; fileName = ""; title = ""; result = null; error = ""; }
</script>

<section class="space-y-5" aria-label="대본 등록">
  <div>
    <h2 class="text-lg font-semibold">대본 등록</h2>
    <p class="text-muted-foreground mt-1 text-sm leading-relaxed">
      대본 파일을 올리면 AI가 <strong class="text-foreground">막·장면(곡 단위) · 배역 · 큐 · 예상 시간</strong>을 한 번에 만들어요. 만든 결과는 등록 전에 모두 고칠 수 있고, 등록한 뒤에도 ‘글 고치기’·‘줄별 고치기’에서 언제든 직접 고칠 수 있어요.
    </p>
  </div>

  {#if step === "input"}
    <div class="grid gap-4">
      <label class="grid gap-1.5 text-sm font-medium">대본 이름
        <Input bind:value={title} maxlength={120} placeholder="예: 따뜻한 것들의 무게 최종본" />
      </label>

      <div class="bg-muted inline-flex w-fit rounded-lg p-0.5" role="group" aria-label="대본 넣는 방법">
        <button type="button" class={["min-h-10 rounded-md px-4 text-sm", source === "file" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"]} aria-pressed={source === "file"} onclick={() => (source = "file")}>파일 올리기</button>
        <button type="button" class={["min-h-10 rounded-md px-4 text-sm", source === "paste" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"]} aria-pressed={source === "paste"} onclick={() => (source = "paste")}>붙여넣기</button>
      </div>

      {#if source === "file"}
        <label
          class={["flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors", dragging ? "border-primary bg-primary/5" : "hover:bg-muted/40"]}
          ondragover={(event) => { event.preventDefault(); dragging = true; }}
          ondragleave={() => (dragging = false)}
          ondrop={drop}
        >
          <input type="file" class="sr-only" accept=".docx,.pdf,.txt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onchange={pick} disabled={reading || busy} />
          {#if reading}
            <span class="text-sm font-medium">파일에서 글을 읽는 중…</span>
          {:else if fileName}
            <span class="text-sm font-semibold">{fileName}</span>
            <span class="text-muted-foreground text-xs">{text.length.toLocaleString()}자를 읽었어요 · 다른 파일을 올리려면 누르거나 끌어다 놓으세요</span>
          {:else}
            <span class="text-sm font-semibold">대본 파일을 끌어다 놓거나 눌러서 선택하세요</span>
            <span class="text-muted-foreground text-xs">Word(.docx) · PDF · 텍스트(.txt) · 15MB 이하</span>
          {/if}
        </label>
      {/if}

      {#if text.trim()}
        <div class="bg-muted/40 space-y-2 rounded-xl border p-3 text-sm" aria-label="제목 인식 요약">
          <p class="font-semibold">이렇게 읽었어요 <span class="text-muted-foreground font-normal">· {text.trim().length.toLocaleString()}자</span></p>
          {#if outline.items.length}
            <p class="text-muted-foreground text-xs">{outline.acts ? `막·장 ${outline.acts}개` : ""}{outline.scenes ? ` · 장면 ${outline.scenes}개` : ""}{outline.songs ? ` · 노래 ${outline.songs}곡` : ""} — 이 제목들을 기준으로 AI가 나눠요.</p>
            <ul class="max-h-48 space-y-0.5 overflow-y-auto text-sm">
              {#each outline.items as item (item.line)}
                <li class={["flex items-baseline gap-2", item.level === 1 && "ps-4", item.level === 2 && "ps-8"]}>
                  <span class={["rounded px-1.5 py-px text-[11px] font-semibold", item.kind === "곡" ? "bg-violet-500/15 text-violet-700 dark:text-violet-300" : item.kind === "메모" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-primary/15 text-primary"]}>{item.kind}</span>
                  <span class="min-w-0 break-words">{item.title}</span>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="text-muted-foreground text-xs leading-relaxed">“1막”, “제1장”, “넘버 1” 같은 제목을 찾지 못했어요. 괜찮아요. 내용을 보고 AI가 장면을 나누고, 등록 전에 직접 고칠 수 있어요.</p>
          {/if}
        </div>
      {/if}

      {#if source === "paste"}
        <label class="grid gap-1.5 text-sm font-medium">
          대본 내용
          <Textarea bind:value={text} rows={14} maxlength={120000} placeholder="막·장·넘버 제목, 대사, 가사, 지문을 그대로 붙여넣으세요." disabled={reading || busy} />
        </label>
      {:else if text}
        <details class="rounded-xl border p-3">
          <summary class="cursor-pointer text-sm font-medium">읽어 온 내용 보기 · 고치기</summary>
          <Textarea class="mt-3" bind:value={text} rows={12} maxlength={120000} aria-label="읽어 온 내용" disabled={reading || busy} />
          <p class="text-muted-foreground mt-1 text-xs">글자가 잘못 읽혔을 때만 고치면 돼요. 서식(굵게·크기)은 반영되지 않아요.</p>
        </details>
      {/if}
      {#if source === "paste" && !ready}<p class="text-muted-foreground -mt-2 text-xs">80자 이상 필요</p>{/if}

      {#if hasSections}
        <p class="bg-muted/50 rounded-lg px-3 py-2 text-xs leading-relaxed">이미 구성된 장·막이 있어요. 새 대본은 기존 구성 <strong>뒤에 추가</strong>되며 기존 내용은 지우지 않아요.</p>
      {/if}

      <div class="flex flex-wrap items-center gap-2">
        <Button class="min-h-11" disabled={!ready || reading || busy} onclick={analyze}>AI로 자동 구성</Button>
        <Button variant="ghost" class="min-h-11" disabled={busy} onclick={onManual}>AI 없이 직접 만들기</Button>
      </div>
    </div>

  {:else if step === "analyzing"}
    <div class="space-y-4 rounded-2xl border p-6 text-center" role="status" aria-live="polite">
      <p class="font-semibold">AI가 대본을 읽고 구성을 만드는 중이에요</p>
      <div class="bg-muted mx-auto h-2 w-full max-w-md overflow-hidden rounded-full">
        <div class="bg-primary h-full rounded-full transition-all" style={`width:${progress ? Math.max(6, Math.round((progress.done / progress.total) * 100)) : 6}%`}></div>
      </div>
      <p class="text-muted-foreground text-sm">{progress ? `${progress.done}/${progress.total} 부분 완료 · ` : ""}{elapsed}초 경과 · 보통 1~4분 걸려요</p>
      {#if elapsed > 150 && !progress?.done}
        <p class="text-sm text-amber-600 dark:text-amber-400">평소보다 오래 걸려요. AI가 바쁜 것 같아요. 조금 더 기다리거나, 멈추고 나중에 다시 시도하거나 직접 만들 수 있어요.</p>
      {/if}
      <Button variant="outline" onclick={cancel}>멈추기</Button>
    </div>

  {:else if step === "review" && draft && summary}
    <div class="space-y-4">
      <div class="bg-muted/40 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border p-3 text-sm">
        <span>막 <strong>{summary.acts}</strong></span><span>장면 <strong>{summary.scenes}</strong></span><span>대사·지문 <strong>{summary.lines}</strong>줄</span><span>큐 <strong>{summary.cues}</strong>개</span>
        <span>총 예상 시간 <strong class="font-mono tabular-nums">{formatMmSs(summary.ms)}</strong></span>
      </div>
      {#if summary.roles.length}
        <p class="text-sm"><span class="text-muted-foreground">만들어질 배역</span> {#each summary.roles as role (role)}<span class="bg-secondary ms-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium">{role}</span>{/each}</p>
      {/if}
      {#if draft.characters?.length}
        <ul class="text-muted-foreground space-y-0.5 text-xs">
          {#each draft.characters as character (character.name)}<li><strong class="text-foreground">{character.name}</strong> · {character.description}</li>{/each}
        </ul>
      {/if}
      <p class="text-muted-foreground text-xs leading-relaxed">제목과 시간을 바로 고칠 수 있어요. 시간은 대본에 적힌 시간이 없어서 AI가 추정한 값이에요(예: 3:30 또는 210초). 곡 장면은 가사가 일부만 있어도 곡 길이만큼 잡아요.</p>

      <div class="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
        {#each draft.acts as act, actIndex (actIndex)}
          <div class="rounded-xl border">
            <div class="bg-muted/40 flex items-center gap-2 border-b px-3 py-2">
              <span class="text-primary text-xs font-bold">막·장</span>
              <Input class="h-9 flex-1 font-semibold" bind:value={act.title} maxlength={120} aria-label="막 제목" disabled={working || applied !== null} />
            </div>
            <ul class="divide-y">
              {#each act.scenes as scene, sceneIndex (sceneIndex)}
                <li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_5.5rem_auto]">
                  <Input class="h-9" bind:value={scene.title} maxlength={120} aria-label="장면 제목" disabled={working || applied !== null} />
                  <input
                    class="bg-background h-9 w-22 rounded-md border px-2 text-center font-mono text-sm tabular-nums"
                    value={formatMmSs(sceneMs(scene))}
                    aria-label={`${scene.title} 시간`}
                    disabled={working || applied !== null}
                    onchange={(event) => editTime(scene, event.currentTarget.value, event.currentTarget)}
                  />
                  <Button variant="ghost" size="sm" class="min-h-9" onclick={() => removeScene(actIndex, sceneIndex)} aria-label={`${scene.title} 제외`} disabled={working || applied !== null}>제외</Button>
                  <p class="text-muted-foreground col-span-full text-xs">{scene.lines.length}줄 · 큐 {scene.cues.length}개{scene.summary ? ` · ${scene.summary}` : ""}</p>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button class="min-h-11" disabled={busy || working} onclick={register}>{working ? "등록 중…" : applied ? "구성 반영 다시 시도" : "이대로 등록"}</Button>
        <Button variant="outline" class="min-h-11" disabled={busy || working || applied !== null} onclick={() => { step = "input"; }}>대본으로 돌아가기</Button>
      </div>
    </div>

  {:else if step === "done" && result}
    <div class="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-6">
      <p class="font-semibold">등록했어요</p>
      <p class="text-sm leading-relaxed">장면 {result.scenes}개 · 큐 {result.cues}개 · 새 배역 {result.roles}명을 만들고 장·막 구성에 반영했어요. 다음은 장면별 영상을 연결하는 단계예요. 영상이 없어도 연습 화면에서 대본과 시간을 먼저 확인할 수 있어요.</p>
      <div class="flex flex-wrap gap-2">
        <Button class="min-h-11" onclick={onVideos}>다음: 장면 영상 연결</Button>
        <Button href={`/app/p/${pid}/live`} variant="outline" class="min-h-11">연습 화면에서 보기</Button>
        <Button href={`/app/p/${pid}/cuesheet`} variant="outline" class="min-h-11">큐시트 보기</Button>
        <Button variant="outline" class="min-h-11" onclick={reset}>다른 대본 등록</Button>
      </div>
    </div>
  {/if}

  {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
</section>
