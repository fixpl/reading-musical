# 리딩뮤지컬 고객사 인계 점검

기준일: 2026-11-30. 대상은 `backend/`, `frontend/`, 공용 검사 도구와 운영 문서다. 이번 문서는 로컬 인계 후보의 구현·검증 결과이며 운영 배포 완료 보고서는 아니다.

## 인계 후보와 적용 범위

관리자 전용 코파일럿, 게시형 운영 안내서, 큰 글씨와 좁은 화면의 사용성, 회원 검색의 공개 범위, 비밀번호 동시 변경, AI 연결 점검을 보완했다. 프로그램 사용법과 실제 공연 기록을 구분하고, 운영자가 확인한 뒤 저장·발송하도록 기존 업무 흐름에 연결했다.

- 작업 브랜치: `chore/consolidate-2026-10`.
- 시작 HEAD: `74e7482`. 시작 작업 트리는 깨끗했으며 이전 20차까지의 변경은 이 기준에 포함돼 있었다.
- 시작 보존 snapshot: `6698a7714f7d2e1de55809f6b7f8264a24ba0bff`.
- 이번 변경은 작업 트리에 있으며 commit·push·운영 배포를 수행하지 않았다.
- 새 DB schema나 migration은 만들지 않았다. 실제 환경 파일, 공유 개발 DB, 운영 DB·스토리지·메일 설정을 변경하지 않았다.
- 기능 검증에는 임시 PostgreSQL 16, 로컬 API·웹·AI 작업기, 합성 AI 응답과 JSON 메일을 사용했다. 임시 DB 컨테이너는 검증 종료 후 정리했다.

문서와 기능·권한·데이터 흐름을 대조해 점검했다. 아래에 적은 여정은 실행으로 확인했으며, 모든 코드 줄이나 모든 브라우저·장애 상황을 실행 검증했다는 의미는 아니다.

## 코파일럿의 역할과 구조

채팅과 운영 안내 설정은 운영 관리자 `SUPER_ADMIN`만 사용한다. 일반 회원, 배우·스태프, 단체 관리자 `ORG_ADMIN`은 사용할 수 없다. 관리자별 대화·저장 업무를 분리하고 타 관리자의 대화는 조회하지 못한다.

```mermaid
flowchart TD
    A[운영 관리자 질문] --> B[서버 권한·대화 소유권 확인]
    B --> C{질문의 종류}
    C -->|사용 방법·게시한 운영 절차| D[기본 사용 안내 + 게시본 검색]
    C -->|현재 화면의 할 일·지원 기능| E[서버 기록으로 즉답]
    C -->|초안 작성·복잡한 업무| F[대기열 → 전용 AI 답변 작업기]
    F --> G[권한 내 조회 도구·입력 마스킹·추가 질문]
    D --> H[출처·버전을 표시한 답변]
    E --> H
    G --> H
    H --> I[운영자가 대상·내용 확인]
    I --> J[기존 업무 화면에서 저장·게시·발송]
```

기본 사용 안내는 `backend/src/admin/assistant-program-manual.ts`의 28개 주제와 `2026-12-02.3` 버전으로 관리한다. 공연 등록부터 대본·멤버·배역·일정·큐시트·관객용 소개까지 준비 순서를 안내하고 현재 메뉴로 연결한다. 프로그램 기능이 바뀌면 해당 코드와 회귀 테스트, [운영자 안내서](OPERATOR_GUIDE.md)를 함께 갱신한다.

운영 기록 조회와 사용법 질문은 구분한다. 예를 들어 “리허설 준비물은 뭐예요?”는 안내서를 찾고, “리허설 미응답자는 누구야?”와 “일정을 저녁 7시로 옮겨 줘”는 실제 조회·변경 검토 흐름으로 보낸다. 공연·일정·시간이 불명확할 때는 서버가 허용한 추가 질문으로 대상을 좁힌다.

모델에는 쓰기 도구를 제공하지 않는다. 초안·검토 결과를 확인한 뒤 실제 업무 API와 확인 화면으로 진행한다. 모델이 실제로 하지 않은 저장·발송·변경을 완료했다고 말하는 문장은 가드로 걸러낸다. 이 가드는 자연어의 모든 변형에 대한 형식적 보증은 아니므로 새 업무 동사를 추가할 때 회귀 입력도 함께 관리한다.

질문·이전 대화·게시된 응대 참고사항·조회 결과가 모델 입력에 들어갈 때 `modelText`를 적용한다. 이메일·전화·인증번호·UUID와 API 키·인증 헤더·토큰·연결 문자열 등 알려진 비밀 형식을 가린다. 운영 안내는 권한이나 시스템 규칙을 바꾸는 명령으로 취급하지 않는다. 마스킹은 보조 보호이며 운영자는 비밀값을 채팅이나 안내서에 넣지 않는다.

## 운영 안내·모델 설정

새 메뉴 **도우미 안내·설정**은 `/admin/system/assistant`에서 연다. 기관 이름, 응답 방식, 응대 참고사항, 검색어·요약·단계·연결 화면을 가진 안내 항목을 관리한다.

| 동작 | 적용 결과 |
| --- | --- |
| 초안 저장 | 편집 내용을 보관하며 현재 도우미 답변에는 적용하지 않는다. |
| 안내서 게시 | 확인창에서 검토한 초안을 새 게시 버전으로 적용한다. |
| 게시 후 초안 수정 | 다음 게시 전까지 기존 게시본을 유지한다. |
| 차근차근 안내 | 안내 항목과 할 일을 순서대로 보여 준다. |
| 핵심부터 안내 | 가장 가까운 항목을 먼저 보여 주고 전체 안내 순서는 펼쳐서 읽는다. |
| 다른 관리자가 먼저 저장 | `409` 충돌로 알리고 내 입력을 보존한다. 최신 상태를 확인해 비교한 뒤 저장한다. |

저장소는 기존 `system_settings`의 `assistant.knowledge`다. `{schemaVersion, revision, draft, published}`를 보관하고 게시본에는 버전·게시 시각을 남긴다. JSON 전체 크기는 UTF-8 24,000 bytes, 안내 항목은 24개, 각 항목의 검색어·단계는 12개까지다. 알 수 없는 필드, 잘못된 경로, 빈 안내 단계와 손상된 저장 문서를 거부한다. 링크는 허용한 내부 화면만 선택할 수 있다.

`GET`·`PUT /api/v1/admin/assistant-settings`, `POST /api/v1/admin/assistant-settings/publish`는 관리자 인증과 `no-store`를 적용한다. revision 비교와 감사 기록은 같은 transaction에서 처리한다. 활동 기록에는 revision·항목 수·게시 버전을 남기고 안내 원문이나 응대 참고사항은 복제하지 않는다. 답변은 당시 참조한 게시 버전을 보존한다. DB 백업에는 초안과 게시본을 모두 포함한다.

**AI 연결 설정** `/admin/system/ai`는 공급자 주소·모델 ID·API 키를 관리하는 별도 화면이다. 프로그램 안내를 고치는 화면과 모델 연결을 바꾸는 화면의 역할을 설명했다. 연결 확인은 실제 공연 자료 없이 기본 응답, 도구 호출, 구조화 답변을 점검하고 세 결과를 각각 표시한다. 일반 공급자는 실제 하네스와 같은 Chat Completions 경로, Terra는 Responses 경로를 사용한다. 공급자의 오류 본문이나 키는 사용자 화면에 노출하지 않는다.

모델 프롬프트는 `backend/src/ai/harness/skills/production-operations/SKILL.md`에 있다. 허용된 추가 질문 형식, 게시 안내의 낮은 신뢰 수준, 응답 방식, 조회 사실과 안내의 구분을 명시했다. 실제 쓰기 권한·도구 호출 한도·대상 검사는 서버 코드가 강제한다.

## 화면과 한글 문구

기존 브랜드 색상과 메뉴 체계 안에서 관리자 업무를 보완했다.

- 채팅은 큰 글씨를 기본으로 하고 계정별 선택을 보존한다. 이전 대화·새 대화·큰 글씨·보내기를 글자로 표시한다.
- 현재 화면에 맞는 예시 질문으로 시작할 수 있다. 이미 질문을 쓰는 동안에는 예시로 입력을 덮어쓰지 않는다.
- 기본 사용 안내, 고객사 게시 안내, 실제 조회 기록을 구분해 표시하고 안내에는 출처·버전과 화면 열기를 제공한다.
- 모바일과 데스크톱을 오간 뒤 창이 닫히지 않는 history 상태를 수정했다. 새로고침으로 복원된 창을 닫아도 이전 업무 화면으로 이동하지 않는다.
- 320px 화면에서 글자를 200%로 키웠을 때 대화 영역이 0px로 줄어드는 문제를 수정했다. 전체 창을 스크롤해 답변·입력·전송에 접근할 수 있다.
- 긴 확인창은 내부 스크롤과 버튼 줄바꿈을 제공한다. 공연 기본정보의 미저장 이탈과 저장 중 덮어쓰기를 방지한다.
- 회원 전환·창 닫기·요청 종료 시 임시 비밀번호 상태를 정리하고 지연 응답을 원래 대상에 결합한다.

`humanize-korean`의 진단·독립 윤문·최종 검수를 실제 실행했다. 기본 안내 23개 주제의 요약과 단계를 대조해 메뉴·조건·공개 범위를 보존했다. heavy 경로의 최종 변경률은 5.14%, 등급 B, 자체 검증 6/6, 게이트 exit 0이다. 이는 문체와 원문 의미 보존의 검사 결과이며 사용자 이해도 조사나 “AI 문체가 전혀 없음”의 보증은 아니다. 이후 추가한 도우미 설정 주제는 별도 구현 검토와 브라우저 여정에서 확인했다.

고령 사용자의 글자 확대와 명확한 조작을 고려한 근거는 [W3C의 고령 사용자 접근성 안내](https://www.w3.org/WAI/older-users/developing/)를 참고했다. 이번 검증 범위는 아래 화면 검사이며 전체 WCAG 적합성 인증은 수행하지 않았다.

## 권한·동시성 보완

회원 검색은 조직이 없는 `ORG_ADMIN`의 전역 검색을 차단한다. 다른 조직 공연을 검색할 때는 실제 제작자 멤버십을 확인하고 삭제 공연은 거부한다. 프로필은 기존 공개 projector를 사용해 직무와 음역만 제공하며 개인 설정과 비공개 값으로 검색 결과를 추론하지 못하게 했다. 연락처 공개 범위도 서버에서 적용한다.

비밀번호 복구·변경은 읽은 passwordHash와 계정 상태를 조건으로 CAS 갱신한다. 동일 복구 링크를 동시에 사용해도 한 요청만 성공하며, 실패한 요청이 성공한 비밀번호를 덮어쓰거나 세션을 철회하지 못한다. 로그인은 검증한 passwordHash·email·ACTIVE 상태를 실제 UPDATE로 다시 확인하고 새 refresh session까지 같은 transaction에서 생성한다. 가입과 비밀번호 변경도 해당 사용자 쓰기와 세션 생성을 같은 transaction에 묶었다. 서명이 늦은 요청이 이후 성공한 복구 뒤에 refresh session을 다시 만드는 경합을 차단하고, 세션 저장 실패 시 앞선 변경도 되돌린다. 관리자 회원 화면의 비밀값과 공연 설정의 저장 응답은 대상·session·요청 세대가 일치할 때만 반영한다.

여기서 세션 철회는 refresh session을 대상으로 한다. 현재 access JWT는 세션 ID를 담지 않으며 계정 ACTIVE 상태를 검사한다. 이미 발급된 access JWT는 설정한 만료까지 유효할 수 있다(`JWT_ACCESS_EXPIRES_IN` 기본 15분). 이번 수정은 즉시 access JWT 무효화나 WebSocket 인증 구조 변경을 포함하지 않는다. 지연 서명과 transaction 순서의 신규 회귀는 실제 bcrypt·JWT와 모의 transaction으로 검증했으며, PostgreSQL row lock의 모든 조합을 실제 실행한 것은 아니다.

## 검증 결과

호스트 검사 환경은 Node.js 22.16.0, PostgreSQL 16, Playwright의 Chromium이다. 컨테이너는 Linux/arm64·Node.js 22.23.5다. 기존 회귀 assertion은 유지했다. 화면 변경에 맞게 오래된 smoke selector를 갱신했으며, 거짓 완료를 허용하던 가드 기대값은 차단 계약으로 강화했다.

| 검사 | 결과와 범위 |
| --- | --- |
| `npm run check` | PASS. backend 검사와 Svelte 검사 오류 0·경고 0. |
| `npm run test` | PASS. Jest 113 suites·1,283 tests와 Node 회귀 274 tests. |
| `npm run build` | PASS. backend와 frontend production build. |
| Docker build | API·메일 worker·AI worker·웹 4개 target PASS. 모두 비특권 사용자이며 worker의 HTTP healthcheck는 비활성화된다. |
| 컨테이너 실행 확인 | 외부 네트워크 없이 웹 로그인 HTTP 200·한국어 렌더링, backend의 compiled entrypoint 3개·Prisma import·마스킹·완료 가드를 확인했다. 운영 DB에 연결한 image 실행 검증은 아니다. |
| 공식 Svelte MCP | 변경 컴포넌트 autofixer issues 0. 일반 권고와 전체 제품 접근성 검증은 구분한다. |
| 격리 MVP 전체 여정 | PASS. 가입·인증·초대·모집 승인·일정·리딩·게시판·알림·대본·포스터·공개/비공개·AI 설정·worker·세션·복구. |
| 운영 안내·채팅 | 10개 검사 묶음 PASS. 권한, 잘못된 입력, CAS, 초안/게시, 출처·버전, 재게시, 계정 소유권과 UI. |
| 실제 로컬 API 보안 | 7개 검사 묶음 PASS. 조직 없는 관리자 검색, 제작자 프로필 공개 범위, 비공개 값 검색, 임시 fixture 복원, 복구 링크 동시성·재사용·암호 일치. |
| 반응형·확대 | 320·390·1440px 가로 넘침 0. 320px/root font 200%에서 대화 영역 384px와 주요 조작의 접근 가능 상태 확인. 주요 버튼 최소 44px. |
| lockfile 새 설치 | backend 820개·frontend 224개 설치 PASS. 별도 임시 디렉터리에서 `npm ci --ignore-scripts --no-audit --no-fund`; lifecycle과 새 설치 전체 런타임 검증은 포함하지 않는다. |
| 변경 형식 | `git diff --check` PASS. schema·실제 환경 파일 변경 없음. |

빌드는 성공했지만 생성된 SSR 산출물에서 외부 모듈의 `try_get_request_store` unused import 경고가 남는다. Svelte 검사 경고 0과 이 빌드 경고는 구분한다.

주요 실행 명령은 저장소 루트의 `npm run check`, `npm run test`, `npm run build`, `npm run qa:release:full`이다. 전체 여정에는 Docker와 해당 Playwright 버전의 Chromium이 필요하다. 브라우저가 없는 환경에서는 Playwright의 `npx playwright install chromium`으로 준비한다. 이번 검증은 프로젝트의 `.local-dev/playwright-browsers`에 설치한 브라우저를 사용했다.

검증 증거는 로컬 `artifacts/customer-handoff-2026-11-30/`에 있다. `quality-gates.json`, `assistant-browser-verification.json`, `handoff-security-verification.json`, `independent-review.json`, `container-verification.json`, `dependency-audit.json`, `clean-install.json`, 최종 MVP 로그와 화면 4장이 포함된다. 전체 품질 로그는 `.local-dev/handoff-*-{check,test,build}.log`, 한글 윤문 근거는 `_workspace/2026-11-30-001-8c5b/`에 있다. 이 디렉터리는 기존 정책에 따라 Git에서 제외된다. 소스만 전달하면 검증 원본이 자동 포함되지 않으므로 이 보고서와 원본 증거의 전달 범위를 구분한다.

## 의존성 점검

2026-11-30의 `npm audit` 결과는 패키지 경고 수이며 독립적인 취약점 개수나 실제 악용 가능성의 증명과 다르다. `--omit=dev`는 manifest 분류 기준이다. frontend에서 빌드에 포함하는 UI 라이브러리 일부도 devDependencies에 있으므로 전체 감사 결과를 함께 기록했다.

| 범위 | 수정 전 | 수정 후 |
| --- | --- | --- |
| backend production | 21개: Critical 1·High 14·Moderate 6 | 0개 |
| frontend production | 9개: High 7·Moderate 1·Low 1 | 2개: High 1·Low 1 |
| backend 개발 도구 포함 | 최종 감사와 비교 가능한 시작 집계 없음 | 19개: Moderate 19, Critical·High 0 |
| frontend 개발 도구 포함 | 최종 감사와 비교 가능한 시작 집계 없음 | 5개: High 1·Low 4 |

HTTP·Socket.IO·XML·메일·SvelteKit 2의 호환 패치와 lockfile을 갱신했다. Prisma CLI·client·adapter는 7.10.1로 일치시켰다. `@prisma/config`의 `effect:3.22.1`, SvelteKit의 `cookie:0.7.2`는 보안 수정 override다. 개발 도구의 `brace-expansion` 1.x도 1.1.22로 갱신했다. 다음 상위 라이브러리 갱신 때 override 제거 가능 여부를 재검토한다.

Nodemailer는 [10.6.2 변경 내역](https://github.com/nodemailer/nodemailer/blob/v10.6.2/CHANGELOG.md)의 Node.js 20 이상 요구 사항과 module 호환을 확인하고 갱신했다. 현재 Node.js 22에서 JSON transport·한국어 메일 헤더와 전체 회귀를 확인했다. 실제 외부 SMTP 실수신은 확인하지 않았다. [proxy-addr 권고](https://github.com/advisories/GHSA-jqcg-44mw-7w3h), [Socket.IO parser 권고](https://github.com/advisories/GHSA-2m8v-j782-fhvr), [Effect 권고](https://github.com/advisories/GHSA-7589-6fvf-x4pw)도 설치 버전과 대조했다.

남은 frontend High는 [SvelteKit remote functions 권고](https://github.com/advisories/GHSA-3r8g-jcqq-3p5j)와 관련한다. 공식 권고는 experimental remote functions와 `form`·`query`·`command` 사용을 조건으로 명시한다. 현재 소스는 이를 사용하지 않으며 `kit.experimental.remoteFunctions=false`로 비활성화했다. `query.batch` 관련 항목도 같은 비활성 기능 범위다. Low의 enhanced form submission·prerender 사용도 발견하지 못했다. 이 확인으로 경고 자체가 없어지거나 다른 취약점 가능성이 배제되는 것은 아니다.

SvelteKit 3·adapter 6 전환과 개발 도구의 Jest/Nest CLI·glob/minimatch 계열 경고 해소는 별도 호환성 검증이 필요하다. `npm audit fix --force`나 자동 major 전환은 수행하지 않았다. 새 배포 후보를 확정할 때 같은 lockfile로 다시 감사한다.

## 운영 적용 전에 남은 확인

다음은 로컬 구현 완료와 별개인 실제 운영 확인이다.

1. **후보 확정과 배포:** 검토한 소스의 commit·CI를 확정하고 API·웹·메일 worker·AI 답변 worker를 같은 revision으로 배포한다. 이번에는 Dockerfile의 전용 `assistant-worker` target과 실행 문서를 맞추고 4개 target의 로컬 Linux/arm64 image를 빌드했다. image push·실제 서버 배포·다른 CPU architecture 검증은 수행하지 않았다. 배포 후 질문 접수→worker 처리→답변 저장과 재시작 시 임대 복구를 확인한다.
2. **실제 AI 연결:** 운영 공급자와 모델에서 세 단계 연결 확인을 실행하고, 고객사의 대표 질문으로 답변 품질을 검토한다. 이번 실제 모델 경로 검증은 합성 provider이며 공급자의 실제 모델 품질·지연·과금은 측정하지 않았다.
3. **가입·메일·보관 정책:** 기존 B-109의 실제 시행 문서 게시, 승인된 수신자의 가입·복구 메일 실수신, worker와 가입 인증 파기 예약을 확인한다. 로컬 QA의 정책 게시와 JSON 메일을 운영 완료로 계산하지 않는다.
4. **스토리지·백업·복구:** 운영 R2 이미지 업로드·공개 철회·CORS와 DB 백업/복원을 확인한다. 이번 로컬 포스터 여정은 외부 R2 장애나 운영 객체 권한을 검증하지 않는다.
5. **실사용 화면:** 고객사가 사용할 실제 휴대전화·태블릿·브라우저에서 공연 등록과 도우미 질문을 진행한다. 실제 마이크 인식·음성 품질, screen reader 전체 탐색, 고령 운영자의 사용성 관찰은 이번 자동 검증에 포함되지 않는다.

운영자의 기본 업무 순서는 [운영자 안내서](OPERATOR_GUIDE.md), 배포·장애·백업 절차는 [사이트 운영 안내](SITE_OPERATIONS.md), 기존 미결정 기능은 [백로그](BACKLOG.md)에서 이어간다.
