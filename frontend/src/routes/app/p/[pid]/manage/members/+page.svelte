<script lang="ts">
  import { page } from "$app/stores";
  import { toast } from "svelte-sonner";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as Select from "$lib/components/ui/select";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { apiRequest, ApiError } from "$lib/api/client";
  import {
    PRODUCTION_ROLE_LABELS,
    PROFILE_TYPE_LABELS,
    STAFF_DISCIPLINE_LABELS
  } from "$lib/domain/labels";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchIcon from "@lucide/svelte/icons/search";

  type StaffAssignment = { id: string; discipline: string; customLabel: string | null; isLead: boolean };
  type Membership = {
    id: string;
    primaryRole: string;
    roles: Array<{ role: string }>;
    staffAssignments: StaffAssignment[];
    user: { id: string; name: string; email: string; profileType: string };
  };
  type Candidate = { id: string; name: string; email: string; profileType: string };
  type CastingRole = { id: string; name: string; assignments: Array<{ membership: { id: string } }> };

  const pid = $derived($page.params.pid ?? "");
  const ALL_ROLES = ["ACTOR", "STAFF", "DIRECTOR", "MUSIC_DIRECTOR", "STAGE_MANAGER", "PRODUCER", "GUEST"];
  const ALL_DISCIPLINES = Object.keys(STAFF_DISCIPLINE_LABELS);

  // 직군 탭: [추가할 역할, 회원 풀 필터(profileType)]
  const TABS: Array<{ role: string; profileType: string }> = [
    { role: "ACTOR", profileType: "ACTOR" },
    { role: "STAFF", profileType: "STAFF" },
    { role: "DIRECTOR", profileType: "DIRECTOR" },
    { role: "MUSIC_DIRECTOR", profileType: "MUSIC_DIRECTOR" },
    { role: "STAGE_MANAGER", profileType: "STAGE_MANAGER" },
    { role: "PRODUCER", profileType: "PLANNER" }
  ];

  const GROUPS: Array<{ key: string; label: string; roles: string[] }> = [
    { key: "actor", label: "배우", roles: ["ACTOR", "GUEST"] },
    { key: "staff", label: "스태프", roles: ["STAFF"] },
    { key: "crew", label: "제작진", roles: ["PRODUCER", "DIRECTOR", "MUSIC_DIRECTOR", "STAGE_MANAGER"] }
  ];

  let members = $state<Membership[]>([]);
  let castingRoles = $state<CastingRole[]>([]);
  let loading = $state(true);
  let forbidden = $state(false);
  let saving = $state(false);

  // 추가 패널
  let addTab = $state("ACTOR");
  let pool = $state<Candidate[]>([]);
  let poolLoading = $state(false);
  let query = $state("");
  let selectedIds = $state<Set<string>>(new Set());
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  // 편집 다이얼로그
  let editTarget = $state<Membership | null>(null);
  let editRoles = $state<string[]>([]);
  let editPrimary = $state("ACTOR");
  let editDisciplines = $state<string[]>([]);

  const addRoleLabel = $derived(PRODUCTION_ROLE_LABELS[addTab] ?? addTab);

  // 아직 가입하지 않은 사람은 이메일로 초대한다. 선택한 직군이 초대 역할이 된다.
  let inviteEmail = $state("");
  let inviting = $state(false);
  let inviteResult = $state<{ email: string; url: string } | null>(null);
  type PendingInvite = { id: string; email: string; role: string; expiresAt: string; inviteUrl: string };
  let invites = $state<PendingInvite[]>([]);
  async function loadInvites() {
    const id = pid;
    try {
      const list = await apiRequest<PendingInvite[]>(`/productions/${id}/invitations`);
      if (id === pid) invites = list;
    } catch {
      if (id === pid) invites = [];
    }
  }
  async function revokeInvite(invite: PendingInvite) {
    if (!window.confirm(`${invite.email} 초대를 취소할까요? 보낸 링크는 더 이상 쓸 수 없어요.`)) return;
    try {
      await apiRequest(`/productions/${pid}/invitations/${invite.id}`, { method: "DELETE" });
      toast.success("초대를 취소했어요.");
      await loadInvites();
    } catch (error) { toast.error(error instanceof Error ? error.message : "초대를 취소하지 못했어요"); }
  }
  async function copyLink(url: string) {
    try { await navigator.clipboard.writeText(url); toast.success("초대 링크를 복사했어요."); }
    catch { toast.error("복사하지 못했어요."); }
  }
  async function sendInvite(event: SubmitEvent) {
    event.preventDefault();
    const email = inviteEmail.trim();
    if (!email || inviting) return;
    inviting = true;
    inviteResult = null;
    try {
      const result = await apiRequest<{ email: string; inviteUrl: string }>(`/productions/${pid}/invitations`, {
        method: "POST", body: JSON.stringify({ email, role: addTab })
      });
      inviteResult = { email: result.email, url: result.inviteUrl };
      inviteEmail = "";
      toast.success(`${result.email}로 초대 메일을 보냈어요.`);
      await loadInvites();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "초대하지 못했어요");
    } finally {
      inviting = false;
    }
  }
  async function copyInvite() {
    if (!inviteResult) return;
    try { await navigator.clipboard.writeText(inviteResult.url); toast.success("초대 링크를 복사했어요."); }
    catch { toast.error("복사하지 못했어요. 링크를 직접 선택해 복사해 주세요."); }
  }

  function memberGroup(group: { roles: string[] }) {
    return members.filter((member) => member.roles.some((item) => group.roles.includes(item.role)));
  }

  function castingRolesOf(membershipId: string) {
    return castingRoles.filter((role) => role.assignments.some((a) => a.membership.id === membershipId)).map((r) => r.name);
  }

  async function loadMembers() {
    const id = pid;
    const [memberList, roleList] = await Promise.all([
      apiRequest<Membership[]>(`/productions/${id}/members`),
      apiRequest<CastingRole[]>(`/productions/${id}/roles`).catch(() => [] as CastingRole[])
    ]);
    if (id !== pid) return;
    members = memberList;
    castingRoles = roleList;
  }

  const POOL_PAGE = 40;
  let poolRaw = 0; // 서버에서 지금까지 받은 후보 수(다음 페이지 시작 위치)
  let poolHasMore = $state(false);
  let poolMoreLoading = $state(false);

  // append=true 이면 이미 보이는 뒤에 다음 페이지를 이어 붙인다.
  async function loadPool(append = false) {
    const id = pid;
    if (append) poolMoreLoading = true; else poolLoading = true;
    try {
      const tab = TABS.find((t) => t.role === addTab) ?? TABS[0];
      const params = new URLSearchParams({ productionId: id, take: String(POOL_PAGE), skip: String(append ? poolRaw : 0) });
      const q = query.trim();
      if (q.length >= 2) params.set("q", q);
      else params.set("profileType", tab.profileType);
      const result = await apiRequest<{ users: Candidate[] } | Candidate[]>(`/users/search?${params.toString()}`);
      if (id !== pid) return;
      const list = Array.isArray(result) ? result : (result.users ?? []);
      const memberIds = new Set(members.map((m) => m.user.id));
      const fresh = list.filter((c) => !memberIds.has(c.id));
      poolRaw = (append ? poolRaw : 0) + list.length;
      poolHasMore = list.length >= POOL_PAGE;
      pool = append ? [...pool, ...fresh.filter((c) => !pool.some((p) => p.id === c.id))] : fresh;
    } catch (error) {
      if (id !== pid) return;
      toast.error(error instanceof Error ? error.message : "회원을 불러오지 못했어요");
    } finally {
      if (id === pid) {
        poolLoading = false;
        poolMoreLoading = false;
      }
    }
  }

  function onQueryInput() {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(loadPool, 350);
  }

  function selectTab(role: string) {
    addTab = role;
    query = "";
    selectedIds = new Set();
    void loadPool();
  }

  function toggleSelect(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedIds = next;
  }

  async function addSelected() {
    if (selectedIds.size === 0) return;
    saving = true;
    try {
      await apiRequest(`/productions/${pid}/members`, {
        method: "POST",
        body: JSON.stringify({ userIds: [...selectedIds], roles: [addTab], primaryRole: addTab })
      });
      toast.success(`${selectedIds.size}명을 ${addRoleLabel}(으)로 추가했어요`);
      selectedIds = new Set();
      await loadMembers();
      await loadPool();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "추가하지 못했어요");
    } finally {
      saving = false;
    }
  }

  function openEdit(member: Membership) {
    editTarget = member;
    editRoles = member.roles.map((item) => item.role);
    editPrimary = member.primaryRole;
    editDisciplines = member.staffAssignments.map((a) => a.discipline);
  }

  function toggleEditRole(role: string) {
    editRoles = editRoles.includes(role) ? editRoles.filter((item) => item !== role) : [...editRoles, role];
    if (!editRoles.includes(editPrimary) && editRoles.length > 0) editPrimary = editRoles[0];
  }

  function toggleDiscipline(discipline: string) {
    editDisciplines = editDisciplines.includes(discipline)
      ? editDisciplines.filter((item) => item !== discipline)
      : [...editDisciplines, discipline];
  }

  async function saveEdit() {
    if (!editTarget || editRoles.length === 0) return;
    saving = true;
    try {
      await apiRequest(`/productions/${pid}/members/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ roles: editRoles, primaryRole: editPrimary })
      });
      if (editRoles.includes("STAFF")) {
        await apiRequest(`/productions/${pid}/members/${editTarget.id}/staff-assignments`, {
          method: "PUT",
          body: JSON.stringify({ assignments: editDisciplines.map((discipline) => ({ discipline })) })
        });
      }
      toast.success("저장했어요");
      editTarget = null;
      await loadMembers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "저장하지 못했어요");
    } finally {
      saving = false;
    }
  }

  let confirmingRemove = $state(false);
  let removeConfirmTimer: ReturnType<typeof setTimeout> | undefined;

  function requestRemoveMember() {
    if (confirmingRemove) {
      confirmingRemove = false;
      clearTimeout(removeConfirmTimer);
      void removeMember();
      return;
    }
    confirmingRemove = true;
    clearTimeout(removeConfirmTimer);
    removeConfirmTimer = setTimeout(() => (confirmingRemove = false), 3000);
  }

  async function removeMember() {
    if (!editTarget) return;
    saving = true;
    try {
      await apiRequest(`/productions/${pid}/members/${editTarget.id}`, { method: "DELETE" });
      toast.success("멤버를 내보냈어요");
      editTarget = null;
      await loadMembers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "내보내지 못했어요");
    } finally {
      saving = false;
    }
  }

  $effect(() => {
    const id = pid;
    // 공연이 바뀌면 이전 공연의 멤버·후보·선택 상태가 남지 않도록 모두 비운다.
    members = [];
    castingRoles = [];
    pool = [];
    poolRaw = 0;
    poolHasMore = false;
    poolLoading = false;
    poolMoreLoading = false;
    query = "";
    selectedIds = new Set();
    editTarget = null;
    invites = [];
    inviteResult = null;
    inviteEmail = "";
    confirmingRemove = false;
    clearTimeout(removeConfirmTimer);
    if (searchTimer) clearTimeout(searchTimer);
    loading = true;
    forbidden = false;
    (async () => {
      try {
        await loadMembers();
        if (id !== pid) return;
        await loadPool();
        if (id !== pid) return;
        void loadInvites();
      } catch (error) {
        if (id !== pid) return;
        if (error instanceof ApiError && error.status === 403) {
          forbidden = true;
        } else {
          toast.error(error instanceof Error ? error.message : "멤버를 불러오지 못했어요");
        }
      } finally {
        if (id === pid) loading = false;
      }
    })();
    return () => {
      if (searchTimer) clearTimeout(searchTimer);
    };
  });
</script>

<svelte:head>
  <title>멤버 관리 — 아트브릿지</title>
</svelte:head>

<div class="mx-auto w-full max-w-5xl">
  <div class="py-2">
    <h1 class="text-xl font-bold tracking-tight">멤버</h1>
    <p class="text-muted-foreground text-sm">직군 탭에서 회원을 골라 한 번에 추가하고, 멤버를 눌러 역할·직무를 정해요.</p>
  </div>

  {#if loading}
    <Skeleton class="mt-2 h-[460px] w-full rounded-2xl" />
  {:else if forbidden}
    <section class="bg-card mt-2 rounded-2xl border p-8 text-center" role="alert">
      <h2 class="font-semibold">이 화면을 관리할 권한이 없어요</h2>
      <p class="text-muted-foreground mt-2 text-sm">멤버 관리는 제작진만 할 수 있어요.</p>
    </section>
  {:else}
    <div class="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <!-- 현재 멤버 -->
      <div class="grid gap-4">
        {#each GROUPS as group (group.key)}
          {@const list = memberGroup(group)}
          {#if list.length > 0}
            <div>
              <p class="text-muted-foreground mb-1.5 text-xs font-semibold tracking-wide uppercase">
                {group.label} <span class="text-muted-foreground/70">{list.length}</span>
              </p>
              <div class="grid gap-2">
                {#each list as member (member.id)}
                  {@const castNames = castingRolesOf(member.id)}
                  <button
                    type="button"
                    class="bg-card hover:bg-accent/60 flex items-center gap-3.5 rounded-2xl px-4 py-3 text-start transition-colors"
                    onclick={() => openEdit(member)}
                  >
                    <span class="bg-primary/15 text-primary flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                      {member.user.name.slice(0, 2)}
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block text-sm font-semibold">{member.user.name}</span>
                      <span class="text-muted-foreground block truncate text-xs">
                        {#if group.key === "actor" && castNames.length > 0}
                          {castNames.join(", ")}
                        {:else if group.key === "staff" && member.staffAssignments.length > 0}
                          {member.staffAssignments.map((a) => STAFF_DISCIPLINE_LABELS[a.discipline] ?? a.discipline).join(", ")}
                        {:else}
                          {member.user.email}
                        {/if}
                      </span>
                    </span>
                    <span class="flex shrink-0 flex-wrap justify-end gap-1">
                      {#each member.roles as role (role.role)}
                        <Badge variant={role.role === member.primaryRole ? "default" : "outline"} class="text-xs">
                          {PRODUCTION_ROLE_LABELS[role.role] ?? role.role}
                        </Badge>
                      {/each}
                    </span>
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        {/each}
        {#if members.length === 0}
          <div class="bg-card rounded-2xl px-6 py-14 text-center">
            <p class="font-semibold">아직 멤버가 없어요</p>
            <p class="text-muted-foreground mt-1 text-sm">오른쪽에서 직군을 고르고 회원을 선택해 추가해 주세요.</p>
          </div>
        {/if}
      </div>

      <!-- 멤버 추가 -->
      <div class="bg-card h-fit rounded-2xl p-4 sm:p-5">
        <p class="font-semibold">멤버 추가</p>
        <div class="mt-3 flex flex-wrap gap-1.5">
          {#each TABS as tab (tab.role)}
            <button
              type="button"
              class="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors
                {addTab === tab.role
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border/70 text-muted-foreground hover:bg-accent/60'}"
              onclick={() => selectTab(tab.role)}
            >
              {PRODUCTION_ROLE_LABELS[tab.role] ?? tab.role}
            </button>
          {/each}
        </div>

        <div class="relative mt-3">
          <SearchIcon class="text-muted-foreground absolute start-2.5 top-2.5 size-4" />
          <Input bind:value={query} oninput={onQueryInput} placeholder="이름·이메일로 좁히기" class="ps-8" autocomplete="off" />
        </div>

        <div class="mt-3 grid max-h-[300px] gap-1 overflow-y-auto">
          {#if poolLoading}
            {#each Array(4) as _, i (i)}
              <Skeleton class="h-12 w-full rounded-xl" />
            {/each}
          {:else if pool.length === 0}
            <p class="text-muted-foreground px-1 py-4 text-center text-sm">
              {query.trim().length >= 2 ? "검색 결과가 없어요." : "이 직군에 추가할 회원이 없어요."}
            </p>
          {:else}
            {#each pool as candidate (candidate.id)}
              {@const picked = selectedIds.has(candidate.id)}
              <button
                type="button"
                class="flex items-center gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors
                  {picked ? 'border-primary bg-primary/10' : 'border-border/60 hover:bg-accent/60'}"
                onclick={() => toggleSelect(candidate.id)}
              >
                <span
                  class="flex size-4 shrink-0 items-center justify-center rounded border
                    {picked ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}"
                >
                  {#if picked}<span class="text-[10px] leading-none">✓</span>{/if}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-medium">{candidate.name}</span>
                  <span class="text-muted-foreground block truncate text-xs">{candidate.email}</span>
                </span>
                <Badge variant="outline" class="shrink-0 text-[11px]">
                  {PROFILE_TYPE_LABELS[candidate.profileType] ?? candidate.profileType}
                </Badge>
              </button>
            {/each}
            {#if poolHasMore}
              <Button variant="outline" class="h-10" disabled={poolMoreLoading} onclick={() => loadPool(true)}>{poolMoreLoading ? "불러오는 중…" : "더 보기"}</Button>
            {/if}
          {/if}
        </div>

        <div class="mt-3 flex items-center gap-2 border-t pt-3">
          <span class="text-muted-foreground text-sm">선택 {selectedIds.size}명</span>
          <Button class="ms-auto h-9" disabled={saving || selectedIds.size === 0} onclick={addSelected}>
            <PlusIcon />
            {addRoleLabel}(으)로 추가
          </Button>
        </div>
      </div>

      <!-- 이메일 초대 -->
      <div class="bg-card rounded-2xl border p-4">
        <p class="font-semibold">아직 가입하지 않았나요? 이메일로 초대</p>
        <p class="text-muted-foreground mt-1 text-xs leading-relaxed">초대 메일의 링크로 가입하고 수락하면 <strong class="text-foreground">{addRoleLabel}</strong>(으)로 이 공연에 들어와요. 링크는 72시간 동안 유효해요.</p>
        <form class="mt-3 flex flex-wrap gap-2" onsubmit={sendInvite}>
          <Input type="email" class="min-w-0 flex-1" placeholder="name@example.com" bind:value={inviteEmail} disabled={inviting} aria-label="초대할 이메일" required />
          <Button type="submit" disabled={inviting || !inviteEmail.trim()}>{inviting ? "보내는 중…" : `${addRoleLabel}(으)로 초대`}</Button>
        </form>
        {#if invites.length}
          <div class="mt-3 space-y-1.5">
            <p class="text-muted-foreground text-xs font-semibold">보낸 초대 {invites.length}건 (수락 대기)</p>
            {#each invites as invite (invite.id)}
              <div class="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <span class="min-w-0 flex-1"><span class="block truncate font-medium">{invite.email}</span>
                  <span class="text-muted-foreground text-xs">{PRODUCTION_ROLE_LABELS[invite.role] ?? invite.role} · {new Date(invite.expiresAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}까지</span></span>
                <Button size="sm" variant="outline" onclick={() => copyLink(invite.inviteUrl)}>링크 복사</Button>
                <Button size="sm" variant="ghost" class="text-destructive" onclick={() => revokeInvite(invite)}>취소</Button>
              </div>
            {/each}
          </div>
        {/if}
        {#if inviteResult}
          <div class="bg-muted/50 mt-3 space-y-1.5 rounded-xl p-3 text-xs">
            <p><strong>{inviteResult.email}</strong>에게 보냈어요. 메일이 오지 않으면 아래 링크를 직접 전달해 주세요.</p>
            <div class="flex items-center gap-2"><code class="min-w-0 flex-1 truncate">{inviteResult.url}</code><Button size="sm" variant="outline" onclick={copyInvite}>복사</Button></div>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<!-- 역할·직무 편집 -->
<Dialog.Root open={editTarget !== null} onOpenChange={(open) => !open && (editTarget = null)}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{editTarget?.user.name}</Dialog.Title>
      <Dialog.Description>이 공연에서 맡는 역할을 골라 주세요. 여러 개도 돼요.</Dialog.Description>
    </Dialog.Header>
    <div class="grid gap-4">
      <div class="grid gap-2">
        <Label>역할</Label>
        <div class="flex flex-wrap gap-1.5">
          {#each ALL_ROLES as role (role)}
            <button
              type="button"
              class="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors
                {editRoles.includes(role)
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border/70 text-muted-foreground hover:bg-accent/60'}"
              onclick={() => toggleEditRole(role)}
            >
              {PRODUCTION_ROLE_LABELS[role] ?? role}
            </button>
          {/each}
        </div>
      </div>

      {#if editRoles.includes("STAFF")}
        <div class="grid gap-2">
          <Label>스태프 직무 <span class="text-muted-foreground font-normal">(조명·음향 등)</span></Label>
          <div class="flex flex-wrap gap-1.5">
            {#each ALL_DISCIPLINES as discipline (discipline)}
              <button
                type="button"
                class="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors
                  {editDisciplines.includes(discipline)
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border/70 text-muted-foreground hover:bg-accent/60'}"
                onclick={() => toggleDiscipline(discipline)}
              >
                {STAFF_DISCIPLINE_LABELS[discipline]}
              </button>
            {/each}
          </div>
        </div>
      {/if}

      {#if editRoles.length > 1}
        <div class="grid gap-2">
          <Label>대표 역할</Label>
          <Select.Root type="single" bind:value={editPrimary}>
            <Select.Trigger class="w-full">{PRODUCTION_ROLE_LABELS[editPrimary] ?? editPrimary}</Select.Trigger>
            <Select.Content>
              {#each editRoles as role (role)}
                <Select.Item value={role} label={PRODUCTION_ROLE_LABELS[role] ?? role} />
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
      {/if}

      <Dialog.Footer class="gap-2 sm:justify-between">
        <Button
          type="button"
          variant={confirmingRemove ? "destructive" : "ghost"}
          class={confirmingRemove ? "" : "text-destructive"}
          onclick={requestRemoveMember}
          disabled={saving}
        >
          {confirmingRemove ? "한 번 더 누르면 내보내요" : "공연에서 내보내기"}
        </Button>
        <div class="flex gap-2">
          <Button type="button" variant="ghost" onclick={() => (editTarget = null)}>취소</Button>
          <Button type="button" onclick={saveEdit} disabled={saving || editRoles.length === 0}>
            {saving ? "저장 중..." : "저장"}
          </Button>
        </div>
      </Dialog.Footer>
    </div>
  </Dialog.Content>
</Dialog.Root>
