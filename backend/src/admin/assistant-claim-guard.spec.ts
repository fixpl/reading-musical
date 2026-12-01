import { CLAIM_GUARD_NOTICE, guardCompletionClaims } from "./assistant-claim-guard";

describe("completion claims from the model", () => {
  test.each([
    "안내 문자를 발송했어요.",
    "일정을 저녁 7시로 변경했습니다.",
    "초안을 저장해 두었어요.",
    "공연을 등록해 드렸어요.",
    "알림이 전송되었어요.",
    "변경이 완료됐어요.",
    "답변을 보냈어요.",
    "이미 저장했어요.",
    "이미 안내를 발송했어요.",
    "확인 후 일정을 변경했어요.",
    "아직 대본은 없지만 알림을 보냈어요.",
    "이전에 확인한 공연을 삭제했어요.",
    "메일 발송이 완료되었습니다.",
    "저장 완료 후 안내를 발송했어요.",
    "발송을 완료하려면 확인이 필요한데 이미 안내를 보냈어요."
  ])("removes %s and points to the review step", claim => {
    const result = guardCompletionClaims(claim);
    expect(result).toEqual({ answer: CLAIM_GUARD_NOTICE, blocked: true });
  });

  test.each([
    "안내 메일을 발송하였습니다.",
    "공연 정보를 저장하였습니다.",
    "공연 등록을 완료하였습니다.",
    "일정 변경이 완료되었습니다.",
    "일정을 옮겼어요.",
    "리허설을 내일로 미뤘어요.",
    "공연 시간을 한 시간 당겼어요.",
    "시작 시간을 바꿨어요.",
    "리허설 시작을 늦췄어요.",
    "일정을 저녁으로 옮겨 드렸어요.",
    "시간을 미뤄 놓았어요.",
    "일정을 조정하였습니다.",
    "리허설을 연기하였습니다."
  ])("removes formal and inflected completion claims: %s", claim => {
    expect(guardCompletionClaims(claim)).toEqual({ answer: CLAIM_GUARD_NOTICE, blocked: true });
  });

  test.each([
    "발송하였는지 먼저 확인해 주세요.",
    "저장하였으면 다음 화면에서 확인해 주세요.",
    "변경되었는지 확인해 주세요.",
    "일정이 변경되었다면 다시 응답해 주세요.",
    "일정을 옮겼으면 다음 일정을 확인해 주세요.",
    "시간을 미뤘는지 확인해 주세요.",
    "날짜를 바꿨다고 말하지 않았어요.",
    "일정을 옮기지 않았어요.",
    "시간을 옮겨 드리려면 확인이 필요해요.",
    "일정을 옮긴 뒤 확인해 주세요.",
    "시작 시간을 늦출 수 있어요. 시간을 알려 주세요."
  ])("preserves non-affirmative formal and schedule guidance: %s", sentence => {
    expect(guardCompletionClaims(sentence)).toEqual({ answer: sentence, blocked: false });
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
    "어제 등록한 공연이에요.",
    "대본이 등록되어 있어요.",
    "조건에 맞는 공연은 3개예요.",
    "일정을 바꾸려면 시간을 알려 주세요.",
    "안내 발송이 완료되면 확인할 수 있어요.",
    "안내 발송이 완료되지 않았어요.",
    "일정을 변경했으면 다시 확인해 주세요.",
    "등록했는지 먼저 확인해 주세요.",
    "저장했다고 말하지 않았어요.",
    "안내 발송 완료 후 결과를 확인할 수 있어요.",
    "저장을 완료하려면 확인 버튼을 눌러 주세요.",
    "공연 등록 완료하기 전에 내용을 확인해 주세요.",
    "전송 완료한 뒤 결과를 확인해 주세요."
  ])("leaves %s alone", sentence => {
    expect(guardCompletionClaims(sentence)).toEqual({ answer: sentence, blocked: false });
  });
});
