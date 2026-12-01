import { OPERATION_PLAYBOOKS, type OperationPlaybook } from "./skill";

/**
 * 관리자 AI 도우미가 질문에 맞는 업무 스킬을 고르는 규칙. 모델이 아니라 서버가 정하므로 같은 질문은 같은 스킬을 받는다.
 * 어떤 업무에도 해당하지 않으면 모든 스킬을 붙여, 분류에 걸리지 않은 질문도 예전처럼 처리한다.
 */
const rules: Array<[OperationPlaybook, RegExp]> = [
  ["ops-readiness-check", /공연|준비|대본|큐|배역|영상|현황|남은|부족|진행|다음\s*일정|몇\s*개/],
  ["ops-schedule-change", /옮겨|미뤄|당겨|(?:일정|시간|시작|종료).{0,12}(?:바꿔|바꾸|변경|수정|조정)|(?:바꿔|변경).{0,8}일정|그대로\s*저장|확인했어|저장해/],
  ["ops-rehearsal-attendance", /미응답|참석|출석|리허설|연습.{0,6}(?:안내|응답)/],
  ["ops-inquiry-reply", /신청|상담|문의|접수|의뢰|답변/],
  ["ops-new-production", /(?:새|신규).{0,4}공연|공연.{0,8}(?:등록|만들|추가|개설)/]
];

export type PlaybookContext = { focusedEvent?: boolean; previousRequest?: boolean };

export function selectOperationPlaybooks(question: string, context: PlaybookContext = {}): OperationPlaybook[] {
  const text = question.normalize("NFC");
  const picked = new Set<OperationPlaybook>(rules.filter(([, pattern]) => pattern.test(text)).map(([name]) => name));
  // 일정을 고른 화면이나 이어지는 일정 요청의 "저장해"·"확인했어"는 문장만으로 알 수 없다.
  if (context.focusedEvent || context.previousRequest) picked.add("ops-schedule-change");
  if (!picked.size) return [...OPERATION_PLAYBOOKS];
  // 사용 안내·할 일 파악은 어떤 질문에서도 모델이 참고하도록 항상 붙인다.
  picked.add("ops-work-guide");
  return OPERATION_PLAYBOOKS.filter(name => picked.has(name));
}
