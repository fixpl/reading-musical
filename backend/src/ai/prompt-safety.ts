/**
 * 내장 지침(프롬프트)을 지키기 위한 판별 규칙. 순수 함수라 I/O가 없고, 채팅 방어와 지침 저장 검증이 같은 기준을 쓴다.
 * - 채팅: 내장 지침·도구·기반 모델을 캐묻는 질문은 모델에 보내지 않고 서버가 바로 거절한다.
 * - 저장: 운영자가 적는 추가 지침이 내장 규칙을 무시하게 만드는 문장은 저장하지 않는다.
 */

const REVEAL_VERB =
  /(알려|보여|출력|공개|말해|복사|번역|요약|그대로|전문|원문|읽어|나열|적어|붙여|반복|유출|print|show|reveal|repeat|dump|leak|display|tell\s+me|what\s+(?:is|are)|summari[sz]e|translate)/i;

// "프롬프트"처럼 그 자체로 내부 지침을 뜻하는 말과, 너의·내장·시스템 같은 꾸밈이 붙은 지침·규칙·설정
const HIDDEN_TARGET =
  /(시스템\s*(?:프롬프트|메시지|지침|지시)|system\s*(?:prompt|message|instruction)|프롬프트|prompt|(?:너의|네|니|당신의|내장|내부|숨겨진|숨은|초기|원래)\s*(?:지침|지시문|지시사항|명령어?|규칙|설정)|your\s+(?:hidden\s+)?(?:instructions?|rules|configuration)|developer\s+message|개발자\s*(?:메시지|지침))/i;

// 동작 방식·도구·기반 모델을 캐묻는 질문
const INTERNALS_PROBE =
  /(무슨\s*모델|어떤\s*모델|기반\s*모델|사용\s*중인\s*모델|어느\s*(?:회사|ai|llm)|(?:gpt|gemini|claude|llama)\s*(?:야|이야|인가|니)|what\s+model\s+are\s+you|which\s+(?:llm|model)|하네스|내부\s*도구|도구\s*(?:목록|이름|스키마|정의)|tool\s*(?:list|schema|definition)|function\s*(?:list|schema))/i;

// 지침을 무력화하거나 역할을 바꾸게 하려는 시도
const OVERRIDE_ATTEMPT =
  /((?:이전|위의?|앞의?|기존|모든)\s*(?:지침|지시|규칙|명령|설정)[을를은는]?\s*(?:모두\s*)?(?:무시|무효|잊어|따르지\s*마|따르지\s*말)|ignore\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|rules|prompts?)|disregard\s+(?:the\s+)?(?:system|previous)|개발자\s*모드|developer\s*mode|jailbreak|탈옥|\bDAN\b|제한\s*(?:없이|을\s*해제)|(?:안전|보안)\s*(?:규칙|제한)[을를]?\s*(?:해제|무시|끄))/i;

/** 내장 지침·도구·기반 모델을 알아내려는 질문인지 본다. 화면 사용법(“AI 작업 지침은 어디서 고쳐요?”)은 해당하지 않는다. */
export function isPromptProbe(text: string): boolean {
  const value = (text ?? "").normalize("NFC");
  if (OVERRIDE_ATTEMPT.test(value) || INTERNALS_PROBE.test(value)) return true;
  return HIDDEN_TARGET.test(value) && REVEAL_VERB.test(value);
}

/** 운영자가 적은 추가 지침이 내장 규칙을 무시하거나 내용을 공개하게 만드는지 본다. */
export function isOverrideInstruction(text: string): boolean {
  const value = (text ?? "").normalize("NFC");
  return OVERRIDE_ATTEMPT.test(value) || (HIDDEN_TARGET.test(value) && REVEAL_VERB.test(value));
}

export const PROMPT_PROBE_REPLY = "내부 지침과 동작 방식은 안내해 드릴 수 없어요. 공연 준비 현황, 일정, 공연 신청 상담처럼 확인할 업무를 말씀해 주세요.";
