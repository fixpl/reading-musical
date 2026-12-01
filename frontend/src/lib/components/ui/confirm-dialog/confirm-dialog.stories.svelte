<script module lang="ts">
	import { defineMeta } from "@storybook/addon-svelte-csf";
	import { ConfirmDialog } from "./index.js";

	const { Story } = defineMeta({
		title: "표준 UI/확인 대화상자",
		component: ConfirmDialog,
		tags: ["autodocs"],
	});
</script>

<script lang="ts">
	import { Button } from "$lib/components/ui/button";

	let dialog: ConfirmDialog | undefined = $state();
	let result = $state("아직 선택하지 않았어요");

	async function askPlain() {
		const answer = await dialog?.ask({
			title: "저장하지 않고 이동할까요?",
			description: "저장하지 않은 내용은 사라져요.",
			confirmLabel: "저장하지 않고 이동",
		});
		result = answer?.confirmed ? "이동을 눌렀어요" : "돌아가기를 눌렀어요";
	}
	async function askDestructive() {
		const answer = await dialog?.ask({
			title: "일정을 삭제할까요?",
			description: "삭제한 일정은 되돌릴 수 없어요.",
			confirmLabel: "일정 삭제",
			destructive: true,
		});
		result = answer?.confirmed ? "삭제를 눌렀어요" : "돌아가기를 눌렀어요";
	}
	async function askWithReason() {
		const answer = await dialog?.ask({
			title: "체크리스트 항목을 삭제할까요?",
			description: "삭제한 항목은 되돌릴 수 없어요.",
			confirmLabel: "항목 삭제",
			destructive: true,
			reason: { label: "삭제 사유", required: true, placeholder: "사유를 적어 주세요" },
		});
		result = answer?.confirmed ? `삭제했어요 (사유: ${answer.reason})` : "돌아가기를 눌렀어요";
	}
</script>

<Story name="기본, 삭제, 사유 입력" asChild>
	<div class="grid gap-3">
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" onclick={askPlain}>이동 확인</Button>
			<Button variant="destructive" onclick={askDestructive}>일정 삭제</Button>
			<Button variant="outline" onclick={askWithReason}>사유 입력 확인</Button>
		</div>
		<p class="text-muted-foreground text-sm" aria-live="polite">{result}</p>
		<ConfirmDialog bind:this={dialog} />
	</div>
</Story>
