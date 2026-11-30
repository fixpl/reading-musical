import { AnchorStatus, ChecklistStatus, RunSheetStatus } from "@prisma/client";
import type { AttendanceStatus, ProductionRole } from "@prisma/client";

export type ProductionReadinessSnapshot = {
  memberships: Array<{ roles: Array<{ role: ProductionRole }>; staffAssignments: unknown[] }>;
  scripts: Array<{ versions: unknown[]; acts: Array<{ scenes: Array<{ blocks: unknown[] }> }> }>;
  musicCues: Array<{ anchorStatus: AnchorStatus }>;
  events: Array<{ attendances: Array<{ status: AttendanceStatus }> }>;
  runSheets: Array<{ status: RunSheetStatus }>;
  checklistPhases: Array<{ items: Array<{ status: ChecklistStatus }> }>;
};

type ReadinessCheck = {
  key: string;
  label: string;
  ready: boolean;
  detail: string;
  href: string;
  readyCount?: number;
  totalCount?: number;
  blockingCount?: number;
  warningCount?: number;
};

/** 저장된 준비 상태를 집계한다. 참석 미응답은 차단 조건 대신 경고에만 포함한다. */
export function buildProductionReadiness(productionId: string, production: ProductionReadinessSnapshot) {
  const staffMemberships = production.memberships.filter((membership) => membership.roles.some((role) => role.role === "STAFF"));
  const staffWithoutDiscipline = staffMemberships.filter((membership) => membership.staffAssignments.length === 0).length;
  const scriptSummaries = production.scripts.map((script) => ({
    hasVersion: script.versions.length > 0,
    blockCount: script.acts.reduce(
      (actTotal, act) => actTotal + act.scenes.reduce((sceneTotal, scene) => sceneTotal + scene.blocks.length, 0),
      0
    )
  }));
  const confirmedScripts = scriptSummaries.filter((script) => script.hasVersion && script.blockCount > 0).length;
  const scriptBlockCount = scriptSummaries.reduce((total, script) => total + script.blockCount, 0);
  const scriptsWithVersion = scriptSummaries.filter((script) => script.hasVersion).length;
  const scriptsWithBlocks = scriptSummaries.filter((script) => script.blockCount > 0).length;
  const brokenCues = production.musicCues.filter((cue) => cue.anchorStatus !== AnchorStatus.OK).length;
  const attendances = production.events.flatMap((event) => event.attendances);
  const pendingAttendances = attendances.filter((attendance) => attendance.status === "INVITED").length;
  const checklistItems = production.checklistPhases.flatMap((phase) => phase.items);
  const doneChecklist = checklistItems.filter((item) => item.status === ChecklistStatus.DONE).length;
  const blockedChecklist = checklistItems.filter((item) => item.status === ChecklistStatus.BLOCKED).length;
  const waitingApprovalChecklist = checklistItems.filter((item) => item.status === ChecklistStatus.WAITING_APPROVAL).length;
  const incompleteChecklist = checklistItems.length - doneChecklist;
  const lockedRunSheets = production.runSheets.filter(
    (sheet) => sheet.status === RunSheetStatus.LOCKED || sheet.status === RunSheetStatus.COMPLETED
  ).length;

  const checks: ReadinessCheck[] = [
    {
      key: "SCRIPT_READY",
      label: "대본 확정",
      ready: confirmedScripts > 0,
      detail:
        confirmedScripts > 0
          ? `확정 버전과 장면 블록이 있는 대본 ${confirmedScripts}개, 총 블록 ${scriptBlockCount}개`
          : production.scripts.length === 0
            ? "대본 에디터에서 첫 대본을 등록해 주세요."
            : scriptsWithBlocks === 0
              ? "장면/대사 블록을 먼저 입력하거나 파일 import를 반영해 주세요."
              : scriptsWithVersion === 0
                ? "대본 버전을 생성해 공개 기준 확정본을 남겨 주세요."
                : "확정 버전과 장면 블록을 모두 가진 대본이 필요해요.",
      href: "script",
      readyCount: confirmedScripts,
      totalCount: Math.max(production.scripts.length, 1),
      blockingCount: confirmedScripts > 0 ? 0 : 1
    },
    {
      key: "MEMBER_MATCHED",
      label: "멤버 매칭",
      ready: production.memberships.length > 1,
      detail:
        production.memberships.length > 1
          ? `${production.memberships.length}명 연결`
          : "기획자 외 배우·스태프·음악감독을 연결해 주세요.",
      href: "members",
      readyCount: production.memberships.length > 1 ? 1 : 0,
      totalCount: 1,
      blockingCount: production.memberships.length > 1 ? 0 : 1
    },
    {
      key: "STAFF_DISCIPLINE",
      label: "스태프 직무 지정",
      ready: staffMemberships.length > 0 && staffWithoutDiscipline === 0,
      detail:
        staffMemberships.length === 0
          ? "STAFF 역할 멤버가 필요해요."
          : staffWithoutDiscipline > 0
            ? `직무 미지정 STAFF ${staffWithoutDiscipline}명`
            : "모든 STAFF에 세부 직무가 지정됐어요.",
      href: "members",
      readyCount: staffMemberships.length - staffWithoutDiscipline,
      totalCount: Math.max(staffMemberships.length, 1),
      blockingCount: staffMemberships.length === 0 ? 1 : staffWithoutDiscipline
    },
    {
      key: "MUSIC_CUE_ANCHOR",
      label: "음악 큐 anchor",
      ready: production.musicCues.length > 0 && brokenCues === 0,
      detail:
        production.musicCues.length === 0
          ? "음악 큐시트에 최소 1개 cue를 등록해 주세요."
          : brokenCues > 0
            ? `대본 anchor가 필요한 cue ${brokenCues}개`
            : "모든 음악 cue가 대본에 연결됐어요.",
      href: "music",
      readyCount: production.musicCues.length - brokenCues,
      totalCount: Math.max(production.musicCues.length, 1),
      blockingCount: production.musicCues.length === 0 ? 1 : brokenCues
    },
    {
      key: "SCHEDULE_ATTENDANCE",
      label: "일정·출석",
      ready: production.events.length > 0 && attendances.length > 0,
      detail:
        production.events.length === 0
          ? "리딩 또는 리허설 일정을 만들어 주세요."
          : attendances.length === 0
            ? "일정 참석자를 연결해 주세요."
            : pendingAttendances > 0
              ? `출석 미응답 ${pendingAttendances}건이 남아 있어요. 공개는 가능하지만 확인이 필요합니다.`
              : "일정과 참석자가 연결됐어요.",
      href: "schedule",
      readyCount: attendances.length - pendingAttendances,
      totalCount: Math.max(attendances.length, 1),
      blockingCount: production.events.length === 0 || attendances.length === 0 ? 1 : 0,
      warningCount: pendingAttendances
    },
    {
      key: "RUN_SHEET_LOCKED",
      label: "진행표 확정",
      ready: lockedRunSheets > 0,
      detail: lockedRunSheets > 0
        ? "확정된 진행표가 있어요."
        : "일정 기반 진행표를 생성하고 확정해 주세요.",
      href: "run-sheets",
      readyCount: lockedRunSheets,
      totalCount: Math.max(production.runSheets.length, 1),
      blockingCount: lockedRunSheets > 0 ? 0 : 1
    },
    {
      key: "CHECKLIST_REQUIRED",
      label: "필수 체크리스트",
      ready: checklistItems.length > 0 && incompleteChecklist === 0,
      detail:
        checklistItems.length === 0
          ? "체크리스트 단계가 필요해요."
          : blockedChecklist > 0
            ? `차단 항목 ${blockedChecklist}개를 먼저 해결해 주세요.`
            : waitingApprovalChecklist > 0
              ? `승인 대기 항목 ${waitingApprovalChecklist}개가 남아 있어요.`
              : incompleteChecklist > 0
                ? `완료되지 않은 체크리스트 ${incompleteChecklist}개가 남아 있어요.`
                : "필수 체크리스트가 모두 완료됐어요.",
      href: "checklist",
      readyCount: doneChecklist,
      totalCount: Math.max(checklistItems.length, 1),
      blockingCount: checklistItems.length === 0 ? 1 : incompleteChecklist,
      warningCount: waitingApprovalChecklist
    }
  ];

  const ready = checks.every((check) => check.ready);
  return {
    productionId,
    ready,
    summary: {
      readyCount: checks.filter((check) => check.ready).length,
      totalCount: checks.length,
      blockingCount: checks.filter((check) => !check.ready).length,
      warningCount: checks.reduce((total, check) => total + (check.warningCount ?? 0), 0)
    },
    checks
  };
}
