<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { page } from "$app/stores";
  import { beforeNavigate, goto, invalidate, replaceState } from "$app/navigation";
  import { toast } from "svelte-sonner";
  import { settingsTab, settingsTabHref } from "$lib/domain/admin-navigation";
  import { apiRequest } from "$lib/api/client";
  import { POLICY_LABELS, koreanDate, type LegalDocument, type LegalKind, type PolicySummary, type SiteInfo, type PublicSite } from "$lib/api/site";
  import AdminPage from "$lib/components/admin/AdminPage.svelte";
  import SettingsNav from "$lib/components/admin/settings-nav.svelte";
  import { ConfirmDialog, type ConfirmAsk } from "$lib/components/ui/confirm-dialog";
  import FieldHelp from "$lib/components/site/FieldHelp.svelte";
  import * as Tabs from "$lib/components/ui/tabs";
  import * as Card from "$lib/components/ui/card";
  import * as Select from "$lib/components/ui/select";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { Textarea } from "$lib/components/ui/textarea";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { PageHeader } from "$lib/components/ui/page-header";
  import { ErrorPanel } from "$lib/components/ui/error-panel";

  type AdminPolicy = LegalDocument & { revision: string };

  const tab = $derived(settingsTab($page.url.search));
  let info = $state<SiteInfo | null>(null);
  let revision = $state(0);
  let siteBaseline = $state("");
  let policyBaseline = $state("");
  let loading = $state(true);
  let policyLoading = $state(false);
  let policyLoaded = $state(false);
  let saving = $state(false);
  let feedback = $state("");
  let policyFeedback = $state("");
  let policyFailed = $state(false);
  let publicState = $state<PublicSite | null>(null);
  let statusError = $state("");
  let kind = $state<LegalKind>("TERMS");
  let latestPolicy = $state<AdminPolicy | null>(null);
  let currentPolicy = $state<AdminPolicy | null>(null);
  let history = $state<PolicySummary[]>([]);
  let policySequence = 0;
  let settingsSequence = 0;
  const kstInput = (value = new Date().toISOString()) => new Date(new Date(value).getTime() + 9 * 3600000).toISOString().slice(0, 16);
  const blankDraft = () => ({ title: "", body: "", purpose: "", items: "", retention: "", refusal: "", effectiveLocal: kstInput() });
  let draft = $state(blankDraft());
  let review = $state(false);
  let correctionOpen = $state(false);
  let correction = $state({ title: "", body: "", reason: "" });
  let correctionFeedback = $state("");
  const siteDirty = $derived(info !== null && JSON.stringify(info) !== siteBaseline);
  const policyDirty = $derived(policyLoaded && JSON.stringify(draft) !== policyBaseline);
  const hasDraft = $derived(Boolean(latestPolicy && !latestPolicy.publishedAt));
  const correctionDirty = $derived(correctionOpen && currentPolicy !== null && (correction.title !== currentPolicy.title || correction.body !== currentPolicy.body || Boolean(correction.reason)));
  const consentDocument = $derived(!["TERMS", "PRIVACY_POLICY"].includes(kind));
  let confirmation: { ask: ConfirmAsk };

  type TextKey = keyof Omit<SiteInfo, "copyrightStartYear" | "supportRetentionDays">;
  const groups: Array<{ title: string; fields: Array<{ key: TextKey; label: string; max: number; wide?: boolean }> }> = [
    { title: "기본 정보", fields: [
      { key: "siteName", label: "사이트명", max: 100 }, { key: "copyrightHolder", label: "저작권 표시 명칭", max: 150 },
      { key: "siteDescription", label: "사이트 설명", max: 500, wide: true }
    ] },
    { title: "사업자 정보", fields: [
      { key: "companyName", label: "상호 / 법인명", max: 150 }, { key: "representative", label: "대표자", max: 100 },
      { key: "businessNumber", label: "사업자등록번호", max: 30 }, { key: "onlineSalesNumber", label: "통신판매업 신고번호", max: 100 },
      { key: "address", label: "사업장 주소", max: 500, wide: true }
    ] },
    { title: "문의 연락처", fields: [
      { key: "supportEmail", label: "고객센터 이메일", max: 254 }, { key: "supportPhone", label: "고객센터 전화번호", max: 40 },
      { key: "supportHours", label: "운영시간 / 휴무 안내", max: 300, wide: true },
      { key: "privacyOfficer", label: "개인정보 보호책임자", max: 100 }, { key: "privacyEmail", label: "개인정보 문의 이메일", max: 254 }
    ] }
  ];
  const disclosureFields = [{ key: "purpose", label: "수집·이용 목적" }, { key: "items", label: "개인정보 항목" }, { key: "retention", label: "보유·이용 기간" }, { key: "refusal", label: "동의 거부권 및 거부에 따른 영향" }] as const;

  beforeNavigate(({ cancel, to, willUnload }) => {
    if (saving) { cancel(); return; }
    // Both panels remain mounted: switching them never discards either form.
    if (!willUnload && to?.url.pathname === $page.url.pathname) return;
    if ((siteDirty || policyDirty || correctionDirty) && (willUnload || !window.confirm("저장하지 않은 내용이 있어요. 이동할까요?"))) cancel();
  });
  onMount(() => {
    const requested = $page.url.searchParams.get("kind");
    void loadSettings();
    void loadPolicy(requested && Object.hasOwn(POLICY_LABELS, requested) ? requested as LegalKind : "TERMS");
    void loadStatus();
  });
  onDestroy(() => { policySequence += 1; settingsSequence += 1; });
  async function changeTab(value: string) {
    if (saving || value === tab) return;
    try { await goto(settingsTabHref($page.url.search, value), { noScroll: true, keepFocus: true }); }
    catch { toast.error("메뉴를 전환하지 못했어요. 다시 시도해 주세요."); }
  }
  async function loadStatus() {
    statusError = "";
    try { publicState = await apiRequest<PublicSite>("/site/public"); }
    catch { statusError = "공개 상태를 확인하지 못했어요."; }
  }
  async function loadSettings() {
    const sequence = ++settingsSequence;
    loading = true; feedback = "";
    try {
      const result = await apiRequest<{ info: SiteInfo; revision: number }>("/admin/site/settings");
      if (sequence !== settingsSequence) return;
      info = result.info; revision = result.revision; siteBaseline = JSON.stringify(result.info);
    } catch (error) { if (sequence === settingsSequence) feedback = error instanceof Error ? error.message : "설정을 불러오지 못했어요."; }
    finally { if (sequence === settingsSequence) loading = false; }
  }
  async function reloadSettings() {
    if (saving || loading) return;
    if (siteDirty && !(await confirmation.ask({ title: "저장된 값을 다시 불러올까요?", description: "입력한 내용은 사라지고 저장된 사이트 정보로 바뀌어요.", confirmLabel: "다시 불러오기" })).confirmed) return;
    await loadSettings();
  }
  async function saveSettings(event: SubmitEvent) {
    event.preventDefault(); if (!info || saving || loading || !siteDirty) return;
    saving = true; feedback = "";
    try {
      const result = await apiRequest<{ info: SiteInfo; revision: number }>("/admin/site/settings", { method: "PUT", body: JSON.stringify({ info, revision }) });
      info = result.info; revision = result.revision; siteBaseline = JSON.stringify(result.info);
      toast.success("사이트 정보를 저장했어요.");
      void invalidate("site:public").catch(() => {});
    } catch (error) { feedback = error instanceof Error ? error.message : "저장하지 못했어요. 입력한 내용은 그대로 있어요."; }
    finally { saving = false; }
  }
  function fillDraft(document: LegalDocument | null, selected: LegalKind) {
    draft = document ? { title: document.title, body: document.body, purpose: document.purpose, items: document.items, retention: document.retention, refusal: document.refusal, effectiveLocal: document.publishedAt ? kstInput() : kstInput(document.effectiveAt) } : { ...blankDraft(), title: POLICY_LABELS[selected] };
    policyBaseline = JSON.stringify(draft); review = false;
  }
  async function loadPolicy(selected: LegalKind, rememberKind = false) {
    if (saving || policyLoading) return;
    if (policyDirty && !(await confirmation.ask({ title: "다른 문서를 불러올까요?", description: "저장하지 않은 내용은 사라져요.", confirmLabel: "문서 불러오기" })).confirmed) return;
    const sequence = ++policySequence;
    policyLoading = true; policyFeedback = ""; policyFailed = false;
    try {
      const result = await apiRequest<{ latest: AdminPolicy | null; current: AdminPolicy | null; history: PolicySummary[] }>(`/admin/site/policies?kind=${selected}`);
      if (sequence !== policySequence) return;
      kind = selected; latestPolicy = result.latest; currentPolicy = result.current; history = result.history;
      fillDraft(result.latest, selected); policyLoaded = true;
      if (rememberKind) {
        const url = new URL($page.url);
        url.searchParams.set("kind", selected);
        replaceState(url, $page.state);
      }
    } catch (error) { if (sequence === policySequence) { policyFailed = true; policyFeedback = error instanceof Error ? error.message : "문서를 불러오지 못했어요. 입력한 내용은 그대로 있어요."; } }
    finally { if (sequence === policySequence) policyLoading = false; }
  }
  async function useHistory(id: string) {
    if (saving || policyLoading) return;
    if (policyDirty && !(await confirmation.ask({ title: "이전 내용으로 바꿀까요?", description: "지금 입력한 내용이 이전 공개본 내용으로 바뀌어요. 저장하기 전까지 공개된 문서는 그대로예요.", confirmLabel: "내용 가져오기" })).confirmed) return;
    const sequence = ++policySequence;
    policyLoading = true; policyFeedback = ""; policyFailed = false;
    try {
      const document = await apiRequest<LegalDocument>(`/admin/site/policies/${id}`);
      if (sequence !== policySequence || document.kind !== kind) return;
      const previousBaseline = policyBaseline;
      fillDraft(document, kind); policyBaseline = previousBaseline;
      policyFeedback = "이전 내용을 가져왔어요. 저장하기 전까지 기존 문서는 바뀌지 않아요.";
    } catch (error) { if (sequence === policySequence) { policyFailed = true; policyFeedback = error instanceof Error ? error.message : "이전 내용을 불러오지 못했어요."; } }
    finally { if (sequence === policySequence) policyLoading = false; }
  }
  async function savePolicy(publish: boolean) {
    if (saving || policyLoading || !policyLoaded || (!policyDirty && !(publish && hasDraft))) return;
    if (!draft.title.trim()) { policyFailed = true; policyFeedback = "문서 제목을 입력해 주세요."; return; }
    if (publish && (!draft.body.trim() || (consentDocument && disclosureFields.some((field) => !draft[field.key].trim())))) {
      policyFailed = true; policyFeedback = "본문과 개인정보 안내 항목을 모두 입력해 주세요."; return;
    }
    const date = new Date(`${draft.effectiveLocal}:00+09:00`);
    if (!Number.isFinite(date.getTime())) { policyFailed = true; policyFeedback = "올바른 시행 시각을 입력해 주세요."; return; }
    if (publish && !(await confirmation.ask({ title: "새 버전을 공개할까요?", description: "공개 이력에 새 버전이 추가되고, 설정한 시행 시각부터 적용돼요.", confirmLabel: "새 버전 공개" })).confirmed) return;
    saving = true; policyFeedback = ""; policyFailed = false;
    try {
      const document = await apiRequest<AdminPolicy>("/admin/site/policies", { method: "POST", body: JSON.stringify({ kind, expectedVersion: latestPolicy?.version ?? 0, expectedRevision: latestPolicy?.revision, title: draft.title, body: draft.body, purpose: draft.purpose, items: draft.items, retention: draft.retention, refusal: draft.refusal, effectiveAt: date.toISOString(), publish }) });
      latestPolicy = document;
      if (publish) {
        history = [document, ...history].sort((a, b) => Date.parse(b.effectiveAt) - Date.parse(a.effectiveAt) || b.version - a.version).slice(0, 100);
        if (Date.parse(document.effectiveAt) <= Date.now() && (!currentPolicy || Date.parse(document.effectiveAt) >= Date.parse(currentPolicy.effectiveAt))) currentPolicy = document;
      }
      fillDraft(document, kind);
      toast.success(publish ? "새 버전을 공개했어요. 설정한 시행 시각부터 적용돼요." : "작업 중인 초안을 저장했어요.");
      if (publish) refreshPolicyStatus();
    } catch (error) { policyFailed = true; policyFeedback = error instanceof Error ? error.message : "문서를 저장하지 못했어요. 입력한 내용은 그대로 있어요."; }
    finally { saving = false; }
  }
  function refreshPolicyStatus() {
    void Promise.all([invalidate("site:public"), invalidate("site:policies")]).catch(() => {});
    void loadStatus();
  }
  function openCorrection() {
    if (!currentPolicy || saving || policyLoading) return;
    const { title, body } = currentPolicy;
    correction = { title, body, reason: "" };
    correctionFeedback = "";
    correctionOpen = true;
  }
  async function saveCorrection(event: SubmitEvent) {
    event.preventDefault();
    const current = currentPolicy;
    if (!current || saving || !correction.title.trim() || !correction.body.trim() || !correction.reason.trim()) return;
    saving = true;
    correctionFeedback = "";
    try {
      const document = await apiRequest<AdminPolicy>(`/admin/site/policies/${current.id}/correction`, {
        method: "PATCH", body: JSON.stringify({ ...correction, expectedRevision: current.revision })
      });
      currentPolicy = document;
      history = history.map((item) => item.id === document.id ? document : item);
      if (latestPolicy?.id === document.id) {
        latestPolicy = document;
        if (!policyDirty) fillDraft(document, kind);
      }
      correctionOpen = false;
      policyFeedback = ""; policyFailed = false;
      toast.success("현재 공개본에 정정 내용을 반영했어요.");
      refreshPolicyStatus();
    } catch (error) {
      correctionFeedback = error instanceof Error ? error.message : "정정 내용을 저장하지 못했어요.";
    } finally { saving = false; }
  }
</script>

<ConfirmDialog bind:this={confirmation} />
<AdminPage>
  <SettingsNav />
  <PageHeader title="사이트·약관 설정" />
  <Tabs.Root bind:value={() => tab, changeTab}>
    <Tabs.List aria-label="사이트 설정 항목" class="h-auto flex-wrap">
      <Tabs.Trigger id="site-info-tab" class="min-h-11" value="site" disabled={saving}>사이트 정보{#if siteDirty}<span class="size-1.5 rounded-full bg-primary" aria-label="저장하지 않은 변경 있음"></span>{/if}</Tabs.Trigger>
      <Tabs.Trigger id="site-policy-tab" class="min-h-11" value="policy" disabled={saving}>약관 설정{#if policyDirty}<span class="size-1.5 rounded-full bg-primary" aria-label="저장하지 않은 변경 있음"></span>{/if}</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="site" hidden={tab !== "site"}>
      {#if info}
        <form id="site-info-form" onsubmit={saveSettings} class="space-y-5" aria-busy={saving || loading}>
          <p class="text-muted-foreground text-sm leading-6">사이트 이름과 운영 설정은 필수예요. 나머지 정보는 확인된 내용부터 입력해 주세요.</p>
          <fieldset disabled={saving || loading} class="space-y-5">
            {#each groups as group (group.title)}<Card.Root><Card.Header><Card.Title>{group.title}</Card.Title></Card.Header><Card.Content class="grid gap-5 sm:grid-cols-2">
              {#each group.fields as field (field.key)}<div class={`grid gap-2 ${field.wide ? "sm:col-span-2" : ""}`}><Label for={`site-${field.key}`}>{field.label}{#if field.key === "siteName"} (필수){/if}</Label><Input id={`site-${field.key}`} bind:value={info[field.key]} maxlength={field.max} required={field.key === "siteName"} type={field.key === "supportEmail" || field.key === "privacyEmail" ? "email" : "text"} class="min-h-11" /></div>{/each}
            </Card.Content></Card.Root>{/each}
            <Card.Root><Card.Header><Card.Title>운영 설정</Card.Title></Card.Header><Card.Content class="grid gap-5 sm:grid-cols-2">
              <div class="grid gap-2"><Label for="site-copyright-year">저작권 시작 연도</Label><Input id="site-copyright-year" type="number" bind:value={info.copyrightStartYear} min={1900} max={2100} step={1} required class="min-h-11" /></div>
              <div class="grid gap-2"><div class="flex items-center gap-1"><Label for="site-support-retention">운영 문의 보관기간 (일)</Label><FieldHelp id="support-retention-help" title="문의 보관기간" text="변경한 기간은 새로 접수된 문의부터 적용돼요. 개인정보 안내의 보유기간과 맞추고, 기간이 지난 문의가 삭제되도록 운영 작업을 확인해 주세요." /></div><Input id="site-support-retention" type="number" bind:value={info.supportRetentionDays} min={1} max={3650} step={1} required class="min-h-11" /></div>
            </Card.Content></Card.Root>
          </fieldset>
          {#if feedback}<p role="alert" class="rounded-lg border p-3 text-sm leading-6">{feedback}</p>{/if}
          <div class="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/95 p-4 backdrop-blur-sm"><p class="text-xs text-muted-foreground">{siteDirty ? "저장하지 않은 변경사항이 있어요." : "저장된 내용이에요."}</p><div class="flex gap-2"><Button type="button" variant="outline" disabled={saving || loading} onclick={reloadSettings}>다시 불러오기</Button><Button id="site-info-save" type="submit" disabled={saving || loading || !siteDirty}>{saving ? "저장 중…" : "사이트 정보 저장"}</Button></div></div>
        </form>
      {:else if loading}<div aria-label="사이트 정보 불러오는 중" class="space-y-3"><Skeleton class="h-32 w-full" /><Skeleton class="h-40 w-full" /></div>
      {:else}<ErrorPanel title="사이트 정보를 불러오지 못했어요" message={feedback || "잠시 후 다시 시도해 주세요."} onRetry={loadSettings} />{/if}
    </Tabs.Content>
    <Tabs.Content value="policy" hidden={tab !== "policy"}>
      <div class="space-y-5">
        {#if publicState}<div class="flex flex-wrap items-center gap-3 rounded-lg bg-muted/30 px-4 py-3 text-sm" aria-label="약관 공개 상태"><span>회원가입</span><Badge variant={publicState.ready.signup ? "secondary" : "outline"}>{publicState.ready.signup ? "공개 완료" : "필수 문서 미공개"}</Badge><span class="sm:ml-3">운영 문의</span><Badge variant={publicState.ready.inquiry ? "secondary" : "outline"}>{publicState.ready.inquiry ? "공개 완료" : "필수 문서 미공개"}</Badge><FieldHelp id="policy-readiness-help" title="필수 문서 안내" text="회원가입에는 이용약관·개인정보 처리방침·가입 개인정보 수집 동의가 필요해요. 문의에는 개인정보 처리방침과 문의 수집 동의가 필요해요. 공개 시각이 지나야 적용돼요." /></div>{/if}
        {#if statusError}<p role="status" class="text-xs text-muted-foreground">{statusError} <button type="button" class="min-h-11 underline" onclick={loadStatus}>다시 불러오기</button></p>{/if}
        <Card.Root><Card.Header><Card.Title>약관 내용</Card.Title></Card.Header><Card.Content class="space-y-5">
          <div class="grid gap-2"><Label for="policy-kind">문서 종류</Label><Select.Root type="single" bind:value={() => kind, (value) => { if (value in POLICY_LABELS) void loadPolicy(value as LegalKind, true); }} disabled={saving || policyLoading}><Select.Trigger id="policy-kind" class="min-h-11 w-full">{POLICY_LABELS[kind]}</Select.Trigger><Select.Content>{#each Object.entries(POLICY_LABELS) as [value, label] (value)}<Select.Item {value} {label} />{/each}</Select.Content></Select.Root></div>
          {#if policyLoading}<p role="status" class="text-sm text-muted-foreground">문서를 불러오는 중이에요.</p>{/if}
          {#if !policyLoaded && !policyLoading}<ErrorPanel title="약관 문서를 불러오지 못했어요" message={policyFeedback || "잠시 후 다시 시도해 주세요."} onRetry={() => loadPolicy(kind)} />{/if}
          {#if policyLoaded}
          <div class="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm">
            <span class="text-muted-foreground">
              {hasDraft ? "작업 중인 초안" : currentPolicy ? "새 버전 작성" : "첫 공개 준비"}
            </span>
            {#if currentPolicy}
              <Button type="button" variant="outline" class="min-h-11" disabled={saving || policyLoading || policyDirty} onclick={openCorrection}>공개본 오탈자 정정</Button>
            {/if}
          </div>
          <form id="policy-editor-form" class="space-y-5" onsubmit={(event) => { event.preventDefault(); void savePolicy(false); }} aria-busy={saving || policyLoading}>
            <fieldset disabled={saving || policyLoading || !policyLoaded} class="grid gap-5">
              <div class="grid gap-2"><Label for="policy-title">문서 제목</Label><Input id="policy-title" bind:value={draft.title} maxlength={200} required class="min-h-11" /></div>
              <div class="grid gap-2"><Label for="policy-effective-at">시행 시각 (한국 시간)</Label><Input id="policy-effective-at" type="datetime-local" bind:value={draft.effectiveLocal} required class="min-h-11 w-full sm:w-fit" /></div>
              {#if consentDocument}<div class="grid gap-5 sm:grid-cols-2">{#each disclosureFields as field (field.key)}<div class="grid gap-2"><Label for={`policy-${field.key}`}>{field.label}</Label><Textarea id={`policy-${field.key}`} bind:value={draft[field.key]} rows={4} maxlength={4000} class="leading-7" /></div>{/each}</div>{/if}
              <div class="grid gap-2"><Label for="policy-body">본문</Label><Textarea id="policy-body" bind:value={draft.body} rows={15} maxlength={100000} class="leading-8" /><p class="text-right text-xs text-muted-foreground">{draft.body.length.toLocaleString()} / 100,000</p></div>
            </fieldset>
            {#if policyFeedback}<p role={policyFailed ? "alert" : "status"} class="rounded-lg border p-3 text-sm leading-6">{policyFeedback}</p>{/if}
            <div class="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/95 p-4 backdrop-blur-sm">
              <Button type="button" variant="ghost" size="touch" disabled={!policyLoaded} onclick={() => review = true}>미리보기</Button>
              <div class="flex flex-wrap gap-2">
                <Button id="policy-save-draft" type="submit" variant="outline" class="min-h-11" disabled={saving || policyLoading || !policyDirty}>초안 저장</Button>
                <Button id="policy-publish" type="button" class="min-h-11" disabled={saving || policyLoading || (!policyDirty && !hasDraft)} onclick={() => savePolicy(true)}>새 버전 공개</Button>
              </div>
            </div>
          </form>{/if}
        </Card.Content></Card.Root>
        {#if policyLoaded}<details class="rounded-xl border p-5"><summary class="min-h-11 cursor-pointer text-sm font-semibold">공개 이력</summary><div class="mt-3 divide-y">{#each history as item (item.id)}<div class="flex flex-wrap items-center justify-between gap-3 py-3"><div class="flex flex-wrap items-center gap-2"><Badge variant="outline">{item.id === currentPolicy?.id ? "현재 공개" : Date.parse(item.effectiveAt) > Date.now() ? "시행 예정" : "이전 공개"}</Badge><span class="text-xs text-muted-foreground">시행 {koreanDate(item.effectiveAt)}</span></div><Button type="button" size="touch" variant="outline" disabled={saving || policyLoading} onclick={() => useHistory(item.id)}>내용 가져오기</Button></div>{:else}<p class="py-3 text-sm text-muted-foreground">아직 공개된 문서가 없어요.</p>{/each}</div></details>{/if}
      </div>
    </Tabs.Content>
  </Tabs.Root>
</AdminPage>
<Dialog.Root bind:open={correctionOpen}>
  <Dialog.Content class="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
    <Dialog.Header>
      <Dialog.Title>공개본 오탈자 정정</Dialog.Title>
      <Dialog.Description>제목과 본문의 오탈자, 띄어쓰기, 표기만 정정해 주세요. 저장하면 현재 공개본에 바로 반영돼요. 내용의 의미나 동의 조건이 달라지면 새 버전으로 공개해 주세요.</Dialog.Description>
    </Dialog.Header>
    <form class="space-y-4" onsubmit={saveCorrection} aria-busy={saving}>
      <fieldset disabled={saving} class="grid gap-4">
        <div class="grid gap-2"><Label for="correction-title">문서 제목</Label><Input id="correction-title" bind:value={correction.title} maxlength={200} required class="min-h-11" /></div>
        <div class="grid gap-2"><Label for="correction-body">본문</Label><Textarea id="correction-body" bind:value={correction.body} rows={12} maxlength={100000} required class="leading-7" /></div>
        <div class="grid gap-2"><Label for="correction-reason">정정 사유</Label><Input id="correction-reason" bind:value={correction.reason} maxlength={500} required class="min-h-11" placeholder="예: 본문의 띄어쓰기 수정" /></div>
      </fieldset>
      {#if correctionFeedback}<p role="alert" class="text-sm text-destructive">{correctionFeedback}</p>{/if}
      <Dialog.Footer>
        <Button type="button" variant="outline" disabled={saving} onclick={() => correctionOpen = false}>취소</Button>
        <Button type="submit" disabled={saving || !correction.reason.trim() || (currentPolicy?.title === correction.title && currentPolicy?.body === correction.body)}>정정 저장</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
<Dialog.Root bind:open={review}><Dialog.Content class="flex max-h-[85dvh] flex-col sm:max-w-3xl"><Dialog.Header><Dialog.Title>{draft.title || "약관 미리보기"}</Dialog.Title><Dialog.Description>현재 편집 중인 내용이에요.</Dialog.Description></Dialog.Header><div class="min-h-0 overflow-y-auto pr-2 [word-break:keep-all] [overflow-wrap:anywhere]">{#if consentDocument}<dl class="mb-5 grid gap-3 rounded-lg bg-muted/30 p-4 text-sm leading-7">{#each disclosureFields as field (field.key)}<div><dt class="font-medium">{field.label}</dt><dd class="whitespace-pre-wrap text-muted-foreground">{draft[field.key] || "—"}</dd></div>{/each}</dl>{/if}<article class="whitespace-pre-wrap text-sm leading-8">{draft.body || "아직 입력한 본문이 없어요."}</article></div><Dialog.Footer><Button type="button" variant="outline" onclick={() => review = false}>닫기</Button></Dialog.Footer></Dialog.Content></Dialog.Root>
