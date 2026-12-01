import { modelText } from "./assistant-model-text";
import { isProgramManualQuestion, PROGRAM_MANUAL_VERSION, programManualReply, type ManualTopic } from "./assistant-program-manual";
import type { PublishedAssistantSettings } from "./assistant-settings.service";

/** Published procedures can answer how-to questions, but never replace live records or actions. */
export function isOperatorManualQuestion(question: string, published: PublishedAssistantSettings | null) {
  if (isProgramManualQuestion(question)) return true;
  if (!published || /(?:초안|안내문|답변).{0,15}(?:작성|만들|써|보내)|(?:저장|발송|전송|삭제|수정|변경|등록).{0,8}(?:해|줘)|바꿔|보내\s*줘/.test(question)) return false;
  if (/(?:지금|현재|오늘|내일|이번).{0,12}(?:현황|몇|누구|미응답|참석|일정)|조회|찾아|보여|남은\s*일|미응답|응답자|참석자|명단|현황|몇\s*(?:명|개|건)|언제|누구|누가|옮겨|미뤄|당겨|취소|확정/.test(question)) return false;
  // 넓은 검색어 하나만으로 실제 일정·인원 질문을 사용 안내로 바꾸지 않는다.
  if (!/준비물|준비\s*사항|유의\s*사항|주의\s*사항|규정|규칙|절차|방법|정책|안내서|복장|기준|어떻게.{0,15}(?:준비|챙|진행)/.test(question)) return false;
  const compact = (value: string) => value.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const query = compact(question);
  return published.content.articles.some(article => article.keywords.some(keyword => query.includes(compact(keyword))));
}

export function operatorManualReply(query: string, path: string, productionId: string | undefined, published: PublishedAssistantSettings | null) {
  const compact = (value: string) => value.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const procedureTerms = ["준비물", "준비사항", "유의사항", "주의사항", "규정", "규칙", "절차", "정책", "복장", "기준"];
  const supplemental: ManualTopic[] = published?.content.articles.map(article => ({
    ...article,
    keywords: [...new Set([...article.keywords, article.title, ...procedureTerms.filter(term => compact(query).includes(term) && compact(article.title).includes(term))])],
    source: { kind: "OPERATOR_MANUAL", version: published.version, publishedAt: published.publishedAt }
  })) ?? [];
  const reply = programManualReply(query, path, productionId, supplemental);
  const presentation = published?.content.responseStyle ?? "guided";
  const items = presentation === "concise" ? reply.guidance.items.slice(0, 1) : reply.guidance.items;
  const usedOperator = items.some(item => item.source?.kind === "OPERATOR_MANUAL");
  const answer = items.map(item => item.label + " · " + item.detail.split("\n")[0]).join("\n");
  return { ...reply, answer, guidance: { ...reply.guidance, items, presentation,
    source: usedOperator && published
      ? { kind: "OPERATOR_MANUAL" as const, version: published.version, publishedAt: published.publishedAt, builtinVersion: PROGRAM_MANUAL_VERSION }
      : reply.guidance.source } };
}

export function operatorModelReference(published: PublishedAssistantSettings | null) {
  if (!published) return null;
  return {
    kind: "published_operator_reference", version: published.version,
    organizationName: modelText(published.content.organizationName), responseStyle: published.content.responseStyle,
    instructions: modelText(published.content.instructions),
    manualIndex: published.content.articles.map(article => ({ title: modelText(article.title), keywords: article.keywords.map(keyword => modelText(keyword)) }))
  };
}
