# 작업 인계서 — 다음 세션·다른 모델용

작성 2026-10-23. 이 문서만 읽고 이어서 작업할 수 있게 썼다. 모델·도구에 상관없이 따라 할 수 있는 절차다(Claude Code면 `/fix-cycle` 스킬과 `fixer`·`auditor` 에이전트를 그대로 쓴다).

먼저 읽을 것: `CLAUDE.md`(구조·명령·규칙) → 이 문서 → `BACKLOG.md`(카드 목록).

## 1. 현재 상태

| 항목 | 상태 |
| --- | --- |
| 브랜치 | `chore/consolidate-2026-10` — 로컬 커밋만, push 안 함 |
| 3차 사이클 | **완료 (2026-10-23)** — B-41·B-42 auditor 병렬 감사 → B-40 구현 → B-39·B-43~B-59 수정 → 브라우저 발견 B-60 추가·수정 |
| 구현 커밋 | `10677ad` 3차 사이클·MP4, `17b8a10` 게스트 접근 종료 시 내용 제거. 최종 결과 문서는 별도 docs 커밋 |
| 시작 상태 보존 | 기존 B-40 미커밋 구현·문서를 스냅샷 `e7db0dd37deb9cacdfa17f1ff7ece60d5cc3185c`에 보존. B-60 전 스냅샷 `f7104b727220b38cb5ccae022ed2f11959a73b6d` |
| 최종 품질 게이트 | `npm run check` PASS(Svelte 오류·경고 0), `npm run test` PASS(61 suites / 514 tests + guest 수명 10개 등 회귀), `npm run build` PASS |
| 화면 확인 | desktop 20/20·mobile viewport 390×844 4/4 PASS. 큐 상태·공연 분리·조회 오류 재시도·삭제 확인·대본 검색/인쇄·일정 기능·같은 비밀번호 거부 확인 |
| 게스트 재검증 | B-60 반영 후 실제 WebSocket 연결 → QA링크 철회 193ms/QA공연 soft delete 141ms 안에 내용 제거·접근 종료, REST 410/404 PASS |
| 실제 MP4 | 60.0389초, H.264 1280×720·AAC, 30,712,730 bytes. 브라우저 끝부분 seek·재생, 배경·화자·자막·장면 제목·소리 PASS. 별도 영상+음원 큐 혼합5초 PASS |
| 실DB 회귀 | B-39 동시 수락 1회, B-43 비공개 주석/snapshot 차단, B-46 동시 순서 유일, B-58 시간 복원 저장 후 재조회 PASS |
| 런타임 | 로컬 API `127.0.0.1:3000`, 웹 `127.0.0.1:5179` 실행 중. 사용자가 확인한 개발 DB, 기존 migration 29개 적용 확인. migration·환경·운영/R2 설정 변경 없음 |
| 테스트 계정·데이터 | 사용자 승인 전용 SUPER_ADMIN은 BLOCKED·활성 세션 0개·기존 토큰/재로그인401 확인. 기존 계정·공연 불변. 별도 QA 데이터·미디어는 보존(삭제용 QA공연은 soft delete·QA링크는 철회) |
| 증거 | `artifacts/cycle3/REPORT.md`, `cycle3-export-60s.mp4`, 결과 JSON·캡처·최종 게이트 로그·DB 회귀 JSON (gitignore, 로컬 보관) |
| 4차 사이클(UI 표준화) | **구현 완료·미커밋 (2026-10-23)** — B-61 `ui/confirm-dialog`(사유 입력 옵션)+Button `touch`/`icon-touch`, B-62 `ui/{page-header,page-container,error-panel,loading-block,empty-state,status-badge,form-field}`+`--success`/`--warning` 토큰, 시범 적용 5화면, B-63 Storybook 10.6.3(`npm --prefix frontend run storybook`, 스토리 46개). 근거: `docs/reports/planner-review-2026-10-23.md`(로컬 보관). 시작 스냅샷 `91f8fe8bf6fee7610584715f437b08d22b4e30ae` |
| 4차 게이트·확인 | `npm run check` PASS, `npm run test` PASS(61 suites / 514 tests + 회귀 14개). Storybook 46개 렌더 전수 확인. 실제 앱 화면(체크리스트 확인창 겹침 등)과 `npm run build`는 이번에 재확인하지 않음(B-63 fixer가 build PASS 보고) |
| 다음 작업 | 4차 미커밋 변경 커밋 → 보고서 5절 2번(화면 전수 치환: `window.confirm`/`prompt`, raw select·checkbox·table, 해요체 407줄) → 3번(P0 기능: 일정 수정 UI·출석 응답 마감 `rsvpDueAt`, 스키마 변경은 사용자 승인 필요). BACKLOG.md 보류 항목·4절의 미점검 모듈 감사·큰 파일 분할은 별도 범위 |
| 검증 경계·운영 메모 | 운영 배포·실물 mobile 기기 검증 없음. 전체 gate의 Nest build가 실행 중 watch의 dist와 충돌할 수 있어 dev 서버를 정상 종료한 뒤 gate를 돌리고 재기동했어요 |

## 2. 사용량 판단 (Claude Pro 기준, 2026-10-23 측정)

- 5시간 한도 83% 사용(17% 남음, 측정 약 2시간 뒤 초기화). 주간 한도 23% 사용(77% 남음).
- 이번 세션 실측: Sonnet 감사 에이전트 1개 약 16만~24만 토큰, Sonnet 수정 에이전트 1개(카드 1~5장) 약 3만~11만 토큰. 두 차례 사이클(감사 2 + 수정 15묶음)로 5시간 한도 대부분을 썼다.

| 단계 | 예상 사용량 | 남은 17%로 가능? |
| --- | --- | --- |
| 1. 커밋 정리 | 작음(git 명령 위주, 파일 내용 거의 안 읽음) | **가능** |
| 2. 화면 확인 | 중간~큼(브라우저 스크린샷·페이지 읽기가 비쌈) | 일부만. 초기화 뒤 권장 |
| 3. 미점검 영역 감사 | 큼(감사 에이전트 2~3개) | 불가. 초기화 뒤 |
| 4. 큰 파일 분할 | 큼(파일당 수정 에이전트 1개 + 검증) | 불가. 초기화 뒤, 하루 1~2개 파일씩 |

**권장:** 지금 남은 17%로 1단계(커밋 정리)만 끝낸다. 2~4단계는 5시간 한도가 초기화된 뒤 단계마다 **새 세션**으로 시작한다. 긴 세션은 매 턴 이전 대화를 다시 보내므로, 단계마다 새로 시작하는 편이 토큰이 덜 든다. 실행은 Sonnet, 판단이 필요한 리뷰만 상위 모델이 맡는다.

## 3. 작업 전에 처리할 것 (사용자 결정 필요)

**2026-10-23 결정 완료:** artifacts는 gitignore, SITE_OPERATIONS.md는 커밋, 날짜 붙은 점검 보고서 6개는 `docs/reports/`(로컬 보관)로 이동, 브랜치 `chore/consolidate-2026-10`, push 안 함. 아래는 기록용이다.

다음은 모델이 임의로 정하지 말고 사용자에게 먼저 물어본다.

1. **`artifacts/`(8MB, 화면 캡처·검증 로그)를 커밋할지** — 권장: 커밋하지 않고 `.gitignore`에 추가.
2. **루트 보고서 7개를 커밋할지** (`COMMUNITY_QA.md`, `DEPLOYMENT_READINESS_2026-10-09.md`, `IMPROVEMENTS_2026-10-09.md`, `PRE_DEPLOY_REVIEW_2026-10-09.md`, `REHEARSAL_QA.md`, `RELEASE_RECHECK_2026-10-09.md`, `SITE_OPERATIONS.md`) — 권장: `SITE_OPERATIONS.md`는 운영 문서라 커밋, 날짜 붙은 점검 보고서는 `docs/`(gitignore 대상)로 옮기거나 함께 커밋.
3. **루트의 옛 `.env` 파일** — gitignore라 커밋되진 않지만 이전 점검에서 사용자가 삭제하기로 한 파일. 모델이 지우지 않는다.
4. **브랜치 이름** — `main`에 직접 커밋하지 않는다. 권장: `chore/consolidate-2026-10`.
5. **push·PR 여부** — 커밋까지만 하고 push는 사용자 확인 후.

작업 전 기술 점검:

- `git status`로 위 목록과 실제 상태가 같은지 확인한다. 다르면 멈추고 보고한다.
- `.env`, `.env.*`(예시 파일 제외)가 스테이징되지 않는지 확인한다: `git diff --cached --name-only | grep -E '(^|/)\.env' | grep -v example`가 비어 있어야 한다.
- 대화형 git 명령(`git add -p`, `rebase -i`)은 쓰지 않는다. 한 파일 안에서 이전 작업과 이번 수정은 분리할 수 없으므로 **파일 단위로 묶어 커밋**한다.

## 4. 단계별 절차

### 1단계 — 커밋 정리 (완료)

주의(실제로 겪음): 이전 작업이 인덱스에 미리 스테이징해 둔 변경이 있으면 첫 커밋에 섞인다. 시작 전에 `git diff --cached --name-only`가 비었는지 확인하고, 비어 있지 않으면 `git reset`(작업 트리 유지)으로 스테이징만 비운다.

목표: 미커밋 변경을 영역별 커밋 몇 개로 나눠 되돌리기·리뷰가 가능한 상태로 만든다.

1. 브랜치 생성: `git switch -c chore/consolidate-2026-10`.
2. 아래 순서로 `git add <경로>` 후 커밋한다. 커밋 메시지는 기존 형식(`feat:`/`fix:`/`chore:` + 영어 한 줄)을 따른다.
   1. DB: `backend/prisma/schema.prisma`, `backend/prisma/migrations/`, `backend/prisma.config.ts` — `feat: add schema for rehearsal, community, site support and production lifecycle`
   2. 백엔드: `backend/src`, `backend/scripts`, `backend/package.json`, `backend/package-lock.json`, `backend/Dockerfile`, `backend/.env*.example`, `backend/mail-deployment.example.json` — 영역이 넓으면 `backend/src/<모듈>` 단위로 2~4개 커밋으로 나눠도 된다.
   3. 프론트: `frontend/` 전체(삭제된 옛 화면 48개 포함, `frontend/static` 아이콘 포함).
   4. 테스트·도구: `tests/`, `scripts/`, 루트 `package.json`, `dev.sh`.
   5. 작업 체계: `CLAUDE.md`, `HANDOFF.md`, `BACKLOG.md`, `.claude/agents`, `.claude/skills`, `.claude/settings.json`, `.gitignore` — `chore: add agent workflow (Opus review, Sonnet fixer) and backlog`
   6. 문서: 3절에서 결정한 대로.
3. 중간 커밋은 단독으로 빌드되지 않을 수 있다(DB·백엔드·프론트가 서로 의존). 마지막 커밋 뒤에 `npm run check`와 `npm run test`를 한 번 돌려 통과를 확인한다.
4. `git status`가 비었는지(또는 3절에서 제외하기로 한 것만 남았는지) 확인하고 보고한다.

완료 조건: 작업 트리가 깨끗하고 게이트가 통과하며 커밋 목록을 사용자에게 보여 줬다.

### 2단계 — 화면 확인

목표: 단위 테스트로만 확인한 수정이 실제 화면에서 동작하는지 본다.

준비: `sh dev.sh --allow-remote-db`(자세한 내용은 `DEVELOPMENT.md`). 테스트 계정은 `backend/prisma/seed.ts`에 있는 시드 계정을 쓴다(운영 DB 금지).

확인 목록(카드 번호는 `BACKLOG.md` DONE):

- 큐시트(`/app/p/<pid>/cuesheet`): 큐를 끌어 옮긴 뒤 재생 위치·확대·스크롤이 유지되는지(B-01), 큐 삭제 시 확인창이 뜨는지(B-02), 다른 공연으로 이동하면 이전 공연 큐가 사라지는지(B-03).
- 공연 관리(`/app/p/<pid>/manage/settings|members|casting|planning`): 공연 A → B 이동 후 B의 데이터만 보이는지(B-10, B-12). 네트워크를 끊었을 때 "권한 없음"이 아니라 오류+다시 시도가 나오는지(B-11).
- 관리자(`/admin/members/<id>`, `/admin/productions`): 조회 실패 시 빈 화면 대신 오류 화면(B-06, B-07), 삭제 확인창(B-08).
- 일정(`/app/schedule`, `/app/p/<pid>/schedule`): 조회 실패 패널(B-14), 개인 일정 삭제 확인(B-15).
- 게스트 링크(`/r/<token>`): 관리자가 링크를 철회하면 게스트 화면 연결이 바로 끊기는지(B-19), 공연을 삭제하면 끊기는지(B-37).
- 비밀번호 변경: 같은 비밀번호로 바꾸면 거부되는지(B-21).

결과는 `BACKLOG.md`에 "화면 확인 YYYY-MM-DD" 줄로 남기고, 실패는 새 카드로 TODO에 추가한다.

선택: `tests/smoke/frontend-screen-smoke.cjs`는 삭제된 옛 화면을 대상으로 해 쓸 수 없다. 위 목록을 현재 `/app`·`/admin` 기준 Playwright 스모크로 다시 쓰면 다음부터 화면 확인 비용이 크게 준다(별도 카드로 처리).

### 3단계 — 미점검 영역 감사

이번 감사는 큰 파일 위주였다. 아래 범위가 남았다. 범위마다 감사 에이전트(Sonnet, 읽기 전용) 1개, 결과는 `BACKLOG.md` 카드로.

1. 백엔드: `run-sheets`, `music`, `casting`, `board`.
2. 백엔드: `inquiries`, `site`, `assets`(R2·서명 URL), `ai`(외부 모델 무응답·지연 처리).
3. 프론트: `lib/components/app/composition-*`, `rehearsal-*`, `scene-line-editor.svelte`, 그리고 `~습니다`/`~해요` 혼용이 남은 화면.

Claude Code: `/fix-cycle audit`. 이미 고친 항목(`BACKLOG.md` DONE)은 감사 프롬프트에 넘겨 중복 보고를 막는다.

### 4단계 — 큰 파일 분할

수정할 때마다 큰 파일을 읽느라 토큰이 많이 든다. 동작을 바꾸지 않는 분할만 한다. 한 번에 한 파일, 파일마다 새 세션.

| 파일 | 줄 수 | 분할 방향 | 안전망 |
| --- | --- | --- | --- |
| `backend/src/productions/productions.service.ts` | ~2,200 | 멤버(add/update/remove)·초대·삭제/복구·검색을 별도 서비스로. 컨트롤러는 위임만 | `productions-add-members`, `productions-invitations`, `productions-soft-delete` spec |
| `frontend/src/lib/components/app/cue-studio.svelte` | ~1,850 | 타임라인 레인·인스펙터·재생 제어를 하위 컴포넌트로, 계산은 `lib/domain`으로 | svelte-check, `tests/smoke/*timeline*` |
| `frontend/src/routes/app/p/[pid]/cuesheet/+page.svelte` | ~1,370 | 로딩·서명 URL 관리를 `lib/hooks` 또는 모듈로, 다이얼로그를 컴포넌트로 | svelte-check, 2단계 큐시트 확인 목록 |

규칙: 분할 전후 공개 API·라우트·응답 형태가 같아야 한다. 분할 커밋에 기능 변경을 섞지 않는다. 끝나면 `npm run check && npm run test`, 프론트는 2단계 해당 항목을 다시 확인한다.

## 5. 반드시 지킬 것 (이번 작업에서 배운 점)

- **수정 에이전트를 띄우기 전에 스냅샷**: `sh scripts/agent-snapshot.sh save` → 리뷰는 `sh scripts/agent-snapshot.sh diff <파일>`. 지금은 작업 트리가 깨끗하므로, 사이클마다 커밋하면 `git diff`로도 충분하다.
- **빠른 검증은 변경 파일만**: `node scripts/verify-changed.mjs --files a,b`. 전체 게이트는 사이클 끝에 한 번.
- 병렬 수정 에이전트는 서로의 미완성 파일 때문에 tsc가 잠깐 실패할 수 있다. 자기 파일 오류가 아니면 무시하고 마지막 전체 게이트로 확정한다.
- 에이전트가 "파일을 복구했다"고 보고하면 스냅샷 diff로 기존 작업이 지워지지 않았는지 꼭 확인한다.
- 운영 DB·환경 파일·migration 적용 금지. 스키마 변경이 필요하면 멈추고 보고.
- 사용자 화면 문구는 `~해요`체, 삭제는 확인 후 실행, 삭제된 옛 라우트 링크는 되살리지 않는다.

## 6. 새 세션 시작 문장 (복사해서 사용)

3차 사이클(2026-10-23 사용자 요청):

```
HANDOFF.md와 BACKLOG.md를 읽고 3차 사이클을 진행해줘.
1) auditor 2개로 B-41(대본 관리)·B-42(일정 관리)를 병렬 감사하고 결과를 카드로 추가
2) fixer로 B-40(MP4 내보내기)을 구현 — 카드의 설계를 그대로 따를 것
3) 감사 카드와 B-39를 fixer로 수정, 끝나면 npm run check·test 후 커밋(push 안 함)
4) 마지막으로 2단계 화면 확인 목록과 MP4 1분 녹화를 브라우저로 확인
시작 전에 sh scripts/agent-snapshot.sh save, 끝나면 HANDOFF.md 1절과 BACKLOG.md 갱신.
```

일반:

```
HANDOFF.md를 읽고 <N>단계를 진행해줘. 3절의 결정 사항 중 정해지지 않은 것은 먼저 물어봐.
수정은 Sonnet fixer 에이전트로, 리뷰와 결정은 네가 맡아. 끝나면 HANDOFF.md 1절 상태와 BACKLOG.md를 갱신해.
```
