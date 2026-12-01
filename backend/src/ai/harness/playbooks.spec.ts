import { selectOperationPlaybooks } from "./playbooks";
import { loadSkill, OPERATION_PLAYBOOKS, readDefaultSkill, SKILL_NAMES } from "./skill";

test("picks only the task skills a question needs and always keeps the work guide", () => {
  expect(selectOperationPlaybooks("리허설 미응답자를 찾아 줘")).toEqual(["ops-rehearsal-attendance", "ops-work-guide"]);
  expect(selectOperationPlaybooks("새로 접수한 공연 신청을 찾아 줘")).toEqual(expect.arrayContaining(["ops-inquiry-reply", "ops-work-guide"]));
  expect(selectOperationPlaybooks("리허설을 내일 오후 7시로 옮겨 줘")).toContain("ops-schedule-change");
});

test("keeps the schedule skill when an event is selected or the request continues a previous one", () => {
  expect(selectOperationPlaybooks("그대로 저장해", { focusedEvent: true })).toContain("ops-schedule-change");
  expect(selectOperationPlaybooks("오후 7시로", { previousRequest: true })).toContain("ops-schedule-change");
});

test("falls back to every task skill when nothing matches", () => {
  expect(selectOperationPlaybooks("음")).toEqual([...OPERATION_PLAYBOOKS]);
});

test("returns skills in a fixed order so the instruction prefix stays stable", () => {
  const a = selectOperationPlaybooks("미응답 신청 현황");
  expect(a).toEqual(OPERATION_PLAYBOOKS.filter(name => a.includes(name)));
});

test.each([...OPERATION_PLAYBOOKS])("%s loads with a use-when description and procedure", async name => {
  expect(SKILL_NAMES).toContain(name);
  const source = (await readDefaultSkill(name)).body;
  expect(source).toContain("## 실행 절차");
  expect((await loadSkill(name)).body.length).toBeGreaterThan(200);
});
