<script lang="ts">
  import { onMount } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import { apiRequest } from "$lib/api/client";
  import { formatDateTime } from "$lib/domain/labels";

  type Health = {
    checkedAt: string; env: string;
    db: { ok: boolean; latencyMs: number | null; error: string | null };
    ai: { ok: boolean; configured: boolean; model: string | null; host: string | null; latencyMs: number | null; error: string | null };
    storage: { driver: "r2" | "local"; ok: boolean; bucket: string | null; prefix?: string; cors: Array<{ origin: string; allowed: boolean }>; error: string | null; note?: string };
    mail: { transport: string; from: string | null; real: boolean };
    swagger: boolean;
  };
  let health = $state<Health | null>(null);
  let loading = $state(true);
  let error = $state("");

  async function load(refresh = false) {
    loading = true; error = "";
    try { health = await apiRequest<Health>(`/admin/system-health${refresh ? "?refresh=1" : ""}`); }
    catch (cause) { error = cause instanceof Error ? cause.message : "점검 결과를 불러오지 못했습니다."; }
    finally { loading = false; }
  }
  onMount(() => void load());

  type Card = { title: string; state: "ok" | "warn" | "bad"; headline: string; lines: string[]; help?: string };
  const cards = $derived.by<Card[]>(() => {
    if (!health) return [];
    const h = health;
    const aiSlow = h.ai.ok && (h.ai.latencyMs ?? 0) > 12_000;
    const corsBad = h.storage.cors.filter((item) => !item.allowed);
    return [
      {
        title: "AI 모델 (대본 자동 구성)", state: !h.ai.ok ? "bad" : aiSlow ? "warn" : "ok",
        headline: !h.ai.configured ? "설정 없음" : h.ai.ok ? (aiSlow ? "느림" : "정상") : "응답 없음",
        lines: [h.ai.model ? `모델 ${h.ai.model}` : "", h.ai.host ? `공급자 ${h.ai.host}` : "", h.ai.latencyMs ? `응답 ${(h.ai.latencyMs / 1000).toFixed(1)}초` : "", h.ai.error ?? ""].filter(Boolean),
        help: !h.ai.ok ? "backend/.env의 LLM_MODEL을 응답하는 모델로 바꾸고 서버를 다시 띄우세요. 대본 등록 화면은 AI가 느리면 미리 알려 주고 ‘직접 만들기’를 권합니다." : aiSlow ? "응답이 12초를 넘습니다. 긴 대본은 몇 분 걸릴 수 있습니다." : undefined
      },
      {
        title: "파일 저장소 (영상·악보·문서)", state: !h.storage.ok ? "bad" : h.storage.driver === "local" ? "warn" : corsBad.length ? "bad" : "ok",
        headline: h.storage.driver === "local" ? "서버 디스크(개발용)" : !h.storage.ok ? "접속 실패" : corsBad.length ? "브라우저 업로드 막힘" : "정상 (R2)",
        lines: [h.storage.bucket ? `버킷 ${h.storage.bucket}${h.storage.prefix ? ` · ${h.storage.prefix}` : ""}` : "", h.storage.note ?? "", h.storage.error ?? "", ...h.storage.cors.map((item) => `${item.allowed ? "✓" : "✕"} ${item.origin} 에서 올리기 ${item.allowed ? "허용" : "차단"}`)].filter(Boolean),
        help: corsBad.length ? "Cloudflare R2 → 버킷 → 설정 → CORS 정책에 위 ✕ 주소를 허용해야 영상 올리기가 됩니다(AllowedMethods GET·PUT·HEAD). 자세한 JSON은 docs/runbook/storage-r2.md에 있습니다." : undefined
      },
      {
        title: "데이터베이스", state: h.db.ok ? "ok" : "bad", headline: h.db.ok ? "정상" : "연결 실패",
        lines: [h.db.latencyMs !== null ? `응답 ${h.db.latencyMs}ms` : "", h.db.error ?? ""].filter(Boolean),
        help: h.db.ok ? undefined : "DB 주소·네트워크(VPN·허용 IP)를 확인하세요."
      },
      {
        title: "메일 발송", state: "warn", headline: h.mail.real ? `발송 설정 확인 (${h.mail.transport}) · 수신 미확인` : h.mail.transport === "json" ? "발송 안 함(개발용 json)" : `발송 설정 미완료 (${h.mail.transport})`,
        lines: [h.mail.from ? `보낸 주소 ${h.mail.from}` : ""].filter(Boolean),
        help: h.mail.real ? "메일 설정을 읽은 결과입니다. 발송 worker 실행과 실제 수신은 별도로 확인해야 합니다." : h.mail.transport === "resend" ? "Resend API 키와 발신 주소 설정을 확인하세요." : "비밀번호 재설정·초대 메일 설정을 확인하세요. 운영에서는 SMTP 또는 Resend와 발송 worker를 사용하세요."
      }
    ];
  });
  const STATE = { ok: ["bg-emerald-500", "정상"], warn: ["bg-amber-500", "주의"], bad: ["bg-red-500", "문제"] } as const;
  const problems = $derived(cards.filter((card) => card.state === "bad").length);
  const warnings = $derived(cards.filter((card) => card.state === "warn").length);
</script>

<svelte:head><title>시스템 점검 — 운영 콘솔</title></svelte:head>
<div class="mx-auto w-full max-w-4xl space-y-5">
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="text-2xl font-bold">시스템 점검</h1>
      <p class="text-muted-foreground mt-1 text-sm">대본 자동 구성(AI)·파일 저장소·DB·메일이 지금 정상인지 확인합니다. 공연 작업이 갑자기 안 될 때 가장 먼저 보세요.</p>
    </div>
    <Button variant="outline" class="min-h-11" disabled={loading} onclick={() => load(true)}>{loading ? "점검 중…" : "다시 점검"}</Button>
  </header>

  {#if error}<p role="alert" class="text-destructive text-sm">{error}</p>{/if}
  {#if loading && !health}<p class="bg-card rounded-2xl border p-6 text-sm" role="status">점검 중입니다. AI 응답을 기다리느라 최대 30초 걸릴 수 있어요…</p>{/if}

  {#if health}
    <p class={["rounded-xl border px-4 py-3 text-sm font-medium", problems ? "border-red-500/40 bg-red-500/10" : warnings ? "border-amber-500/40 bg-amber-500/10" : "border-emerald-500/40 bg-emerald-500/10"]} role="status">
      {problems || warnings ? `문제 ${problems}개 · 주의 ${warnings}개를 확인하세요.` : "확인한 항목이 정상 범위입니다. 메일은 발송 설정만 확인했습니다."}
      <span class="text-muted-foreground ms-2 text-xs font-normal">{formatDateTime(health.checkedAt)} 기준 · {health.env}</span>
    </p>
    <div class="grid gap-3 md:grid-cols-2">
      {#each cards as card (card.title)}
        <section class="bg-card rounded-2xl border p-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-bold">{card.title}</h2>
            <span class="flex items-center gap-1.5 text-xs font-semibold"><span class={["size-2.5 rounded-full", STATE[card.state][0]]}></span>{STATE[card.state][1]}</span>
          </div>
          <p class="mt-2 text-lg font-bold">{card.headline}</p>
          <ul class="text-muted-foreground mt-1 space-y-0.5 text-xs">{#each card.lines as line (line)}<li class="break-words">{line}</li>{/each}</ul>
          {#if card.help}<p class="bg-muted/50 mt-3 rounded-lg p-2.5 text-xs leading-relaxed">{card.help}</p>{/if}
        </section>
      {/each}
    </div>
    <p class="text-muted-foreground text-xs">API 문서(Swagger): {health.swagger ? "공개 중" : "비공개"}{health.env === "production" && health.swagger ? " — 운영에서는 비공개를 권장합니다." : ""}</p>
  {/if}
</div>
