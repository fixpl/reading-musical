# 개선 백로그

`/fix-cycle`이 관리한다. 카드 형식과 처리 순서는 `.claude/skills/fix-cycle/SKILL.md` 참조. 경로 앞 `FE/` = `frontend/src/`, `BE/` = `backend/src/`.

## TODO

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
