<script lang="ts">
  import { ArrowRight } from "@lucide/svelte";
  import FaqBrowser from "$lib/components/site/FaqBrowser.svelte";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  const siteName = $derived(data.site?.info.siteName || "아트브릿지");
  import BrandMark from "$lib/components/ui/brand-mark.svelte";
  import { Button } from "$lib/components/ui/button";
  import MyProductionsBoard from "$lib/components/landing/MyProductionsBoard.svelte";
  import InquiryForm from "$lib/components/landing/InquiryForm.svelte";
  import InstallGate from "$lib/components/landing/InstallGate.svelte";
  import HeroDemo from "$lib/components/landing/HeroDemo.svelte";
  import { reveal } from "$lib/actions/reveal";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";

  // 첫 화면 분기: 설치한 앱 → 곧바로 내 작업(로그인 안 했으면 로그인), 모바일 브라우저 → 설치 안내, PC → 소개 화면(PC 모드).
  // 설치 안내를 건너뛰었거나 ?web=1 이면 PC와 같은 서비스 소개를 모바일에서도 읽는다.
  const SKIP_KEY = "artbridge-install-skip";
  let showGate = $state(false);
  let mobileBrowser = $state(false);
  onMount(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) { void goto("/app", { replaceState: true }); return; }
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 820;
    mobileBrowser = mobile;
    const query = new URL(location.href).searchParams;
    if (query.get("install") === "1") { showGate = true; return; }
    if (!mobile) return;
    let skipped = false;
    try { skipped = localStorage.getItem(SKIP_KEY) === "1"; } catch { /* 저장소를 못 쓰면 안내를 계속 보여 준다 */ }
    if (query.get("web") === "1") skipped = true;
    showGate = !skipped;
  });
  function skipGate() { try { localStorage.setItem(SKIP_KEY, "1"); } catch { /* 무시 */ } }
  function showIntroduction() { skipGate(); showGate = false; void goto("/?web=1", { replaceState: true }); }

  // 참여가 이루어지는 순서 — 가입부터 공연 안에서 주고받기까지.
  const journey = [
    { title: "가입하고 프로필을 적습니다", text: "직군(배우·스태프·연출 등)과 연락처를 쓰고, 참여할 수 있는 날을 일정에 표시해 두세요. 이 내용이 공연을 맞춰 볼 때의 출발점이 됩니다." },
    { title: "맞는 공연에 연결됩니다", text: "아트브릿지 운영팀이 진행 중인 공연의 배역·담당 자리와 여러분의 프로필, 가능한 일정을 맞춰 보고 배정합니다. 배정되면 알림이 갑니다. 초대 링크로 바로 들어오는 경우도 같아요." },
    { title: "공연이 여러 개여도 괜찮습니다", text: "한 사람이 두세 공연에 함께 참여할 수 있어요. 공연마다 역할이 따로 있고, 내 작업 홈에는 참여 중인 공연이 모입니다. 시간이 겹치는 일정은 배정할 때 먼저 알려 드립니다." },
    { title: "공연 안에서 연습하고 주고받습니다", text: "배정된 공연이 열리면 대본과 영상을 보며 미리 연습하고, 일정에 답하고, 연습하다 생각난 걸 메모로 남깁니다. 연출과 동료는 같은 장면을 보면서 답해요." }
  ];
  const roles = [
    { name: "배우", text: "내 대사가 표시되는 화면으로 연습합니다. 어느 대목이든 눌러서 이동하고, 장면을 반복하고, 속도를 늦춰 보세요. 일정에는 버튼 한 번으로 답합니다." },
    { name: "스태프", text: "조명·음향·영상 담당 큐가 공연 흐름 어디에 놓이는지 시간표로 보고, 내 큐의 시간과 길이는 직접 고칩니다." },
    { name: "연출·제작진", text: "누가 어느 공연에 언제 가능한지 보고 배정합니다. 연습 중 남은 메모를 모아 읽고, 공연별 준비 상황을 점검합니다." }
  ];
  const tasks = [
    { name: "미리 연습하기", path: "공연 홈 → 개인 연습 시작 → 내 배역 고르기" },
    { name: "원하는 곳으로 이동", path: "오른쪽 목록에서 대사를 누르거나, 아래 진행 바를 누르기" },
    { name: "메모 남기기", path: "연습 화면의 ‘이 시점에 메모’ → 팀 대화·메모에서 모아 보기" },
    { name: "전체 흐름 보기", path: "큐시트 → 타임라인 → ‘진행 시작’으로 큰 화면에서 보기" },
    { name: "일정에 답하기", path: "공연 홈의 ‘다음 내 일정’에서 참석 또는 불참 누르기" },
    { name: "휴대폰에 설치", path: "휴대폰 브라우저로 접속 → 안내에 따라 ‘홈 화면에 추가’" }
  ];

</script>

<svelte:head>
  <title>{siteName} — 리딩뮤지컬 공연에 참여하고, 미리 연습하세요</title>
  <meta name="description" content="배우·스태프·연출가로 가입하면 아트브릿지가 운영하는 여러 리딩뮤지컬 공연에 참여할 수 있습니다. 맞는 공연에 연결되고, 공연 안에서 미리 연습하고 일정과 메모를 주고받습니다." />
  <meta property="og:title" content="아트브릿지 — 다음 공연에서 만나요" />
  <meta property="og:description" content="가입하고 맞는 리딩뮤지컬 공연에 참여하세요. 공연 안에서 미리 연습하고, 일정을 맞추고, 메모를 주고받습니다." />
</svelte:head>

{#if showGate}
  <InstallGate onSkip={skipGate} onLearn={showIntroduction} />
{:else}
<div class="bg-background text-foreground min-h-dvh">
  <a href="#main-content" class="bg-background focus:ring-ring sr-only rounded-lg p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:ring-2">본문으로 바로가기</a>
  <header class="bg-background/90 sticky top-0 z-30 border-b backdrop-blur-md">
    <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
      <a href="/" class="flex shrink-0 items-center gap-2.5 font-semibold tracking-tight" aria-label="아트브릿지 홈"><BrandMark size={32} /><span>{siteName}</span></a>
      <nav class="text-muted-foreground hidden items-center gap-7 text-sm md:flex" aria-label="서비스 소개"><a class="hover:text-foreground transition-colors" href="#join">참여 방법</a><a class="hover:text-foreground transition-colors" href="#inside">공연 안에서</a><a class="hover:text-foreground transition-colors" href="#faq">자주 묻는 질문</a><a class="hover:text-foreground transition-colors" href="#inquiry">공연 문의</a></nav>
      <div class="flex items-center gap-2"><Button href="/login" size="sm" variant="ghost">로그인</Button><Button href="/register" size="sm">가입하기</Button></div>
    </div>
  </header>

  <main id="main-content">
    {#if mobileBrowser}
      <aside class="mx-5 mt-4 flex items-center justify-between gap-3 rounded-xl border bg-primary/5 p-3" aria-label="앱 설치 안내">
        <p class="text-sm">앱으로 내 공연과 일정을 빠르게 열어보세요.</p>
        <Button variant="outline" class="min-h-11 shrink-0" onclick={() => { showGate = true; }}>설치 안내</Button>
      </aside>
    {/if}
    <!-- 첫 화면: 무엇을 하는 곳이고, 가입하면 무엇이 되는지 -->
    <section class="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-14 lg:pb-28" aria-labelledby="hero-title">
      <div>
        <p class="text-muted-foreground font-mono text-xs tracking-wide">배우 · 스태프 · 연출가를 위한 곳</p>
        <h1 id="hero-title" class="mt-5 text-[clamp(2.4rem,6.2vw,4.5rem)] font-bold leading-[1.12] tracking-[-0.035em]">다음 공연에서<br />만나요.</h1>
        <p class="text-muted-foreground mt-6 max-w-xl text-base leading-8 sm:text-lg sm:leading-9">아트브릿지는 리딩뮤지컬 공연을 직접 운영합니다. 가입해 두면 진행 중인 여러 공연 가운데 맞는 곳에 연결해 드리고, 참여가 정해지면 같은 화면에서 미리 연습하고 일정과 메모를 주고받아요.</p>
        <div class="mt-9 flex flex-wrap items-center gap-3"><Button href="/register" size="lg" class="px-6">가입하고 참여하기 <ArrowRight size={17} aria-hidden="true" /></Button><Button href="/login" size="lg" variant="outline" class="px-6">이미 참여 중이에요</Button></div>
        <p class="text-muted-foreground mt-5 max-w-md text-sm leading-7">가입 뒤에는 프로필과 참여 가능한 일정을 적어 두세요. 공연에 배정되면 알림으로 알려 드립니다.</p>
      </div>
      <div use:reveal><MyProductionsBoard /></div>
    </section>

    <!-- 참여 과정 -->
    <section id="join" class="bg-muted/35 scroll-mt-16 border-y" aria-labelledby="join-title">
      <div class="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16 lg:py-28">
        <div class="lg:sticky lg:top-24 lg:self-start">
          <p class="text-muted-foreground font-mono text-xs tracking-wide">참여 방법</p>
          <h2 id="join-title" class="mt-4 text-3xl font-bold leading-tight tracking-[-0.03em] sm:text-4xl">가입에서 공연까지,<br />이렇게 이어집니다.</h2>
          <p class="text-muted-foreground mt-5 max-w-sm text-sm leading-7">공연을 찾아 헤매지 않아도 됩니다. 어떤 사람이 어떤 공연에 필요한지는 운영팀이 보고, 여러분은 프로필과 일정을 정확히 적어 두면 돼요.</p>
        </div>
        <ol class="journey divide-y border-y">
          {#each journey as step, index (step.title)}
            <li class="grid gap-x-6 gap-y-2 py-7 sm:grid-cols-[3.5rem_minmax(0,1fr)]" use:reveal>
              <span class="text-primary font-mono text-sm font-semibold tabular-nums">{String(index + 1).padStart(2, "0")}</span>
              <div><h3 class="text-lg font-semibold tracking-tight">{step.title}</h3><p class="text-muted-foreground mt-2 text-sm leading-7">{step.text}</p></div>
            </li>
          {/each}
        </ol>
      </div>
    </section>

    <!-- 공연 안에서 -->
    <section id="inside" class="mx-auto max-w-5xl scroll-mt-16 px-5 py-20 sm:px-8 lg:py-28" aria-labelledby="inside-title">
      <div class="mb-8 max-w-2xl" use:reveal>
        <p class="text-muted-foreground font-mono text-xs tracking-wide">공연 안에서</p>
        <h2 id="inside-title" class="mt-4 text-3xl font-bold leading-tight tracking-[-0.03em] sm:text-4xl">배정된 뒤에는, 이렇게 주고받아요.</h2>
        <p class="text-muted-foreground mt-4 text-sm leading-7 sm:text-base">연습 화면, 타임라인, 메모, 일정이 공연마다 따로 열립니다. 아래 단계를 눌러 보세요.</p>
      </div>
      <div use:reveal><HeroDemo /></div>
    </section>

    <!-- 역할별 -->
    <section class="border-t" aria-labelledby="roles-title">
      <div class="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
        <h2 id="roles-title" class="max-w-xl text-3xl font-bold leading-tight tracking-[-0.03em] sm:text-4xl">같은 공연, 맡은 일에 맞는 화면.</h2>
        <dl class="roles mt-10 divide-y border-y">
          {#each roles as role (role.name)}
            <div class="grid gap-2 py-7 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-8" use:reveal>
              <dt class="text-xl font-semibold tracking-tight">{role.name}</dt>
              <dd class="text-muted-foreground max-w-2xl text-sm leading-7 sm:text-base sm:leading-8">{role.text}</dd>
            </div>
          {/each}
        </dl>
      </div>
    </section>

    <!-- 자주 하는 일 -->
    <section id="howto" class="bg-muted/35 scroll-mt-16 border-y" aria-labelledby="howto-title">
      <div class="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
        <h2 id="howto-title" class="text-3xl font-bold tracking-[-0.03em] sm:text-4xl">자주 하는 일</h2>
        <p class="text-muted-foreground mt-3 max-w-lg text-sm leading-7">처음이면 여기부터 따라 해 보세요. 누르는 순서만 적었어요.</p>
        <dl class="tasks mt-8 grid gap-x-12 md:grid-cols-2">
          {#each tasks as task (task.name)}
            <div class="border-t py-5" use:reveal>
              <dt class="font-semibold">{task.name}</dt>
              <dd class="text-muted-foreground mt-1.5 text-sm leading-7">{task.path}</dd>
            </div>
          {/each}
        </dl>
      </div>
    </section>

    <!-- 운영팀 몫 -->
    <section class="mx-auto max-w-6xl px-5 py-16 sm:px-8" aria-labelledby="ops-title">
      <div class="grid gap-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8" use:reveal>
        <h2 id="ops-title" class="text-muted-foreground text-sm font-semibold">공연을 만드는 쪽은</h2>
        <p class="text-muted-foreground max-w-2xl text-sm leading-7">운영팀이 공연을 만들고 대본 파일을 올리면 AI가 장면·배역·큐 초안을 만들어 주고, 사람이 확인해서 등록합니다. 영상은 폴더째 올려 장면에 붙이고, 참여자를 배정하거나 초대합니다. 참여자는 이 준비를 하지 않아요. 완성된 공연으로 바로 들어옵니다.</p>
      </div>
    </section>

    <section id="faq" class="mx-auto max-w-3xl scroll-mt-16 px-5 pb-20 sm:px-8" aria-labelledby="faq-title"><h2 id="faq-title" class="text-2xl font-bold tracking-[-0.02em] sm:text-3xl">자주 묻는 질문</h2><div class="mt-6"><FaqBrowser categories={data.faq} errorMessage={data.faqError} /></div></section>

    <section class="bg-primary/5 border-y"><div class="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-12 sm:flex-row sm:items-center sm:px-8"><div><h2 class="text-balance text-2xl font-bold tracking-[-0.02em] sm:text-3xl">프로필을 적어 두면, 맞는 공연을 찾기 쉬워요.</h2><p class="text-muted-foreground mt-3 text-sm leading-7">가입하고 직군과 가능한 일정을 남겨 주세요. 배정되면 알림으로 알려 드립니다.</p></div><Button href="/register" size="lg" class="shrink-0 px-7">가입하기 <ArrowRight size={17} aria-hidden="true" /></Button></div></section>

    <section id="inquiry" class="mx-auto grid max-w-6xl scroll-mt-16 gap-8 px-5 py-20 sm:px-8 sm:py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16" aria-labelledby="inquiry-title"><div><p class="text-muted-foreground font-mono text-xs tracking-wide">공연 의뢰 · 문의</p><h2 id="inquiry-title" class="mt-4 text-3xl font-bold tracking-[-0.03em]">우리 공연도 맡아 주세요</h2><p class="text-muted-foreground mt-5 max-w-sm text-sm leading-7">기관·단체의 공연 의뢰나 운영 관련 궁금한 점을 남겨 주세요. 로그인 없이 보낼 수 있고, 담당자가 확인한 뒤 연락드립니다.</p><div class="mt-7 rounded-xl border p-4"><p class="text-sm font-medium">이미 공연에 참여하고 있나요?</p><p class="text-muted-foreground mt-2 text-xs leading-6">일정과 대본은 로그인 후 내 공연에서 확인하세요.</p><a href="/login" class="text-primary mt-3 inline-flex items-center gap-1 text-sm font-medium">로그인으로 이동 <ArrowRight size={14} aria-hidden="true" /></a></div></div><div class="bg-card rounded-2xl border p-5 sm:p-7"><InquiryForm /></div></section>
  </main>

  <!-- 운영 정보와 법적 고지는 공통 레이아웃의 DB 기반 푸터에서 표시한다. -->
</div>
{/if}

<style>
  :global(.reveal-pre) { opacity: 0; transform: translateY(18px); transition: opacity 0.6s ease, transform 0.6s ease; }
  :global(.reveal-pre.reveal-in) { opacity: 1; transform: none; }
  @media (prefers-reduced-motion: reduce) { :global(.reveal-pre) { opacity: 1; transform: none; transition: none; } }
  /* 목록 위에 마우스를 두면 가리키는 항목만 또렷하게(:has) */
  .journey:has(li:hover) li:not(:hover), .roles:has(div:hover) > div:not(:hover), .tasks:has(div:hover) > div:not(:hover) { opacity: 0.55; }
  .journey li, .roles > div, .tasks > div { transition: opacity 0.2s ease; }
</style>
