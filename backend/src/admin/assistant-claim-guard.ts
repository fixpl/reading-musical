/**
 * 모델이 쓴 최종 답변에서 "저장·발송·변경을 마쳤다"는 단정을 걸러 낸다.
 * AI 도우미에는 저장·발송·변경을 실행하는 도구가 없다. 실제 처리는 운영자가 확인 화면에서 직접 하므로,
 * 모델이 완료를 말하면 그 문장은 항상 사실과 다르다. (ai-moa의 거짓 완료 차단 가드를 이 프로젝트에 맞춘 것)
 * 순수 함수라 I/O가 없고, 서버가 만든 답변(조회 결과·검토 안내)에는 적용하지 않아도 같은 결과가 나온다.
 */
const ACTIVE_CLAIM = /(?:저장|발송|전송|등록|삭제|변경|수정|반영|전달|취소|보내)(?:했|해\s*(?:두었|뒀|놓았|놨|드렸)|드렸)|보냈|(?:처리|완료)\s*(?:했|해\s*드렸)/;
const PASSIVE_CLAIM = /(?:저장|발송|전송|변경|삭제|등록)(?:이\s*)?(?:되었|됐|완료)/;
// 부정·조건·미래·안내·과거 기록 참조는 완료 단정이 아니다.
const NOT_A_CLAIM = /않|못|아직|전에|기\s*전|하면|하려면|할\s*수|해야|할게|할까|드릴게|하세요|해\s*주세요|해\s*주시|눌러|확인한\s*뒤|확인\s*후|이미|어제|지난|이전/;

export const CLAIM_GUARD_NOTICE = "저장·발송·변경은 아직 하지 않았어요. 화면의 확인 단계에서 내용을 확인한 뒤 직접 진행해 주세요.";

function isCompletionClaim(sentence: string) {
  if (NOT_A_CLAIM.test(sentence)) return false;
  return ACTIVE_CLAIM.test(sentence) || PASSIVE_CLAIM.test(sentence);
}

export function guardCompletionClaims(answer: string): { answer: string; blocked: boolean } {
  const sentences = answer.match(/[^.!?\n]+[.!?]*\s*/g) ?? [answer];
  const kept = sentences.filter(sentence => !isCompletionClaim(sentence));
  if (kept.length === sentences.length) return { answer, blocked: false };
  const rest = kept.join("").trim();
  return { answer: rest ? rest + "\n" + CLAIM_GUARD_NOTICE : CLAIM_GUARD_NOTICE, blocked: true };
}
