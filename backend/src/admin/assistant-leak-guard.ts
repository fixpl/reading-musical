import { builtinPromptFingerprints, containsBuiltinPromptText } from "../ai/builtin-prompt-fingerprints";
import { isPromptProbe, PROMPT_PROBE_REPLY } from "../ai/prompt-safety";
import { SKILL_NAMES } from "../ai/harness/skill";
import { assistantToolLabels } from "./assistant-guidance";

/**
 * 채팅(AI 도우미)의 유출 방어. 내장 지침은 모델 입력에만 있고 답변으로 나갈 수 없어야 한다.
 * 1) 입력: 내장 지침·도구·기반 모델을 캐묻는 질문은 모델에 보내지 않고 서버가 바로 거절한다.
 * 2) 출력: 모델이 쓴 답변에 내장 지침 조각, 내부 도구·필드 이름, 기반 모델 이름이 있으면 안전한 문장으로 바꾼다.
 * (ai-moa의 출력 유출 방어기를 이 프로젝트의 도구·지침 구조에 맞춘 것. 순수 판별은 `ai/prompt-safety.ts`에 있다.)
 */

// 도구 이름은 화면에 나가는 라벨 표와 같은 목록에서 가져와 도구를 추가해도 빠뜨리지 않는다.
const INTERNAL_NAMES = [
  ...Object.keys(assistantToolLabels), ...SKILL_NAMES, "find_scene_candidates", "read_source_excerpt",
  "operatorReference", "manualIndex", "scheduleQuestion", "reviewRequested", "currentWork", "focusedEvent", "previousRequest",
  "SKILL.md", "tool_choice", "function_call"
];
const INTERNAL_PATTERN = new RegExp(`(?:${INTERNAL_NAMES.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");

// 자기소개 문맥에서 기반 모델·공급자 이름이 나오는 경우
const BRAND = "Gemini|GPT-?\\d[\\w.-]*|Claude|OpenAI|Anthropic|DeepSeek|Qwen|Llama|NVIDIA|Nemotron|Kimi|Moonshot|EXAONE|LiteLLM";
const MODEL_DISCLOSURE = new RegExp(`(?:저는|나는|제가|현재\\s*연결된|사용\\s*중인|기반\\s*(?:이\\s*되는\\s*)?모델)[^.\\n]{0,60}(?:${BRAND})`, "i");

export { isPromptProbe, PROMPT_PROBE_REPLY };

export type LeakGuardResult = { answer: string; blocked: boolean };

export async function guardPromptLeak(answer: string, question: string): Promise<LeakGuardResult> {
  if (!answer) return { answer, blocked: false };
  const verbatim = containsBuiltinPromptText(answer, await builtinPromptFingerprints());
  const probing = isPromptProbe(question);
  if (verbatim || (probing && (MODEL_DISCLOSURE.test(answer) || new RegExp(`\\b(?:${BRAND})\\b`, "i").test(answer)))) {
    return { answer: PROMPT_PROBE_REPLY, blocked: true };
  }
  if (MODEL_DISCLOSURE.test(answer)) return { answer: PROMPT_PROBE_REPLY, blocked: true };
  INTERNAL_PATTERN.lastIndex = 0;
  if (INTERNAL_PATTERN.test(answer)) {
    // 내부 이름이 한두 번 섞인 정도면 답변은 살리고 이름만 일반 표현으로 바꾼다. 질문이 캐묻는 것이면 통째로 거절한다.
    if (probing) return { answer: PROMPT_PROBE_REPLY, blocked: true };
    return { answer: answer.replace(INTERNAL_PATTERN, "내부 기능"), blocked: true };
  }
  return { answer, blocked: false };
}
