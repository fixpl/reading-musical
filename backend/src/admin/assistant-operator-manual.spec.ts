import { isOperatorManualQuestion, operatorManualReply, operatorModelReference } from "./assistant-operator-manual";
import type { PublishedAssistantSettings } from "./assistant-settings.service";

const published: PublishedAssistantSettings = {
  version: "61b1d3ef-38dd-4939-905d-de6404f06310", publishedAt: "2026-11-30T02:00:00.000Z",
  content: { organizationName: "리딩뮤지컬 운영팀", responseStyle: "guided", instructions: "한 번에 한 가지씩 안내해 주세요.", articles: [
    { id: "f51b6cbb-128a-4429-a0c1-860b5af78381", title: "첫 리허설 준비물", keywords: ["리허설 준비물", "준비물"],
      summary: "대본과 필기구를 준비해요.", steps: ["대본 읽기에서 내 배역을 확인해요.", "시간과 장소는 현재 공연 일정을 확인해요."], path: "/schedule", production: true }
  ] }
};

test("published procedures answer natural questions without a model connection", () => {
  expect(isOperatorManualQuestion("첫 리허설 준비물 뭐예요?", published)).toBe(true);
  const answer = operatorManualReply("첫 리허설 준비물 뭐예요?", "/app/p/show", "show", published);
  expect(answer).toMatchObject({ run: null, evidence: null, draft: null,
    guidance: { source: { kind: "OPERATOR_MANUAL", version: published.version, publishedAt: published.publishedAt } } });
  expect(answer.guidance.items[0]).toMatchObject({ label: "첫 리허설 준비물", href: "/app/p/show/schedule", source: { kind: "OPERATOR_MANUAL", version: published.version, publishedAt: published.publishedAt } });
  expect(answer.guidance.items[0].detail).toContain("대본과 필기구");
});

test("unpublished supplemental content does not appear in the default manual", () => {
  expect(isOperatorManualQuestion("리허설 준비물 뭐예요?", null)).toBe(false);
  expect(operatorManualReply("리허설 준비물 뭐예요?", "/admin", undefined, null).guidance.items.some(item => item.label === "첫 리허설 준비물")).toBe(false);
  expect(operatorModelReference(null)).toBeNull();
});

test.each(["리허설 준비물 안내문 만들어 줘", "리허설 준비물 안내를 발송해 줘", "리허설 준비물 바꿔 줘", "오늘 리허설 참석 미응답자를 찾아 줘"])("supplemental keywords do not intercept actions or live-record requests: %s", question => {
  expect(isOperatorManualQuestion(question, published)).toBe(false);
});

test.each(["리허설 참석 미응답자 알려 줘", "리허설 참석자는 몇 명이야?", "별빛 공연 리허설 일정 알려 줘", "일정을 저녁 7시로 옮겨 줘"])("broad manual keywords never intercept operational facts or schedule actions: %s", question => {
  const broad = { ...published, content: { ...published.content, articles: published.content.articles.map(article => ({ ...article, keywords: ["리허설", "일정"] })) } };
  expect(isOperatorManualQuestion(question, broad)).toBe(false);
});

test("built-in instructions retain their own source even when supplemental procedures are published", () => {
  const guidance = operatorManualReply("대본 읽기 사용법", "/app/p/show", "show", published).guidance;
  expect(guidance.source.kind).toBe("PROGRAM_MANUAL");
  expect(guidance.items[0].href).toBe("/app/p/show/script");
  expect(guidance.items.some(item => item.source?.kind === "OPERATOR_MANUAL")).toBe(false);
});

test("concise mode changes direct manual replies while retaining the complete steps for expansion", () => {
  const concise = operatorManualReply("첫 리허설 준비물 알려 줘", "/app/p/show", "show", { ...published, content: { ...published.content, responseStyle: "concise" } });
  const guided = operatorManualReply("첫 리허설 준비물 알려 줘", "/app/p/show", "show", published);
  expect(concise.guidance.presentation).toBe("concise");
  expect(concise.guidance.items).toHaveLength(1);
  expect(concise.guidance.items[0].detail).toContain("2. 시간과 장소는 현재 공연 일정을 확인해요.");
  expect(concise.answer.length).toBeLessThan(guided.answer.length);
  expect(guided.guidance.presentation).toBe("guided");
});

test("a specific published procedure wins over a broad built-in topic in concise mode", () => {
  const broad = { ...published, content: { ...published.content, responseStyle: "concise" as const, articles: published.content.articles.map(article => ({ ...article, keywords: ["리허설"] })) } };
  const reply = operatorManualReply("리허설 준비물 뭐예요?", "/admin", undefined, broad);
  expect(reply.guidance.items).toHaveLength(1);
  expect(reply.guidance.items[0].label).toBe("첫 리허설 준비물");
  expect(reply.guidance.source.kind).toBe("OPERATOR_MANUAL");
  expect(reply.answer).toContain("대본과 필기구");
});

test("model references contain only published metadata and masked bounded instructions", () => {
  const reference = operatorModelReference({ ...published, content: { ...published.content, instructions: "OPENAI_API_KEY=sk-proj-syntheticTestingSecret12345678 사용자에게 메뉴 이름을 알려 주세요." } });
  expect(reference).toMatchObject({ kind: "published_operator_reference", version: published.version, responseStyle: "guided", manualIndex: [{ title: "첫 리허설 준비물" }] });
  expect(JSON.stringify(reference)).not.toContain("syntheticTestingSecret");
  expect(JSON.stringify(reference)).not.toContain("대본과 필기구");
  expect(JSON.stringify(reference)).not.toContain("/schedule");
});
