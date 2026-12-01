<script lang="ts">
  import { onDestroy } from "svelte";
  import { ApiError, apiRequest, streamNdjson, uploadForm, type StreamEvent } from "$lib/api/client";
  import { captureSession, isCurrentSession } from "$lib/api/session";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import { FormField } from "$lib/components/ui/form-field";
  import { outlineOf } from "$lib/domain/script-outline";
  import { counts, formatMmSs, parseMmSs, pruned, sceneMs, setSceneMs, speakers, totalMs, type Draft } from "$lib/domain/draft-review";
  import { formatTimelineTime } from "$lib/domain/performance-timeline";
  import type { CueReview, DirectorCue } from "$lib/domain/director-cues";
  import DirectorCueReview from "./director-cue-review.svelte";

  let { pid, busy, hasSections, revision, dirty = $bindable(false), onRegistered, onOffline, onManual, onVideos }: {
    pid: string;
    busy: boolean;
    hasSections: boolean;
    dirty?: boolean;
    revision: number;
    onRegistered: (id?: string) => Promise<number>;
    onOffline: (text: string) => void;
    onManual: () => void;
    onVideos: () => void;
  } = $props();

  type Step = "input" | "analyzing" | "review" | "done";
  let step = $state<Step>("input");
  let source = $state<"file" | "paste">("file");
  let title = $state("");
  let text = $state("");
  let fileName = $state("");
  let cueFileName = $state("");
  let cueSheet = $state<DirectorCue[]>([]);
  let cueReading = $state(false);
  let cueReview = $state<CueReview | null>(null);
  let includedCues = $state<Record<string, boolean>>({});
  let linkedScenes = $state<Record<string, string>>({});
  let reading = $state(false);
  let dragging = $state(false);
  let draft = $state<Draft | null>(null);
  let progress = $state<{ done: number; total: number; comparing: boolean } | null>(null);
  let elapsed = $state(0);
  let working = $state(false);
  let error = $state("");
  let timeError = $state("");
  const viewSession = captureSession();
  let disposed = false;
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let limit: ReturnType<typeof setTimeout> | null = null;
  type Applied = { scriptId: string; newRoles: number; cues: number; scenes: number; ids: string[] };
  let applied = $state<Applied | null>(null);
  let pending = $state<{ body: string; revision: number } | null>(null);
  let conflicted = $state(false);
  let aiCheck = $state(0);
  function clearAnalysisTimers() {
    if (timer !== null) clearInterval(timer);
    if (limit !== null) clearTimeout(limit);
    timer = null; limit = null;
  }
  onDestroy(() => { disposed = true; controller?.abort(); clearAnalysisTimers(); });
  type AiStatus = { available: boolean; slow?: boolean; reason: string | null };
  let ai = $state<AiStatus | null>(null);
  $effect(() => {
    void aiCheck;
    const check = new AbortController();
    ai = null;
    void apiRequest<AiStatus>(`/productions/${pid}/ai/status`, { signal: check.signal, session: viewSession })
      .then((value) => { if (!check.signal.aborted) ai = value; })
      .catch(() => {
        if (!check.signal.aborted) ai = { available: false, reason: "AI 연결 상태를 확인하지 못했어요." };
      });
    return () => check.abort();
  });
  let result = $state<{ scenes: number; roles: number; cues: number } | null>(null);

  const MIN_TEXT_CHARS = 80;
  const MAX_TEXT_CHARS = 120_000;
  const tooLong = $derived(text.length > MAX_TEXT_CHARS);
  const ready = $derived(text.trim().length >= MIN_TEXT_CHARS && !tooLong);
  const outline = $derived(outlineOf(text));
  const summary = $derived(draft ? { ...counts(draft), ms: totalMs(draft), roles: speakers(draft) } : null);
  const reviewScenes = $derived(draft?.acts.flatMap(act => act.scenes.flatMap(scene =>
    scene.reviewId ? [{ id: scene.reviewId, title: scene.title, act: act.title }] : []
  )) ?? []);
  // 등록을 마친 뒤에는 남은 입력이 없다.
  $effect(() => { dirty = step === "analyzing" || step === "review" || (step === "input" && Boolean(text.trim() || cueFileName)); });

  async function readFile(file: File) {
    if (disposed || !isCurrentSession(viewSession) || reading || busy || working) return;
    error = "";
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["docx", "pdf", "md", "txt"].includes(extension)) { error = "Word(.docx), PDF, Markdown(.md), 텍스트(.txt)만 올릴 수 있어요."; return; }
    if (file.size > 15 * 1024 * 1024) { error = "파일은 15MB 이하여야 해요."; return; }
    reading = true;
    try {
      const form = new FormData();
      form.append("file", file);
      const extracted = await uploadForm<{ text: string; filename: string; chars: number }>(`/productions/${pid}/ai/extract`, form);
      text = extracted.text;
      fileName = file.name; // 브라우저가 아는 원래 이름을 쓴다(서버 응답의 이름은 인코딩이 깨질 수 있다).
      if (!title.trim()) title = fileName.replace(/\.[^.]+$/, "").slice(0, 120);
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

  async function pickCueSheet(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (disposed || !isCurrentSession(viewSession) || !file || busy || working || cueReading) return;
    error = "";
    if (!file.name.toLowerCase().endsWith(".docx") || file.size > 2 * 1024 * 1024) {
      error = "큐시트는 2MB 이하의 Word(.docx) 파일을 올려 주세요.";
      return;
    }
    cueReading = true;
    try {
      const form = new FormData();
      form.append("file", file);
      const extracted = await uploadForm<{ rows: DirectorCue[] }>(`/productions/${pid}/ai/cue-sheet/extract`, form);
      cueSheet = extracted.rows;
      cueFileName = file.name;
    } catch (failure) {
      error = failure instanceof Error ? failure.message : "큐시트에서 표를 읽지 못했어요.";
    } finally { cueReading = false; }
  }

  async function analyze() {
    if (disposed || !isCurrentSession(viewSession) || !ai?.available || !ready || reading || cueReading || busy || working) return;
    error = ""; timeError = ""; working = true; step = "analyzing"; progress = null; elapsed = 0;
    cueReview = null; includedCues = {}; linkedScenes = {};
    timer = setInterval(() => { elapsed += 1; }, 1000);
    controller = new AbortController();
    limit = setTimeout(() => controller?.abort(), 600_000);
    let finished = false;
    let analysisError: string | null = null;
    try {
      const body = cueSheet.length ? { text, cueSheet: $state.snapshot(cueSheet) } : { text };
      await streamNdjson(`/productions/${pid}/ai/cue-draft/stream`, body, (event: StreamEvent) => {
        if (event.type === "progress") progress = { done: Number(event.done) || 0, total: Number(event.total) || 1, comparing: event.stage === "cue-review" };
        else if (event.type === "error") analysisError = typeof event.message === "string" ? event.message : "AI 분석에 실패했어요.";
        else if (event.type === "result") {
          const incoming = event.draft as Draft;
          const review = event.cueReview as CueReview | undefined;
          if (review) {
            for (const scene of review.scenes) {
              const draftScene = incoming.acts[scene.actIndex]?.scenes[scene.sceneIndex];
              if (draftScene) draftScene.reviewId = scene.id;
            }
            cueReview = review;
            includedCues = Object.fromEntries(review.matches.map(cue => [cue.id, cue.status === "candidate"]));
            linkedScenes = Object.fromEntries(review.matches.map(cue => [cue.id, cue.sceneId ?? ""]));
          }
          draft = incoming;
          finished = true;
          if (Number(event.truncatedChunks) > 0) analysisError = "일부만 분석되어 초안을 반영할 수 없어요. 막이나 장면별로 나눠 주세요.";
        }
      }, { signal: controller.signal });
      if (analysisError) throw new Error(analysisError);
      if (!finished || !draft) throw new Error("AI 분석 결과가 비어 있어요. 다시 시도해 주세요.");
      step = "review";
    } catch (failure) {
      step = "input";
      error = failure instanceof DOMException && failure.name === "AbortError"
        ? "분석을 멈췄어요. 대본이 길면 막 단위로 나누어 등록해 주세요."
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
    if (ms === null) { input.value = formatMmSs(sceneMs(scene)); timeError = `“${scene.title}”의 시간은 3:30 또는 210(초)처럼 1초 이상으로 입력해 주세요.`; return; }
    timeError = "";
    setSceneMs(scene, ms);
    input.value = formatMmSs(sceneMs(scene));
  }
  function removeScene(actIndex: number, sceneIndex: number) {
    if (!draft) return;
    const id = draft.acts[actIndex].scenes[sceneIndex]?.reviewId;
    if (id) for (const cueId of Object.keys(linkedScenes)) {
      if (linkedScenes[cueId] === id) {
        linkedScenes[cueId] = "";
        includedCues[cueId] = false;
      }
    }
    draft.acts[actIndex].scenes.splice(sceneIndex, 1);
    draft = pruned(draft);
  }

  function reviewedCuePayload() {
    if (!draft || !cueReview) return [];
    const sceneIndexById = new Map(pruned(draft).acts.flatMap((act, actIndex) => act.scenes.flatMap((scene, sceneIndex) =>
      scene.reviewId ? [[scene.reviewId, { actIndex, sceneIndex }] as const] : []
    )));
    return cueReview.matches.filter(cue => includedCues[cue.id]).map(cue => {
      const target = sceneIndexById.get(linkedScenes[cue.id]);
      return { number: cue.number, startMs: cue.startMs, note: cue.note, actions: cue.actions,
        actIndex: target?.actIndex ?? null, sceneIndex: target?.sceneIndex ?? null };
    });
  }

  async function register(directorCues: ReturnType<typeof reviewedCuePayload> = []) {
    if (disposed || !isCurrentSession(viewSession) || step !== "review" || !draft || busy || working) return;
    const finalDraft = pruned(draft);
    if (!finalDraft.acts.length) { error = "등록할 장면이 없어요."; return; }
    working = true; error = "";
    try {
      pending ??= { revision, body: JSON.stringify({ registrationId: crypto.randomUUID(),
        scriptTitle: title.trim() || "AI 구성 대본", draft: finalDraft, ...(directorCues.length ? { directorCues } : {}) }) };
      const current = pending;
      applied = await apiRequest<Applied>(`/productions/${pid}/ai/cue-draft/apply`, {
        method: "POST", session: viewSession, body: JSON.stringify({ ...JSON.parse(current.body), compositionRevision: current.revision })
      });
      if (disposed || !isCurrentSession(viewSession)) return;
      result = { scenes: applied.scenes, roles: applied.newRoles, cues: applied.cues };
      step = "done";
      await onRegistered(applied.ids[1] ?? applied.ids[0]);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) conflicted = true;
      else if (failure instanceof ApiError && failure.status === 400) pending = null;
      error = failure instanceof Error ? failure.message : "등록하지 못했어요.";
    } finally { working = false; }
  }
  async function refreshRevision() {
    if (disposed || !isCurrentSession(viewSession) || !pending || working || busy) return;
    working = true;
    error = "";
    try {
      pending.revision = await onRegistered();
      conflicted = false;
    } catch { error = "최신 구성을 불러오지 못했어요. 초안은 그대로 있으니 다시 시도해 주세요."; }
    finally { working = false; }
  }
  function reset() {
    pending = null; conflicted = false;
    step = "input"; draft = null; applied = null; text = ""; fileName = ""; title = ""; result = null; error = ""; timeError = "";
    cueFileName = ""; cueSheet = []; cueReview = null; includedCues = {}; linkedScenes = {};
  }
</script>

<section class="space-y-5" aria-label="대본 등록">
  <div>
    <h2 class="text-lg font-semibold">대본 등록</h2>
    <p class="text-muted-foreground mt-1 text-sm leading-relaxed">
      대본을 올리거나 붙여 넣으세요. AI가 만든 <strong class="text-foreground">장면·배역·큐·예상 시간</strong>을 검토해 공연에 등록해요.
    </p>
    <ol class="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="대본 등록 단계">
      <li class={step === 'input' || step === 'analyzing' ? 'text-foreground font-semibold' : ''} aria-current={step === 'input' || step === 'analyzing' ? 'step' : undefined}>1. 대본 선택</li>
      <li class={step === 'review' ? 'text-foreground font-semibold' : ''} aria-current={step === 'review' ? 'step' : undefined}>2. 초안 검토</li>
      <li class={step === 'done' ? 'text-foreground font-semibold' : ''} aria-current={step === 'done' ? 'step' : undefined}>3. 공연에 반영</li>
    </ol>
  </div>

  {#if step === "input"}
    <div class="grid gap-4">
      <FormField label="대본 이름" for="script-register-title" hint="선택사항이에요. 파일을 처음 올리면 파일 이름을 자동으로 채워요.">
        {#snippet control({ describedby, invalid })}<Input id="script-register-title" class="min-h-11" bind:value={title} maxlength={120} placeholder="예: 따뜻한 것들의 무게 최종본" aria-describedby={describedby} aria-invalid={invalid ? "true" : undefined} />{/snippet}
      </FormField>

      <div class="bg-muted inline-flex w-fit rounded-lg p-0.5" role="group" aria-label="대본 넣는 방법">
        <Button variant="ghost" size="touch" class={source === "file" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"} aria-pressed={source === "file"} onclick={() => (source = "file")}>파일 올리기</Button>
        <Button variant="ghost" size="touch" class={source === "paste" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"} aria-pressed={source === "paste"} onclick={() => (source = "paste")}>붙여넣기</Button>
      </div>

      {#if source === "file"}
        <label
          class={["flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors focus-within:ring-2 focus-within:ring-ring", dragging ? "border-primary bg-primary/5" : "hover:bg-muted/40"]}
          ondragover={(event) => { event.preventDefault(); dragging = true; }}
          ondragleave={() => (dragging = false)}
          ondrop={drop}
        >
          <input type="file" class="sr-only" accept=".docx,.pdf,.md,.txt,text/markdown,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onchange={pick} disabled={reading || busy} />
          {#if reading}
            <span class="text-sm font-medium">파일에서 글을 읽는 중…</span>
          {:else if fileName}
            <span class="max-w-full text-sm font-semibold [overflow-wrap:anywhere]">{fileName}</span>
            <span class="text-muted-foreground text-xs">{text.length.toLocaleString()}자를 읽었어요 · 다른 파일을 올리려면 누르거나 끌어다 놓아 주세요</span>
          {:else}
            <span class="text-sm font-semibold">대본 파일을 끌어다 놓거나 눌러서 선택해 주세요</span>
            <span class="text-muted-foreground text-xs">Word(.docx) · PDF · Markdown(.md) · 텍스트(.txt) · 15MB 이하</span>
          {/if}
        </label>
      {/if}

      <div class="grid gap-2 rounded-xl border p-4">
        <label for="director-cue-file" class="text-sm font-semibold">큐시트 함께 올리기 <span class="text-muted-foreground font-normal">(선택)</span></label>
        <p id="director-cue-hint" class="text-muted-foreground text-sm">큐 번호·장면·부서별 지시가 표로 정리된 Word 파일을 올리면 대본과 비교해요. 공연 소개문은 대본이나 큐시트 대신 넣지 않아요.</p>
        <input id="director-cue-file" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="text-muted-foreground min-h-11 max-w-full text-sm file:me-2 file:min-h-11 file:rounded-md file:border file:bg-background file:px-3 file:text-foreground" onchange={pickCueSheet} disabled={busy || working || cueReading} aria-describedby="director-cue-hint" />
        {#if cueReading}<p role="status" class="text-sm">큐시트에서 표를 읽고 있어요.</p>{/if}
        {#if cueFileName}
          <div class="flex flex-wrap items-center gap-x-3">
            <p class="text-sm [overflow-wrap:anywhere]">{cueFileName} · 큐 {cueSheet.length}개</p>
            <Button type="button" variant="ghost" size="touch" disabled={busy || cueReading} onclick={() => { cueFileName = ""; cueSheet = []; }}>큐시트 빼기</Button>
          </div>
        {/if}
      </div>

      {#if text.trim()}
        <div class="bg-muted/40 space-y-2 rounded-xl border p-3 text-sm" aria-label="제목 인식 요약">
          <p class="font-semibold">이렇게 읽었어요 <span class="text-muted-foreground font-normal">· {text.trim().length.toLocaleString()}자</span></p>
          {#if outline.items.length}
            <p class="text-muted-foreground text-xs">{outline.acts ? `막·장 ${outline.acts}개` : ""}{outline.scenes ? ` · 장면 ${outline.scenes}개` : ""}{outline.songs ? ` · 노래 ${outline.songs}곡` : ""} — 이 제목들을 기준으로 AI가 나눠요.</p>
            <ul class="max-h-48 space-y-0.5 overflow-y-auto text-sm">
              {#each outline.items as item (item.line)}
                <li class={["flex items-baseline gap-2", item.level === 1 && "ps-4", item.level === 2 && "ps-8"]}>
                  <span class={["rounded px-1.5 py-px text-2xs font-semibold", item.kind === "곡" ? "bg-chart-3/15 text-chart-3" : item.kind === "메모" ? "bg-warning/10 text-warning" : "bg-primary/15 text-primary"]}>{item.kind}</span>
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
          <Textarea bind:value={text} rows={14} maxlength={MAX_TEXT_CHARS} placeholder="막·장·넘버 제목, 대사, 가사, 지문을 그대로 붙여 넣어 주세요." disabled={reading || busy} />
        </label>
      {:else if text}
        <details class="rounded-xl border p-3">
          <summary class="cursor-pointer text-sm font-medium">읽어 온 내용 보기 · 고치기</summary>
          <Textarea class="mt-3" bind:value={text} rows={12} maxlength={MAX_TEXT_CHARS} aria-label="읽어 온 내용" disabled={reading || busy} />
          <p class="text-muted-foreground mt-1 text-xs">글자가 잘못 읽혔을 때만 고치면 돼요. Word·PDF의 원래 서식은 반영되지 않아요. 스캔 PDF는 글자 인식(OCR)이 필요해요.</p>
        </details>
      {/if}
      {#if tooLong}
        <p class="text-destructive text-sm" role="alert">한 번에 12만 자까지 분석할 수 있어요. 대본을 막이나 장면 단위로 나눠 주세요.</p>
      {:else if !ready && (source === "paste" || text)}
        <p class="text-muted-foreground -mt-2 text-xs">대본 내용은 {MIN_TEXT_CHARS}자 이상 입력해 주세요.</p>
      {/if}

      {#if hasSections}
        <p class="bg-muted/50 rounded-lg px-3 py-2 text-xs leading-relaxed">이미 구성된 장·막이 있어요. 새 대본은 기존 구성 <strong>뒤에 추가</strong>되며 기존 내용은 지우지 않아요.</p>
      {/if}

      <div class="bg-muted/40 grid gap-1 rounded-xl border p-3">
        <p class="text-sm leading-6" role="status">
          {#if !ai}AI 연결을 확인하고 있어요.
          {:else if !ai.available}{ai.reason ?? "AI가 지금 응답하지 않아요."} 읽은 대본을 제목으로 먼저 나눌 수 있어요.
          {:else if ai.slow}AI 응답이 느려요. 긴 대본은 분석에 몇 분 걸릴 수 있어요.
          {:else}AI를 사용할 수 있어요.
          {/if}
        </p>
        <p class="text-muted-foreground text-xs leading-5">AI 분석을 시작하면 대본 텍스트와 대조에 필요한 큐시트 내용이 서버에 설정된 AI 공급자에게 전송돼요.</p>
      </div>

      <div class="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
        <Button size="touch" disabled={!ai?.available || !ready || reading || cueReading || busy} onclick={analyze}>AI로 장면 초안 만들기</Button>
        {#if ai && !ai.available}
          <Button variant="outline" size="touch" disabled={busy} onclick={() => aiCheck++}>AI 연결 다시 확인</Button>
        {/if}
        {#if text.trim()}
          <Button variant="outline" size="touch" disabled={busy || reading || cueReading} onclick={() => onOffline(text)}>AI 없이 제목 기준으로 나누기</Button>
        {/if}
        <Button variant="outline" size="touch" disabled={busy || cueReading} onclick={onManual}>직접 장면 작성하기</Button>
      </div>
    </div>

  {:else if step === "analyzing"}
    <div class="space-y-4 rounded-2xl border p-6 text-center">
      <p class="font-semibold" role="status">{progress?.comparing ? "대본과 큐시트를 대조하고 있어요." : `장면 초안을 만들고 있어요${progress ? ` (${progress.done}/${progress.total} 부분)` : ""}.`}</p>
      <div class="bg-muted mx-auto h-2 w-full max-w-md overflow-hidden rounded-full" aria-hidden="true">
        <div class="bg-primary h-full rounded-full transition-all" style={`width:${progress ? Math.max(6, Math.round((progress.done / progress.total) * 100)) : 6}%`}></div>
      </div>
      <p class="text-muted-foreground text-sm" aria-hidden="true">{elapsed}초 경과</p>
      {#if elapsed > 150 && !progress?.done}
        <p class="text-warning text-sm">첫 부분의 응답을 기다리고 있어요. 멈춰도 입력한 대본은 남아요.</p>
      {/if}
      <Button variant="outline" onclick={cancel}>멈추기</Button>
    </div>

  {:else if step === "review" && draft && summary}
    <div class="space-y-4">
      <div class="bg-muted/40 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border p-3 text-sm">
        <span>막 <strong>{summary.acts}</strong></span><span>장면 <strong>{summary.scenes}</strong></span><span>대사·지문 <strong>{summary.lines}</strong>줄</span><span>큐 <strong>{summary.cues}</strong>개</span>
        <span>총 예상 시간 <strong class="font-mono tabular-nums">{formatMmSs(summary.ms)}</strong></span>
      </div>
      {#if summary.lines > 0 && summary.spoken === 0}
        <p role="status" class="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">해설을 뺀 배역 대사가 한 줄도 없어요. 소개문이나 기획서를 대본으로 올리지 않았는지 확인해 주세요.</p>
      {/if}
      {#if summary.roles.length}
        <p class="text-sm"><span class="text-muted-foreground">만들어질 배역</span> {#each summary.roles as role (role)}<span class="bg-secondary ms-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium">{role}</span>{/each}</p>
      {/if}
      {#if draft.characters?.length}
        <ul class="text-muted-foreground space-y-0.5 text-xs">
          {#each draft.characters as character (character.name)}<li><strong class="text-foreground">{character.name}</strong> · {character.description}</li>{/each}
        </ul>
      {/if}
      <p class="text-muted-foreground text-xs leading-relaxed">장면 제목과 예상 길이를 고칠 수 있어요. 길이를 바꾸면 타임코드가 없는 줄의 길이만 조정돼요.</p>

      {#if timeError}<p role="alert" class="text-destructive text-sm">{timeError}</p>{/if}
      <div class="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
        {#each draft.acts as act, actIndex (actIndex)}
          <div class="rounded-xl border">
            <div class="bg-muted/40 flex items-center gap-2 border-b px-3 py-2">
              <span class="text-primary text-xs font-bold">막·장</span>
              <Input class="h-9 flex-1 font-semibold" bind:value={act.title} maxlength={120} aria-label="막 제목" disabled={working || pending !== null} />
            </div>
            <ul class="divide-y">
              {#each act.scenes as scene, sceneIndex (sceneIndex)}
                {@const timedLines = scene.lines.filter((line) => line.startMs != null)}
                <li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_5.5rem_auto]">
                  <Input class="col-span-full h-11 sm:col-span-1 sm:h-9" bind:value={scene.title} maxlength={120} aria-label="장면 제목" disabled={working || pending !== null} />
                  <input
                    class="bg-background h-11 w-22 rounded-md border px-2 text-center font-mono text-sm tabular-nums sm:h-9"
                    value={formatMmSs(sceneMs(scene))}
                    aria-label={`${scene.title} 시간`}
                    disabled={working || pending !== null}
                    onchange={(event) => editTime(scene, event.currentTarget.value, event.currentTarget)}
                  />
                  <Button variant="ghost" size="sm" class="min-h-11 justify-self-end sm:min-h-9" onclick={() => removeScene(actIndex, sceneIndex)} aria-label={`${scene.title} 제외`} disabled={working || pending !== null}>제외</Button>
                  <p class="text-muted-foreground col-span-full text-xs">{scene.lines.length}줄 · 큐 {scene.cues.length}개{scene.summary ? ` · ${scene.summary}` : ""}</p>
                  <details class="col-span-full mt-1 rounded-lg border px-3 text-sm">
                    <summary class="min-h-11 cursor-pointer py-3">대본·큐 미리보기 <span class="text-muted-foreground ms-1 text-xs">원문 시간 {timedLines.length}줄</span></summary>
                    <ul class="divide-y">
                      {#each scene.lines as line, index (index)}
                        <li class="grid gap-1 py-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
                          <span class="text-muted-foreground text-xs leading-6">{line.kind}{typeof line.sourceLine === "number" ? ` · 원문 ${line.sourceLine}행` : ""}{line.startMs != null ? ` · ${formatTimelineTime(line.startMs)}` : ""}</span>
                          <div class="min-w-0">
                            <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{line.speaker ? `${line.speaker} · ` : ""}{line.text}</p>
                          </div>
                        </li>
                      {/each}
                    </ul>
                    {#if scene.cues.length}
                      <ul class="text-muted-foreground grid gap-1 border-t py-2 text-xs">
                        {#each scene.cues as cue, index (index)}
                          <li class="[overflow-wrap:anywhere]">{cue.track} · {typeof cue.content === "string" ? cue.content : ""} <span>({typeof cue.sourceLine === "number" ? `원문 ${cue.sourceLine}행` : "AI 제안"})</span></li>
                        {/each}
                      </ul>
                    {/if}
                  </details>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </div>

      {#if cueReview}
        <DirectorCueReview review={cueReview} scenes={reviewScenes} bind:selected={includedCues} bind:links={linkedScenes} disabled={busy || working || pending !== null} />
      {/if}

      <div class="flex flex-wrap items-center gap-2">
        <Button class="min-h-11" disabled={busy || working || conflicted} onclick={() => register(reviewedCuePayload())}>{working ? "반영 중…" : pending ? "같은 초안 다시 반영" : "검토한 초안 반영하기"}</Button>
        {#if conflicted}<Button variant="outline" disabled={busy || working} onclick={refreshRevision}>최신 구성 불러오기</Button>{/if}
        <Button variant="outline" class="min-h-11" disabled={busy || working || pending !== null} onclick={() => { step = "input"; }}>대본으로 돌아가기</Button>
      </div>
    </div>

  {:else if step === "done" && result && applied}
    <div class="space-y-4 rounded-2xl border border-success/30 bg-success/5 p-6">
      <p class="font-semibold">대본과 장면을 등록했어요</p>
      <p class="text-sm leading-relaxed">장면 {result.scenes}개 · 큐 {result.cues}개 · 새 배역 {result.roles}개를 공연에 반영했어요.</p>
      <div class="flex flex-wrap gap-2">
        {#if applied.ids[1] ?? applied.ids[0]}<Button href={`/app/p/${pid}/live?section=${encodeURIComponent(applied.ids[1] ?? applied.ids[0])}`} class="min-h-11">장면·자료로 미리보기</Button>{/if}
        <Button variant="outline" href={`/app/p/${pid}/live?source=${encodeURIComponent(applied.scriptId)}`} class="min-h-11">원문 시간으로 연습</Button>
        <Button href={`/app/p/${pid}`} variant="outline" class="min-h-11">공연 홈에서 다음 할 일 보기</Button>
        <Button variant="ghost" class="min-h-11" onclick={onVideos}>영상·음향 연결 (선택)</Button>
        <Button variant="ghost" class="min-h-11" onclick={reset}>다른 대본 등록</Button>
      </div>
    </div>
  {/if}

  {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
</section>
