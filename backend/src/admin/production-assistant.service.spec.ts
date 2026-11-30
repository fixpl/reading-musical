import { PlatformRole } from "@prisma/client";
import type { RequestUser } from "../common/types/request-user";
import { runResponses } from "../ai/harness/responses-harness";
import type { AdminOpsService } from "./admin-ops.service";
import type { AssistantScheduleService } from "./assistant-schedule.service";
import { ProductionAssistantService } from "./production-assistant.service";

jest.mock("../ai/harness/responses-harness");

const admin: RequestUser = { id: "test", email: "admin@test.invalid", name: "관리자", platformRole: PlatformRole.SUPER_ADMIN };
const run = { id: "test-run", model: "gpt-6.1-terra", skill: "production-operations" as const, calls: ["list_production_readiness"] };

function show(title: string, registered: boolean, ready: boolean) {
  return {
    id: title, title, archived: false, startDate: null, nextEventAt: null,
    scriptPreparation: { hasRegisteredScript: registered, hasMaterial: ready, hasLinkedScene: ready },
    steps: [{ key: "script", label: "대본·구성", detail: ready ? "장면 1개" : registered ? "구성 전" : "대본 없음", done: ready }],
    casting: { done: false, detail: "배역 없음" }, attention: ready ? [] : ["대본 또는 구성을 확인해 주세요."]
  };
}

test("an unregistered-script query excludes existing but unarranged scripts", async () => {
  const overview = jest.fn().mockResolvedValue({ items: [show("대본 없음", false, false), show("구성 전", true, false), show("준비됨", true, true)] });
  const assistant = new ProductionAssistantService({ overview } as unknown as AdminOpsService, {} as AssistantScheduleService);
  jest.mocked(runResponses).mockImplementationOnce(async options => {
    const evidence = await options.tools[0].execute({ query: "", scope: "active", filter: "unregistered_script", from: "", to: "" }, new AbortController().signal);
    expect(evidence).toMatchObject({ total: 1, items: [{ title: "대본 없음" }] });
    return { value: options.parse('{"answer":"대본을 등록해 주세요.","draft":null}'), run };
  });
  const result = await assistant.ask("대본이 없는 공연만 알려줘", admin, new AbortController().signal);
  expect(result.evidence).toMatchObject({ filter: "unregistered_script", total: 1, items: [{ title: "대본 없음" }] });
  expect(overview).toHaveBeenCalledTimes(1);
});

test("a model answer that claims a save or send is replaced because the assistant has no write tool", async () => {
  const overview = jest.fn().mockResolvedValue({ items: [show("준비됨", true, true)] });
  const assistant = new ProductionAssistantService({ overview } as unknown as AdminOpsService, {} as AssistantScheduleService);
  jest.mocked(runResponses).mockImplementationOnce(async options => {
    await options.tools[0].execute({ query: "", scope: "active", filter: "all", from: "", to: "" }, new AbortController().signal);
    return { value: options.parse('{"answer":"준비됨은 준비를 마쳤어요. 참석 안내를 발송했어요.","draft":null}'), run };
  });
  const result = await assistant.ask("공연 준비 현황 알려 줘", admin, new AbortController().signal);
  expect(result.answer).toContain("준비를 마쳤어요.");
  expect(result.answer).not.toContain("발송했어요");
  expect(result.answer).toContain("직접 진행해 주세요");
});

const rehearsal = {
  id: "event-1", title: "최종 연습", productionId: "show-1", productionTitle: "달빛 우체국",
  startAt: new Date("2026-11-27T08:00:00Z"), endAt: new Date("2026-11-27T09:30:00Z")
};

test("schedule tools require a single event or explicit selection and reject invalid local times", async () => {
  const findEvents = jest.fn().mockResolvedValue({ items: [rehearsal, { ...rehearsal, id: "event-2" }], hasMore: false });
  const preview = jest.fn();
  const assistant = new ProductionAssistantService({} as AdminOpsService, { findEvents, preview } as unknown as AssistantScheduleService);
  const { signal } = new AbortController();
  jest.mocked(runResponses).mockImplementationOnce(async options => {
    const find = options.tools.find(tool => tool.name === "find_schedule_events")!;
    const prepare = options.tools.find(tool => tool.name === "preview_schedule_change")!;
    await find.execute({ productionQuery: "달빛 우체국", eventQuery: "최종 연습", onDate: "" }, signal);
    await expect(prepare.execute({ eventRef: "S1", startAt: "2026-11-27T19:00", endAt: "" }, signal))
      .resolves.toEqual({ error: "select_one_event_first" });
    return { value: options.parse('{"answer":"일정 후보예요.","draft":null,"scheduleQuestion":true}'), run };
  });
  const ambiguous = await assistant.ask("최종 연습을 저녁 7시로 바꿔 줘", admin, signal);
  expect(ambiguous).toMatchObject({ schedule: { matches: [{ id: "event-1" }, { id: "event-2" }], preview: null } });
  expect(preview).not.toHaveBeenCalled();

  const getFocusedEvent = jest.fn().mockResolvedValue(rehearsal);
  const selected = new ProductionAssistantService({} as AdminOpsService, { preview, getFocusedEvent } as unknown as AssistantScheduleService);
  preview.mockResolvedValue({ event: rehearsal, timeChanged: true, conflicts: [], approvalToken: "for-operator-only", reconfirm: [{ name: "배우" }] });
  jest.mocked(runResponses).mockImplementationOnce(async options => {
    const prepare = options.tools.find(tool => tool.name === "preview_schedule_change")!;
    expect(options.tools.map(tool => tool.name)).toEqual(["list_production_readiness", "find_schedule_events", "preview_schedule_change"]);
    await expect(prepare.execute({ eventRef: "selected", startAt: "2026-11-31T19:00", endAt: "" }, signal))
      .resolves.toEqual({ error: "invalid_time" });
    await expect(prepare.execute({ eventRef: "selected", startAt: "2026-11-27T19:30", endAt: "" }, signal))
      .resolves.toEqual({ status: "awaiting_confirmation" });
    return { value: options.parse('{"answer":"변경할 시간이에요.","draft":null,"scheduleQuestion":true}'), run };
  });
  const result = await selected.ask("그럼 저녁 7시 반으로", admin, signal, rehearsal.id);
  expect(preview).toHaveBeenCalledTimes(1);
  expect(preview).toHaveBeenCalledWith(rehearsal.productionId, rehearsal.id, "2026-11-27T19:30:00+09:00", "", admin);
  expect(result).toMatchObject({ schedule: { preview: { approvalToken: "for-operator-only", reconfirm: [{ name: "배우" }] } } });
});

test("a follow-up refers to the current show and sends redacted conversation text with no record IDs", async () => {
  const receipt = "b1933554-97b0-4c13-873d-38053f15ba3d";
  const productionId = "967f4720-61aa-472c-a6d3-a97215e49edf";
  const read = { context: jest.fn().mockResolvedValue({ path: "/app/p/" + productionId + "/script", production: { id: productionId, title: "이번 공연" } }) };
  const ops = { overview: jest.fn().mockResolvedValue({ items: [show("이번 공연", true, true)] }) };
  const adminAssistant = new ProductionAssistantService(ops as unknown as AdminOpsService, {} as AssistantScheduleService, undefined,
    read as unknown as import("./assistant-work-read.service").AssistantWorkReadService);
  jest.mocked(runResponses).mockImplementationOnce(async options => {
    const input = JSON.stringify(options.input);
    expect(input).toContain("이번 공연");
    expect(input).toContain("저번 공연");
    for (const privateValue of [receipt, productionId, "operator@example.test", "432198"]) expect(input).not.toContain(privateValue);
    await options.tools[0].execute({ query: "", scope: "active", filter: "all", from: "", to: "" }, new AbortController().signal);
    return { value: options.parse('{"answer":"이번 공연의 준비 상태입니다.","draft":null}'), run };
  });
  await adminAssistant.ask("이 공연은 어때?", admin, new AbortController().signal, undefined, undefined,
    { path: "/app/p/" + productionId + "/script", productionId },
    [{ role: "user", text: "저번 공연 상담 " + receipt + " 확인. operator@example.test, 인증번호 432198" }]);
  expect(ops.overview).toHaveBeenCalledWith(productionId);
});

test("a non-operator is rejected before reading work context or invoking AI", async () => {
  const read = { context: jest.fn() };
  const assistant = new ProductionAssistantService({} as AdminOpsService, {} as AssistantScheduleService, undefined,
    read as unknown as import("./assistant-work-read.service").AssistantWorkReadService);
  const member = { ...admin, platformRole: PlatformRole.MEMBER };
  await expect(assistant.ask("상담을 찾아 줘", member, new AbortController().signal)).rejects.toThrow("운영 관리자");
  await expect(assistant.briefing({ path: "/admin" }, member)).rejects.toThrow("운영 관리자");
  expect(read.context).not.toHaveBeenCalled();
});

test("readiness provides Korean local time and preserves verified facts if the model returns prose", async () => {
  const overview = jest.fn().mockResolvedValue({ items: [{ ...show("서울 공연", true, true), nextEventAt: new Date("2026-11-30T09:00:00Z") }] });
  const assistant = new ProductionAssistantService({ overview } as unknown as AdminOpsService, {} as AssistantScheduleService);
  const { signal } = new AbortController();
  jest.mocked(runResponses).mockImplementationOnce(async options => {
    const evidence = await options.tools[0].execute({ query: "", scope: "active", filter: "all", from: "", to: "" }, signal);
    expect(evidence).toMatchObject({ items: [{ title: "서울 공연", nextEventAt: "2026-11-30T18:00+09:00" }] });
    return { value: options.parse("공연 현황을 확인했어요."), run };
  });
  const result = await assistant.ask("이 공연은 준비가 됐어?", admin, signal);
  expect(result.answer).toContain("서울 공연");
  expect(result.answer).toContain("2026-11-30 18:00");
  expect(result.evidence).toMatchObject({ items: [{ nextEventAt: "2026-11-30T09:00:00.000Z" }] });
});
