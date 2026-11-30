<script module lang="ts">
	import { defineMeta } from "@storybook/addon-svelte-csf";
	import { Pagination } from "./index.js";

	const { Story } = defineMeta({
		title: "표준 UI/쪽 이동",
		component: Pagination,
		tags: ["autodocs"],
	});
</script>

<script lang="ts">
	let current = $state(5);
</script>

<Story name="쪽이 많을 때" asChild>
	<div class="grid gap-3">
		<Pagination {current} pages={20} onchange={(page) => (current = page)} />
		<p class="text-muted-foreground text-center text-sm" aria-live="polite">{current}쪽을 보고 있어요</p>
	</div>
</Story>

<Story name="쪽이 하나면 숨겨요" asChild>
	<div class="grid gap-2">
		<Pagination current={1} pages={1} onchange={() => {}} />
		<p class="text-muted-foreground text-sm">쪽이 하나뿐이라 이동 버튼이 보이지 않아요.</p>
	</div>
</Story>
