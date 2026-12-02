/** 프로그램 사용 설명. 공연·신청·회원 등 운영 DB의 기록과 독립적으로 버전 관리한다. */
export const PROGRAM_MANUAL_VERSION = "2026-12-02.3";
export type ManualTopic = {
  title: string;
  keywords: string[];
  path: string;
  production?: boolean;
  summary: string;
  steps: string[];
  source?: { kind: "PROGRAM_MANUAL" | "OPERATOR_MANUAL"; version?: string; publishedAt?: string };
};

export const topics: ManualTopic[] = [
  { title: "공연 준비 순서", keywords: ["공연 준비 순서", "공연 만들기", "공연 시작", "처음 공연"], path: "/admin/productions", summary: "공연 이름을 등록한 뒤 대본·자료, 멤버·배역, 일정, 큐시트 순서로 준비해요.", steps: ["공연 관리에서 공연 등록을 눌러 이름을 입력해요. 장소와 날짜는 정해진 뒤 추가해도 돼요.", "등록한 공연을 열고 대본·자료에서 대본과 장면을 준비해요.", "멤버 관리에서 배우와 스태프를 추가하고 배역 배정에서 배우와 배역을 연결해요.", "일정에 연습 시간과 장소, 참석자를 등록하고 일정 화면에서 참석 응답을 확인해요.", "큐시트에서 장면별 음향·영상과 실행 순서를 맞춰요.", "리허설에서 대본과 큐, 참석자를 함께 확인해요. 관객용 공연 소개는 내용을 확인한 뒤 별도로 게시해요."] },
  { title: "운영 현황", keywords: ["운영 현황", "대시보드"], path: "/admin", summary: "새 신청과 공연 준비 현황에서 먼저 챙길 일을 확인해요.", steps: ["준비 항목을 누르면 해당 공연의 작업 화면으로 이동해요.", "상단 AI 도우미 버튼을 누르면 조회와 초안 작성을 부탁할 수 있어요."] },
  { title: "공연 관리와 휴지통", keywords: ["공연 관리", "공연 등록", "새 공연", "휴지통", "복구"], path: "/admin/productions", summary: "공연을 등록하고 준비 상태를 확인해요.", steps: ["공연 등록에서 기본정보를 입력한 뒤 공연 작업을 열어요.", "삭제한 공연은 공연 휴지통에서 확인해요. 복구 전에 이름 등 겹치는 항목을 확인해 주세요."] },
  { title: "회원", keywords: ["회원", "배정", "멤버", "참여자", "배우", "스태프"], path: "/admin/members", summary: "배정 대기 회원을 확인하거나 이름으로 회원을 찾아 참여할 공연과 역할을 연결해요.", steps: ["공연과 역할을 확인해 배정하고 공연 안의 멤버·배역 배정 화면에서 세부 역할을 관리해요."] },
  { title: "공연 신청", keywords: ["공연 신청", "신청", "상담", "답변", "고객"], path: "/admin/inquiries", summary: "접수한 공연 신청을 검토하고 신청자와 상담해요.", steps: ["신청 목록에서 상태를 고르고 상세 내용을 열어요.", "공개 답변과 운영 메모를 구분해 작성해요. 채팅으로 만든 답변 초안도 내용과 대상을 확인한 뒤 전달해요.", "공연으로 연결한 신청은 해당 공연의 업무와 함께 확인할 수 있어요."] },
  { title: "공연 이야기", keywords: ["공연 이야기", "갤러리", "게시물", "유튜브"], path: "/admin/stories", summary: "공연을 소개할 이야기를 작성하고 이미지·글·YouTube 영상을 등록해 내용을 채워요.", steps: ["공개 전에 미리보기로 확인해요. 공개 공연 이야기와 참여자용 공연 작업 자료는 구분해서 관리해요."] },
  { title: "사이트·약관 설정", keywords: ["사이트", "약관", "개인정보", "정책", "접수 설정"], path: "/admin/settings", summary: "설정 메뉴의 사이트·약관 탭에서 사이트 공개 정보와 동의 문서를 관리해요.", steps: ["사이트 정보와 운영 연락처를 실제 운영 내용에 맞게 입력해요.", "약관은 초안·공개 상태와 시행일을 확인해요. 새 동의가 필요한 변경과 오타 수정을 구분해 처리해 주세요."] },
  { title: "자주 묻는 질문 관리", keywords: ["자주 묻는 질문", "FAQ", "faq"], path: "/admin/faq", summary: "방문자가 볼 공통 질문과 답변을 관리해요.", steps: ["카테고리와 질문·답변을 작성하고 공개 여부를 확인해요.", "개별 공연의 일정과 참여자 정보는 공통 FAQ 대신 해당 공연에서 안내해요."] },
  { title: "고객센터 문의", keywords: ["고객센터", "운영팀 문의", "문의"], path: "/admin/support", summary: "사이트 이용 중 들어온 문의 내용을 확인하고 처리 상태를 관리해요.", steps: ["공연을 의뢰한 신청자와의 상담은 공연 신청 메뉴에서 이어가요."] },
  { title: "시스템 점검", keywords: ["시스템", "연결 상태", "저장소", "메일"], path: "/admin/system", summary: "시스템 점검에서 데이터베이스·파일 저장소·메일·AI 등 각 서비스의 연결 상태를 확인해요.", steps: ["문제가 있는 항목의 안내를 보고 다시 점검해요. 연결 주소나 API Key를 바꾸는 작업은 담당자와 함께 진행해 주세요."] },
  { title: "AI 설정", keywords: ["AI 설정", "AI 연결", "ai", "모델", "API", "API Key", "연결 확인"], path: "/admin/system/ai", summary: "설정 메뉴의 AI 연결 탭에서 AI 서비스 주소와 모델을 설정하고 연결을 확인해요.", steps: ["서비스 주소, 모델 ID, API Key를 해당 항목에 입력해요. API Key는 채팅에 붙여 넣지 마세요.", "연결 확인 결과를 보고 저장해요. 저장하기 전까지 현재 AI 연결은 바뀌지 않아요.", "작업 지침과 도우미 안내, 메일 발송은 같은 설정 화면 위의 탭에서 바꿔요."] },
  { title: "AI 작업 지침", keywords: ["AI 작업 지침", "작업 지침", "추가 지침", "대본 분석 지침", "AI 지침"], path: "/admin/system/prompts", summary: "설정 메뉴의 AI 작업 지침 탭에서 대본 분석 등 AI 작업에 기관 맞춤 추가 지침을 적어요.", steps: ["기본 지침은 보안을 위해 화면에 표시되지 않아요. 추가 지침은 기본 지침 뒤에 붙고 응답 형식과 안전 규칙은 바꾸지 못해요.", "저장하면 다음 AI 작업부터 적용돼요. 바꾼 뒤에는 짧은 대본으로 AI 구성을 한 번 해 보고 결과를 확인해 주세요."] },
  { title: "도우미 안내·설정", keywords: ["도우미 설정", "도우미 안내", "운영 안내서", "안내서 게시", "매뉴얼 수정", "매뉴얼 업데이트", "응답 방식", "응대 참고사항"], path: "/admin/system/assistant", summary: "설정 메뉴의 도우미 안내 탭에서 기관의 운영 절차와 도우미의 응답 방식을 관리해요.", steps: ["응답 방식을 고르고 반복해서 안내할 업무 절차를 추가해요.", "초안 저장은 편집 내용을 보관해요. 안내서 게시를 눌러야 도우미가 새 답변에 참고해요.", "게시 후 새 질문으로 내용을 확인해 주세요. 이전 대화에는 당시 안내와 버전이 남아요."] },
  { title: "메일 발송 설정", keywords: ["메일 설정", "메일 발송", "메일 키", "발송 키", "Resend", "resend", "리센드", "인증 메일", "보내는 주소"], path: "/admin/system/mail", summary: "설정 메뉴의 메일 발송 탭에서 Resend API 키와 보내는 주소를 입력해 인증번호·안내 메일이 나가게 해요.", steps: ["resend.com에서 API 키를 만들고 보내는 도메인을 인증해요. 무료 요금제는 하루 100통, 한 달 3,000통까지예요(Resend 요금 안내 기준).", "보내는 주소와 API 키를 입력하고 테스트 메일 보내기로 내 이메일에 먼저 확인해요. API 키는 채팅에 붙여 넣지 마세요.", "메일 설정 저장을 누르면 다음 발송부터 적용돼요. 키는 암호화해 저장하고 다시 보여 주지 않아요."] },
  { title: "회원 이메일 변경", keywords: ["이메일 변경", "이메일 바꾸", "메일 주소 변경", "가입 이메일", "이메일 수정"], path: "/app/profile", summary: "회원이 내 정보 화면에서 스스로 이메일을 바꿔요. 새 이메일로 받은 인증번호를 입력해야 바뀌어요.", steps: ["회원이 내 정보의 이메일 변경에서 새 이메일과 현재 비밀번호를 입력하고 인증번호를 받아요.", "6자리 번호를 10분 안에 입력하면 바뀌고, 모든 기기의 로그인이 끊겨 새 이메일로 다시 로그인해야 해요. 예전 주소로는 변경 알림이 가요.", "로그인할 수 없는 회원은 본인 확인을 마친 뒤 회원 상세의 계정·보안에서 이메일 변경으로 대신 바꿔요. 변경 사유가 활동 기록에 남고 두 주소로 알림이 가요."] },
  { title: "활동 기록", keywords: ["활동 기록", "이력", "로그"], path: "/admin/activity", summary: "관리 작업이 언제 처리됐는지 확인해요.", steps: ["기간과 작업 내용을 보며 필요한 기록을 찾아요.", "채팅 초안의 저장·발송 결과는 저장한 초안에서도 확인할 수 있어요."] },
  { title: "대본 등록과 AI 장면 초안", keywords: ["대본 등록", "대본 올리기", "AI 장면 초안", "장면 초안", "AI로 장면", "AI 구성", "AI 초안", "초안 만들기", "직접 장면 작성"], path: "/composition", production: true, summary: "대본 등록은 대본 파일이나 붙여 넣은 글로 장면·배역·큐·예상 시간을 공연에 올리는 과정이고, 큐시트는 등록된 장면에 맞춰 음향·영상 큐를 짜는 화면이에요. 서로 다른 단계예요.", steps: ["대본 선택: 대본 파일(Word·PDF·Markdown·텍스트)을 올리거나 글을 붙여 넣어요. 큐시트 Word 파일을 함께 올리면 대본과 비교해요.", "AI로 장면 초안 만들기: AI가 대본을 읽고 장·장면·배역·큐·예상 시간 초안을 만들어요. 긴 대본은 몇 분 걸릴 수 있고, 대본 내용이 설정된 AI 공급자에게 전송돼요.", "직접 장면 작성하기: AI 없이 장면을 손으로 입력해요.", "초안 검토: 만들어진 초안을 확인하고 고쳐요. 이 단계에서는 공연에 아직 반영되지 않아요.", "공연에 반영: 확인한 초안을 저장하면 대본 읽기·개인 연습·큐시트에서 쓸 수 있어요."] },
  { title: "대본·자료", keywords: ["대본", "장면", "자료", "영상", "배경"], path: "/composition", production: true, summary: "대본·자료에서 공연의 대본과 장면을 구성하고 준비한 자료를 연결해요.", steps: ["공연에서 사용하는 영상·배경 연결과 장면 순서를 확인한 뒤 큐시트를 준비해요."] },
  { title: "큐시트", keywords: ["큐시트", "큐", "타임시트"], path: "/cuesheet", production: true, summary: "공연 진행에 맞춰 장면에 연결한 자료와 음향·영상 등의 큐를 확인해요. 큐 순서·시점도 함께 살펴요.", steps: ["큐시트는 대본 등록으로 만든 장면 위에서 큐를 정리하는 곳이에요. 대본과 장면을 먼저 등록해 주세요.", "담당자가 진행 화면에서 사용할 내용을 맞추고 리허설에서 실제 재생을 확인해 주세요."] },
  { title: "일정과 리허설 참석", keywords: ["일정", "리허설", "참석", "미응답"], path: "/schedule", production: true, summary: "공연 일정과 참여자의 참석 응답을 관리해요.", steps: ["일정을 열어 시간과 참여 대상을 확인해요.", "채팅에서 리허설 참석 미응답자 조회와 안내 초안 작성을 부탁할 수 있어요.", "안내 발송과 일정 변경은 대상·내용을 확인한 뒤 실행해요."] },
  { title: "팀 게시판", keywords: ["게시판", "팀 소통", "공지", "소통"], path: "/board", production: true, summary: "공연팀이 공지와 작업 내용을 공유하는 곳이에요.", steps: ["공연을 연 뒤 팀 게시판에 내용을 남겨요.", "실제 일정은 일정 메뉴에도 등록해서 참여자가 참석 여부를 응답할 수 있게 해 주세요."] },
  { title: "대본 읽기", keywords: ["대본 읽기", "대본 보기", "대본 인쇄", "글자 크기"], path: "/script", production: true, summary: "등록한 대본을 읽고 내 배역의 대사를 찾아요.", steps: ["공연 안에서 대본 읽기를 열고 읽을 대본이나 최신 장·막 구성을 선택해요.", "내 배역을 고르거나 검색으로 필요한 대사를 찾아요. 글자 크게 버튼으로 읽기 편한 크기로 바꿀 수 있어요.", "대본을 바꾸려면 대본·자료로 이동해요."] },
  { title: "개인 연습", keywords: ["개인 연습", "연습", "리딩", "장면 반복"], path: "/live", production: true, summary: "공연 대본을 보며 장면을 반복하고 개인 연습을 진행해요.", steps: ["공연 안에서 개인 연습을 열어요. 먼저 대본과 장면을 준비해 주세요.", "연습할 장면과 배역을 선택하고 재생·반복 기능으로 연습해요. 개인 메모와 연습 기록은 본인 계정에 남아요."] },
  { title: "배역 배정", keywords: ["캐스팅", "배역", "배역 배정", "배우 배정", "배역 합치기"], path: "/manage/casting", production: true, summary: "배역 배정에서 공연의 배역을 추가하고 배정할 배우를 선택해요.", steps: ["선택한 배우를 배역 카드에 배정해요. 한 배역에 여러 배우를 배정할 수 있어요.", "목록에 배우가 없으면 공연 멤버로 먼저 추가해 주세요. 공연 참여와 배역 배정은 따로 관리해요."] },
  { title: "준비 체크리스트", keywords: ["체크리스트", "체크 리스트", "준비 항목"], path: "/checklist", production: true, summary: "공연에서 해야 할 일을 준비 체크리스트에 적어요.", steps: ["작업별 완료 여부를 확인하고 완료한 항목을 표시해요.", "체크리스트의 완료 표시와 대본·배역·일정의 실제 등록 상태는 각각 확인해 주세요."] },
  { title: "공연 멤버 관리", keywords: ["공연 멤버", "멤버 관리", "직무", "멤버 추가", "이메일 초대"], path: "/manage/members", production: true, summary: "공연에 참여할 멤버를 추가하고 역할과 담당 직무를 정해요.", steps: ["멤버 관리에서 기존 회원을 찾거나 이메일로 초대해요.", "배우·스태프 등 공연 역할을 정하고 필요한 담당 직무를 지정해요.", "나중에 합류한 멤버는 해당 일정의 참석자에도 추가해 주세요. 배역은 배역 배정에서 따로 정해요."] },
  { title: "배우·스태프 모집", keywords: ["모집", "배우 모집", "스태프 모집", "지원서", "지원자", "정원"], path: "/manage/recruitment", production: true, summary: "배우와 스태프 모집을 게시하고 지원서를 검토해요.", steps: ["새 모집 작성에서 필요한 자리와 정원, 참여 조건을 입력해요.", "초안을 저장하고 내용을 확인한 뒤 모집을 게시해요.", "지원서를 검토해 승인하면 공연팀에 연결돼요. 배역과 담당 직무는 별도로 정해 주세요."] },
  { title: "공연 설정과 관객용 소개", keywords: ["공연 설정", "관객용 소개", "공연 소개", "포스터", "공연 게시"], path: "/manage/settings", production: true, summary: "공연 기본정보를 고치고 관객에게 보여 줄 소개를 준비해요.", steps: ["공연 설정에서 이름과 장소 등 기본정보를 확인해요.", "관객용 소개의 글과 포스터를 준비하고 초안을 저장해요.", "초안 저장만으로 공개되지는 않아요. 공개할 내용을 확인한 뒤 별도로 게시해요."] }
];

function isGettingStartedQuestion(question: string) {
  return /(?:공연|리딩뮤지컬).{0,12}(?:만들|시작|등록).{0,8}(?:려면|려는데|순서|절차|방법)|(?:공연|리딩뮤지컬).{0,8}(?:등록|시작|만들기)(?:은|는|을|를)?\s*(?:어디|어떻게|뭐부터|무엇부터)|공연.{0,8}준비.{0,8}(?:순서|절차|방법)|처음(?:인데|이라(?:서)?|이에요|이야|입니다).{0,12}(?:뭐|뭘|무엇|어디|어떻게)/u.test(question);
}

const CONCEPT_WORDS = /다른가|다른\s*(?:건가|거야|거예요|점)|차이|뭔가|뭐야|뭐예요|뭔데|뭐지|무엇인가|무슨\s*(?:뜻|기능|역할)|어떤\s*(?:기능|역할)|뭐\s*하는|역할이/u;
const FEATURE_TERMS = /큐시트|대본\s*(?:등록|읽기|올리기)|장면\s*초안|AI\s*(?:장면|구성|초안)|배역\s*배정|개인\s*연습|체크리스트|공연\s*멤버|모집|관객용\s*소개|공연\s*이야기|도우미\s*안내/iu;
function isFeatureConceptQuestion(question: string) {
  return CONCEPT_WORDS.test(question) && FEATURE_TERMS.test(question) && !/조회|몇\s*(?:명|개|건)|누구|누가|바꿔|옮겨|미뤄/.test(question);
}

export function isProgramManualQuestion(question: string) {
  question = question.normalize("NFC");
  const howTo = /어떻게.{0,14}(?:사용|이용|쓰|써|등록|추가|설정|작성|배정|연결|열|수정|삭제|변경|보내)/.test(question);
  const instructions = howTo || /사용법|사용\s*방법|이용\s*방법|매뉴얼|메뉴얼|방법|절차|(?:기능|메뉴|프로그램).{0,8}(?:설명|안내)/.test(question);
  // "방법 말고 바꿔 줘"는 사용 안내가 아니라 실제 변경 검토 요청이다.
  if (/(?:방법|절차|사용법|설명|안내).{0,6}(?:말고|대신|빼고|아니라)/.test(question) &&
      /바꿔|옮겨|미뤄|당겨|(?:등록|저장|수정|변경|삭제|발송|전송).{0,4}(?:해|줘)|보내\s*줘/.test(question)) return false;
  // "A와 B는 다른가?", "AI 장면 초안은 뭔가?"처럼 기능의 뜻·차이를 묻는 질문도 사용 안내로 답한다.
  if (isFeatureConceptQuestion(question)) return true;
  if (!instructions && /조회|찾아|보여|몇\s*(?:명|개|건)|언제|누구|누가/.test(question)) return false;
  if (!instructions && /(?:초안|안내문|답변).{0,12}(?:작성|만들|써|보내|저장)|(?:발송|삭제|변경).{0,8}(?:해|줘)/.test(question)) return false;
  return isGettingStartedQuestion(question) || howTo || /사용법|사용\s*방법|이용\s*방법|매뉴얼|메뉴얼|(?:메뉴|프로그램|화면).{0,18}(?:설명|안내|기능)|(?:등록|배정|복구|설정|작성|변경|보내는|연습|모집|배역|체크리스트|대본).{0,8}(?:방법|절차)/.test(question);
}

/** 질문과 직접 맞는 안내 항목이 있는지. 없으면 programManual이 현재 화면 기준 기본 항목을 돌려주므로 구분이 필요하다. */
export function hasManualMatch(query: string, supplementalTopics: ManualTopic[] = []) {
  const question = query.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  return [...topics, ...supplementalTopics].some(topic => topic.keywords.some(keyword => {
    const compact = keyword.normalize("NFC").toLowerCase().replace(/\s+/g, "");
    // 한 글자 이하와 "ai" 같은 짧은 키워드는 우연히 걸리기 쉬워 직접 일치로 보지 않는다.
    return compact.length >= 3 && question.includes(compact);
  }));
}

export function programManual(query: string, path: string, productionId?: string, supplementalTopics: ManualTopic[] = []) {
  const compact = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, "");
  const question = compact(query);
  const available = [...topics, ...supplementalTopics];
  const gettingStarted = isGettingStartedQuestion(query.normalize("NFC"));
  const ranked = available.map(topic => {
    const matches = topic.keywords.map(compact).filter(keyword => keyword && question.includes(keyword));
    const longest = Math.max(0, ...matches.map(keyword => keyword.length));
    return { topic, score: matches.reduce((sum, keyword) => sum + keyword.length, 0) + longest * longest +
      (gettingStarted && topic.title === "공연 준비 순서" ? 1000 : 0) };
  })
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score);
  const selected = ranked.length ? ranked.slice(0, gettingStarted ? 1 : 3).map(item => item.topic)
    : available.filter(topic => topic.production ? Boolean(productionId && path.replace(/\/$/, "").endsWith(topic.path)) : topic.path === path.replace(/\/$/, "")).slice(0, 1);
  const matching = selected.length ? selected : available.filter(topic => !topic.production).slice(0, 6);
  return {
    title: "프로그램 사용 안내",
    source: { kind: "PROGRAM_MANUAL" as const, version: PROGRAM_MANUAL_VERSION },
    items: matching.map(topic => ({ label: topic.title, detail: [topic.summary, ...topic.steps.map((step, index) => `${index + 1}. ${step}`)].join("\n"),
      href: topic.production ? productionId ? `/app/p/${productionId}${topic.path}` : "/admin/productions" : topic.path,
      ...(topic.source ? { source: topic.source } : {}) }))
  };
}

export function programManualReply(query: string, path: string, productionId?: string, supplementalTopics: ManualTopic[] = []) {
  const guidance = programManual(query, path, productionId, supplementalTopics);
  return { answer: guidance.items.map(item => item.label + " · " + item.detail.split("\n")[0]).join("\n"),
    draft: null, evidence: null, guidance, run: null };
}
