import { modelText } from "./assistant-model-text";

test.each([
  ["LLM_API_KEY=nvapi-SYNTHETICsecretABCDEFG", "nvapi-SYNTHETICsecretABCDEFG"],
  ["OPENAI_API_KEY=sk-proj-SYNTHETICsecretABCDEFG", "sk-proj-SYNTHETICsecretABCDEFG"],
  ["JWT_ACCESS_SECRET=SYNTHETICaccessSecret", "SYNTHETICaccessSecret"],
  ["{\"apiKey\":\"SYNTHETICjsonSecret\"}", "SYNTHETICjsonSecret"],
  ["{\"LLM_API_KEY\": \"SYNTHETICjsonSecret\"}", "SYNTHETICjsonSecret"],
  ["API Key: SYNTHETICproviderSecret", "SYNTHETICproviderSecret"],
  ["access_token='SYNTHETICaccessToken'", "SYNTHETICaccessToken"],
  ["Authorization: Bearer SYNTHETICbearerToken", "SYNTHETICbearerToken"],
  ["Bearer SYNTHETICbearerToken", "SYNTHETICbearerToken"],
  ["Authorization: Basic U1lOVEhFVElDOlNFQ1JFVA==", "U1lOVEhFVElDOlNFQ1JFVA=="],
  ["이 키가 맞나요? sk-proj-SYNTHETICsecretABCDEFG", "sk-proj-SYNTHETICsecretABCDEFG"],
  ["키 확인 nvapi-SYNTHETICsecretABCDEFG", "nvapi-SYNTHETICsecretABCDEFG"],
  ["ghp_SYNTHETICsecretABCDEFG", "ghp_SYNTHETICsecretABCDEFG"],
  ["github_pat_SYNTHETICsecretABCDEFG", "github_pat_SYNTHETICsecretABCDEFG"],
  ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTWU5USEVUSUMifQ.U1lOVEhFVElDU0lHTkFUVVJF", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTWU5USEVUSUMifQ.U1lOVEhFVElDU0lHTkFUVVJF"],
  ["DATABASE_URL=postgresql://operator:SYNTHETICdbPassword@db.example.invalid/app", "SYNTHETICdbPassword"]
])("removes credentials from pasted configuration or messages: %s", (input, secret) => {
  const result = modelText(input);
  expect(result).not.toContain(secret);
  expect(result).toContain("[비공개]");
});

test.each([
  "R2_SECRET_ACCESS_KEY", "R2_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_ACCESS_KEY_ID", "MAIL_PASS", "SMTP_PASS", "MAIL_PASSWORD",
  "secretAccessKey", "accessKey", "accessKeyId", "awsSecretAccessKey", "awsAccessKeyId", "r2SecretAccessKey", "r2AccessKeyId", "mailPass", "smtpPass", "mailPassword", "smtpPassword"
])("masks assigned storage/mail credentials in environment and JSON forms: %s", field => {
  const secret = "SYNTHETICcredentialABCDEFG";
  for (const input of [`${field}=${secret}`, JSON.stringify({ [field]: secret })]) {
    const result = modelText(input);
    expect(result).not.toContain(secret);
    expect(result).toContain("[비공개]");
    expect(result).toContain(field);
  }
});

test("keeps descriptions of access keys and mail settings when no secret value is assigned", () => {
  const input = "R2_SECRET_ACCESS_KEY 설정은 시스템 담당자에게 요청해 주세요. Access key 발급 방법과 MAIL_PASS 설정 방법을 확인해요. secretAccessKey 필드는 비워 두세요.";
  expect(modelText(input)).toBe(input);
});

test("continues to mask personal contacts, record IDs and verification codes", () => {
  const result = modelText("actor@example.test, 010-1234-5678, b1933554-97b0-4c13-873d-38053f15ba3d, 인증번호 432198");
  for (const value of ["actor@example.test", "010-1234-5678", "b1933554-97b0-4c13-873d-38053f15ba3d", "432198"]) {
    expect(result).not.toContain(value);
  }
  expect(result).toContain("[이메일]");
  expect(result).toContain("[연락처]");
  expect(result).toContain("[기록]");
});

test("preserves non-secret work instructions, dates and public service addresses", () => {
  const input = "달빛 우체국의 2026-12-01 오후 7시 리허설을 확인해 줘. AI 모델은 https://api.example.invalid/v1에서 설정해요.";
  expect(modelText(input)).toBe(input);
});
