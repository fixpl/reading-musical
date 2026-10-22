# 개선 백로그

`/fix-cycle`이 관리한다. 카드 형식과 처리 순서는 `.claude/skills/fix-cycle/SKILL.md` 참조. 경로 앞 `FE/` = `frontend/src/`, `BE/` = `backend/src/`.

## TODO

3차 사이클 요청 범위 B-39~B-60은 모두 완료했어요. 아래 보류 항목은 이번 사이클에서 제외한 별도 결정·큰 작업이에요.

4차 사이클 — UI 표준화 (근거: `docs/reports/planner-review-2026-10-23.md` 3·4절, 보고서 5절 1번). 경로 앞 FE/ = `frontend/src/`. 순서: B-61·B-62 병렬 → B-63. 이번 사이클은 **표준 컴포넌트 신설과 시범 적용**까지이고, 화면 전수 치환은 다음 사이클이다. 동작·API·라우트는 바꾸지 않는다.

**상태 2026-10-23: B-61·B-62·B-63 구현 완료(미커밋).** 게이트: `npm run check` PASS, `npm run test` PASS(61 suites / 514 tests + 회귀 스크립트, confirm-dialog·ui-standard 포함). 지휘자 확인: `backend/src/site/admin-ui.spec.ts`가 옛 ConfirmAction 본문을 문자열로 검사해 실패 → ui/confirm-dialog 기준으로 수정. Storybook: 브라우저에서 스토리 46개 전수 렌더 확인(중첩 버튼·오류 화면 0건; "처음부터 열려 있어요(모바일)" 다이얼로그 스토리는 포털 렌더라 root가 비어 보이는 것이 정상). 스토리 본문이 meta `component`로 감싸이는 결함을 발견해 children 스토리 30개에 `asChild`를 붙여 수정. 남은 확인: 체크리스트 삭제 확인창이 편집 Dialog 위에서 포커스·겹침이 정상인지 브라우저 확인, `admin/members/[id]` h1 안 배지가 제목 이름에 섞이는 점(배지를 h1 밖으로), 화면 전수 치환(raw button/select/checkbox/table 교체, `window.confirm` 28곳, 해요체 407줄)은 다음 사이클.

### B-61 [high] ConfirmDialog 승격 + Button `touch` 크기
- 위치: `FE/lib/components/admin/ConfirmAction.svelte`(bits-ui AlertDialog 직접 사용, admin 6개 화면: inquiries/[id], support, settings, faq, members/[id], productions), `FE/lib/components/ui/button/button.svelte`, `FE/routes/app/p/[pid]/checklist/+page.svelte:70,97`(`window.prompt` 2곳)
- 결함: 삭제 확인이 화면마다 `window.confirm`(28곳)·`window.prompt`(2곳)·admin 전용 컴포넌트로 흩어져 있고, 사유 입력이 필요한 흐름은 prompt라 모바일에서 투박하고 빈 값/취소 구분이 안 된다. Button `sm`(28px)·`icon`(32px)을 override 없이 쓰는 곳이 101곳이라 모바일 터치 영역이 44px에 못 미친다.
- 수정: (1) `FE/lib/components/ui/confirm-dialog/`(index.ts + confirm-dialog.svelte)를 신설. 기존 `ConfirmAction`의 `ask(message, heading, acceptLabel): Promise<boolean>` API를 그대로 유지하고, 옵션으로 `ask({ title, description, confirmLabel, destructive?, reason?: { label, required, placeholder } })` 형태를 추가해 Textarea로 사유를 받으면 `Promise<{ confirmed: boolean; reason?: string }>`를 돌려준다(기존 시그니처 호출은 boolean 유지 — 오버로드). 스타일은 `ui/dialog` 규칙(토큰 색, 닫기 라벨 "닫기")을 따른다. `admin/ConfirmAction.svelte`는 새 컴포넌트를 re-export하는 얇은 래퍼로 바꿔 admin 6개 화면의 import가 깨지지 않게 한다. (2) checklist의 `window.prompt` 2곳을 사유 필수 ConfirmDialog로 교체(문구는 기존 그대로 ~해요체, 반려·삭제 동작·API 호출 순서 불변). (3) Button에 `size="touch"`(`h-11 px-4 text-sm`)와 `"icon-touch"`(`size-11`)를 추가. 기존 크기·기본값은 바꾸지 않는다.
- 완료: svelte-check 통과, admin 6개 화면 import 무변경으로 컴파일, checklist에서 `window.prompt` 0건, `tests/smoke`에 `confirm-dialog-contract.cjs`(ask API·reason 옵션·ConfirmAction re-export·Button touch 크기 존재 확인, 기존 `*-contract.cjs` 방식)를 추가하고 `tests/run-quality.cjs` 목록에 등록.

### B-62 [med] 페이지·상태 공통 컴포넌트 신설과 시범 적용
- 위치: `FE/lib/components/ui/`(신규), 시범 적용 `FE/routes/app/schedule/+page.svelte:~480`, `FE/routes/app/p/[pid]/manage/settings/+page.svelte:~146`, `FE/routes/app/p/[pid]/manage/casting/+page.svelte:~278`(오류 패널 카드형 3곳), `FE/routes/app/notifications/+page.svelte`와 `FE/routes/admin/members/[id]/+page.svelte`(h1 없음)
- 결함: 오류 패널이 3가지 모양(카드형·테두리 박스·빨간 한 줄)이고 재시도 문구가 "다시 불러오기/다시 시도/새로고침"으로 제각각, 페이지 제목 크기(`text-xl/2xl/3xl`)·최대 너비가 화면마다 다르며, 상태 배지·빈 상태·폼 필드가 화면마다 직접 마크업이다. 두 화면은 h1이 없다.
- 수정: 다음 컴포넌트를 `FE/lib/components/ui/<이름>/`(index.ts + .svelte)로 신설. 색은 토큰만 쓰고(`text-destructive`, `bg-muted` 등) 해요체 기본 문구를 둔다. (1) `page-header` — props `title`, `description?`, 우측 `actions` snippet, h1 제목 `text-xl sm:text-2xl`. (2) `page-container` — `size: "narrow"(max-w-xl) | "default"(max-w-5xl) | "wide"(max-w-6xl)`. (3) `error-panel` — `message`, `onRetry?`, 재시도 버튼 문구는 "다시 시도"로 통일, `role="alert"`. (4) `loading-block` — Skeleton 줄 수 `lines`. (5) `empty-state` — `title`, `description?`, `action` snippet(dashed border). (6) `status-badge` — `tone: "neutral"|"success"|"warning"|"danger"|"info"`을 기존 `ui/badge` variant·토큰으로 매핑(직접 `bg-red-500/10` 금지, 필요하면 `app.css`에 `--success`/`--warning` 토큰과 `text-success` 등 유틸 추가, 다크 대응). (7) `form-field` — `label`, `for`(id), `hint?`, `error?`, 컨트롤 snippet(`<Label for>` 연결). 시범 적용은 위 5개 화면에만: 오류 패널 3곳을 `error-panel`로, h1 없는 두 화면에 `page-header`(또는 최소한 sr-only h1) 추가. 나머지 화면 치환은 하지 않는다.
- 완료: svelte-check 통과, 새 컴포넌트마다 props 타입 명시, 시범 5개 화면에서 동작·문구 의미 불변(재시도 시 같은 로드 함수 호출), `tests/smoke/ui-standard-contract.cjs`(각 컴포넌트 index.ts export 존재, error-panel이 `role="alert"` 포함, status-badge에 raw red/green 팔레트 클래스 없음)를 추가하고 `tests/run-quality.cjs`에 등록.

### B-63 [med] Storybook 도입 (B-61·B-62 뒤)
- 위치: `frontend/package.json`, `frontend/.storybook/`(신규), 스토리 `FE/lib/components/ui/**/*.stories.svelte`, 루트 `.gitignore`
- 요구: shadcn-svelte `ui/` 컴포넌트와 B-61·B-62가 만든 표준 컴포넌트를 스토리로 보면서 variant·size·다크·모바일 폭을 확인하고 a11y 점검을 할 수 있게 한다. 근거: `@storybook/sveltekit` 10.6.3은 svelte ^5, vite ^5~^8, vite-plugin-svelte ^2~^7 지원(npm peerDependencies로 확인, 이 프로젝트는 svelte 5.56·vite 7.3·vite-plugin-svelte 6·Node 22).
- 수정: (1) frontend devDependencies에 `storybook`, `@storybook/sveltekit`, `@storybook/addon-svelte-csf`, `@storybook/addon-a11y`, `@storybook/addon-docs`를 같은 메이저(10.x)로 설치하고 lockfile 갱신(운영 의존성에 넣지 않는다). 설치 전에 `npm view <패키지> peerDependencies`로 프로젝트 버전과 맞는지 다시 확인하고 안 맞으면 멈추고 보고한다. scripts에 `"storybook": "storybook dev -p 6006 --host 127.0.0.1"`, `"build-storybook": "storybook build"` 추가(기존 `dev`·`build`·`check` 불변, `npm run build`가 Storybook 때문에 느려지거나 깨지면 안 된다). (2) `.storybook/main.ts`(framework `@storybook/sveltekit`, stories `../src/**/*.stories.@(svelte|ts)`, addons), `.storybook/preview.ts`(`../src/app.css` import, 배경/다크 전환 툴바 — `<html class="dark">` 토글 데코레이터 또는 `globalTypes`, 모바일 뷰포트 프리셋), 필요하면 `.storybook/preview-head.html`로 Pretendard 폰트. (3) 스토리: `ui/button`(variant×size 전부, touch 포함), `badge`, `input`, `select`, `textarea`, `switch`, `tabs`, `dialog`, `card`, `skeleton`, `table` 와 B-61·B-62의 `confirm-dialog`, `page-header`, `error-panel`, `empty-state`, `status-badge`, `form-field`, `loading-block`. 스토리는 `apiRequest`·소켓·라우트 store에 의존하지 않는다. (4) `.gitignore`에 `storybook-static/`와 `*storybook.log` 추가. (5) `DEVELOPMENT.md`에 "Storybook 실행(`npm --prefix frontend run storybook`)과 새 UI 컴포넌트는 스토리 같이 추가" 절을 짧게 추가.
- 완료: `npm --prefix frontend run build-storybook`이 성공(경고는 보고), `npm run check`(svelte-check에 스토리 파일 포함) 0 오류, 기존 `npm run build` 영향 없음. 개발 서버 실행 후 브라우저 확인은 지휘자가 한다.

## 보류 (이번 사이클 제외 — 사용자 결정·큰 작업)

- 스키마 변경 필요(승인 전 금지): 반복 일정(recurrence/groupId), 출석 응답 마감 `ScheduleEvent.rsvpDueAt`+"다시 알림", `ScheduleEvent.notes`(준비물).
- [feature][M] 일정 수정 UI(PATCH는 있음), 참석자 선택·장면/음악 연결·suggest 활용, 모바일 달력 스와이프·주간 스트립, 시간 입력 편의(종료 자동 이동·빠른 선택).
- [feature][M] 대본 버전 저장·비교·되돌리기 UI(선행: B-43), 줄 주석·메모 UI와 공유 범위, 막·장면 이름 변경/삭제/이동/복제 API+UI.
- [feature][S] 수정 이력(ActivityLog 재사용, 스키마 변경 없음), 낭독 설정 확장(줄 간격·고대비·wakeLock), 편집 저장 상태 배지·모두 저장.
- 결정 필요: 제작진 메모(`※` 줄·NOTE 블록)를 서버에서 GUEST·ACTOR에게 숨길지(현재는 FE 체크박스만), 구간 복제·가져오기가 `sourceSceneId`/`sourceScriptId`를 복사해 한쪽 수정 시 다른 쪽이 DIVERGED/덮어쓰기되는 문제의 처리 방식, 가져온 대사에 `characterId` 자동 연결, 일정 응답을 끝난 일정에서 막을지, getMySchedule 기간 제한(from/to), 개인 일정 하루종일 저장 방식(23:59→다음 날 00:00), 일정 삭제 시 영향 경고(force 없이 먼저 호출), 리마인더 루프 일괄 처리.
- 낮은 우선: restoreVersion 트랜잭션 안 영향 재계산, `GET scenes/:id/blocks` 단건 API, 공용 ConfirmDialog로 composition-workspace의 `window.confirm` 5곳 교체.


## DONE

2026-10-23 3차 사이클 — auditor 2개 병렬 재감사 후 fixer가 구현했어요. 시작 시 남아 있던 B-40 관련 변경은 스냅샷으로 보존했어요.

- B-39 초대 PENDING 조건부 선점과 멤버·역할 단일 transaction, 동시 수락 회귀.
- B-40 브라우저 canvas·WebAudio·MediaRecorder 실시간 MP4/WebM 내보내기, 8개 순수 회귀, CORS 운영 절차.
- B-41 대본 관리 감사 완료. 기존 B-43~B-52 재검증·수정 방향 보완, 신규 B-58 추가.
- B-42 일정 관리 감사 완료. 기존 B-53~B-57 재검증·범위 보완, 신규 B-59 추가.
- B-43~B-47·B-58 대본 snapshot 개인정보·삭제 차단·파서·동시 순서·입력 제한·시간 복원.
- B-48~B-52 대사 충돌 복구·등록 재시도·읽기 오류/해시·검색/내 대사/인쇄·글자/배역/대비.
- B-53~B-57·B-59 일정 충돌/응답·suggest 권한·알림·ICS·입력 제한·화면 접근성/회의 링크/복제/집계·휴지통 장면 제외.
- root 리뷰 보완: 대본 초기 조회/선택 경합, 대본 인쇄 shell 제거, 같은 공연 충돌을 타 공연으로 표시하지 않도록 수정.
- 검증 재현성: 전체 gate에서 사용하는 scene-line-draft·timeline-export contract를 gitignore 예외로 포함했어요.
- B-60 브라우저에서 추가 발견한 게스트 접근 종료 후 내용 잔존 수정, terminal 오류와 일시 장애 구분·늦은 응답 차단, 회귀 10개.
- 최종 전체 게이트: `npm run check` PASS(svelte-check 0 오류·0 경고), `npm run test` PASS(61 suites / 514 tests + guest 수명 10개 등 회귀 스크립트), `npm run build` PASS.
- 커밋: `10677ad` 3차 사이클 구현, `17b8a10` 게스트 접근 종료 수정. push·운영 배포 없음.

화면 확인 2026-10-23 — 실제 로컬 앱+사용자가 확인한 분리된 개발 PostgreSQL, Playwright Chrome.

- desktop 20/20 PASS: 큐 이동/삭제/공연 전환(B-01~03), 관리 4화면 A→B 분리·503 재시도(B-10~12), 관리자 조회 실패·삭제 확인(B-06~08), 일정 실패·개인 일정 삭제 확인(B-14~15), 게스트 링크 철회/공연 삭제(B-19·B-37·B-60), 같은 비밀번호 거부(B-21), 대본 검색/내 배역/크기/인쇄(B-51~52), 회의 링크/미정/복제/ICS(B-56~57).
- B-01 강화 검사: 재생 70초·zoom 100·scrollLeft 120 유지, cue startMs 30000→25000 실제 API 재조회 PASS.
- mobile viewport 390×844 핵심 4화면 PASS. 실제 mobile 기기 검증은 수행하지 않았어요.
- MP4: 실제 0~60초 녹화 파일 30,712,730 bytes, H.264 1280×720·AAC, 길이 60.0389초. 브라우저 전체 길이·58초 seek 이후 59초 재생·0/30/59초 배경/자막/장면 제목·무음 아님 확인. 별도 5초 파일에서 영상 440Hz+음원 큐 880Hz 혼합도 확인.
- 실DB 회귀 4건 PASS: B-46 동시 막6/장면6/가져오기2 순서 유일, B-43 ACTOR/STAFF/GUEST 비공개 주석·snapshot 차단, B-58 시간1250/4250ms 복원, B-39 동시 수락201/400·membership/role 각1개.
- 전용 SUPER_ADMIN은 BLOCKED·활성 AuthSession 0개, 기존 토큰·재로그인401 확인. 기존 사용자·공연 불변. QA 데이터·미디어는 보존했어요(삭제전용 QA공연은 soft delete, QA링크는 철회).
- 증거: `artifacts/cycle3/REPORT.md`, 화면/guest/mobile/drag/mp4/mix 결과 JSON, DB 회귀 JSON, 최종 check/test/build 로그. artifacts는 gitignore로 로컬 보관해요.

### 3차 사이클 완료 카드 설계와 감사 근거

2026-10-23 사용자 요청 — 3차 사이클 구현 완료. 시작 스냅샷 `e7db0dd37deb9cacdfa17f1ff7ece60d5cc3185c`에 기존 B-40 미커밋 구현을 보존했어요. 순서: B-41·B-42 감사(병렬) → B-40 구현 → 감사로 나온 카드 + B-39 수정.

### B-40 [high] 연습 타임라인(대본+영상)을 MP4로 내려받기
- 위치: `FE/routes/app/p/[pid]/live/+page.svelte`(연습·진행 재생 화면), `FE/lib/domain/rehearsal-timeline.ts`·`composition.ts`(시간 계산·`mediaOwner`), 백엔드 자료 제공 `BE/assets/assets.controller.ts`
- 요구: 연습 화면에서 보이는 것(배경 영상·이미지 + 현재 대사/화자 자막 + 장면 제목 + 음악)을 MP4 파일로 저장.
- 방식(지휘자 결정): 브라우저에서 실시간 녹화. 서버 렌더링(ffmpeg)은 이번 범위 밖.
  1. 연습 화면에 "MP4로 저장" 버튼 → 다이얼로그: 범위(현재 장면 / 현재 막 / 전체 / 시작·끝 지정), 해상도 1280×720 기본·1920×1080 선택, 자막 포함 여부. "선택한 길이만큼 실시간으로 녹화해요. 녹화 중에는 이 탭을 앞에 두세요" 안내와 예상 소요 시간 표시.
  2. 순수 로직은 `FE/lib/domain/timeline-export.ts`로 분리: 범위→시작·끝 ms, 시각 t의 자막(화자·대사)·장면 제목·배경 미디어, MIME 선택. 기존 `buildCompositionRehearsal`/`mediaAt` 계산을 재사용해 연습 화면과 시간이 같게 한다(중복 계산 금지).
  3. 렌더러 컴포넌트 `FE/lib/components/app/timeline-export-dialog.svelte`: 화면 밖 canvas에 매 프레임 배경(영상은 숨긴 `<video crossOrigin="anonymous">`를 해당 시각으로 맞춰 재생, 이미지는 `<img crossOrigin="anonymous">`)과 자막을 그림. 음악·영상 소리는 `AudioContext.createMediaElementSource` → `MediaStreamDestination`. `canvas.captureStream(30)` 영상 트랙 + 오디오 트랙을 `MediaRecorder`로 녹화.
  4. MIME은 `MediaRecorder.isTypeSupported`로 `video/mp4;codecs=avc1.42E01E,mp4a.40.2` → `video/mp4` 순서로 시도하고, 둘 다 안 되면 `video/webm;codecs=vp9,opus`로 저장하면서 "이 브라우저는 MP4 녹화를 지원하지 않아 WebM으로 저장했어요(Chrome·Edge 최신, Safari 권장)"라고 안내.
  5. 진행률(경과/전체)·취소 버튼, 완료 시 `<공연명>_<범위>.mp4` 다운로드. 탭이 숨겨지면(`visibilitychange`) 일시정지 경고. 정리 시 모든 media·AudioContext·트랙 해제.
  6. CORS: canvas가 오염되면(`SecurityError`) "영상 서버의 CORS 설정이 필요해요" 오류를 보여 준다. 로컬 자료 제공 경로가 `CORS_ORIGINS`에 대해 `Access-Control-Allow-Origin`을 돌려주는지 확인하고 없으면 추가한다. R2 버킷 CORS(GET, `APP_PUBLIC_URL` 허용)는 운영 설정이므로 `SITE_OPERATIONS.md`에 절차만 추가한다.
- 완료: `timeline-export.ts` 회귀 스크립트(`tests/smoke/timeline-export-contract.cjs`, 기존 `*-contract.cjs` 방식)를 `tests/run-quality.cjs` test 목록에 등록, svelte-check 통과, 로컬에서 1분 범위 녹화 파일이 재생되는지 브라우저로 확인.

3차 사이클 감사(B-41 대본, B-42 일정) 결과 카드. 2026-10-23 auditor 2개로 실제 코드를 병렬 재감사했고 아래 수정 방향을 보완했어요. B-58·B-59는 이번 감사에서 새로 확인했어요.

### 대본 — 백엔드 (BE/scripts, 같은 파일이라 한 묶음씩 순차)
- B-43 [high] BE/scripts/scripts.service.ts:1251,1258-1280,208,169 — 버전 스냅샷(`buildScriptSnapshot`)이 `scriptDetailInclude()`를 그대로 써서 versions·imports·전 사용자 annotations가 스냅샷에 중첩 저장되고, getScript/listScripts가 `versions[].snapshot`을 ACTOR·STAFF·GUEST에도 내려 남의 비공개 주석이 샌다. → 스냅샷 전용 include(acts/scenes/blocks만), getScript·listScripts 응답에서는 snapshot을 빼고 id·label·createdAt·authorId만. 완료: spec(스냅샷에 versions/annotations 없음, 목록 응답에 snapshot 없음).
- B-44 [med] BE/scripts/scripts.service.ts:907,915,926,937 — assert 헬퍼(act/scene/block 등)와 restoreVersion `current` 조회가 `script.deletedAt`을 보지 않아 휴지통 대본에도 편집·복원·import·주석이 된다. → where에 `script: { deletedAt: null }`. 완료: spec(삭제 대본 404).
- B-45 [med] BE/scripts/scripts.service.ts:1147-1180 — 가져오기 파서가 화자 정규식을 지문·메모 판별보다 먼저 검사해 "메모: …", "[장면 전환: 암전]"이 화자 대사가 된다. → 지문(`[]`,`()`)·NOTE(`※`)·♪ 검사를 먼저, 화자 검사를 마지막에. 완료: 파서 spec.
- B-46 [med] BE/scripts/scripts.service.ts:~346-381,252-283 — deleteBlock renumber가 줄마다 순차 update인데 `$transaction`에 timeout이 없어(기본 5초) 줄이 많으면 P2028. → `{ timeout: 30000 }`(reorderBlocks는 이미 적용됨). createAct/createScene·applyImport의 maxOrder 계산이 동시 요청 시 order 중복 → createBlock처럼 `$transaction` 안에서 production 행을 먼저 잠그고 계산. 완료: 기존 spec 통과 + 필요 시 추가.
- B-47 [low] BE/scripts/dto.ts — 문자열 상한 없음(`CreateBlockDto.text`, `UpdateBlockDto.text`, title·summary·cueLabel, `CreateScriptVersionDto.label`, `CreateAnnotationDto.content`, `CreateScriptImportDto.rawText`, `ReviewedImportBlockDto.*`, backupLabel, versionName), `@MinLength(1)`은 공백만 있는 값을 통과. → 필드별 `@MaxLength`(text 20000, title 200, label 100, rawText 200000 등) + 공백만 거부. 파일 업로드 추출 결과에도 같은 20만 자 제한 적용. scripts.service.ts 사용자 메시지의 ~습니다체·영어("anchor","force=true")를 ~해요체 한글로. 완료: DTO 검증 spec.

### 대본 — 프론트
- B-48 [med] FE/lib/components/app/scene-line-editor.svelte — (a) :42-58,84-91 줄 이동·삭제 후 서버가 같은 장면 줄 전체 `@updatedAt`을 바꾸는데 `load(true)`가 저장 안 한 draft를 옛 `expectedUpdatedAt`째 보존 → 이후 저장이 가짜 409. 서버 text·type·character가 draft 기준값과 같으면 보존 draft의 `expectedUpdatedAt`만 새 값으로. (b) :60-65 저장 실패(409)가 stale 기준을 그대로 두고 최신본 받는 길이 없음 → 409에서 "최신 줄 불러오기" 버튼. (c) load에 요청 버전 가드(장면 빠른 전환 시 늦은 응답). (d) 줄마다 같은 aria-label → "N번째 줄 내용", 이모지 aria-hidden. (e) `window.confirm` 줄 삭제 → `lib/components/ui/dialog` 확인창. (f) ~습니다체 → ~해요체. 완료: svelte-check.
- B-49 [med] FE/lib/components/app/script-register.svelte:125-141,79-108 — `apply` 성공 뒤 `onCompose` 실패 시 step이 review에 남고 "이대로 등록"을 다시 누르면 대본이 하나 더 생김 → 성공한 `applied.scriptId`를 보관해 재시도는 onPreview·onCompose만. `onDestroy`에서 분석 스트림 abort·timer 정리. ~습니다체 → ~해요체.
- B-50 [med] FE/routes/app/p/[pid]/script/+page.svelte:83-95,242,25-95 — (a) `open()` 실패가 토스트만 뜨고 "등록된 대본이 없습니다" 빈 상태로 보임, 이전 loadError가 성공 뒤에도 남음 → open 실패를 loadError에 넣고 "다시 시도". 초기 목록/대본 조회와 수동 선택이 겹쳐도 늦은 응답·finally가 loading/오류를 덮어쓰지 않도록 요청 버전 가드. (b) 큐시트에서 `/script#scene-<id>`로 오면 composition 뷰(`id=section-…`)에는 앵커가 없어 맨 위에 머문다 → 로딩 후 해시의 scene을 해당 구간으로 매핑해 `scrollIntoView`(매핑이 불가능하면 보고만).
- B-51 [med][feature S] 같은 파일 — 읽기 화면에 대사 검색창(화자·본문, `mark` 하이라이트)과 "내 대사만 보기" 토글, 인쇄 버튼 + `@media print` CSS(장면 nav 숨김, 장면별 page-break, 배경 제거·앱 사이드바/상단/푸터 숨김). 블록 뷰에도 같은 필터(`block.character.id`). BE 변경 없음.
- B-52 [low] 같은 파일 — 블록 뷰(구형 대본)가 `text-[15px]` 고정이라 글자 크기·내 배역 강조가 composition 뷰에만 있음 → `SIZES`·`mine` 공유. 화자 색 고정 hex(#7c3aed 등)의 다크 모드 대비(4.5:1) → 라이트·다크 쌍, `opacity-70` 대신 색 토큰. 장면 `<nav>`에 aria-label. ~습니다체 → ~해요체.

### 일정 — 백엔드 (BE/schedule, 같은 파일이라 순차)
- B-53 [med] BE/schedule/schedule.service.ts:238,274 — updateEvent가 제목·장소만 바꿔도 전 참석자 충돌을 재계산해 강행 배정자가 있으면 overrideReason 없이 409. → 시간·참석자 목록이 바뀔 때만 충돌 검사, 그 외에는 기존 forced 표시 유지. 시간이 바뀌면(timeChanged) 기존 ACCEPTED·TENTATIVE 응답을 INVITED로 되돌리고 알림에 "다시 응답해 주세요". 완료: spec.
- B-54 [med] BE/schedule/schedule.service.ts:662, schedule.controller.ts:133 — sendAttendanceReminders where에 `production: { deletedAt: null }`가 없어 삭제 공연에도 알림·메일. GET schedule/suggest가 GUEST 포함 모든 조회 역할에 열려 타인 개인 일정 시간대를 돌려줌 → `@ProductionRoles(...SCHEDULE_CREATE_ROLES)`로 제한(FE에서 호출하는지 먼저 grep, 호출하면 보고). 완료: spec.
- B-55 [low] BE/schedule — (a) dto.ts MaxLength 없음(title·location·venue·overrideReason·삭제 reason·Availability title·reason) → title 120, location 120, reason류 500. (b) schedule.service.ts:1031,1127,608,598 메일·리마인더·ICS에 `유형: READING` 영어 enum 노출 → 한글 라벨(리딩/음악연습/리허설 등 기존 `EVENT_TYPE_LABELS`와 일치)로, 새 문구는 ~해요체. (c) :1171 foldIcsLine을 UTF-16 길이 75자 대신 바이트(코드포인트 단위) 75옥텟 기준으로. (d) :454 관리자 출석 저장에서 status 미지정 시 `?? INVITED`로 기존 응답을 덮어씀 → update에서는 정의된 경우만 갱신. 완료: spec.

### 일정 — 프론트 (두 페이지 + 순차)
- B-56 [med] FE/routes/app/p/[pid]/schedule/+page.svelte, FE/routes/app/schedule/+page.svelte — (a) 공연별 페이지의 createEvent·confirmDelete try 안의 reloadEvents 실패가 "등록하지 못했습니다"로 보여 중복 등록 유발 → 성공 처리 뒤 reloadEvents는 별도 try, 실패 시 "목록을 새로고침하지 못했어요"만. (b) 충돌 안내가 "개인 일정: 개인 일정과 겹침"처럼 중복이고 같은 사람이 여러 줄 → 사용자별로 묶고 유형 라벨 중복 제거, 응답의 겹친 시간대 표시. (c) 달력 날짜 버튼에 `aria-label="10월 5일, 일정 N개"`·`aria-pressed`, 이전/다음 달 버튼 최소 44px, p/[pid]/schedule의 moveMonth가 선택일을 갱신하도록(app/schedule과 동일). (d) "유형"·"공유 범위" Label을 Select.Trigger와 연결. (e) ~습니다체 → ~해요체. (f) 두 페이지 모두 TENTATIVE를 "미정"으로 분리하고 응답 버튼에 "미정" 추가(BE 지원됨).
- B-57 [low][feature S] 같은 두 파일(B-56 뒤) — 회의 링크(meetingUrl) 입력·상세 표시("회의 링크 열기", http(s)만 허용), `/app/schedule`에 "캘린더에 추가(.ics 받기)" 버튼(`GET schedule/me/ics`는 Bearer라 `apiRequest<string>()` 결과를 Blob으로 만들어 다운로드), 일정 복제(카드 "복제" → 추가 다이얼로그를 기존 값으로 채우고 날짜만 비움), 카드 헤더에 "참석 N · 불참 N · 미응답 N / 전체" 칩.

### B-58 [med] 대본 버전 복원 시 대사 시간 누락
- 위치: `BE/scripts/scripts.service.ts` normalizeScriptSnapshot·restoreVersion
- 결함: snapshot에 저장된 `startMs`·`durationMs`를 정규화와 upsert에서 버려 복원 후 연습 타임라인이 달라져요.
- 수정: SnapshotBlock의 nullable 시간 필드를 정규화하고 복원 update/create에 반영해요. 필드 없는 과거 snapshot은 null로 호환해요.
- 완료: 시간 복원·과거 snapshot 호환 회귀 spec.

### B-59 [med] 일정에 휴지통 대본 장면 연결 허용
- 위치: `BE/schedule/schedule.service.ts` assertScenes·getProductionScenes
- 결함: 삭제된 대본의 장면도 새 일정 연결에 허용하고 장면 선택 목록에 반환해요.
- 수정: 관계 where에 `script: { productionId, deletedAt: null }`을 추가해요. 기존 연결 이력은 유지해요.
- 완료: 삭제 대본 장면이 목록·새 연결에서 제외되는 spec.

### B-60 [med] 게스트 접근 철회 뒤 이전 공연 내용이 화면에 남음
- 위치: `FE/routes/(legacy)/r/[token]/+page.svelte` notification.error·disconnect 처리
- 결함: 연결된 QA 게스트 링크 철회 또는 공연 soft delete 후 오류 메시지만 바뀌고 workspace의 공연·일정·장면 내용이 계속 표시돼요. 2026-10-23 실제 브라우저에서 재현했어요.
- 수정: 접근 철회·만료·삭제 오류는 workspace·readingSession·큐/장면 등 보호 상태를 지우고 소켓을 정리해 접근 종료 화면만 표시해요. 일시적인 연결 장애와는 구분해요.
- 상태: 완료(2026-10-23, `17b8a10`). 접근 종료 뒤 내용 제거·늦은 REST/socket 무효화, 일시 장애 fallback 보존. 회귀 10개 및 전체 check/test/build PASS. 실제 링크 철회 193ms·공연 soft delete 141ms 내 접근 종료·내용 제거, REST 410/404 확인.
- 완료: B-19·B-37 실제 브라우저 재검증과 관련 회귀·check/test.

2026-10-23 1차 사이클 — Sonnet 감사 2 + Sonnet fixer 8묶음, 지휘자 리뷰 후 승인.

- B-01 큐시트 재조회 때 CueStudio 유지(첫 로드만 스켈레톤)
- B-02 큐 삭제 확인창(편집 다이얼로그·타임라인 둘 다)
- B-03 공연 전환 시 큐시트 상태 초기화
- B-04 배경 영상 서명은 배경 구성 변경 시에만, 8분 주기 갱신 유지
- B-05 큐시트 문구 ~해요체
- B-06 관리자 회원 상세 조회 실패 화면·다시 시도
- B-07 관리자 공연 목록·휴지통 오류를 "없음"과 구분
- B-08 관리자 기획 메모·개인 일정 삭제 확인
- B-09 관리자 표 이름 링크·aria-label·Label for
- B-10 settings·planning pid 반응 로드 + 응답 가드
- B-11 설정 화면 403만 권한 없음, 그 외 오류+다시 시도
- B-12 멤버·캐스팅 공연 전환 시 상태 리셋·응답 가드·debounce 정리
- B-13 관리 화면 4개 문구 ~해요체
- B-14 일정 두 화면 조회 실패 패널
- B-15 개인 일정 삭제 확인
- B-16 진행 화면 서명 URL 20초 주기 점검·만료 60초 전 재서명
- B-17 게스트 화면 언마운트 후 소켓 생성 방지
- B-18 dialog·sheet "Close" → "닫기"
- B-19 게스트 링크 철회 시 소켓 끊기, 만료 소켓 정리, 삭제 공연 게스트 접속·조회 404 (spec)
- B-20 fireCue 서버 필드 덮어쓰기 차단 + payload 2KB 제한 (spec)
- B-21 /users/me/password 레이트리밋 + 같은 비밀번호 거부 (spec)
- B-22 trust proxy 1단 + 가드는 request.ip만 (spec)
- B-23 enableShutdownHooks
- B-24 ORG_ADMIN이 관리자 계정 차단·프로필 요청 불가 (spec)
- B-25 전역 PrismaExceptionFilter(P2002/P2003/P2028/P2034→409, P2025→404, 나머지 Nest 기본 처리) (spec)
- B-26 트랙 이름 중복 409 (spec)
- B-27 체크리스트 담당자 배열 ArrayUnique·상한·uuid, createMany
- B-28 addMembers 제작자 유지 확인·userIds 상한/uuid·트랜잭션 20초 (spec)
- B-29 삭제 공연 대시보드 404 (spec)
- B-30 공연 검색에서 삭제 대본 제외

2026-10-23 2차 사이클 — fixer 7묶음(I·J·K·N → L·M·O), 리뷰 후 2건 재지시(Prisma 필터 로그 유지는 1차, 로그인 비밀번호 상한 1024).

- B-31 대본 가져오기 DRAFT 조건부 선점(동시 적용 409) + createMany, 트랜잭션 30초, 배열 상한 (spec)
- B-32 출석 일괄 저장 트랜잭션, put* createMany, 일정 DTO 배열 상한, suggest id 200개 제한 (spec)
- B-33 알림 createManyAndReturn 1회, 메일은 같은 틱 호출 묶어 수신 설정 조회 1회+삽입 1회, take IsInt (spec)
- B-34 productions·checklist·admin·auth·music DTO 문자열·정수·배열 상한 (로그인·현재 비밀번호는 1024)
- B-35 소켓 토큰 query string 거부, AI 업로드 추출 텍스트 20만 자 초과 400 (spec)
- B-36 RolesGuard 역할 매트릭스·초대 흐름 spec 48개
- B-37 공연 삭제 시 게스트 소켓 즉시 끊기 (spec)
- B-38 큐시트 서명 URL 캐시에 서명 시각 저장, 7분 지난 항목 재서명
