<script lang="ts">
  import { onDestroy } from "svelte";
  import { AlertDialog } from "bits-ui";
  import { buttonVariants } from "$lib/components/ui/button";
  let open = $state(false);
  let title = $state("");
  let description = $state("");
  let confirmLabel = $state("계속");
  let resolve: ((confirmed: boolean) => void) | undefined;
  export function ask(message: string, heading = "변경사항 확인", acceptLabel = "계속"): Promise<boolean> {
    resolve?.(false);
    title = heading; description = message; confirmLabel = acceptLabel; open = true;
    return new Promise<boolean>((done) => { resolve = done; });
  }
  function settle(confirmed: boolean) { const done = resolve; resolve = undefined; open = false; done?.(confirmed); }
  onDestroy(() => { resolve?.(false); });
</script>
<AlertDialog.Root {open} onOpenChange={(value) => { if (!value) settle(false); }}>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="fixed inset-0 z-[70] bg-black/40" />
    <AlertDialog.Content class="fixed left-1/2 top-1/2 z-[71] grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border bg-popover p-6 text-popover-foreground shadow-lg outline-none">
      <AlertDialog.Title class="text-lg font-semibold">{title}</AlertDialog.Title>
      <AlertDialog.Description class="text-sm leading-7 text-muted-foreground [word-break:keep-all]">{description}</AlertDialog.Description>
      <div class="flex justify-end gap-2">
        <AlertDialog.Cancel type="button" class={buttonVariants({ variant: "outline" })} onclick={() => settle(false)}>취소</AlertDialog.Cancel>
        <AlertDialog.Action type="button" class={buttonVariants()} data-confirm-action onclick={() => settle(true)}>{confirmLabel}</AlertDialog.Action>
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>
