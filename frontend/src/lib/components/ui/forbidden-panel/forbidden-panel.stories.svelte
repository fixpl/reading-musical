<script module lang="ts">
	import { defineMeta } from "@storybook/addon-svelte-csf";
	import { ForbiddenPanel } from "./index.js";

	const { Story } = defineMeta({
		title: "표준 UI/권한 없음",
		component: ForbiddenPanel,
		tags: ["autodocs"],
	});
</script>

<Story name="기본" />

<Story name="공연 홈 링크 포함" args={{ homeHref: "/app" }} />
