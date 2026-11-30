<script lang="ts">
  import { Button } from "$lib/components/ui/button";

  let { message, latestBody, busy = false, onkeep, onlatest }: { message: string; latestBody: string; busy?: boolean; onkeep: () => void; onlatest: () => void } = $props();
</script>

<div class="space-y-2 rounded-lg border p-3 text-sm" role="alert">
  <p class="font-semibold">{message}</p>
  <p class="whitespace-pre-wrap break-words text-muted-foreground">{latestBody}</p>
  <div class="flex flex-wrap gap-2">
    <Button variant="outline" class="min-h-11" disabled={busy} onclick={onkeep}>내 수정안으로 계속하기</Button>
    <Button variant="outline" class="min-h-11" disabled={busy} onclick={onlatest}>최신 내용으로 바꾸기</Button>
  </div>
</div>
