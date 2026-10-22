<script lang="ts">
  // 여러 공연에 동시에 참여하는 사람의 "내 공연" 화면 예시. 실제 데이터가 아니라 설명용이다.
  type Row = { title: string; role: string; phase: string; when: string; what: string; state: "yes" | "wait" | "clash"; note?: string };
  const ROWS: Row[] = [
    { title: "달빛 아래 편지", role: "배우 · 하윤", phase: "리딩", when: "토 10/10 13:00", what: "1차 테이블 리딩", state: "yes" },
    { title: "마당 건너편 창문", role: "앙상블", phase: "리허설", when: "일 10/11 18:00", what: "음악 큐 리허설", state: "wait" },
    { title: "요나를 찾아서", role: "조명 스태프", phase: "리딩", when: "토 10/10 14:00", what: "조명 큐 점검", state: "clash", note: "13:00 리딩과 겹쳐요" }
  ];
</script>

<figure class="board @container rounded-2xl border bg-card p-4 sm:p-5" aria-label="여러 공연에 참여하는 사람의 내 공연 화면 예시">
  <figcaption class="mb-4 flex items-baseline justify-between gap-3">
    <span class="text-sm font-semibold">내 공연 <span class="text-muted-foreground font-normal">3</span></span>
    <span class="text-muted-foreground text-[11px]">예시 화면</span>
  </figcaption>
  <ol class="grid gap-2.5">
    {#each ROWS as row, index (row.title)}
      <li class="row grid gap-x-4 gap-y-1 rounded-xl border p-3.5 @sm:grid-cols-[minmax(0,1fr)_auto] @sm:items-center" style:--i={index} data-state={row.state}>
        <div class="min-w-0">
          <p class="flex flex-wrap items-baseline gap-x-2"><span class="font-semibold">〈{row.title}〉</span><span class="text-muted-foreground text-xs">{row.phase}</span></p>
          <p class="text-muted-foreground mt-0.5 text-xs">{row.role}</p>
        </div>
        <div class="@sm:text-end">
          <p class="font-mono text-xs tabular-nums">{row.when}</p>
          <p class="mt-0.5 text-xs">{row.what}</p>
          {#if row.state === "clash"}<p class="clash mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold">{row.note}</p>
          {:else if row.state === "yes"}<p class="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">참석으로 응답함</p>
          {:else}<p class="text-muted-foreground mt-1 text-[11px]">응답 기다리는 중</p>{/if}
        </div>
      </li>
    {/each}
  </ol>
  <p class="text-muted-foreground mt-4 text-xs leading-relaxed">공연마다 맡은 역할은 달라도, 일정은 이 화면 하나에서 맞춥니다.</p>
</figure>

<style>
  /* 처음 나타날 때 한 줄씩 차례로 들어온다(@starting-style, 모션 줄이기 설정이면 즉시). */
  .row { transition: opacity 0.5s ease, transform 0.5s ease, border-color 0.2s; transition-delay: calc(var(--i) * 110ms + 150ms); }
  @starting-style { .row { opacity: 0; transform: translateY(12px); } }
  .row:hover { border-color: color-mix(in oklab, var(--color-primary) 55%, transparent); }
  .row[data-state="clash"] { border-color: color-mix(in oklab, var(--color-destructive) 45%, transparent); }
  .clash { background: color-mix(in oklab, var(--color-destructive) 12%, transparent); color: var(--color-destructive); animation: clash-nudge 0.6s ease 1.1s 1; }
  @keyframes clash-nudge { 25% { transform: translateX(-3px); } 55% { transform: translateX(3px); } 80% { transform: translateX(-1px); } }
  @media (prefers-reduced-motion: reduce) { .row, .clash { transition: none; animation: none; } }
</style>
