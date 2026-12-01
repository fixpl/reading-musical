<script lang="ts">
	import { Button } from "$lib/components/ui/button";
	import { cn } from "$lib/utils.js";
	import { pageNumbers } from "./page-numbers.js";

	let {
		current,
		pages,
		onchange,
		label = "페이지 이동",
		class: className,
	}: {
		current: number;
		pages: number;
		onchange: (page: number) => void;
		label?: string;
		class?: string;
	} = $props();

	const items = $derived(pageNumbers(current, pages));
</script>

{#if pages > 1}
	<nav data-slot="pagination" class={cn("flex flex-wrap items-center justify-center gap-1.5", className)} aria-label={label}>
		<Button variant="outline" size="touch" disabled={current <= 1} onclick={() => onchange(current - 1)}>이전</Button>
		{#each items as item, index (index)}
			{#if item === "…"}
				<span class="text-muted-foreground px-1" aria-hidden="true">…</span>
			{:else}
				<Button
					variant={item === current ? "default" : "ghost"}
					size="touch"
					class="min-w-11 tabular-nums"
					aria-label={`${item}쪽`}
					aria-current={item === current ? "page" : undefined}
					onclick={() => onchange(item)}>{item}</Button
				>
			{/if}
		{/each}
		<Button variant="outline" size="touch" disabled={current >= pages} onclick={() => onchange(current + 1)}>다음</Button>
	</nav>
{/if}
