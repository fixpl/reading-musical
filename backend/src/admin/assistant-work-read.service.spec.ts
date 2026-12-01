import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import type { AdminOpsService } from "./admin-ops.service";
import { AssistantWorkReadService, type WorkContext } from "./assistant-work-read.service";

function setup() {
  const db = {
    production: { findFirst: jest.fn() }, user: { count: jest.fn() },
    inquiry: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    scheduleEvent: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) }
  };
  const ops = { overview: jest.fn().mockResolvedValue({ items: [] }) };
  return { db, ops, read: new AssistantWorkReadService(db as unknown as PrismaService, ops as unknown as AdminOpsService) };
}

const adminHome: WorkContext = { path: "/admin", production: null };
const scope: WorkContext = { path: "/app/p/B/schedule", production: { id: "B", title: "새 공연" } };

test("the workspace route pins the current production and never silently falls back to a previous production", async () => {
  const { read, db } = setup();
  await expect(read.context({ path: "/app/p/B/schedule", productionId: "A" })).rejects.toThrow(BadRequestException);
  expect(db.production.findFirst).not.toHaveBeenCalled();
  await expect(read.context({ path: "/app/p/B/schedule" })).rejects.toThrow(NotFoundException);
  db.production.findFirst.mockResolvedValue(scope.production);
  await expect(read.context({ path: "/app/p/B/schedule" })).resolves.toMatchObject(scope);
});

test("a production briefing scopes the upcoming schedule and readiness queries to the same show", async () => {
  const { read, db, ops } = setup();
  await read.briefing(scope);
  expect(db.scheduleEvent.findMany.mock.calls[0][0].where).toMatchObject({ productionId: "B", production: { archived: false, deletedAt: null } });
  expect(ops.overview).toHaveBeenCalledWith("B");
  expect(db.inquiry.count).not.toHaveBeenCalled();
});

test("attendance facts never send participant names to the model, and exclude tentative responses", async () => {
  const { read, db } = setup();
  db.scheduleEvent.count.mockResolvedValue(1);
  db.scheduleEvent.findMany.mockResolvedValue([{ id: "evt", title: "최종 연습", startAt: new Date(), productionId: "B", production: { title: "새 공연" },
    _count: { attendances: 2 }, attendances: ["배우 하나", "배우 둘"].map(name => ({ membership: { user: { name } } })) }]);
  const result = await read.rehearsals({ ...scope, eventId: "evt" }, "", "", "");
  expect(db.scheduleEvent.findMany.mock.calls[0][0].select._count.select.attendances.where.status).toBe("INVITED");
  expect(result.facts[0]).toMatchObject({ pending: 2 });
  expect(JSON.stringify(result.facts)).not.toMatch(/배우 하나|evt/);
  expect(result.items[0].sourceText).toContain("배우 하나");
});

test("consultation search enforces retention and missing timing; only the operator receives the original", async () => {
  const { read, db } = setup();
  db.inquiry.count.mockResolvedValue(1);
  db.inquiry.findMany.mockResolvedValue([{ id: "private-receipt", orgName: "기관", status: "NEW", message: "개인 연락처 포함 원문", preferredTiming: null,
    createdAt: new Date(), messages: [{ authorKind: "OPERATOR", body: "이전 공개 답변" }] }]);
  const result = await read.inquiries(adminHome, "", "NEW", "missing");
  const { where, select } = db.inquiry.findMany.mock.calls[0][0];
  expect(where).toMatchObject({ status: "NEW", createdAt: { gt: expect.any(Date) }, OR: [{ preferredTiming: null }, { preferredTiming: "" }] });
  expect(select.messages.where).toEqual({ public: true });
  expect(select).not.toHaveProperty("email");
  expect(select).not.toHaveProperty("adminNote");
  expect(JSON.stringify(result.facts)).not.toMatch(/개인 연락처|기관|이전 공개 답변|private-receipt/);
  expect(result.items[0].sourceText).toContain("개인 연락처 포함 원문");
});
