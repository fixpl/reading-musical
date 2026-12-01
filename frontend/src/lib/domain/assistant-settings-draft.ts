import type { AssistantArticle, AssistantSettingsContent } from "$lib/api/assistant-settings";

// 도우미 안내·설정 화면의 입력 초안과 변환·검사 규칙이에요. 화면 컴포넌트에서 분리해 순수 함수로 둬요.

export type ArticleDraft = Omit<AssistantArticle, "keywords" | "steps"> & { keywordText: string; stepsText: string };
export type SettingsDraft = Omit<AssistantSettingsContent, "articles"> & { articles: ArticleDraft[] };

export const MAX_ARTICLES = 24;
const MAX_KEYWORDS = 12;
const MAX_KEYWORD_LENGTH = 40;
const MAX_STEPS = 12;
const MAX_STEP_LENGTH = 500;
const MAX_CONTENT_BYTES = 24_000;

/** 안내와 함께 열어 줄 수 있는 화면. production이 true이면 현재 공연의 화면이에요. */
export const ASSISTANT_DESTINATIONS = [
  { label: "운영 현황", path: "/admin", production: false },
  { label: "공연 관리", path: "/admin/productions", production: false },
  { label: "회원", path: "/admin/members", production: false },
  { label: "공연 신청", path: "/admin/inquiries", production: false },
  { label: "공연 이야기", path: "/admin/stories", production: false },
  { label: "사이트·약관 설정", path: "/admin/settings", production: false },
  { label: "고객센터 문의", path: "/admin/support", production: false },
  { label: "자주 묻는 질문 관리", path: "/admin/faq", production: false },
  { label: "시스템 점검", path: "/admin/system", production: false },
  { label: "AI 연결 설정", path: "/admin/system/ai", production: false },
  { label: "도우미 안내·설정", path: "/admin/system/assistant", production: false },
  { label: "공연 홈", path: "", production: true },
  { label: "대본·자료", path: "/composition", production: true },
  { label: "대본 읽기", path: "/script", production: true },
  { label: "배역 배정", path: "/manage/casting", production: true },
  { label: "멤버 관리", path: "/manage/members", production: true },
  { label: "배우·스태프 모집", path: "/manage/recruitment", production: true },
  { label: "기획 메모", path: "/manage/planning", production: true },
  { label: "공연 설정", path: "/manage/settings", production: true },
  { label: "준비 체크리스트", path: "/checklist", production: true },
  { label: "큐시트", path: "/cuesheet", production: true },
  { label: "공연 일정", path: "/schedule", production: true },
  { label: "팀 게시판", path: "/board", production: true },
  { label: "개인 연습", path: "/live", production: true }
] as const;

export const EMPTY_SETTINGS_DRAFT: SettingsDraft = { organizationName: "", responseStyle: "guided", instructions: "", articles: [] };

export function toDraft(content: AssistantSettingsContent): SettingsDraft {
  return { ...content, articles: content.articles.map(article => ({ ...article, keywordText: article.keywords.join(", "), stepsText: article.steps.join("\n") })) };
}

export function toContent(draft: SettingsDraft): AssistantSettingsContent {
  return {
    organizationName: draft.organizationName.trim(),
    responseStyle: draft.responseStyle,
    instructions: draft.instructions.trim(),
    articles: draft.articles.map(({ keywordText, stepsText, ...article }) => ({
      ...article,
      title: article.title.trim(),
      summary: article.summary.trim(),
      keywords: keywordText.split(/[,，\n]/).map(value => value.trim()).filter(Boolean),
      steps: stepsText.split(/\r?\n/).map(value => value.trim()).filter(Boolean)
    }))
  };
}

export function newArticleDraft(): ArticleDraft {
  return { id: crypto.randomUUID(), title: "", keywordText: "", summary: "", stepsText: "", path: "/admin/productions", production: false };
}

/** 저장 전에 입력을 검사해 첫 번째 문제를 알려 준다. 문제가 없으면 빈 문자열이에요. */
export function validateContent(value: AssistantSettingsContent): string {
  for (const [index, article] of value.articles.entries()) {
    const no = index + 1;
    if (!article.title || !article.summary || !article.keywords.length || !article.steps.length) return `${no}번째 안내의 제목, 찾을 말, 요약, 안내 순서를 채워 주세요.`;
    if (article.keywords.length > MAX_KEYWORDS || article.keywords.some(keyword => keyword.length > MAX_KEYWORD_LENGTH)) return `${no}번째 안내의 찾을 말은 ${MAX_KEYWORDS}개까지, 각각 ${MAX_KEYWORD_LENGTH}자까지 입력해 주세요.`;
    if (article.steps.length > MAX_STEPS || article.steps.some(step => step.length > MAX_STEP_LENGTH)) return `${no}번째 안내 순서는 ${MAX_STEPS}줄까지, 한 줄에 ${MAX_STEP_LENGTH}자까지 입력해 주세요.`;
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_CONTENT_BYTES) return "안내서가 너무 길어요. 반복되는 설명을 줄여 주세요.";
  return "";
}
