<script lang="ts">
    import { page } from "$app/stores";
  import { toast } from "svelte-sonner";
  import { Badge } from "$lib/components/ui/badge";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { apiRequest } from "$lib/api/client";
  import { Button } from "$lib/components/ui/button";
  import { formatTime, sectionOrder, type CompositionBoard } from "$lib/domain/composition";

  type Block = {
    id: string;
    order: number;
    type: "DIALOGUE" | "LYRIC" | "STAGE_DIRECTION" | "NOTE";
    text: string;
    cueLabel: string | null;
    character: { id: string; name: string } | null;
    musicCues: Array<{ id: string; cueNumber: string; cueType: string }>;
  };

  type Scene = { id: string; order: number; title: string; summary: string | null; blocks: Block[] };
  type Act = { id: string; order: number; title: string; scenes: Scene[] };
  type ScriptDetail = { id: string; title: string; acts: Act[] };
  type ScriptSummary = { id: string; title: string; createdAt: string };

  const pid = $derived($page.params.pid ?? "");

  let scripts = $state<ScriptSummary[]>([]);
  let script = $state<ScriptDetail | null>(null);
  let loading = $state(true);
  let composition = $state<CompositionBoard | null>(null);
  let showComposition = $state(true);
  let loadError = $state("");
  let requestVersion = 0;

  // 인물별 색 — 대본 앱처럼 화자를 색으로 구분한다.
  const CHARACTER_COLORS = ["#7c3aed", "#2563eb", "#0d9488", "#db2777", "#d97706", "#65a30d", "#dc2626", "#0891b2"];
  const characterColor = $derived.by(() => {
    const map = new Map<string, string>();
    if (!script) return map;
    for (const act of script.acts) {
      for (const scene of act.scenes) {
        for (const block of scene.blocks) {
          if (block.character && !map.has(block.character.id)) {
            map.set(block.character.id, CHARACTER_COLORS[map.size % CHARACTER_COLORS.length]);
          }
        }
      }
    }
    return map;
  });

  async function loadPage(productionId: string, signal: AbortSignal) {
    try {
      const [list, board] = await Promise.all([
        apiRequest<ScriptSummary[]>(`/productions/${productionId}/scripts`, { signal }),
        apiRequest<CompositionBoard>(`/productions/${productionId}/composition`, { signal }).catch((cause: unknown) => {
          if (!signal.aborted && productionId === pid) loadError = cause instanceof Error ? cause.message : "장·막 구성을 읽지 못했습니다.";
          return null;
        })
      ]);
      if (signal.aborted || productionId !== pid) return;
      scripts = list;
      composition = board;
      showComposition = Boolean(board?.sections.length);
      if (!showComposition && list.length > 0) {
        await open(list[list.length - 1].id);
      }
    } catch (error) {
      if (!signal.aborted && productionId === pid) loadError = error instanceof Error ? error.message : "대본을 불러오지 못했습니다";
    } finally {
      if (!signal.aborted && productionId === pid) loading = false;
    }
  }

  // pid가 바뀌어도(같은 라우트에서 공연 전환·딥링크) 다시 불러온다 — onMount는 재실행되지 않음.
  $effect(() => {
    const productionId = pid, controller = new AbortController();
    requestVersion += 1; loading = true; script = null; scripts = []; composition = null; loadError = "";
    void loadPage(productionId, controller.signal);
    return () => controller.abort();
  });

  async function open(scriptId: string) {
    const productionId = pid, version = ++requestVersion;
    showComposition = false;
    loading = true;
    try {
      const result = await apiRequest<ScriptDetail>(`/productions/${productionId}/scripts/${scriptId}`);
      if (version === requestVersion && productionId === pid) script = result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "대본을 불러오지 못했습니다");
    } finally {
      if (version === requestVersion && productionId === pid) loading = false;
    }
  }

  // 제작진용 메모(※) 표시 여부.
  let showNotes = $state(true);
  const readingSections = $derived(composition ? sectionOrder(composition.sections) : []);
  // "화자: 대사" / "[ 지문 ]" 형식의 구간 텍스트를 읽기 좋게 나눈다.
  function readLines(text: string) {
    return text.split(/\r?\n/).map((raw) => raw.trim()).filter(Boolean).map((raw) => {
      const note = raw.match(/^※\s*(.*)$/);
      if (note) return { kind: "note" as const, speaker: null, text: note[1] };
      const direction = raw.match(/^[\[(（【]\s*(.*?)\s*[\])）】]$/);
      if (direction) return { kind: "direction" as const, speaker: null, text: direction[1] };
      const spoken = raw.match(/^([^:：\n]{1,40}?)\s*[:：]\s*(.*)$/);
      return spoken ? { kind: "line" as const, speaker: spoken[1], text: spoken[2] } : { kind: "line" as const, speaker: null, text: raw };
    });
  }
  function speakerColor(name: string) {
    let hash = 0;
    for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return CHARACTER_COLORS[hash % CHARACTER_COLORS.length];
  }
  // 글자 크기와 "내 대사 강조" — 읽는 사람마다 편한 설정을 이 기기에 기억해 둔다.
  const SIZES = [0.95, 1.1, 1.3, 1.55];
  let sizeIndex = $state(1);
  let mine = $state("");
  $effect(() => {
    try {
      const savedSize = Number(localStorage.getItem("artbridge-read-size"));
      if (Number.isInteger(savedSize) && savedSize >= 0 && savedSize < SIZES.length) sizeIndex = savedSize;
      mine = localStorage.getItem(`artbridge-read-mine-${pid}`) ?? "";
    } catch { /* 저장소를 못 쓰면 기본값을 쓴다 */ }
  });
  function remember(size: number, role: string) {
    try { localStorage.setItem("artbridge-read-size", String(size)); localStorage.setItem(`artbridge-read-mine-${pid}`, role); } catch { /* 무시 */ }
  }
  const speakers = $derived.by(() => {
    const names = new Map<string, number>();
    for (const section of readingSections) for (const line of [...readLines(section.scriptText), ...readLines(section.lyrics)]) if (line.speaker) names.set(line.speaker, (names.get(line.speaker) ?? 0) + 1);
    return [...names].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  });
  const isMine = (speaker: string | null) => Boolean(mine) && Boolean(speaker) && (speaker === mine || speaker!.split(/[·,]/).map((part) => part.trim()).includes(mine));
  function jump(sceneId: string) {
    document.getElementById(`scene-${sceneId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
</script>

<svelte:head>
  <title>대본 읽기 — 아트브릿지</title>
</svelte:head>

<div class="mx-auto w-full max-w-5xl">
  <div class="flex flex-wrap items-center gap-2 py-2">
    <div>
      <h1 class="text-xl font-bold tracking-tight">대본 읽기</h1>
      {#if showComposition && composition}
        <p class="text-muted-foreground text-sm">{composition.production.title} · 최신 장·막 대본</p>
      {:else if script}
        <p class="text-muted-foreground text-sm">{script.title}</p>
      {/if}
    </div>
    {#if scripts.length > 1 || composition?.sections.length}
      <div class="bg-muted ms-auto flex flex-wrap rounded-lg p-0.5">
        {#if composition?.sections.length}<Button size="sm" variant={showComposition ? "default" : "ghost"} onclick={() => { requestVersion += 1; showComposition = true; loading = false; }}>최신 장·막 구성</Button>{/if}
        {#each scripts as item (item.id)}
          <button
            type="button"
            class="max-w-44 truncate rounded-md px-2.5 py-1 text-xs font-medium transition-colors {!showComposition && script?.id === item.id
              ? 'bg-background shadow-sm'
              : 'text-muted-foreground hover:text-foreground'}"
            onclick={() => open(item.id)}
          >
            {item.title}
          </button>
        {/each}
      </div>
    {/if}
  </div>
  {#if loadError}<p role="alert" class="text-destructive my-3 rounded-xl border p-3 text-sm">{loadError}</p>{/if}

  {#if loading}
    <div class="mt-4 space-y-2">
      {#each Array(6) as _, i (i)}
        <Skeleton class="h-14 w-full rounded-2xl" />
      {/each}
    </div>
  {:else if showComposition && composition}
    <!-- 읽기 전용 본문. 영상·시간 미리보기는 연습 화면에서 합쳐서 제공한다. -->
    <div class="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
      <span class="min-w-0 flex-1">영상과 시간에 맞춰 보거나 내 파트만 보려면 <strong>연습</strong> 화면을 이용하세요.</span>
      <label class="text-muted-foreground flex items-center gap-2 text-xs"><input type="checkbox" bind:checked={showNotes} />📝 제작 메모 보기</label>
      <div class="flex items-center gap-1" role="group" aria-label="글자 크기">
        <Button variant="outline" size="sm" class="min-h-10 min-w-10" disabled={sizeIndex === 0} aria-label="글자 작게" onclick={() => { sizeIndex -= 1; remember(sizeIndex, mine); }}>가−</Button>
        <Button variant="outline" size="sm" class="min-h-10 min-w-10" disabled={sizeIndex === SIZES.length - 1} aria-label="글자 크게" onclick={() => { sizeIndex += 1; remember(sizeIndex, mine); }}>가+</Button>
      </div>
      {#if speakers.length}
        <label class="text-muted-foreground flex items-center gap-2 text-xs">내 배역
          <select class="bg-background text-foreground h-10 rounded-md border px-2 text-sm" value={mine} onchange={(event) => { mine = event.currentTarget.value; remember(sizeIndex, mine); }}>
            <option value="">강조 안 함</option>
            {#each speakers as name (name)}<option value={name}>{name}</option>{/each}
          </select>
        </label>
      {/if}
      <Button href={`/app/p/${pid}/live`} class="min-h-10">연습 화면 열기</Button>
    </div>
    <div class="mt-3 grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav class="bg-card sticky top-4 hidden max-h-[calc(100dvh-8rem)] flex-col self-start overflow-y-auto rounded-xl border p-1.5 lg:flex" aria-label="구간 목록">
        {#each readingSections as section (section.id)}
          <button type="button" class={["hover:bg-accent/60 w-full truncate rounded-lg px-2 py-1.5 text-start text-xs transition-colors", !section.parentId && "text-primary pt-2.5 font-bold"]} onclick={() => document.getElementById(`section-${section.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{section.title}</button>
        {/each}
      </nav>
      <div class="grid gap-4" style={`--read:${SIZES[sizeIndex]}rem`}>
        {#each readingSections as section (section.id)}
          {#if !section.parentId && !section.scriptText.trim() && !section.lyrics.trim()}
            <h2 id={`section-${section.id}`} class="text-primary scroll-mt-4 pt-2 text-xs font-bold tracking-[0.14em] uppercase">{section.title}</h2>
          {:else}
            <article id={`section-${section.id}`} class="bg-card scroll-mt-4 rounded-2xl border p-5 sm:p-6">
              <header class="flex flex-wrap items-baseline gap-x-3 border-b pb-3">
                <h3 class="text-lg font-bold tracking-tight">{section.title}</h3>
                <span class="text-muted-foreground font-mono text-xs tabular-nums">{formatTime(section.timing.startMs)} · {formatTime(section.timing.durationMs)}</span>
                <a class="text-primary ms-auto text-sm underline underline-offset-2" href={`/app/p/${pid}/live?section=${section.id}`}>연습에서 보기</a>
              </header>
              <div class="grid gap-2 pt-4">
                {#each readLines(section.scriptText) as line, index (index)}
                  {#if line.kind === "note"}
                    {#if showNotes}<p class="m-0 rounded-lg bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200"><span class="me-1.5 font-semibold">📝 제작 메모</span>{line.text}</p>{/if}
                  {:else if line.kind === "direction"}
                    <p class="text-muted-foreground border-border m-0 border-s-2 ps-3 text-sm italic">{line.text}</p>
                  {:else if line.speaker}
                    <p class={["text-[length:var(--read)] leading-relaxed", isMine(line.speaker) && "bg-primary/10 border-primary -mx-3 rounded-lg border-s-4 px-3 py-1.5", mine && !isMine(line.speaker) && "opacity-70"]}><span class="me-2 text-sm font-bold" style={`color:${speakerColor(line.speaker)}`}>{line.speaker}</span>{line.text}</p>
                  {:else}
                    <p class="text-[length:var(--read)] leading-relaxed">{line.text}</p>
                  {/if}
                {/each}
                {#if section.lyrics.trim()}
                  <div class="bg-muted/40 mt-2 grid gap-1 rounded-xl p-4">
                    <p class="text-muted-foreground text-xs font-semibold">♪ 가사</p>
                    {#each readLines(section.lyrics) as line, index (index)}
                      <p class={["text-[length:var(--read)] leading-relaxed", isMine(line.speaker) && "bg-primary/10 border-primary -mx-2 rounded-lg border-s-4 px-2 py-1", mine && !isMine(line.speaker) && "opacity-70"]}>{#if line.speaker}<span class="me-2 text-sm font-bold" style={`color:${speakerColor(line.speaker)}`}>{line.speaker}</span>{/if}{line.text}</p>
                    {/each}
                  </div>
                {/if}
              </div>
            </article>
          {/if}
        {/each}
      </div>
    </div>
  {:else if !script || script.acts.length === 0}
    <div class="bg-card mt-4 rounded-2xl px-6 py-14 text-center">
      <p class="font-semibold">등록된 대본이 없습니다</p>
      <p class="text-muted-foreground mt-1 text-sm">
        장·막 구성에서 대본을 입력하거나 큐시트에서 기존 대본을 등록하면 확인할 수 있습니다.
      </p>
    </div>
  {:else}
    <label class="mt-3 grid gap-1 text-sm lg:hidden">장면으로 이동<select class="bg-background min-h-11 w-full rounded-lg border px-3" value="" onchange={(event) => { if (event.currentTarget.value) jump(event.currentTarget.value); }}><option value="" disabled>장면 선택</option>{#each script.acts as act (act.id)}{#each act.scenes as scene (scene.id)}<option value={scene.id}>{act.title} · {scene.title}</option>{/each}{/each}</select></label>
    <div class="mt-2 grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <!-- 장면 목록 -->
      <nav class="bg-card sticky top-4 hidden max-h-[calc(100dvh-8rem)] flex-col self-start overflow-y-auto rounded-xl border p-1.5 lg:flex">
        {#each script.acts as act (act.id)}
          <p class="text-muted-foreground/70 px-2 pt-2 pb-0.5 text-[11px] font-bold">{act.title}</p>
          {#each act.scenes as scene (scene.id)}
            <button
              type="button"
              class="hover:bg-accent/60 w-full truncate rounded-lg px-2 py-1.5 text-start text-xs transition-colors"
              onclick={() => jump(scene.id)}
            >
              {scene.title}
            </button>
          {/each}
        {/each}
      </nav>

      <!-- 본문 -->
      <div class="grid gap-6">
        {#each script.acts as act (act.id)}
          <section>
            <h2 class="text-primary text-xs font-bold tracking-[0.14em] uppercase">{act.title}</h2>
            <div class="mt-2 grid gap-4">
              {#each act.scenes as scene (scene.id)}
                <article id={`scene-${scene.id}`} class="bg-card scroll-mt-4 rounded-2xl p-5 sm:p-6">
                  <header class="border-border/60 border-b pb-3">
                    <h3 class="text-lg font-bold tracking-tight">{scene.title}</h3>
                    {#if scene.summary}
                      <p class="text-muted-foreground mt-0.5 text-sm">{scene.summary}</p>
                    {/if}
                  </header>
                  {#if scene.blocks.length === 0}
                    <p class="text-muted-foreground/60 pt-4 text-sm">이 장면에는 아직 내용이 없습니다.</p>
                  {:else}
                    <div class="grid gap-3 pt-4">
                      {#each scene.blocks as block (block.id)}
                        <div class="group">
                          {#if block.cueLabel || block.musicCues.length > 0}
                            <div class="mb-1 flex flex-wrap items-center gap-1">
                              {#if block.cueLabel}
                                <Badge variant="secondary" class="px-1.5 py-0 font-mono text-[10.5px] font-bold">
                                  {block.cueLabel}
                                </Badge>
                              {/if}
                              {#each block.musicCues as cue (cue.id)}
                                <Badge variant="outline" class="text-primary px-1.5 py-0 font-mono text-[10.5px] font-bold">
                                  ♪ {cue.cueNumber}
                                </Badge>
                              {/each}
                            </div>
                          {/if}
                          {#if block.type === "DIALOGUE"}
                            <div class="grid gap-0.5 sm:grid-cols-[92px_minmax(0,1fr)] sm:gap-3">
                              <span
                                class="pt-px text-sm font-bold"
                                style={block.character ? `color:${characterColor.get(block.character.id)};` : ""}
                              >
                                {block.character?.name ?? "—"}
                              </span>
                              <p class="m-0 text-[15px] leading-relaxed whitespace-pre-wrap">{block.text}</p>
                            </div>
                          {:else if block.type === "LYRIC"}
                            <div class="grid gap-0.5 sm:grid-cols-[92px_minmax(0,1fr)] sm:gap-3">
                              <span
                                class="pt-px text-sm font-bold"
                                style={block.character ? `color:${characterColor.get(block.character.id)};` : ""}
                              >
                                {block.character ? `♪ ${block.character.name}` : "♪"}
                              </span>
                              <p class="text-foreground/85 m-0 text-[15px] leading-relaxed whitespace-pre-wrap italic">
                                {block.text}
                              </p>
                            </div>
                          {:else if block.type === "STAGE_DIRECTION"}
                            <p class="text-muted-foreground border-border m-0 border-s-2 ps-3 text-sm whitespace-pre-wrap italic">
                              {block.text}
                            </p>
                          {:else}
                            <p class="m-0 rounded-lg bg-amber-500/10 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-amber-900 dark:text-amber-200">
                              <span class="me-1.5 font-semibold">📝 제작 메모</span>{block.text}
                            </p>
                          {/if}
                        </div>
                      {/each}
                    </div>
                  {/if}
                </article>
              {/each}
            </div>
          </section>
        {/each}
      </div>
    </div>
  {/if}
</div>
