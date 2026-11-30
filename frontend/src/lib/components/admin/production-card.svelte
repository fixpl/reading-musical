<script lang="ts" module>
  export type WorkStatus = {
    key: string;
    label: string;
    href: string;
    state: "등록됨" | "추가 필요" | "해당 없음" | "확인 중" | "확인 필요";
    detail: string;
  };

  export type ProductionCardData = {
    id: string;
    title: string;
    venue: string | null;
    currentPhase: string;
    archived: boolean;
    createdAt: string;
  };
</script>

<script lang="ts">
  import * as Card from "$lib/components/ui/card";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import { Badge } from "$lib/components/ui/badge";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import { PHASE_LABELS, formatRelative } from "$lib/domain/labels";
  import type { ShowcaseSummary } from "$lib/api/showcase";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import ImageIcon from "@lucide/svelte/icons/image";
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
  import PlayIcon from "@lucide/svelte/icons/play";
  import StickyNoteIcon from "@lucide/svelte/icons/sticky-note";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";

  let { production, statuses, dates, showcase, showcasesLoading, showcasesError, readinessLoading, readinessError, onMemo, onTrash }: {
    production: ProductionCardData;
    statuses: WorkStatus[];
    dates: string;
    showcase: ShowcaseSummary | undefined;
    showcasesLoading: boolean;
    showcasesError: string;
    readinessLoading: boolean;
    readinessError: string;
    onMemo: () => void;
    onTrash: () => void;
  } = $props();

  let failedPoster = $state("");
  const posterUrl = $derived(showcasesLoading || showcasesError ? null : showcase?.posterUrl);
  const posterFailed = $derived(Boolean(posterUrl && failedPoster === posterUrl));

  // 등록됨·해당 없음은 준비가 끝난 항목이고, 나머지는 아직 할 일이에요.
  const isDone = (item: WorkStatus) => item.state === "등록됨" || item.state === "해당 없음";
  const doneCount = $derived(statuses.filter(isDone).length);
  const pending = $derived(statuses.filter((item) => !isDone(item)));
</script>

<Card.Root class={["min-w-0 gap-0 overflow-hidden py-0", production.archived && "opacity-60"]}>
  <Card.Header class="grid grid-cols-[4.75rem_minmax(0,1fr)] items-start gap-4 p-4 pb-4 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:p-5">
    <a href={`/app/p/${production.id}/manage/settings#showcase`} aria-label={`${production.title} 포스터와 공연 소개 설정`} class="bg-muted/50 text-muted-foreground focus-visible:ring-ring flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border text-center focus-visible:ring-3 focus-visible:outline-none">
      {#if posterUrl && !posterFailed}
        <img src={posterUrl} alt={`${production.title} 포스터`} class="h-full w-full object-cover" loading="lazy" onerror={() => { if (posterUrl) failedPoster = posterUrl; }} />
      {:else}
        <ImageIcon class="size-6" aria-hidden="true" />
        <span class="px-1 text-[11px] leading-4">{showcasesLoading ? "확인 중" : showcasesError ? "조회 실패" : posterFailed ? "포스터 확인" : "포스터 추가"}</span>
      {/if}
    </a>
    <div class="min-w-0">
      <div class="mb-2 flex flex-wrap gap-1.5">
        <Badge variant="secondary">{PHASE_LABELS[production.currentPhase] ?? production.currentPhase}</Badge>
        {#if production.archived}<Badge variant="outline">보관됨</Badge>{/if}
        {#if !showcasesLoading && !showcasesError}
          <Badge variant="outline" class={showcase?.publishedAt ? "border-success/30 text-success" : "text-muted-foreground"}>{showcase?.publishedAt ? "공연 소개 게시 중" : "공연 소개 비공개"}</Badge>
          {#if showcase?.hasDraftChanges}<Badge variant="outline" class="border-primary/30 text-primary">수정한 초안 있음</Badge>{/if}
        {/if}
      </div>
      <Card.Title class="line-clamp-2 break-words text-base leading-6"><a href={`/app/p/${production.id}`} class="hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">{production.title}</a></Card.Title>
      <Card.Description class="mt-2 space-y-1 text-xs leading-5"><span class="block break-words">{production.venue?.trim() || "장소 미정"}</span><span class="block">{dates}</span></Card.Description>
      <p class="text-muted-foreground mt-2 text-[11px]">등록 {formatRelative(production.createdAt)}</p>
    </div>
  </Card.Header>
  <Card.Content class="grid gap-3 p-4 pt-0 sm:p-5 sm:pt-0">
    <div role="group" aria-label={`${production.title} 등록 현황과 작업`} class="grid gap-2">
      {#if readinessLoading}
        <p class="text-muted-foreground text-xs" role="status">등록 현황을 확인하고 있어요.</p>
      {:else}
        {#if readinessError}
          <p class="text-muted-foreground text-xs">등록 현황을 불러오지 못했어요. 항목을 눌러 직접 확인할 수 있어요.</p>
        {:else}
          <div class="flex items-center gap-3">
            <span class="text-sm font-medium tabular-nums">{pending.length ? `준비 ${doneCount}/${statuses.length}` : "준비 완료"}</span>
            <div class="bg-muted h-1.5 min-w-0 flex-1 overflow-hidden rounded-full" aria-hidden="true"><div class={["h-full rounded-full", pending.length ? "bg-primary" : "bg-success"]} style:width={`${statuses.length ? Math.round((doneCount / statuses.length) * 100) : 0}%`}></div></div>
          </div>
        {/if}
        {#if pending.length}
          <ul class="flex flex-wrap gap-1.5">
            {#each pending as item (item.key)}
              <li class="min-w-0">
                <a href={item.href} title={`${item.state} · ${item.detail}`} aria-label={`${production.title} · ${item.label} · ${item.state} · ${item.detail}`} class="focus-visible:ring-ring hover:bg-muted/50 border-primary/30 bg-primary/5 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors focus-visible:ring-3 focus-visible:outline-none sm:min-h-9">
                  {#if item.state === "추가 필요"}<PlusIcon class="text-primary size-3.5" aria-hidden="true" />{:else}<CircleHelpIcon class="text-muted-foreground size-3.5" aria-hidden="true" />{/if}
                  <span class="truncate">{item.label}</span>
                </a>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>
    <div class="flex flex-wrap items-center gap-2 border-t pt-3">
      <Button class="min-h-11" href={`/app/p/${production.id}`}><ExternalLinkIcon aria-hidden="true" />공연 작업 열기</Button>
      <div class="ml-auto">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger class={buttonVariants({ variant: "outline", size: "touch" })} aria-label={`${production.title} 더 보기`}>더 보기</DropdownMenu.Trigger>
          <DropdownMenu.Content align="end" class="min-w-48">
            <DropdownMenu.Item class="min-h-11">
              {#snippet child({ props })}<a {...props} href={`/app/p/${production.id}/manage/recruitment`}>배우·스태프 모집</a>{/snippet}
            </DropdownMenu.Item>
            <DropdownMenu.Item class="min-h-11">
              {#snippet child({ props })}<a {...props} href={`/app/p/${production.id}/live`}><PlayIcon aria-hidden="true" />연습 열기</a>{/snippet}
            </DropdownMenu.Item>
            <DropdownMenu.Item class="min-h-11" onSelect={onMemo}><StickyNoteIcon aria-hidden="true" />기획 메모</DropdownMenu.Item>
            <DropdownMenu.Item class="min-h-11">
              {#snippet child({ props })}<a {...props} href={`/admin/inquiries?productionId=${production.id}`}>연결된 공연 신청</a>{/snippet}
            </DropdownMenu.Item>
            <DropdownMenu.Separator />
            <DropdownMenu.Item class="min-h-11" variant="destructive" onSelect={onTrash}><Trash2Icon aria-hidden="true" />휴지통으로 이동</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </div>
    </div>
  </Card.Content>
</Card.Root>
