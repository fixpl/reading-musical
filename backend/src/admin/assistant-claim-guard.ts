/**
 * 모델이 쓴 최종 답변에서 "저장·발송·변경을 마쳤다"는 단정을 걸러 낸다.
 * AI 도우미에는 저장·발송·변경을 실행하는 도구가 없다. 실제 처리는 운영자가 확인 화면에서 직접 하므로,
 * 모델이 완료를 말하면 그 문장은 항상 사실과 다르다. (ai-moa의 거짓 완료 차단 가드를 이 프로젝트에 맞춘 것)
 * 순수 함수라 I/O가 없고, 서버가 만든 답변(조회 결과·검토 안내)에는 적용하지 않아도 같은 결과가 나온다.
 */
const COMPLETION_CLAIM = /(?:저장|발송|전송|등록|삭제|변경|수정|반영|전달|취소|확정|조정|연기|보내)(?:을|를|이|가)?\s*(?:했|하였|해\s*(?:두었|뒀|놓았|놨|드렸)|드렸|되었|됐|완료)|보냈|옮겼|미뤘|당겼|바꿨|늦췄|(?:옮겨|미뤄|당겨|바꿔|늦춰)\s*(?:두었|뒀|놓았|놨|드렸)|(?:처리|완료)\s*(?:했|하였|해\s*드렸)/g;
// 예외는 완료 동사 바로 뒤의 부정·조건·확인 표현에만 적용한다.
// 다른 절의 "아직"이나 "확인 후"가 실제 완료 주장을 통과시키면 안 된다.
const NON_AFFIRMATIVE_SUFFIX = /^(?:지\s*않|되(?:지\s*않|면|어야|기\s*전)|하(?:려면|면|기\s*(?:전|위해))|한\s*(?:후|뒤)(?:\s|에|$)|\s*(?:후|뒤|전)(?:\s|에|부터|까지|$)|(?:다|어|었)?면|으면|는지|다고\s*(?:말|표현|답)하지\s*않)/;

export const CLAIM_GUARD_NOTICE = "저장·발송·변경은 아직 하지 않았어요. 화면의 확인 단계에서 내용을 확인한 뒤 직접 진행해 주세요.";

function isCompletionClaim(sentence: string) {
  for (const claim of sentence.matchAll(COMPLETION_CLAIM)) {
    if (!NON_AFFIRMATIVE_SUFFIX.test(sentence.slice(claim.index! + claim[0].length))) return true;
  }
  return false;
}

export function guardCompletionClaims(answer: string): { answer: string; blocked: boolean } {
  const sentences = answer.match(/[^.!?\n]+[.!?]*\s*/g) ?? [answer];
  const kept = sentences.filter(sentence => !isCompletionClaim(sentence));
  if (kept.length === sentences.length) return { answer, blocked: false };
  const rest = kept.join("").trim();
  return { answer: rest ? rest + "\n" + CLAIM_GUARD_NOTICE : CLAIM_GUARD_NOTICE, blocked: true };
}
