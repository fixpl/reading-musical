<script lang="ts">
  import { goto } from "$app/navigation";
  import { tick } from "svelte";
  import { ApiError, apiRequest } from "$lib/api/client";
  import { prepareProductionDraft, type AssistantScheduleConfirmation, type AssistantScheduleEvent, type AssistantSchedulePreview, type ProductionAssistantAnswer } from "$lib/api/production-assistant";
  import { isCurrentSession, type ClientSession } from "$lib/api/session";
  import { Button } from "$lib/components/ui/button";
  import { readinessStepLink } from "$lib/domain/operations-dashboard";

  let { answer, asked, session, busy, onAsk, onEdit, alreadySaved = false, onScheduleSaved, onScheduleReview }: {
    answer: ProductionAssistantAnswer; asked: string; session: ClientSession; busy: boolean;
    onAsk: (text: string, focus?: AssistantScheduleEvent | null) => void;
    onEdit: (event: AssistantScheduleEvent) => void;
    alreadySaved?: boolean; onScheduleSaved: (token: string) => void;
    onScheduleReview: (next: AssistantSchedulePreview) => void;
  } = $props();
  let reviewHeading = $state<HTMLHeadingElement | null>(null);
  let saving = $state(false);
  let scheduleStatus = $state("");
  const saved = $derived(alreadySaved);
  let expired = $state(false);
  const dateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  const scheduleDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short" });
  const scheduleClock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
  const seoulDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });
  const filters: Record<string, string> = { attention: "준비 확인 필요", unregistered_script: "대본 미등록", rehearsal_script: "연습 대본 미준비", schedule: "다음 일정 없음", cues: "큐 미등록" };
  function formatRange({ startAt, endAt }: { startAt: string; endAt: string }) {
    const start = new Date(startAt);
    const end = new Date(endAt);
    const date = scheduleDate.format(start);
    const endDate = seoulDay.format(start) === seoulDay.format(end) ? "" : `${scheduleDate.format(end)} `;
    return { date, time: `${scheduleClock.format(start)} ~ ${endDate}${scheduleClock.format(end)}` };
  }

  async function confirmSchedule(preview: AssistantSchedulePreview) {
    if (!preview.approvalToken || saving || busy || saved || expired || !isCurrentSession(session)) return;
    saving = true;
    scheduleStatus = "";
    try {
      const result = await apiRequest<AssistantScheduleConfirmation>("/admin/production-assistant/schedule-confirm", {
        method: "POST", body: JSON.stringify({ approvalToken: preview.approvalToken }), session
      });
      if (!isCurrentSession(session) || !answer?.schedule) return;
      if (result.status === "review") {
        onScheduleReview(result.preview);
        scheduleStatus = result.preview.conflicts.length
          ? "새로 겹치는 일정이 생겼어요. 다른 시간을 알려 주세요."
          : "일정이나 참석 응답이 바뀌었어요. 아래에서 최신 내용을 다시 확인해 주세요.";
      } else {
        onScheduleSaved(preview.approvalToken);
        scheduleStatus = result.previouslySaved ? "이미 저장한 변경이에요."
          : result.notificationWarning ? "일정을 저장했어요. 일부 알림을 준비하지 못했어요."
          : "일정 변경을 저장했어요.";
      }
    } catch (failure) {
      if (!isCurrentSession(session)) return;
      expired = failure instanceof ApiError && failure.code === "SCHEDULE_PREVIEW_EXPIRED";
      scheduleStatus = failure instanceof Error ? failure.message : "일정을 저장하지 못했어요. 다시 시도해 주세요.";
    } finally {
      saving = false;
      await tick();
      reviewHeading?.focus();
    }
  }

  async function openRegistration() {
    if (busy || !answer?.draft || !isCurrentSession(session)) return;
    prepareProductionDraft(answer.draft, session);
    await goto("/admin/productions?create=1&draft=assistant");
  }
</script>

      {#if answer.schedule?.preview}
        {@const preview = answer.schedule.preview}
        {@const before = formatRange(preview.before)}
        {@const after = formatRange(preview.after)}
        <div class="grid gap-4 border-t pt-4" aria-busy={saving}>
          <div class="grid gap-1">
            <h3 class="font-semibold" tabindex="-1" bind:this={reviewHeading}>{saved ? "저장한 일정" : "일정 변경 확인"}</h3>
            <p class="text-sm [overflow-wrap:anywhere]">{preview.event.productionTitle} · {preview.event.title}</p>
          </div>
          {#if scheduleStatus}<p class="text-sm font-medium" role="status">{scheduleStatus}</p>{/if}
          <dl class="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="한국 시간">
            <div class="min-w-0 rounded-lg border p-3">
              <dt class="text-muted-foreground text-sm">변경 전</dt>
              <dd class="mt-1 text-sm">{before.date}<br /><span class="font-medium tabular-nums">{before.time}</span></dd>
            </div>
            <div class="min-w-0 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <dt class="text-sm font-medium text-primary">변경 후</dt>
              <dd class="mt-1 text-sm">{after.date}<br /><span class="font-semibold tabular-nums">{after.time}</span></dd>
            </div>
          </dl>
          {#if preview.conflicts.length}
            <div class="grid gap-2 rounded-lg border border-destructive/30 p-3">
              <h4 class="text-destructive text-sm font-semibold">겹치는 일정 {preview.conflicts.length}건</h4>
              <ul class="grid gap-2 text-sm">
                {#each preview.conflicts as conflict (conflict)}
                  {@const overlap = formatRange(conflict)}
                  <li class="[overflow-wrap:anywhere]">{conflict.userName} · {conflict.reason}<br /><span class="text-muted-foreground">{overlap.date} {overlap.time}</span></li>
                {/each}
              </ul>
            </div>
          {/if}
          {#if preview.timeChanged}
            <div class="grid gap-2">
              <h4 class="text-sm font-semibold">다시 응답할 사람 {preview.reconfirm.length}명</h4>
              {#if preview.reconfirm.length}
                <ul class="divide-y rounded-lg border px-3 text-sm">
                  {#each preview.reconfirm as person (person.id)}
                    <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                      <span class="min-w-0 [overflow-wrap:anywhere]">{person.name}</span>
                      <span class="text-muted-foreground">{person.status === "ACCEPTED" ? "기존 참석" : "기존 미정"}</span>
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="text-muted-foreground text-sm">다시 응답할 사람이 없어요.</p>
              {/if}
            </div>
          {/if}
          <div class="flex flex-wrap gap-2">
            {#if saved}
              <Button href={`/app/p/${preview.event.productionId}/schedule?date=${seoulDay.format(new Date(preview.after.startAt))}`} variant="outline" size="touch">저장한 일정 보기</Button>
            {:else}
              {#if preview.approvalToken && !expired}
                <Button type="button" size="touch" disabled={saving || busy} onclick={() => confirmSchedule(preview)}>{saving ? "저장 중…" : "이 시간으로 변경하고 알리기"}</Button>
              {/if}
              {#if expired || (!preview.approvalToken && !preview.conflicts.length && preview.timeChanged)}
                <Button type="button" variant="outline" size="touch" disabled={busy || saving} onclick={() => onAsk(asked, preview.event)}>변경 내용 다시 확인</Button>
              {/if}
              <Button type="button" variant="ghost" size="touch" disabled={saving || busy} onclick={() => onEdit(preview.event)}>다른 시간 말하기</Button>
            {/if}
          </div>
        </div>
      {:else if answer.schedule?.matches.length && (answer.schedule.matches.length > 1 || answer.schedule.hasMore)}
        <ul class="grid gap-2 border-t pt-4" aria-label="바꿀 일정 후보">
          {#each answer.schedule.matches as candidate (candidate.id)}
            {@const range = formatRange(candidate)}
            <li>
              <Button type="button" variant="outline" class="h-auto min-h-11 w-full justify-start whitespace-normal p-3 text-start [overflow-wrap:anywhere]" disabled={busy || saving} onclick={() => onAsk(asked, candidate)}>
                <span>{candidate.productionTitle} · {candidate.title}<br /><span class="text-muted-foreground text-sm">{range.date} {range.time}</span></span>
              </Button>
            </li>
          {/each}
          {#if answer.schedule.hasMore}<li class="text-muted-foreground text-sm">찾는 일정이 보이지 않으면 공연 이름이나 날짜를 더 구체적으로 적어 주세요.</li>{/if}
        </ul>
      {/if}

      {#if answer.evidence}
        {@const range = [answer.evidence.scope === "all" ? "전체 공연" : answer.evidence.scope === "archived" ? "보관 공연" : "보관하지 않은 공연", filters[answer.evidence.filter], answer.evidence.query,
          answer.evidence.from || answer.evidence.to ? `${answer.evidence.from ?? ""}~${answer.evidence.to ?? ""}` : ""].filter(Boolean)}
        <div class="grid gap-2 border-t pt-4">
          <h3 class="font-semibold">조회한 공연</h3>
          <p class="text-muted-foreground break-words text-sm">{range.join(" · ")} · {answer.evidence.total}개{answer.evidence.total > answer.evidence.items.length ? ` 중 ${answer.evidence.items.length}개 표시` : ""}</p>
          {#if answer.evidence.items.length}
            <ul class="divide-y">
              {#each answer.evidence.items as production (production.id)}
                <li class="grid min-w-0 gap-1 py-2">
                  <div class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <div class="min-w-0 space-y-1">
                      <p class="text-sm font-medium [overflow-wrap:anywhere]">{production.title}</p>
                      <p class="text-muted-foreground text-xs">{production.startDate ?? "공연일 미정"} · {production.archived ? "보관" : production.attention.length ? `확인할 일 ${production.attention.length}개` : "확인할 항목 없음"}</p>
                    </div>
                    <Button href={`/app/p/${production.id}`} variant="ghost" size="touch">공연 열기<span class="sr-only"> · {production.title}</span></Button>
                  </div>
                  {#if production.nextEventAt}
                    <p class="text-muted-foreground text-xs">다음 일정 {dateFormat.format(new Date(production.nextEventAt))}</p>
                  {/if}
                  {#if production.attention.length}
                    <ul class="text-muted-foreground list-disc space-y-1 ps-5 text-sm leading-6 [overflow-wrap:anywhere]">
                      {#each production.attention as item (item)}<li>{item}</li>{/each}
                    </ul>
                  {/if}
                  {#if production.attention.length && !production.archived}
                    <div class="flex flex-wrap gap-x-3">
                      {#each production.readiness.filter(step => !step.done && step.detail !== "—") as step (step.key)}
                        <a class="text-primary inline-flex min-h-10 items-center text-sm underline underline-offset-4" href={readinessStepLink(production.id, step.key)}>{step.label} 확인</a>
                      {/each}
                      {#if !production.casting.done && production.casting.detail !== "배역 없음"}
                        <a class="text-primary inline-flex min-h-10 items-center text-sm underline underline-offset-4" href={readinessStepLink(production.id, "casting")}>배역 확인</a>
                      {/if}
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}

      {#if answer.draft}
        <div class="grid gap-3 border-t pt-4">
          <h3 class="font-semibold">새 공연 초안</h3>
          <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt class="text-muted-foreground">공연 이름</dt><dd class="font-medium [overflow-wrap:anywhere]">{answer.draft.title}</dd>
            <dt class="text-muted-foreground">장소</dt><dd class="[overflow-wrap:anywhere]">{answer.draft.venue || "미정"}</dd>
            <dt class="text-muted-foreground">공연일</dt><dd>{answer.draft.startDate || "미정"}</dd>
            {#if answer.draft.synopsis}<dt class="text-muted-foreground">한 줄 소개</dt><dd class="[overflow-wrap:anywhere]">{answer.draft.synopsis}</dd>{/if}
          </dl>
          <p class="text-muted-foreground text-sm">등록 화면에서 이름, 날짜, 장소를 확인한 뒤 저장해 주세요.</p>
          <Button type="button" size="touch" class="w-fit" disabled={busy || saving} onclick={openRegistration}>등록 화면에서 초안 열기</Button>
        </div>
      {/if}

