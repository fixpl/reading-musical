import { CLAIM_GUARD_NOTICE, guardCompletionClaims } from "./assistant-claim-guard";

describe("completion claims from the model", () => {
  test.each([
    "안내 문자를 발송했어요.",
    "일정을 저녁 7시로 변경했습니다.",
    "초안을 저장해 두었어요.",
    "공연을 등록해 드렸어요.",
    "알림이 전송되었어요.",
    "변경이 완료됐어요.",
    "답변을 보냈어요."
  ])("removes %s and points to the review step", claim => {
    const result = guardCompletionClaims(claim);
    expect(result).toEqual({ answer: CLAIM_GUARD_NOTICE, blocked: true });
  });

  test("keeps the facts around a false claim", () => {
    const result = guardCompletionClaims("별빛 낭독회는 대본이 아직 없어요. 일정을 변경했어요. 대본 관리에서 자료를 확인해 주세요.");
    expect(result.blocked).toBe(true);
    expect(result.answer).toContain("대본이 아직 없어요.");
    expect(result.answer).toContain("자료를 확인해 주세요.");
    expect(result.answer).not.toContain("변경했어요");
    expect(result.answer.endsWith(CLAIM_GUARD_NOTICE)).toBe(true);
  });

  test.each([
    "초안을 작성했어요. 대상과 문구를 확인해 주세요.",
    "저장한 초안이 2개 있어요.",
    "아직 발송하지 않았어요. 확인 카드에서 보내 주세요.",
    "저장 버튼을 눌러 주세요.",
    "변경 내용을 확인한 뒤 저장해 주세요.",
    "이미 저장했어요.",
    "어제 등록한 공연이에요.",
    "대본이 등록되어 있어요.",
    "조건에 맞는 공연은 3개예요.",
    "일정을 바꾸려면 시간을 알려 주세요."
  ])("leaves %s alone", sentence => {
    expect(guardCompletionClaims(sentence)).toEqual({ answer: sentence, blocked: false });
  });
});
