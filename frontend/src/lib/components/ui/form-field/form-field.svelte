<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cn, type WithElementRef } from "$lib/utils.js";
	import { Label } from "$lib/components/ui/label";

	type FieldAria = { describedby: string | undefined; invalid: boolean };

	let {
		ref = $bindable(null),
		class: className,
		label,
		for: forId,
		hint,
		error,
		children,
		control,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
		label: string;
		for: string;
		hint?: string;
		error?: string;
		children?: Snippet;
		/** 입력에 `aria-describedby`·`aria-invalid`를 연결하려면 children 대신 이 snippet을 쓴다. 기존 children 호출도 그대로 동작한다. */
		control?: Snippet<[FieldAria]>;
	} = $props();

	const describedby = $derived(error ? `${forId}-error` : hint ? `${forId}-hint` : undefined);
</script>

<div bind:this={ref} data-slot="form-field" class={cn("grid gap-2", className)} {...restProps}>
	<Label for={forId}>{label}</Label>
	{#if control}
		{@render control({ describedby, invalid: Boolean(error) })}
	{:else}
		{@render children?.()}
	{/if}
	{#if error}
		<p id="{forId}-error" role="alert" class="text-destructive text-xs">{error}</p>
	{:else if hint}
		<p id="{forId}-hint" class="text-muted-foreground text-xs">{hint}</p>
	{/if}
</div>
