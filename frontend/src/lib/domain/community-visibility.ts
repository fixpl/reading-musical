import type { ConfirmOptions } from "$lib/components/ui/confirm-dialog";

/** 메모·대화의 공개 범위를 바꾸기 전에 보여 주는 확인창 내용. 대화 화면과 시점 메모가 같은 문구를 쓴다. */
export function visibilityConfirmOptions(next: "PRIVATE" | "TEAM"): ConfirmOptions {
  return next === "TEAM"
    ? {
        title: "공연팀에 공유할까요?",
        description: "이 메모와 달린 답글을 이 공연의 멤버가 볼 수 있어요. 개인적인 내용이 포함됐는지 확인해 주세요.",
        confirmLabel: "공연팀에 공유"
      }
    : {
        title: "나만 보기로 바꿀까요?",
        description: "이 메모와 달린 답글을 작성자만 볼 수 있게 바꿔요. 공연팀에서는 더 이상 보이지 않아요.",
        confirmLabel: "나만 보기로 변경"
      };
}
