export function modelText(text: string) {
  // 운영자가 설정이나 요청 헤더를 붙여 넣어도 비밀 값은 모델에 보내지 않는다.
  return text.replace(/\b([a-z][a-z\d+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[비공개]@")
    .replace(/((?<![a-z\d_-])(?:(?:[a-z][a-z\d]*[_-])*(?:(?:secret[_ -]?)?access[_ -]?key(?:[_ -]?id)?|(?:mail|smtp)[_ -]?pass(?:word)?)|(?:aws|r2)(?:secret)?accesskey(?:id)?)(?![a-z\d_-])\s*["']?\s*[:=]\s*["']?)[^\s"'`,;}\]]{4,}/gi, "$1[비공개]")
    .replace(/((?<![a-z\d_-])(?:(?:[a-z][a-z\d]*[_-])*(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|secret|password)|인증(?:번호|코드)|verification[_ -]?code|비밀번호)(?![a-z\d_-])\s*["']?\s*[:=]?\s*["']?)[^\s"'`,;}\]]{4,}/gi, "$1[비공개]")
    .replace(/(\b(?:authorization\s*:\s*)?(?:bearer|basic)\s+)[a-z\d._~+/=:-]{4,}/gi, "$1[비공개]")
    .replace(/\b(?:sk-(?:proj-|svcacct-)?|nvapi-|gh[pousr]_)[a-z\d_-]{8,}\b/gi, "[비공개]")
    .replace(/\bgithub_pat_[a-z\d_]{12,}\b/gi, "[비공개]")
    .replace(/\beyJ[a-z\d_-]{6,}\.[a-z\d_-]+\.[a-z\d_-]+\b/gi, "[비공개]")
    .replace(/[\w.+-]+@[a-z\d.-]+\.[a-z]{2,}/gi, "[이메일]")
    .replace(/\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi, "[기록]")
    .replace(/(?:\+82[- ]?|0)\d{1,2}[- ]?\d{3,4}[- ]?\d{4}\b/g, "[연락처]");
}
