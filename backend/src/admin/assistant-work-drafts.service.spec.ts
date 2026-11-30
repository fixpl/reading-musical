import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { RequestUser } from "../common/types/request-user";
import { AssistantWorkDraftsService } from "./assistant-work-drafts.service";

const operator = { id: "operator", platformRole: "SUPER_ADMIN" } as RequestUser;
const id = "draft-id";
const targetId = "target-id";
const text = "연습에 참석할 수 있는지 알려주세요.";
const clientRequestId = "2ca67f83-17c7-4292-95f7-653f5c81c5c3";
function setup() {
  const startAt = new Date(Date.now() + 86400000);
  const db = {
    $transaction: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([]),
    scheduleEvent: { findFirst: jest.fn().mockResolvedValue({ title: "연습", startAt, endAt: new Date(+startAt + 3600000), productionId: "p1", production: { title: "공연" } }) },
    inquiry: { findFirst: jest.fn().mockResolvedValue({ orgName: "검증 단체", message: "문의 원문", revision: 3, email: "test@example.invalid", messages: [] }) },
    attendance: { findMany: jest.fn() },
    assistantWorkDraft: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    notification: { createMany: jest.fn() }, emailDelivery: { createMany: jest.fn() }, activityLog: { create: jest.fn() }
  };
  const member = (userId: string, emailNotify: boolean) => ({ membership: { user: { id: userId, name: userId, email: userId + "@example.invalid", emailNotify } } });
  db.attendance.findMany.mockResolvedValue([member("actor", true), member("staff", false)]);
  const inquiries = { replyWithinTransaction: jest.fn() };
  const gateway = { emitSummaryChanged: jest.fn() };
  db.$transaction.mockImplementation((work) => work(db));
  const svc = new AssistantWorkDraftsService(db as never, inquiries as never, gateway as never);
  const draft = async (kind: "REHEARSAL_REMINDER" | "INQUIRY_REPLY" = "REHEARSAL_REMINDER") => {
    const preview = await svc.preview(kind, targetId, operator);
    const row = { id, ownerId: operator.id, confirmedAt: null, revision: 1, body: text, kind,
      eventId: kind === "REHEARSAL_REMINDER" ? targetId : null, inquiryId: kind === "INQUIRY_REPLY" ? targetId : null,
      targetLabel: preview.targetLabel, recipientCount: preview.recipientCount, emailCount: preview.emailCount, previewKey: preview.previewKey };
    db.assistantWorkDraft.findFirst.mockResolvedValue(row);
    db.assistantWorkDraft.update.mockResolvedValue({ ...row, revision: 2, confirmedAt: new Date() });
    return row;
  };
  return { db, svc, draft, member, gateway, inquiries };
}

describe("운영 도우미 업무 확정", () => {
  it("모든 읽기와 확정에 운영자 권한을 적용한다", async () => {
    const { svc, db } = setup();
    const member = { ...operator, platformRole: "MEMBER" } as RequestUser;
    await expect(svc.preview("INQUIRY_REPLY", targetId, member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.list(member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.confirm(id, 1, member)).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("미리보기는 INVITED 활성 회원만 집계하고 메일 주소를 노출하지 않으며 쓰지 않는다", async () => {
    const { svc, db } = setup();
    const preview = await svc.preview("REHEARSAL_REMINDER", targetId, operator);
    expect(preview).toMatchObject({ recipientCount: 2, emailCount: 1 });
    expect(JSON.stringify(preview)).not.toContain("@example.invalid");
    expect(db.attendance.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { eventId: targetId, status: "INVITED", membership: { productionId: "p1", user: { status: "ACTIVE" } } }
    }));
    expect(db.assistantWorkDraft.create).not.toHaveBeenCalled();
    expect(db.notification.createMany).not.toHaveBeenCalled();
  });

  it("새 명단의 인원 수가 같아도 수신자 교체를 감지해 확정을 중단한다", async () => {
    const { svc, db, draft, member } = setup();
    await draft();
    db.attendance.findMany.mockResolvedValue([member("replacement", true), member("staff", false)]);
    await expect(svc.confirm(id, 1, operator)).rejects.toBeInstanceOf(ConflictException);
    expect(db.notification.createMany).not.toHaveBeenCalled();
    expect(db.emailDelivery.createMany).not.toHaveBeenCalled();
  });

  it("확정은 미응답자에게 앱 알림을, 이메일 수신 회원에게만 메일을 등록한다", async () => {
    const { svc, db, draft, gateway } = setup();
    const row = await draft();
    expect((await svc.confirm(id, 1, operator)).status).toBe("CONFIRMED");
    const apps = db.notification.createMany.mock.calls[0][0].data;
    expect(apps.map((app: {userId: string}) => app.userId)).toEqual(["actor","staff"]);
    expect(apps[0].payload.message).toBe(text);
    expect(db.emailDelivery.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(db.emailDelivery.createMany.mock.calls[0][0].data[0].userId).toBe("actor");
    expect(gateway.emitSummaryChanged).toHaveBeenCalledTimes(2);
    db.assistantWorkDraft.findFirst.mockResolvedValue({ ...row, confirmedAt: new Date(), revision: 2 });
    expect((await svc.confirm(id, 1, operator)).status).toBe("CONFIRMED");
    expect(db.notification.createMany).toHaveBeenCalledTimes(1);
    expect(db.emailDelivery.createMany).toHaveBeenCalledTimes(1);
    expect(db.activityLog.create).toHaveBeenCalledTimes(1);
  });

  it("다른 운영자의 초안 상세와 확정을 막는다", async () => {
    const { svc, db } = setup();
    db.assistantWorkDraft.findFirst.mockResolvedValue(null);
    await expect(svc.get(id, operator)).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.confirm(id, 1, operator)).rejects.toBeInstanceOf(NotFoundException);
    expect(db.assistantWorkDraft.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id, ownerId: operator.id }) }));
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("상담 revision 변경 시 보존된 답변을 등록하지 않는다", async () => {
    const { svc, db, draft, inquiries } = setup();
    await draft("INQUIRY_REPLY");
    db.inquiry.findFirst.mockResolvedValue({ orgName: "검증 단체", message: "원문", revision: 4, email: "test@example.invalid", messages: [] });
    await expect(svc.confirm(id, 1, operator)).rejects.toBeInstanceOf(ConflictException);
    expect(inquiries.replyWithinTransaction).not.toHaveBeenCalled();
    expect(db.assistantWorkDraft.update).not.toHaveBeenCalled();
  });

  it("상담 등록 실패 시 업무 초안을 확정하지 않는다", async () => {
    const { svc, db, draft, inquiries } = setup();
    await draft("INQUIRY_REPLY");
    inquiries.replyWithinTransaction.mockRejectedValue(new Error("메일 기록 실패"));
    await expect(svc.confirm(id, 1, operator)).rejects.toThrow("메일 기록 실패");
    expect(inquiries.replyWithinTransaction).toHaveBeenCalledWith(db, targetId, { body: text, revision: 3 }, operator, id);
    expect(db.assistantWorkDraft.update).not.toHaveBeenCalled();
  });

  it("읽을 때마다 확정 초안의 실제 대기열 상태를 집계하고 연결 기록이 없는 답변은 미확인으로 남긴다", async () => {
    const { svc, db, draft } = setup();
    const row = { ...await draft(), confirmedAt: new Date(), emailCount: 3 };
    db.assistantWorkDraft.findFirst.mockResolvedValue(row);
    db.$queryRaw.mockResolvedValue([{ draftId: id, status: "QUEUED", count: 2 }, { draftId: id, status: "PROCESSING", count: 1 }]);
    expect((await svc.get(id, operator)).mailStatus).toMatchObject({ queued: 2, processing: 1, sent: 0, untracked: 0 });
    db.assistantWorkDraft.findMany.mockResolvedValue([row, { ...row, id: "legacy" }, { ...row, id: "unsent", confirmedAt: null }]);
    db.$queryRaw.mockResolvedValue([{ draftId: id, status: "SENT", count: 1 }, { draftId: id, status: "FAILED", count: 1 }, { draftId: id, status: "SKIPPED", count: 1 }]);
    const { items } = await svc.list(operator);
    expect(items[0].mailStatus).toEqual({ queued: 0, processing: 0, sent: 1, failed: 1, skipped: 1, untracked: 0 });
    expect(items[1].mailStatus).toMatchObject({ sent: 0, untracked: 3 });
    expect(items[2].mailStatus).toBeNull();
  });

  it("동일 저장 요청을 재사용하고 다른 본문으로 재시도하면 충돌한다", async () => {
    const { svc, db } = setup();
    const preview = await svc.preview("INQUIRY_REPLY", targetId, operator);
    const dto = { kind: preview.kind, targetId, body: text, clientRequestId, previewKey: preview.previewKey };
    db.assistantWorkDraft.create.mockImplementation(async ({ data }) => {
      const row = { id, revision: 1, confirmedAt: null, ...data };
      db.assistantWorkDraft.findFirst.mockResolvedValue(row);
      return row;
    });
    const first = await svc.create(dto, operator);
    expect(await svc.create(dto, operator)).toEqual(first);
    await expect(svc.create({ ...dto, body: "다른 내용" }, operator)).rejects.toBeInstanceOf(ConflictException);
    expect(db.assistantWorkDraft.create).toHaveBeenCalledTimes(1);
    expect(db.emailDelivery.createMany).not.toHaveBeenCalled();
  });

  it("문답 요청 키로 수정한 본문과 확정·메일 전송 상태를 복원한다", async () => {
    const { svc, db, draft } = setup();
    const row = { ...await draft(), clientRequestId, revision: 4, body: "수정해서 보낸 안내문이에요.", confirmedAt: new Date() };
    db.assistantWorkDraft.findFirst.mockResolvedValue(row);
    db.$queryRaw.mockResolvedValue([{ draftId: id, status: "SENT", count: 1 }]);
    expect(await svc.byRequest(clientRequestId, operator)).toMatchObject({
      id, body: row.body, revision: 4, status: "CONFIRMED", mailStatus: { sent: 1, queued: 0, untracked: 0 }
    });
    expect(db.assistantWorkDraft.findFirst).toHaveBeenCalledWith({ where: {
      ownerId: operator.id, clientRequestId,
      OR: [{ inquiryId: null }, { inquiry: { createdAt: { gt: expect.any(Date) } } }]
    } });
    expect(db.assistantWorkDraft.create).not.toHaveBeenCalled();
    expect(db.notification.createMany).not.toHaveBeenCalled();
  });

  it("다른 운영자 또는 보관기간 밖의 요청 키는 찾을 수 없고 일반 회원은 조회하지 못한다", async () => {
    const { svc, db } = setup();
    db.assistantWorkDraft.findFirst.mockResolvedValue(null);
    await expect(svc.byRequest(clientRequestId, operator)).rejects.toBeInstanceOf(NotFoundException);
    expect(db.assistantWorkDraft.findFirst).toHaveBeenCalledTimes(1);
    await expect(svc.byRequest(clientRequestId, { ...operator, platformRole: "MEMBER" })).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.assistantWorkDraft.findFirst).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("같은 운영자와 문답 키로 확정 이후 다시 저장해도 같은 초안이며 안내를 한 번만 등록한다", async () => {
    const { svc, db } = setup();
    const preview = await svc.preview("REHEARSAL_REMINDER", targetId, operator);
    const dto = { kind: preview.kind, targetId, body: text, clientRequestId, previewKey: preview.previewKey };
    db.assistantWorkDraft.create.mockImplementation(async ({ data }) => {
      const row = { id, revision: 1, confirmedAt: null, ...data };
      db.assistantWorkDraft.findFirst.mockResolvedValue(row);
      db.assistantWorkDraft.update.mockImplementation(async () => {
        const confirmed = { ...row, revision: 2, confirmedAt: new Date() };
        db.assistantWorkDraft.findFirst.mockResolvedValue(confirmed);
        return confirmed;
      });
      return row;
    });
    const saved = await svc.create(dto, operator);
    const confirmed = await svc.confirm(saved.id, 1, operator);
    expect(confirmed.status).toBe("CONFIRMED");
    expect((await svc.byRequest(clientRequestId, operator)).status).toBe("CONFIRMED");
    expect((await svc.create(dto, operator)).status).toBe("CONFIRMED");
    expect((await svc.confirm(saved.id, 1, operator)).status).toBe("CONFIRMED");
    expect(db.assistantWorkDraft.create).toHaveBeenCalledTimes(1);
    expect(db.notification.createMany).toHaveBeenCalledTimes(1);
    expect(db.emailDelivery.createMany).toHaveBeenCalledTimes(1);
    expect(db.activityLog.create).toHaveBeenCalledTimes(1);
  });

});
