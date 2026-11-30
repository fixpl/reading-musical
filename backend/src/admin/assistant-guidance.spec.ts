import { PlatformRole } from "@prisma/client";
import type { AssistantSavedTasksService } from "./assistant-saved-tasks.service";
import type { AssistantWorkDraftsService } from "./assistant-work-drafts.service";
import type { AssistantWorkReadService, WorkContext } from "./assistant-work-read.service";
import type { AdminOpsService } from "./admin-ops.service";
import type { AssistantScheduleService } from "./assistant-schedule.service";
import { assistantCapabilities, guidanceIntent, guidanceTools } from "./assistant-guidance";
import { ProductionAssistantService } from "./production-assistant.service";
import { isProgramManualQuestion, programManual } from "./assistant-program-manual";

const user = { id: "owner", name: "운영자", email: "test@example.invalid", platformRole: PlatformRole.SUPER_ADMIN };
const context: WorkContext = { path: "/admin", production: null };

test("resumes the current operator's actual notes and unconfirmed drafts without sending draft bodies to the model", async () => {
  const saved = { list: jest.fn().mockResolvedValue({ items: [{ id: "task", label: "공연 일정 확인", href: "/admin/productions" }] }) };
  const drafts = { list: jest.fn().mockResolvedValue({ items: [
    { id: "draft", kind: "INQUIRY_REPLY", targetId: "inquiry", targetLabel: "신청 상담", status: "SAVED", body: "개인적인 원문" },
    { id: "sent", kind: "INQUIRY_REPLY", targetId: "inquiry", targetLabel: "이전 답변", status: "CONFIRMED" }
  ] }) };
  const guidance = guidanceTools({} as AssistantWorkReadService, drafts as unknown as AssistantWorkDraftsService,
    saved as unknown as AssistantSavedTasksService, context, user);
  const result = await guidance.tools.find(t => t.name === "list_my_saved_work")!.execute({ kind: "all" }, new AbortController().signal);
  expect(saved.list).toHaveBeenCalledWith(user.id);
  expect(drafts.list).toHaveBeenCalledWith(user);
  expect(result).toMatchObject({ tasks: 1, drafts: 1 });
  expect(JSON.stringify(result)).not.toContain("개인적인 원문");
  expect(guidance.response()).toMatchObject({ guidance: { items: [
    { href: "/admin/productions", label: "공연 일정 확인" }, { draftId: "draft", inquiryId: "inquiry" }
  ] } });
});

test("help and current-screen next actions remain available without resolving an external model", async () => {
  const read = { context: jest.fn().mockResolvedValue(context), briefing: jest.fn().mockResolvedValue({
    title: "운영팀이 챙길 일", productionTitle: null,
    items: [{ label: "새 공연 신청", detail: "2건", href: "/admin/inquiries", question: "새로 접수한 신청을 찾아 줘" }]
  }) };
  const llm = { resolve: jest.fn() };
  const assistant = new ProductionAssistantService({} as AdminOpsService, {} as AssistantScheduleService,
    llm as never, read as unknown as AssistantWorkReadService);
  const help = await assistant.ask("어떤 일을 도와줄 수 있어?", user, new AbortController().signal);
  expect(help).toMatchObject({ run: null, guidance: { title: "도와드릴 수 있는 일" } });
  const briefing = await assistant.ask("지금 이 화면에서 먼저 할 일을 알려 줘", user, new AbortController().signal);
  expect(briefing.answer).toContain("2건");
  expect(llm.resolve).not.toHaveBeenCalled();
  expect(read.briefing).toHaveBeenCalledWith(context);
});

test("saved-work retrieval does not intercept a request to write or send a new message", () => {
  expect(guidanceIntent("어제 남긴 할 일을 보여 줘")).toBe("list_my_saved_work");
  expect(guidanceIntent("저장한 초안을 보내 줘")).toBeUndefined();
  expect(guidanceIntent("내 리허설 안내 초안을 새로 작성해 줘")).toBeUndefined();
  expect(assistantCapabilities().items.every(item => item.label && item.question)).toBe(true);
});

test("program instructions stay separate from production facts and do not resolve the model", async () => {
  const read = { context: jest.fn().mockResolvedValue({ path: "/app/p/show/cuesheet", production: { id: "show", title: "비공개 공연명" } }), briefing: jest.fn() };
  const llm = { resolve: jest.fn() };
  const assistant = new ProductionAssistantService({} as AdminOpsService, {} as AssistantScheduleService,
    llm as never, read as unknown as AssistantWorkReadService);
  const result = await assistant.ask("큐시트 사용법을 알려 줘", user, new AbortController().signal);
  expect(result).toMatchObject({ run: null, guidance: { title: "프로그램 사용 안내", source: { kind: "PROGRAM_MANUAL" }, items: [expect.objectContaining({ label: "큐시트", href: "/app/p/show/cuesheet" })] } });
  expect(JSON.stringify(result)).not.toContain("비공개 공연명");
  expect(llm.resolve).not.toHaveBeenCalled();
  expect(read.briefing).not.toHaveBeenCalled();
  expect(isProgramManualQuestion("이 공연의 큐는 몇 개야?")).toBe(false);
  expect(isProgramManualQuestion("현재 화면에서 리허설 안내 초안을 만들어 줘")).toBe(false);
  expect(isProgramManualQuestion("현재 화면에서 리허설 안내 초안을 작성하는 방법을 알려 줘")).toBe(true);
  expect(isProgramManualQuestion("현재 화면의 일정 변경 기능을 설명해 줘")).toBe(true);
  expect(isProgramManualQuestion("영상은 어떻게 추가해?")).toBe(true);
  expect(isProgramManualQuestion("일정은 어떻게 변경해?")).toBe(true);
  expect(isProgramManualQuestion("이 리허설 일정을 변경해 줘")).toBe(false);
  expect(guidanceIntent("이 공연에서 오늘 할 일을 알려 줘")).toBe("get_current_screen_briefing");
  expect(programManual("큐시트 사용법", "/admin").items[0].href).toBe("/admin/productions");
});
