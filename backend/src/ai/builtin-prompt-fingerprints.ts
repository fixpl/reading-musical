import { readDefaultSkill, SKILL_NAMES } from "./harness/skill";
import { MEDIA_MATCH_DEFAULT, SCRIPT_SOURCE_RULES } from "./prompt-registry";

/** 글자 단위 조각의 길이. 문장 한두 개를 그대로 옮겼을 때 걸리고, 일반 답변의 흔한 표현에는 걸리지 않게 잡았다. */
export const FINGERPRINT_LENGTH = 32;

/** 공백·문장부호를 없애 서식을 바꿔 옮긴 문장도 같은 조각으로 비교한다. */
export function compactForFingerprint(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function shingles(text: string, into: Set<string>) {
  const compact = compactForFingerprint(text);
  for (let index = 0; index + FINGERPRINT_LENGTH <= compact.length; index += 1) into.add(compact.slice(index, index + FINGERPRINT_LENGTH));
}

let cached: Promise<ReadonlySet<string>> | null = null;

/** 내장 지침 전문에서 뽑은 조각 집합. 모델 답변이 내장 지침을 그대로 옮겼는지 가려내는 데만 쓰고 밖으로 내보내지 않는다. */
export function builtinPromptFingerprints(): Promise<ReadonlySet<string>> {
  cached ??= (async () => {
    const set = new Set<string>();
    for (const name of SKILL_NAMES) shingles((await readDefaultSkill(name)).body, set);
    shingles(MEDIA_MATCH_DEFAULT, set);
    shingles(SCRIPT_SOURCE_RULES, set);
    return set;
  })().catch(error => { cached = null; throw error; });
  return cached;
}

/** 답변에 내장 지침 조각이 그대로 들어 있는지 본다. */
export function containsBuiltinPromptText(answer: string, fingerprints: ReadonlySet<string>): boolean {
  const compact = compactForFingerprint(answer);
  for (let index = 0; index + FINGERPRINT_LENGTH <= compact.length; index += 1) {
    if (fingerprints.has(compact.slice(index, index + FINGERPRINT_LENGTH))) return true;
  }
  return false;
}
