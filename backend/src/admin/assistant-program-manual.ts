/** 프로그램 사용 설명. 공연·신청·회원 등 운영 DB의 기록과 독립적으로 버전 관리한다. */
export const PROGRAM_MANUAL_VERSION = "2026-11-29";
type ManualTopic = {
  title: string;
  keywords: string[];
  path: string;
  production?: boolean;
  summary: string;
  steps: string[];
};

const topics: ManualTopic[] = [
  { title: "운영 현황", keywords: ["운영 현황", "대시보드"], path: "/admin", summary: "새 신청과 공연 준비 현황에서 먼저 챙길 일을 확인해요.", steps: ["준비 항목을 누르면 해당 공연의 작업 화면으로 이동해요.", "상단 AI 도우미 버튼을 누르면 조회와 초안 작성을 부탁할 수 있어요."] },
  { title: "공연 관리와 휴지통", keywords: ["공연 관리", "공연 등록", "새 공연", "휴지통", "복구"], path: "/admin/productions", summary: "공연을 등록하고 준비 상태를 확인하는 곳이에요.", steps: ["공연 등록에서 기본정보를 입력하고 공연 작업을 열어요.", "삭제한 공연은 공연 휴지통에서 확인해요. 복구 전에 이름 등 겹치는 항목을 확인해 주세요."] },
  { title: "회원", keywords: ["회원", "배정", "멤버", "참여자", "배우", "스태프"], path: "/admin/members", summary: "회원을 찾고 참여할 공연과 역할을 연결해요.", steps: ["배정 대기 회원을 확인하거나 이름으로 찾아요.", "공연과 역할을 확인해 배정하고, 공연 안의 멤버·배역 배정 화면에서 세부 역할을 관리해요."] },
  { title: "공연 신청", keywords: ["공연 신청", "신청", "상담", "답변", "고객"], path: "/admin/inquiries", summary: "접수한 공연 신청을 검토하고 신청자와 상담해요.", steps: ["신청 목록에서 상태를 고르고 상세 내용을 열어요.", "공개 답변과 운영 메모를 구분해 작성해요. 채팅으로 만든 답변 초안도 내용과 대상을 확인한 뒤 전달해요.", "공연으로 연결한 신청은 해당 공연의 업무와 함께 확인할 수 있어요."] },
  { title: "공연 이야기", keywords: ["공연 이야기", "갤러리", "게시물", "유튜브"], path: "/admin/stories", summary: "공연을 소개하는 이미지·글·YouTube 영상을 등록하는 곳이에요.", steps: ["이야기를 작성하고 이미지와 내용을 채워요.", "공개 전에 미리보기로 확인해요. 공개 공연 이야기와 참여자용 공연 작업 자료는 구분해서 관리해요."] },
  { title: "사이트·약관 설정", keywords: ["사이트", "약관", "개인정보", "정책", "접수 설정"], path: "/admin/settings", summary: "사이트 공개 정보와 동의 문서를 관리해요.", steps: ["사이트 정보와 운영 연락처를 실제 운영 내용에 맞게 입력해요.", "약관은 초안·공개 상태와 시행일을 확인해요. 새 동의가 필요한 변경과 오타 수정을 구분해 처리해 주세요."] },
  { title: "자주 묻는 질문 관리", keywords: ["자주 묻는 질문", "FAQ", "faq"], path: "/admin/faq", summary: "방문자가 볼 공통 질문과 답변을 관리해요.", steps: ["카테고리와 질문·답변을 작성하고 공개 여부를 확인해요.", "개별 공연의 일정과 참여자 정보는 공통 FAQ 대신 해당 공연에서 안내해요."] },
  { title: "고객센터 문의", keywords: ["고객센터", "운영팀 문의", "문의"], path: "/admin/support", summary: "사이트 이용 중 들어온 문의를 확인해요.", steps: ["문의 내용을 확인하고 처리 상태를 관리해요.", "공연을 의뢰한 신청자와의 상담은 공연 신청 메뉴에서 이어가요."] },
  { title: "시스템 점검과 AI 연결", keywords: ["시스템", "AI", "ai", "모델", "API", "api", "저장소", "메일"], path: "/admin/system", summary: "데이터베이스·파일 저장소·메일·AI 연결 상태를 확인해요.", steps: ["시스템 점검에서 각 서비스 상태를 확인해요.", "AI 연결 설정에서는 Base URL·API Key·모델 ID를 입력하고 연결 확인 후 저장해요. 키는 대화에 붙여 넣지 마세요.", "연결 상태나 실제 적용 모델은 현재 시스템 점검 결과를 기준으로 확인해요."] },
  { title: "활동 기록", keywords: ["활동 기록", "이력", "로그"], path: "/admin/activity", summary: "관리 작업이 언제 처리됐는지 확인해요.", steps: ["기간과 작업 내용을 확인하며 필요한 기록을 찾아요.", "채팅 초안의 저장·발송 결과는 저장한 초안에서도 확인할 수 있어요."] },
  { title: "대본·자료", keywords: ["대본", "장면", "자료", "영상", "배경"], path: "/composition", production: true, summary: "공연의 대본과 장면, 연결할 자료를 준비해요.", steps: ["대본·자료에서 장면과 대본을 구성하고 자료를 연결해요.", "공연에서 사용하는 영상·배경 연결과 장면 순서를 확인한 뒤 큐시트를 준비해요."] },
  { title: "큐시트", keywords: ["큐시트", "큐", "타임시트"], path: "/cuesheet", production: true, summary: "공연 진행에 맞춰 음향·영상 등의 큐와 순서를 확인해요.", steps: ["장면에 연결한 자료와 큐 순서·시점을 확인해요.", "담당자가 진행 화면에서 사용할 내용을 맞추고 리허설에서 실제 재생을 확인해 주세요."] },
  { title: "일정과 리허설 참석", keywords: ["일정", "리허설", "참석", "미응답"], path: "/schedule", production: true, summary: "공연 일정과 참여자의 참석 응답을 관리해요.", steps: ["일정을 열어 시간과 참여 대상을 확인해요.", "채팅에서 리허설 참석 미응답자 조회와 안내 초안 작성을 부탁할 수 있어요.", "안내 발송과 일정 변경은 대상·내용을 확인한 뒤 실행해요."] },
  { title: "팀 게시판", keywords: ["게시판", "팀 소통", "공지", "소통"], path: "/board", production: true, summary: "공연팀이 공지와 작업 내용을 공유하는 곳이에요.", steps: ["공연을 연 뒤 팀 게시판에 내용을 남겨요.", "실제 일정은 일정 메뉴에도 등록해서 참여자가 참석 여부를 응답할 수 있게 해 주세요."] },
  { title: "개인 연습과 대본 읽기", keywords: ["개인 연습", "대본 읽기", "연습", "리딩"], path: "/live", production: true, summary: "참여자가 공연 대본을 읽고 개인 연습을 진행해요.", steps: ["공연 안에서 대본 읽기 또는 개인 연습을 열어요.", "대본·배역이 준비돼 있는지 확인하고 필요한 연습 기능을 사용해요."] },
  { title: "캐스팅과 준비 체크리스트", keywords: ["캐스팅", "배역", "체크리스트", "체크 리스트", "준비 항목"], path: "/checklist", production: true, summary: "공연의 준비 항목과 배역 배정을 확인해요.", steps: ["캐스팅에서 배역과 배우를 연결하고 준비 체크리스트에서 남은 일을 관리해요.", "실제 배정 인원이나 미완료 항목은 현재 공연의 준비 현황을 조회해 확인해요."] }
];

export function isProgramManualQuestion(question: string) {
  const howTo = /어떻게.{0,14}(?:사용|이용|쓰|써|등록|추가|설정|작성|배정|연결|열|수정|삭제|변경|보내)/.test(question);
  const instructions = howTo || /사용법|사용\s*방법|이용\s*방법|매뉴얼|메뉴얼|방법|절차|(?:기능|메뉴|프로그램).{0,8}(?:설명|안내)/.test(question);
  if (!instructions && /(?:초안|안내문|답변).{0,12}(?:작성|만들|써|보내|저장)|(?:발송|삭제|변경).{0,8}(?:해|줘)/.test(question)) return false;
  return howTo || /사용법|사용\s*방법|이용\s*방법|매뉴얼|메뉴얼|(?:메뉴|프로그램|화면).{0,18}(?:설명|안내|기능)|(?:등록|배정|복구|설정|작성|변경|보내는).{0,8}(?:방법|절차)/.test(question);
}

export function programManual(query: string, path: string, productionId?: string) {
  const question = query.normalize("NFC").toLowerCase();
  const ranked = topics.map(topic => ({ topic, score: topic.keywords.reduce((sum, keyword) => sum + (question.includes(keyword.toLowerCase()) ? keyword.length : 0), 0) }))
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score);
  const selected = ranked.length ? ranked.slice(0, 3).map(item => item.topic)
    : topics.filter(topic => topic.production ? Boolean(productionId && path.endsWith(topic.path)) : topic.path === path).slice(0, 1);
  const matching = selected.length ? selected : topics.filter(topic => !topic.production).slice(0, 6);
  return {
    title: "프로그램 사용 안내",
    source: { kind: "PROGRAM_MANUAL" as const, version: PROGRAM_MANUAL_VERSION },
    items: matching.map(topic => ({ label: topic.title, detail: [topic.summary, ...topic.steps.map((step, index) => `${index + 1}. ${step}`)].join("\n"),
      href: topic.production ? productionId ? `/app/p/${productionId}${topic.path}` : "/admin/productions" : topic.path }))
  };
}

export function programManualReply(query: string, path: string, productionId?: string) {
  const guidance = programManual(query, path, productionId);
  return { answer: guidance.items.map(item => item.label + " · " + item.detail.split("\n")[0]).join("\n"),
    draft: null, evidence: null, guidance, run: null };
}
