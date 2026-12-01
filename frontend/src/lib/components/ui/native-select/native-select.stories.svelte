<script module lang="ts">
	import { defineMeta } from "@storybook/addon-svelte-csf";
	import { NativeSelect } from "./index.js";
	import { FormField } from "$lib/components/ui/form-field";

	const { Story } = defineMeta({
		title: "표준 UI/선택 상자",
		component: NativeSelect,
		tags: ["autodocs"],
	});
</script>

<Story name="기본" asChild>
	<FormField label="응답 방식" for="story-select" class="max-w-sm">
		<NativeSelect id="story-select">
			<option value="guided">차근차근 안내</option>
			<option value="concise">핵심부터 안내</option>
		</NativeSelect>
	</FormField>
</Story>

<Story name="비활성" asChild>
	<NativeSelect disabled class="max-w-sm">
		<option>선택할 수 없어요</option>
	</NativeSelect>
</Story>
