import type { AssistantWorkDraftsService } from "./assistant-work-drafts.service";
import type { AssistantWorkReadService, WorkContext } from "./assistant-work-read.service";
import type { RequestUser } from "../common/types/request-user";
import { workTools } from "./assistant-work-tools";

const user: RequestUser = { id: "operator", name: "", email: "", platformRole: "SUPER_ADMIN" };
const context: WorkContext = { path: "/admin/inquiries", production: null };
const item = { kind: "INQUIRY_REPLY", targetId: "receipt", targetLabel: "상담", detail: "희망 날짜 미정", href: "/admin/inquiries/receipt", sourceText: "신청 원문" };
const query = { query: "", status: "NEW", timing: "missing" };
const message = { kind: "INQUIRY_REPLY", body: "공연을 희망하시는 날짜와 시간대를 알려 주실 수 있을까요?" };

function setup(total: number, question = "희망 날짜가 없는 신청의 답변 초안을 써 줘") {
  const read = { inquiries: jest.fn().mockResolvedValue({
    total, items: Array.from({ length: total }, () => item), facts: Array.from({ length: total }, () => ({ missingTiming: true })), inquiryRevision: 2
  }) };
  const drafts = { preview: jest.fn().mockResolvedValue({ kind: "INQUIRY_REPLY", targetLabel: "기관", previewKey: "private-key", recipientCount: 1, inquiryRevision: 2 }) };
  const run = workTools(read as unknown as AssistantWorkReadService, drafts as unknown as AssistantWorkDraftsService, context, user, question);
  const execute = (name: string, args: Record<string, string>) => run.tools.find(t => t.name === name)!.execute(args, new AbortController().signal);
  return { read, drafts, run, execute };
}

test("a verified single draft request requires the preview tool before a prose-only model answer", async () => {
  const { run, execute, drafts } = setup(1);
  expect(run.firstTool).toBe("find_performance_inquiries");
  expect(run.nextTool()).toBeUndefined();
  const providerResult = await execute("find_performance_inquiries", query);
  expect(JSON.stringify(providerResult)).not.toMatch(/receipt|신청 원문/);
  expect(run.nextTool()).toBe("prepare_work_draft");
  const providerPreview = await execute("prepare_work_draft", message);
  expect(providerPreview).toEqual({ status: "editable_draft_ready_for_operator_review" });
  expect(run.nextTool()).toBeUndefined();
  expect(drafts.preview).toHaveBeenCalledWith("INQUIRY_REPLY", item.targetId, user);
  expect(run.response()?.work.draft).toMatchObject({ kind: "INQUIRY_REPLY", targetId: "receipt", body: message.body, preview: { previewKey: "private-key" } });
});

test("ambiguous matches cannot prepare a message to the first candidate", async () => {
  const { run, execute, drafts } = setup(2);
  await execute("find_performance_inquiries", query);
  expect(run.nextTool()).toBeUndefined();
  expect(await execute("prepare_work_draft", message)).toEqual({ error: "select_one_saved_record" });
  expect(drafts.preview).not.toHaveBeenCalled();
  expect(run.response()?.work.items).toHaveLength(2);
});

test("a read request keeps the first and follow-up tool choices unconstrained", async () => {
  const { run, execute } = setup(1, "희망 날짜가 없는 공연 신청이 있어?");
  await execute("find_performance_inquiries", query);
  expect(run.firstTool).toBeUndefined();
  expect(run.nextTool()).toBeUndefined();
  expect(run.response()?.work.draft).toBeUndefined();
});

test("consultation changes during model drafting surface the fresh source alongside editable text", async () => {
  const { run, execute, drafts, read } = setup(1);
  await execute("find_performance_inquiries", query);
  drafts.preview.mockResolvedValue({ kind: "INQUIRY_REPLY", targetLabel: "상담", inquiryRevision: 3, recipientCount: 1, previewKey: "updated" });
  read.inquiries.mockResolvedValue({ total: 1, items: [{ ...item, sourceText: "다른 관리자가 등록한 답변" }], facts: [{}], inquiryRevision: 3 });
  await execute("prepare_work_draft", message);
  expect(run.response()).toMatchObject({ answer: expect.stringContaining("바뀌었어요"), work: {
    items: [{ sourceText: "다른 관리자가 등록한 답변" }], draft: { body: message.body, preview: { inquiryRevision: 3 } }
  } });
});
