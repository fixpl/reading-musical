<script lang="ts">
  import { onMount, type Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
  let ready = $state(false);
  onMount(() => { ready = true; });
</script>

<noscript><p class="mx-auto max-w-3xl px-5 pt-5">공연 신청을 확인하려면 브라우저에서 JavaScript를 켜 주세요.</p></noscript>
<!-- The receipt lookup is submitted by the client. Keep its controls inactive until handlers are attached. -->
<fieldset disabled={!ready} class="m-0 min-w-0 border-0 p-0" aria-label="공연 신청 조회">
  {@render children()}
</fieldset>
