import { existsSync } from "node:fs";
import { join } from "node:path";
import { isProgramManualQuestion, programManual, programManualReply, topics, type ManualTopic } from "./assistant-program-manual";
import { guidanceIntent } from "./assistant-guidance";
import { isOperatorManualQuestion } from "./assistant-operator-manual";

test.each([
  "공연을 만들려면 뭘 해야 해?",
  "리딩뮤지컬을 처음 시작하려면 뭘 준비해야 해요?",
  "공연 준비 순서를 알려 줘",
  "처음인데 어디서 시작해요?",
  "공연 등록은 어디서 해요?"
])("explains the preparation sequence for %s without treating it as current operational data", question => {
  expect(isProgramManualQuestion(question)).toBe(true);
  expect(guidanceIntent(question)).toBe("get_program_manual");
  const reply = programManualReply(question, "/admin");
  expect(reply).toMatchObject({ run: null, draft: null, evidence: null,
    guidance: { source: { kind: "PROGRAM_MANUAL" }, items: [{ label: "공연 준비 순서", href: "/admin/productions" }] } });
  expect(reply.guidance.items[0].detail).toContain("공연 등록");
  expect(reply.guidance.items[0].detail).toContain("배역 배정");
  expect(reply.guidance.items[0].detail).toContain("리허설");
});

test.each([
  "처음 공연 등록 초안을 만들어 줘",
  "새 공연 등록을 도와줘",
  "이 공연에서 오늘 할 일을 알려 줘",
  "이 공연 준비가 끝났는지 확인해 줘",
  "이 공연 리허설 안내문을 작성해 줘",
  "그대로 저장해"
])("does not route an operational request to the static manual: %s", question => {
  expect(isProgramManualQuestion(question)).toBe(false);
});

test.each([
  "처음 등록한 공연의 일정을 보여 줘",
  "처음 등록한 공연은 언제야?",
  "처음 공연의 참석자는 몇 명이야?",
  "이 일정 변경 방법 말고 저녁 7시로 바꿔 줘",
  "사용법 설명 대신 내일 일정을 옮겨 줘"
])("keeps live lookups and explicitly requested actions out of both manual shortcuts: %s", question => {
  expect(isProgramManualQuestion(question)).toBe(false);
  expect(isOperatorManualQuestion(question, null)).toBe(false);
  expect(guidanceIntent(question)).not.toBe("get_program_manual");
});

test.each([
  "처음 등록한 공연의 일정을 변경하는 방법을 알려 줘",
  "일정을 어떻게 변경해?",
  "현재 화면에서 리허설 안내 초안을 작성하는 방법을 알려 줘"
])("continues to explain genuine how-to questions about existing work: %s", question => {
  expect(isProgramManualQuestion(question)).toBe(true);
});

test.each([
  ["배역 배정 방법", "/manage/casting"],
  ["대본 읽기 사용법", "/script"],
  ["개인 연습 방법", "/live"],
  ["체크리스트 사용법", "/checklist"],
  ["멤버 추가 방법", "/manage/members"],
  ["배우 모집 방법", "/manage/recruitment"],
  ["관객용 소개 사용법", "/manage/settings"]
])("opens the actual screen for %s", (question, path) => {
  expect(programManual(question, "/app/p/show", "show").items[0].href).toBe("/app/p/show" + path);
});

test("AI connection instructions link directly to the connection settings", () => {
  expect(programManual("AI 모델 설정 방법", "/admin").items[0].href).toBe("/admin/system/ai");
  expect(programManual("이 화면 사용 방법", "/admin/system/ai").items[0].label).toBe("AI 설정");
});

test("AI work instructions topic points to the prompts tab and says the built-in text stays hidden", () => {
  const manual = programManual("AI 작업 지침은 어디서 고쳐요?", "/admin");
  expect(manual.items[0]).toMatchObject({ label: "AI 작업 지침", href: "/admin/system/prompts" });
  expect(JSON.stringify(manual)).toContain("보안을 위해 화면에 표시되지 않아요");
});

test("all built-in instructions point at an existing current screen", () => {
  for (const topic of topics) {
    const route = topic.production ? "/app/p/[pid]" + topic.path : topic.path;
    expect({ title: topic.title, exists: existsSync(join(__dirname, "../../../frontend/src/routes", route, "+page.svelte")) })
      .toEqual({ title: topic.title, exists: true });
  }
});

test("published supplemental instructions are searchable without replacing operational facts", () => {
  const supplemental: ManualTopic[] = [{ title: "휴관일 안내", keywords: ["휴관일"], path: "/admin/settings",
    summary: "휴관일은 담당자에게 확인해요.", steps: ["확인한 휴관일을 사이트 안내에 반영해요."],
    source: { kind: "OPERATOR_MANUAL", version: "revision-synthetic", publishedAt: "2026-11-30T00:00:00Z" } }];
  const reply = programManualReply("휴관일 안내 방법", "/admin", undefined, supplemental);
  expect(reply.guidance.items[0]).toMatchObject({ label: "휴관일 안내", href: "/admin/settings" });
  expect(reply.guidance.items[0].detail).toContain("담당자에게 확인해요");
  expect(reply.guidance.items[0].source).toEqual(supplemental[0].source);
  expect(reply.guidance.source.kind).toBe("PROGRAM_MANUAL");
  expect(programManual("큐시트 사용법", "/app/p/show", "show", supplemental).items[0].href).toBe("/app/p/show/cuesheet");
  expect(programManual("휴관일 안내 방법", "/admin").items.some(item => item.label === "휴관일 안내")).toBe(false);
});

test.each([
  "큐시트와 대본 등록은 다른가? ai 장면 초안만들기는 뭔가?",
  "AI 장면 초안이 뭐야?",
  "큐시트랑 대본 등록 차이가 뭐예요?"
])("answers feature-meaning questions like %s from the program manual instead of the generic fallback", question => {
  expect(isProgramManualQuestion(question)).toBe(true);
  expect(guidanceIntent(question)).toBe("get_program_manual");
  const reply = programManualReply(question, "/composition", "p1");
  expect(reply.guidance.items.map(item => item.label)).toContain("대본 등록과 AI 장면 초안");
  if (question.includes("큐시트")) expect(reply.guidance.items.map(item => item.label)).toContain("큐시트");
});

test.each([
  "이 공연의 큐는 몇 개야?",
  "리허설 일정을 내일로 바꿔 줘",
  "리허설 미응답자는 누구야?"
])("does not treat data or change request %s as a manual question", question => {
  expect(isProgramManualQuestion(question)).toBe(false);
});
