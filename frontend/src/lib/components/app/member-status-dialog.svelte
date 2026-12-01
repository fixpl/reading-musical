<script lang="ts">
  import { toast } from "svelte-sonner";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Button } from "$lib/components/ui/button";
  import { Label } from "$lib/components/ui/label";
  import { Textarea } from "$lib/components/ui/textarea";
  import { apiRequest } from "$lib/api/client";

  // 운영자가 회원 계정을 차단·복구할 때 쓰는 사유 입력 다이얼로그. member가 null이면 닫혀 있다.
  let {
    member,
    onclose,
    onchanged
  }: {
    member: { id: string; name: string; status: string } | null;
    onclose: () => void;
    onchanged: () => void | Promise<void>;
  } = $props();

  let reason = $state("");
  let saving = $state(false);

  const nextStatus = $derived(member?.status === "BLOCKED" ? "ACTIVE" : "BLOCKED");

  // 다른 회원을 열 때마다 사유를 비운다.
  $effect(() => {
    void member?.id;
    reason = "";
  });

  async function submit() {
    if (!member || saving || !reason.trim()) return;
    const target = member;
    const status = nextStatus;
    saving = true;
    try {
      await apiRequest(`/admin/users/${target.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status, reason: reason.trim() })
      });
      toast.success(status === "BLOCKED" ? "계정을 차단했어요" : "계정을 복구했어요");
      reason = "";
      onclose();
      await onchanged();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "상태를 변경하지 못했어요");
    } finally {
      saving = false;
    }
  }
</script>

<Dialog.Root
  open={member !== null}
  onOpenChange={(open) => {
    if (!open && !saving) onclose();
  }}
>
  <Dialog.Content
    class="sm:max-w-md"
    showCloseButton={!saving}
    onEscapeKeydown={(event) => {
      if (saving) event.preventDefault();
    }}
    onInteractOutside={(event) => {
      if (saving) event.preventDefault();
    }}
  >
    {#if member}
      <Dialog.Header>
        <Dialog.Title>{member.name} 계정 {nextStatus === "BLOCKED" ? "차단" : "복구"}</Dialog.Title>
        <Dialog.Description>운영 기록에 남길 사유를 입력해 주세요.</Dialog.Description>
      </Dialog.Header>
      <div class="grid gap-2">
        <Label for="statusReason">사유</Label>
        <Textarea
          id="statusReason"
          maxlength={2000}
          disabled={saving}
          bind:value={reason}
          rows={3}
          placeholder="예: 본인 요청으로 계정 정지"
        />
      </div>
      <Dialog.Footer>
        <Button size="touch" variant="ghost" disabled={saving} onclick={onclose}>취소</Button>
        <Button
          size="touch"
          variant={nextStatus === "BLOCKED" ? "destructive" : "default"}
          onclick={submit}
          disabled={saving || !reason.trim()}
        >
          {saving ? "처리 중…" : nextStatus === "BLOCKED" ? "차단" : "복구"}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
