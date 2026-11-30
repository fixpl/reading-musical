export function modelText(text: string) {
  return text.replace(/[\w.+-]+@[a-z\d.-]+\.[a-z]{2,}/gi, "[이메일]")
    .replace(/\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi, "[기록]")
    .replace(/((?:인증(?:번호|코드)|verification code|access token|api key|비밀번호)\s*[:=]?\s*)\S{4,}/gi, "$1[비공개]")
    .replace(/(?:\+82[- ]?|0)\d{1,2}[- ]?\d{3,4}[- ]?\d{4}\b/g, "[연락처]");
}
