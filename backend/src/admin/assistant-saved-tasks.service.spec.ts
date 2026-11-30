import { ConflictException, NotFoundException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import { AssistantSavedTasksService } from "./assistant-saved-tasks.service";
import type { AssistantWorkReadService } from "./assistant-work-read.service";

const schedule = { path: "/app/p/B/schedule", production: { id: "B", title: "두 번째 공연" }, eventId: "opening" };

function setup() {
  const db = {
    assistantSavedTask: { findMany: jest.fn(), createMany: jest.fn(), findUniqueOrThrow: jest.fn(), deleteMany: jest.fn() },
    scheduleEvent: { count: jest.fn() }, $transaction: jest.fn()
  };
  const work = { context: jest.fn().mockResolvedValue(schedule) };
  const service = new AssistantSavedTasksService(db as unknown as PrismaService, work as unknown as AssistantWorkReadService);
  return { db, service };
}

test("a saved task links back to its exact event or production-filtered inquiry list", async () => {
  const { service, db } = setup();
  db.assistantSavedTask.findMany.mockResolvedValue([
    { id: "1", label: "동선 확인", path: schedule.path, productionId: "B", eventId: "opening" },
    { id: "2", label: "상담 검토", path: "/admin/inquiries", productionId: "B" }
  ]);
  expect(await service.list("owner")).toEqual({ items: [
    { id: "1", label: "동선 확인", href: "/app/p/B/schedule?eventId=opening" },
    { id: "2", label: "상담 검토", href: "/admin/inquiries?productionId=B" }
  ] });
  expect(db.assistantSavedTask.findMany.mock.calls[0][0].where).toMatchObject({ ownerId: "owner" });
  await service.complete("owner", "1");
  expect(db.assistantSavedTask.deleteMany).toHaveBeenCalledWith({ where: { id: "1", ownerId: "owner" } });
});

test("a task for the current production cannot point to a different production's event", async () => {
  const { service, db } = setup();
  db.scheduleEvent.count.mockResolvedValue(0);
  await expect(service.save("owner", "1", { path: schedule.path, label: "동선 확인", eventId: schedule.eventId }))
    .rejects.toThrow(NotFoundException);
  expect(db.scheduleEvent.count).toHaveBeenCalledWith({ where: { id: "opening", productionId: "B" } });
  expect(db.$transaction).not.toHaveBeenCalled();
});

test("a replay with a different label never replaces the existing task", async () => {
  const { service, db } = setup();
  db.scheduleEvent.count.mockResolvedValue(1);
  db.$transaction.mockResolvedValue([{ count: 0 }, { label: "원래 할 일", path: schedule.path, productionId: "B", eventId: schedule.eventId }]);
  await expect(service.save("owner", "1", { path: schedule.path, label: "수정된 할 일" })).rejects.toThrow(ConflictException);
  expect(db.assistantSavedTask.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
  expect(db.assistantSavedTask.findUniqueOrThrow).toHaveBeenCalledWith({ where: { ownerId_id: { ownerId: "owner", id: "1" } } });
});
