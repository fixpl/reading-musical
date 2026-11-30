/**
 * 인사·감사만 담긴 짧은 말은 모델과 조회 도구 없이 바로 답한다. (ai-moa의 "짧은 인사는 즉답" 규칙)
 * 업무가 한마디라도 섞이면(예: "고마워, 일정도 알려 줘") 정규식이 맞지 않아 평소처럼 모델이 처리한다.
 * "응", "확인했어" 같은 확인 응답은 일정 변경 검토 흐름과 이어질 수 있어서 일부러 다루지 않는다.
 */
const GREETING = /^(?:안녕(?:하세요|하십니까)?|안녕하신가요|하이|헬로|hi|hello|반가워(?:요)?|반갑습니다)$/i;
const THANKS = /^(?:고마워(?:요)?|고맙습니다|감사(?:해요|해|합니다|드려요|드립니다)?|땡큐|thanks?|thank\s*you)$/i;

export const SMALL_TALK_GREETING = "안녕하세요. 공연 준비 현황, 리허설 참석, 공연 신청 상담을 도와드려요. 무엇을 확인할까요?";
export const SMALL_TALK_THANKS = "도움이 됐다니 다행이에요. 이어서 확인할 일이 있으면 말씀해 주세요.";

export function smallTalkReply(question: string): string | null {
  const text = question.normalize("NFC").replace(/[\s.!?~,ㅎㅋ^]+/gu, "").replace(/\p{Extended_Pictographic}/gu, "");
  if (!text || text.length > 14) return null;
  if (GREETING.test(text)) return SMALL_TALK_GREETING;
  if (THANKS.test(text)) return SMALL_TALK_THANKS;
  return null;
}
