# 개선 백로그

`/fix-cycle`이 관리한다. 카드 형식과 처리 순서는 `.claude/skills/fix-cycle/SKILL.md` 참조. 경로 앞 `FE/` = `frontend/src/`, `BE/` = `backend/src/`.

## TODO

2026-10-23 사용자 요청 — 3차 사이클 (5시간 한도 초기화 뒤 새 세션에서 실행). 순서: B-41·B-42 감사(병렬) → B-40 구현 → 감사로 나온 카드 + B-39 수정.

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

### B-41 [med] 대본 관리 기능·UI/UX 감사 (auditor)
- 범위: `FE/routes/app/p/[pid]/script`, `FE/routes/app/p/[pid]/manage/script*`, `FE/lib/components/app/{script-register,scene-line-editor,section-reference-viewer,composition-*}.svelte`, `BE/scripts/*`
- 관점: (1) 리딩뮤지컬 대본 관리에 빠진 기능 — 버전 비교·되돌리기, 배역별 대사 필터·하이라이트, 대사 검색, 인쇄/PDF 내보내기, 수정 이력(누가·언제), 장면 복제·이동, 주석·메모 공유 범위 (2) 모바일 낭독 가독성(글자 크기 조절, 다크 모드 대비), 편집 중 이탈 경고, 저장 상태 표시, 빈 상태·오류 안내 (3) 접근성.
- 출력: 기존 감사 형식 + "빠진 기능" 항목은 `[feature]` 태그와 구현 난이도(S/M/L).

### B-42 [med] 일정 관리 기능·UI/UX 감사 (auditor)
- 범위: `FE/routes/app/schedule`, `FE/routes/app/p/[pid]/schedule`, `FE/lib/domain/schedule-calendar.ts`, `BE/schedule/*`
- 관점: (1) 빠진 기능 — 반복 일정, 출석 응답 마감·리마인더 노출, 충돌 안내 가독성, 캘린더 구독(ICS) 안내, 일정 복제, 장소·준비물 필드 (2) 모바일 달력 조작(스와이프·주/월 전환·오늘로), 시간 입력 편의, 하루종일·시간대 표시, 참석 현황 한눈에 보기 (3) 접근성·존댓말.
- 출력: B-41과 같은 형식.

- B-39 [low] productions.service.ts acceptInvitation이 PENDING 확인과 상태 갱신을 트랜잭션 없이 나눠 수행 → 동시 수락 시 둘 다 통과(멤버십 upsert라 영향 작음). updateMany({id,status:PENDING}) count 선점으로 변경.

## DONE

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
