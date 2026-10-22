<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { Snippet } from "svelte";
  import BrandMark from "$lib/components/ui/brand-mark.svelte";

  let { children }: { children: Snippet } = $props();

  // 배우·스태프·연출가에게 와닿는 문장들(타이핑)
  const PHRASES = [
    "가입하면 맞는 공연에 연결해 드려요.",
    "공연 여러 개에 함께 참여할 수 있어요.",
    "공연 안에서 미리 연습해 보세요.",
    "일정과 메모도 공연 안에서 주고받아요."
  ];

  let typed = $state("");
  let timer: ReturnType<typeof setTimeout> | null = null;

  onMount(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      typed = PHRASES[0];
      return;
    }
    let index = 0;
    let position = 0;
    let deleting = false;

    const tick = () => {
      const phrase = PHRASES[index];
      if (!deleting) {
        position += 1;
        typed = phrase.slice(0, position);
        if (position === phrase.length) {
          deleting = true;
          timer = setTimeout(tick, 2200);
          return;
        }
        timer = setTimeout(tick, 62);
      } else {
        position -= 1;
        typed = phrase.slice(0, position);
        if (position === 0) {
          deleting = false;
          index = (index + 1) % PHRASES.length;
          timer = setTimeout(tick, 350);
          return;
        }
        timer = setTimeout(tick, 26);
      }
    };
    timer = setTimeout(tick, 600);
  });

  onDestroy(() => {
    if (timer) clearTimeout(timer);
  });
</script>

<div class="grid min-h-dvh lg:grid-cols-2">
  <!-- 왼쪽: 폼 -->
  <div class="flex flex-col p-6 sm:p-10">
    <a href="/" class="flex items-center gap-2.5 font-semibold">
      <BrandMark size={32} />
      아트브릿지
    </a>
    <div class="flex flex-1 items-center justify-center py-10">
      <div class="w-full max-w-sm">
        {@render children()}
      </div>
    </div>
    <ul class="text-muted-foreground mx-auto mb-3 grid max-w-sm gap-1.5 text-center text-xs lg:hidden">
      <li>가입하면 맞는 공연에 연결해 드려요</li>
      <li>여러 공연에 함께 참여할 수 있어요</li>
      <li>공연 안에서 연습하고 일정·메모를 주고받아요</li>
    </ul>
    <p class="text-muted-foreground/60 text-center text-xs">리딩뮤지컬 공연 참여 플랫폼</p>
  </div>

  <!-- 오른쪽: 타이포그래픽 서비스 소개 -->
  <div
    class="relative hidden flex-col justify-center gap-10 overflow-hidden border-s p-14 lg:flex"
    style="background:
      radial-gradient(ellipse 70% 55% at 75% 10%, color-mix(in oklab, var(--primary) 16%, transparent), transparent 65%),
      linear-gradient(165deg, color-mix(in oklab, var(--primary) 7%, var(--background)), var(--background) 55%);"
  >
    <p class="text-primary text-sm font-bold tracking-[0.18em] uppercase">배우 · 스태프 · 연출가를 위한</p>

    <!-- 타이핑 타이포그래피 -->
    <div class="min-h-[9.5rem] xl:min-h-[11rem]">
      <h2 class="text-foreground max-w-xl text-4xl leading-snug font-bold tracking-tight text-balance xl:text-5xl">
        {typed}<span class="text-primary animate-pulse font-light">|</span>
      </h2>
    </div>

    <div class="text-muted-foreground grid max-w-md gap-4 text-[17px] leading-relaxed">
      <p>
        <span class="text-primary me-3 font-mono text-sm font-bold">01</span>
        가입하고 프로필과 가능한 일정을 적으면,
      </p>
      <p>
        <span class="text-primary me-3 font-mono text-sm font-bold">02</span>
        운영팀이 맞는 공연에 배정합니다(여러 공연도 가능).
      </p>
      <p>
        <span class="text-primary me-3 font-mono text-sm font-bold">03</span>
        공연 안에서 연습하고, 일정에 답하고, 메모를 나눕니다.
      </p>
    </div>

    <p class="text-muted-foreground/60 text-sm">공연마다 연습 · 일정 · 메모 · 공지가 따로 열립니다.</p>
  </div>
</div>
