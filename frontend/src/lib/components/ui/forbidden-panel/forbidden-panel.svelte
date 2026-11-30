<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cn, type WithElementRef } from "$lib/utils.js";
	import { Button } from "$lib/components/ui/button";

	let {
		ref = $bindable(null),
		class: className,
		title = "이 화면을 볼 권한이 없어요",
		message = "제작진만 볼 수 있어요.",
		homeHref,
		...restProps
	}: WithElementRef<Omit<HTMLAttributes<HTMLDivElement>, "title">> & {
		title?: string;
		message?: string;
		/** 있으면 "공연 홈으로" 링크를 보여 준다. */
		homeHref?: string;
	} = $props();
</script>

<div
	bind:this={ref}
	role="alert"
	data-slot="forbidden-panel"
	class={cn("bg-card flex flex-col items-center gap-3 rounded-2xl border p-8 text-center", className)}
	{...restProps}
>
	<h2 class="text-base font-semibold">{title}</h2>
	<p class="text-muted-foreground max-w-md text-sm leading-6">{message}</p>
	{#if homeHref}
		<Button href={homeHref} size="touch" variant="outline">공연 홈으로</Button>
	{/if}
</div>
