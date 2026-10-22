<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { page } from "$app/stores";
  import { invalidate } from "$app/navigation";
  import PolicyConsent from "$lib/components/site/PolicyConsent.svelte";
  import { toast } from "svelte-sonner";
  import * as Card from "$lib/components/ui/card";
  import * as Select from "$lib/components/ui/select";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Label } from "$lib/components/ui/label";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import { apiRequest, saveTokens, uploadSignedObject, type AuthTokens, type SignedObjectRequest } from "$lib/api/client";
  import { fileSha256Checksum } from "$lib/api/checksum";
  import { fetchCurrentUser } from "$lib/api/auth";
  import { PROFILE_TYPE_LABELS } from "$lib/domain/labels";

  type Me = {
    id: string;
    email: string;
    name: string;
    phone: string | null;
    birthDate: string | null;
    address: string | null;
    profileType: string;
    profileComplete: boolean;
    profileDetails?: Record<string, unknown> | null;
    photoAssetId?: string | null;
  };

  type AssetCreateResponse = {
    asset: { id: string };
    upload: SignedObjectRequest;
  };

  let me = $state<Me | null>(null);
  let loading = $state(true);
  let saving = $state(false);
  let profilePrivacyConsent = $state(false);
  const profilePolicy = $derived($page.data.site?.policies.find((item) => item.kind === "PROFILE_PRIVACY"));
  let seenPolicyId = "";
  $effect(() => {
    const id = profilePolicy?.id || "";
    if (seenPolicyId !== id) { seenPolicyId = id; profilePrivacyConsent = false; }
  });

  let name = $state("");
  let phone = $state("");
  let birthDate = $state("");
  let address = $state("");
  let profileType = $state("ACTOR");
  let voiceRange = $state("");
  let specialtiesText = $state("");

  // 프로필 사진
  let photoAssetId = $state("");
  let photoFile = $state<File | null>(null);
  let photoPreviewUrl = $state("");
  let localPreview = "";
  onDestroy(() => { if (localPreview) URL.revokeObjectURL(localPreview); });

  const addsOptionalData = $derived.by(() => {
    if (!me) return false;
    const details = me.profileDetails ?? {};
    const oldSpecialties = Array.isArray(details.specialties) ? details.specialties : [];
    return Boolean(photoFile || (photoAssetId && photoAssetId !== me.photoAssetId)
      || (phone.trim() && phone.trim() !== (me.phone || "").trim())
      || (birthDate && birthDate !== me.birthDate?.slice(0, 10))
      || (address.trim() && address.trim() !== (me.address || "").trim())
      || (voiceRange.trim() && voiceRange.trim() !== details.voiceRange)
      || specialtiesText.split(",").map((item) => item.trim()).filter(Boolean).some((item) => !oldSpecialties.includes(item)));
  });

  function clearPhotoLink() {
    if (localPreview) URL.revokeObjectURL(localPreview);
    localPreview = ""; photoFile = null; photoAssetId = ""; photoPreviewUrl = "";
  }

  onMount(async () => {
    try {
      me = await apiRequest<Me>("/auth/me");
      name = me.name;
      phone = me.phone ?? "";
      birthDate = me.birthDate ? me.birthDate.slice(0, 10) : "";
      address = me.address ?? "";
      profileType = me.profileType;
      const details = (me.profileDetails ?? {}) as Record<string, unknown>;
      voiceRange = typeof details.voiceRange === "string" ? details.voiceRange : "";
      specialtiesText = Array.isArray(details.specialties) ? details.specialties.join(", ") : "";
      photoAssetId = me.photoAssetId ?? "";
      if (photoAssetId) void loadPhoto(photoAssetId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "프로필을 불러오지 못했습니다");
    } finally {
      loading = false;
    }
  });

  async function loadPhoto(assetId: string) {
    try {
      const download = await apiRequest<{ url: string }>(`/assets/${assetId}/url`);
      if (!photoFile) photoPreviewUrl = download.url;
    } catch {
      // 사진 미리보기는 실패해도 화면을 막지 않는다.
    }
  }

  function onPhotoChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(imageMime(file)) || file.size > 10 * 1024 * 1024) {
      toast.error("10MB 이하의 PNG·JPEG·WebP 사진을 선택해 주세요."); input.value = ""; return;
    }
    photoFile = file;
    if (localPreview) URL.revokeObjectURL(localPreview);
    if (file) {
      localPreview = URL.createObjectURL(file);
      photoPreviewUrl = localPreview;
    }
    input.value = "";
  }

  function imageMime(file: File) {
    if (file.type && file.type !== "application/octet-stream") return file.type;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
    return "image/jpeg";
  }

  async function uploadPhotoIfNeeded(documentId?: string): Promise<string | null> {
    if (!photoFile) return photoAssetId.trim() || null;
    const mimeType = imageMime(photoFile);
    const checksum = await fileSha256Checksum(photoFile);
    const created = await apiRequest<AssetCreateResponse>("/assets", {
      method: "POST",
      body: JSON.stringify({
        purpose: "PROFILE_PHOTO",
        profilePrivacyConsent,
        profilePrivacyDocumentId: documentId,
        fileName: photoFile.name,
        mimeType,
        size: photoFile.size,
        checksum
      })
    });
    await uploadSignedObject(created.upload, photoFile, mimeType);
    // Reuse a completed upload if the following profile save needs to be retried.
    photoAssetId = created.asset.id; photoFile = null;
    return created.asset.id;
  }

  function buildDetails(): Record<string, unknown> | null {
    // 기존에 저장된 다른 항목은 그대로 두고 이 화면의 값만 덮어쓴다.
    const details: Record<string, unknown> = { ...((me?.profileDetails ?? {}) as Record<string, unknown>) };
    const specialties = specialtiesText
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (specialties.length > 0) details.specialties = specialties;
    else delete details.specialties;
    if (voiceRange.trim()) details.voiceRange = voiceRange.trim();
    else delete details.voiceRange;
    return Object.keys(details).length > 0 ? details : null;
  }

  // 비밀번호 변경
  let currentPassword = $state("");
  let newPassword = $state("");
  let confirmPassword = $state("");
  let changingPassword = $state(false);

  const passwordPolicyOk = $derived(/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(newPassword));
  const passwordMismatch = $derived(confirmPassword.length > 0 && newPassword !== confirmPassword);

  async function changePassword(event: SubmitEvent) {
    event.preventDefault();
    if (!passwordPolicyOk) {
      toast.error("비밀번호는 8자 이상이며 영문과 숫자를 모두 포함해야 해요");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("새 비밀번호 확인이 일치하지 않아요");
      return;
    }
    changingPassword = true;
    try {
      const result = await apiRequest<{ tokens: AuthTokens }>("/auth/password/change", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });
      saveTokens(result.tokens);
      currentPassword = newPassword = confirmPassword = "";
      toast.success("비밀번호를 변경했습니다. 다른 기기에서는 다시 로그인해야 해요");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "비밀번호를 변경하지 못했습니다");
    } finally {
      changingPassword = false;
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving || !me) return;
    if (addsOptionalData && (!profilePolicy || !profilePrivacyConsent)) {
      toast.error("새 선택 프로필 정보를 저장하려면 개인정보 안내에 동의해 주세요. 기존 정보를 지우는 경우에는 필요하지 않습니다.");
      return;
    }
    const documentId = profilePolicy?.id;
    saving = true;
    try {
      const nextPhotoAssetId = await uploadPhotoIfNeeded(documentId);
      const updated = await apiRequest<Me>("/users/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || null,
          birthDate: birthDate || null,
          address: address.trim() || null,
          profilePrivacyConsent,
          profilePrivacyDocumentId: documentId,
          profileType,
          profileDetails: buildDetails(),
          photoAssetId: nextPhotoAssetId
        })
      });
      me = updated;
      photoAssetId = me.photoAssetId ?? "";
      photoFile = null;
      profilePrivacyConsent = false;
      await fetchCurrentUser({ fresh: true });
      toast.success("프로필을 저장했습니다");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "저장하지 못했습니다");
      if (error && typeof error === "object" && "code" in error && error.code === "POLICY_CHANGED") {
        profilePrivacyConsent = false;
        await invalidate("site:public");
      }
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head>
  <title>프로필 — {$page.data.site?.info.siteName || "아트브릿지"}</title>
</svelte:head>

<div class="mx-auto w-full max-w-xl">
  {#if loading}
    <div class="space-y-3 py-2">
      <Skeleton class="h-9 w-40" />
      <Skeleton class="h-80 w-full rounded-2xl" />
    </div>
  {:else if me}
    <div class="flex items-center gap-3 py-2">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">프로필</h1>
        <p class="text-muted-foreground mt-0.5 text-sm">{me.email}</p>
      </div>
      <Badge variant={me.profileComplete ? "secondary" : "outline"} class="ms-auto">
        {me.profileComplete ? "프로필 완성" : "작성 중"}
      </Badge>
    </div>

    <Card.Root class="mt-2">
      <Card.Content>
        <form class="grid gap-5" onsubmit={save}>
          <fieldset class="grid gap-5" disabled={saving}>
          <p class="text-xs leading-6 text-muted-foreground">연락처·생년월일·지역·전문 분야·사진은 선택 항목입니다. 필요한 항목만 입력하세요. 연락처·생년월일·지역은 비운 후 저장하면 프로필에서 제거됩니다.</p>
          <!-- 사진 -->
          <div class="flex items-center gap-4">
            {#if photoPreviewUrl}
              <img src={photoPreviewUrl} alt="프로필 사진" class="size-16 shrink-0 rounded-full border object-cover" />
            {:else}
              <div
                class="bg-primary/15 text-primary flex size-16 shrink-0 items-center justify-center rounded-full text-lg font-bold"
              >
                {name.trim().slice(0, 2) || "?"}
              </div>
            {/if}
            <div class="min-w-0">
              <p class="font-semibold">프로필 사진 <span class="text-xs font-normal text-muted-foreground">선택</span></p>
              <p class="text-muted-foreground text-xs">공연 참여자 목록에 함께 보입니다.</p>
            </div>
            <label
              class="border-input hover:bg-accent ms-auto shrink-0 cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors"
            >
              사진 선택
              <input type="file" accept="image/png,image/jpeg,image/webp" class="hidden" onchange={onPhotoChange} />
            </label>
          </div>

          {#if photoAssetId || photoFile}<div class="flex items-center gap-3"><Button type="button" size="sm" variant="outline" onclick={clearPhotoLink}>사진 연결 해제</Button><p class="text-xs text-muted-foreground">저장하면 프로필 표시가 해제됩니다. 원본 파일 파기 요청은 운영팀 문의를 이용해 주세요.</p></div>{/if}

          <div class="grid gap-2">
            <Label for="name">이름</Label>
            <Input id="name" bind:value={name} required maxlength={60} />
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="grid gap-2">
              <Label for="phone">연락처</Label>
              <Input id="phone" bind:value={phone} maxlength={40} placeholder="010-0000-0000" />
            </div>
            <div class="grid gap-2">
              <Label>기본 활동 직군</Label>
              <Select.Root type="single" bind:value={profileType}>
                <Select.Trigger class="w-full">
                  {PROFILE_TYPE_LABELS[profileType] ?? profileType}
                </Select.Trigger>
                <Select.Content>
                  {#each Object.entries(PROFILE_TYPE_LABELS) as [value, label] (value)}
                    <Select.Item {value} {label} />
                  {/each}
                </Select.Content>
              </Select.Root>
            </div>
            <div class="grid gap-2">
              <Label for="birthDate">생년월일</Label>
              <Input id="birthDate" type="date" bind:value={birthDate} />
            </div>
            <div class="grid gap-2">
              <Label for="address">활동 지역</Label>
              <Input id="address" bind:value={address} maxlength={120} placeholder="예: 서울 마포구" />
            </div>
          </div>

          <!-- 직군 상세 -->
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="grid gap-2">
              <Label for="specialties">전문 분야</Label>
              <Input id="specialties" bind:value={specialtiesText} maxlength={200} placeholder="예: 합창, 안무 (쉼표로 구분)" />
            </div>
            <div class="grid gap-2">
              <Label for="voiceRange">음역·악기</Label>
              <Input id="voiceRange" bind:value={voiceRange} maxlength={60} placeholder="예: 소프라노 A3-C5, 엘렉톤" />
            </div>
          </div>

          <PolicyConsent doc={profilePolicy} label="선택 프로필 개인정보 수집·이용에 동의합니다." bind:checked={profilePrivacyConsent} />
          <p class="text-xs leading-6 text-muted-foreground">새 선택정보·사진을 추가하거나 변경할 때 확인합니다. 기존 정보를 지우거나 이름·활동 직군만 변경할 때에는 동의하지 않아도 저장할 수 있습니다.</p>
          {#if !profilePolicy}<p class="text-xs leading-6">선택 프로필 안내가 준비되지 않아 새 선택정보·사진을 저장할 수 없습니다. <button type="button" class="underline" onclick={() => invalidate("site:public")}>다시 확인</button></p>{/if}
          <div class="flex flex-wrap gap-4 text-sm"><a href="/app/privacy" class="underline underline-offset-4">마케팅 수신 동의 관리</a><a href="/support" class="underline underline-offset-4">개인정보 문의·권리 행사</a></div>
          <div class="flex justify-end">
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? "저장 중..." : "저장"}
            </Button>
          </div>
          </fieldset>
        </form>
      </Card.Content>
    </Card.Root>

    <Card.Root class="mt-4">
      <Card.Header>
        <Card.Title>비밀번호 변경</Card.Title>
      </Card.Header>
      <Card.Content>
        <form class="grid gap-4" onsubmit={changePassword}>
          <div class="grid gap-2">
            <Label for="currentPassword">현재 비밀번호</Label>
            <Input id="currentPassword" type="password" autocomplete="current-password" bind:value={currentPassword} required />
          </div>
          <div class="grid gap-2">
            <Label for="newPassword">새 비밀번호</Label>
            <Input id="newPassword" type="password" autocomplete="new-password" bind:value={newPassword} required minlength={8} />
            <p class="text-muted-foreground text-xs">8자 이상, 영문과 숫자를 모두 포함해 주세요.</p>
          </div>
          <div class="grid gap-2">
            <Label for="confirmPassword">새 비밀번호 확인</Label>
            <Input id="confirmPassword" type="password" autocomplete="new-password" bind:value={confirmPassword} required />
            {#if passwordMismatch}
              <p class="text-destructive text-xs">새 비밀번호가 일치하지 않아요.</p>
            {/if}
          </div>
          <div class="flex justify-end">
            <Button type="submit" disabled={changingPassword || !currentPassword || !passwordPolicyOk || newPassword !== confirmPassword}>
              {changingPassword ? "변경 중..." : "비밀번호 변경"}
            </Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  {/if}
</div>
