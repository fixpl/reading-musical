<script lang="ts">
  import { page } from "$app/state";
  import StoryEditor from "$lib/components/stories/admin/StoryEditor.svelte";
</script>

{#key page.params.id}
  <StoryEditor id={page.params.id ?? ""} />
{/key}
