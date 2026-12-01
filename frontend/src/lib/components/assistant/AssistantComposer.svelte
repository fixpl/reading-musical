<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import ArrowUp from "@lucide/svelte/icons/arrow-up";
  import Mic from "@lucide/svelte/icons/mic";
  import Square from "@lucide/svelte/icons/square";
  import { Button } from "$lib/components/ui/button";
  import { Textarea } from "$lib/components/ui/textarea";
  import { MAX_ASSISTANT_DRAFT_LENGTH } from "./conversation-storage";
  import { browserRecognition, SpeechInput, type SpeechPhase } from "./speech-input";

  let { ref = $bindable(null), value, scope, visible, disabled, pending, stopping, onValue, onSend, onCancel }: {
    ref?: HTMLTextAreaElement | null;
    value: string;
    scope: string;
    visible: boolean;
    disabled: boolean;
    pending: "QUEUED" | "RUNNING" | undefined;
    stopping: boolean;
    onValue: (text: string) => void;
    onSend: (text: string) => Promise<void>;
    onCancel: () => void;
  } = $props();

  let supported = $state(false);
  let coarse = $state(false);
  let phase = $state<SpeechPhase>("idle");
  let preview = $state("");
  let message = $state("");
  let settled = $state("");
  let composing = false;
  let compositionEnded = 0;
  let lastScope = "";
  let wasPending = false;
  let pendingScope = "";
  const recording = $derived(phase !== "idle");
  const shownValue = $derived(recording ? preview : value);
  const invalidLength = $derived(value.length > 1000);
  const speech = new SpeechInput({
    scope: () => scope,
    available: () => visible && !disabled,
    preview: text => { preview = text; },
    state: (state, text) => { phase = state; message = text; },
    complete: text => {
      onValue(text);
      if (text.length < 2 || text.length > 1000) {
        message = "인식한 내용을 남겨 뒀어요. 질문을 2~1000자로 다듬은 뒤 보내 주세요.";
        return;
      }
      void onSend(text);
    }
  });

  function resizeInput() {
    if (!ref || !visible) return;
    const style = getComputedStyle(ref);
    const line = Number.parseFloat(style.lineHeight) || 24;
    const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    const viewport = window.visualViewport?.height ?? window.innerHeight;
    const rows = Math.max(1, Math.min(8, Math.floor((viewport * 0.4 - padding) / line)));
    const maxHeight = rows * line + padding;
    const scrollTop = ref.scrollTop;
    const atEnd = ref.selectionEnd === ref.value.length;
    ref.style.height = "0px";
    const naturalHeight = ref.scrollHeight;
    ref.style.height = `${Math.max(line + padding, Math.min(naturalHeight, maxHeight))}px`;
    ref.style.overflowY = naturalHeight > maxHeight ? "auto" : "hidden";
    ref.scrollTop = atEnd ? ref.scrollHeight : scrollTop;
  }

  onMount(() => {
    supported = Boolean(browserRecognition());
    const pointer = matchMedia("(pointer: coarse)");
    const update = () => { coarse = pointer.matches; resizeInput(); };
    const observer = new ResizeObserver(() => resizeInput());
    if (ref?.parentElement) observer.observe(ref.parentElement);
    pointer.addEventListener("change", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    update();
    return () => {
      speech.cancel();
      observer.disconnect();
      pointer.removeEventListener("change", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  });
  $effect(() => {
    const nextScope = scope;
    if (!visible || disabled || nextScope !== lastScope) untrack(() => speech.cancel("입력 대상이 바뀌어 음성 입력을 멈췄어요. 작성한 내용은 남아 있어요."));
    lastScope = nextScope;
  });
  // 답변이 끝나면 화면을 보지 않는 사용자도 알 수 있도록 상태 영역에 잠깐 알려 준다.
  $effect(() => {
    const active = Boolean(pending);
    const sameConversation = pendingScope === scope;
    const finished = wasPending && !active && sameConversation && visible;
    wasPending = active;
    pendingScope = scope;
    if (!finished) return;
    settled = "답변 생성이 끝났어요.";
    const timer = setTimeout(() => { settled = ""; }, 4000);
    return () => { clearTimeout(timer); settled = ""; };
  });
  $effect(() => {
    void shownValue;
    void visible;
    void tick().then(resizeInput);
  });

  function submit() {
    if (disabled || recording || value.trim().length < 2 || invalidLength) return;
    message = "";
    void onSend(value);
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.shiftKey || coarse) return;
    if (event.isComposing || composing || event.keyCode === 229 || Date.now() - compositionEnded < 50) return;
    event.preventDefault();
    submit();
  }
  function toggleVoice() {
    if (recording) { speech.cancel(); return; }
    const Recognition = browserRecognition();
    if (!Recognition || disabled) return;
    speech.start(Recognition, value);
  }
</script>

<form onsubmit={(event) => { event.preventDefault(); submit(); }} class="assistant-composer grid min-w-0" aria-busy={disabled}>
  <div class="assistant-input-box relative min-w-0 rounded-2xl border bg-background focus-within:border-ring">
    <label for="production-question" class="sr-only">운영 업무나 사용 방법 질문</label>
    <Textarea id="production-question" bind:ref value={shownValue} rows={1}
      maxlength={MAX_ASSISTANT_DRAFT_LENGTH} disabled={disabled} readonly={recording}
      enterkeyhint={coarse ? "enter" : "send"} aria-describedby="assistant-input-status"
      aria-invalid={invalidLength || undefined} placeholder="궁금한 일을 적어 주세요"
      class={["min-h-0 resize-none rounded-2xl border-0 py-4 ps-3 text-base leading-6 focus-visible:ring-0 md:text-base [field-sizing:fixed]", supported ? "pe-36" : "pe-24"]}
      oninput={(event) => { if (!recording) { message = ""; onValue(event.currentTarget.value); } }}
      onkeydown={keydown} oncompositionstart={() => { composing = true; }}
      oncompositionend={() => { composing = false; compositionEnded = Date.now(); }} />
    <div class="assistant-input-actions absolute end-1.5 bottom-1.5 flex gap-1">
      {#if supported}
        <Button type="button" variant="ghost" size="icon-touch" class="rounded-full"
          aria-label={recording ? "음성 입력 취소" : "음성 입력 시작"}
          aria-pressed={recording} disabled={disabled && !recording} onclick={toggleVoice}>
          <Mic aria-hidden="true" class={recording ? "text-primary" : undefined} />
        </Button>
      {/if}
      {#if pending}
        <Button type="button" variant="secondary" size="icon-touch" class="rounded-full" aria-label={stopping ? "답변 중단 중" : "답변 생성 중단"} disabled={stopping} onclick={onCancel}><Square aria-hidden="true" /></Button>
      {:else}
        <Button type="submit" size="touch" class="rounded-full px-3" aria-label="질문 보내기"
          disabled={disabled || recording || value.trim().length < 2 || invalidLength}><ArrowUp aria-hidden="true" />보내기</Button>
      {/if}
    </div>
  </div>
  <p id="assistant-input-status" role="status" class={["text-xs", (invalidLength || message || pending || recording || settled) && "mt-1.5 min-h-4", invalidLength ? "text-destructive" : "text-muted-foreground"]}>
    {#if invalidLength}질문은 1000자까지 보낼 수 있어요. 현재 {value.length.toLocaleString()}자예요.
    {:else if message}{message}
    {:else if pending}{pending === "QUEUED" ? "답변 대기 중" : "답변 생성 중"}
    {:else if recording}음성을 듣고 있어요.
    {:else if settled}{settled}{/if}
  </p>
</form>

<style>
  .assistant-composer { container-type: inline-size; }
  @container (max-width: 23rem) {
    .assistant-input-box :global(textarea) { padding-inline-end: 0.75rem; }
    .assistant-input-actions { position: static; flex-wrap: wrap; justify-content: flex-end; padding: 0 0.375rem 0.375rem; }
  }
</style>
