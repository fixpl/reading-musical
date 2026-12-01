import { BadRequestException } from "@nestjs/common";
import { Prisma, ProductionRole } from "@prisma/client";
import { validate } from "class-validator";
import { plainToInstance } from "class-transformer";
import type { RequestUser } from "../common/types/request-user";
import { AddMembersDto } from "./dto";
import { ProductionAccessService } from "./production-access.service";
import { ProductionMembersService } from "./production-members.service";
import { ProductionNotificationsService } from "./production-notifications.service";

const admin = { id: "admin", platformRole: "SUPER_ADMIN", name: "운영자" } as RequestUser;
const USER_ID = "11111111-1111-4111-8111-111111111111";

function build(options: { existing: { id: string } | null; anotherProducer: boolean }) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: "p1" }]),
    membership: {
      findUnique: jest.fn().mockResolvedValue(options.existing),
      upsert: jest.fn().mockResolvedValue({ id: "m1", userId: USER_ID }),
      findFirst: jest.fn()
    },
    membershipRole: {
      findFirst: jest.fn().mockResolvedValue(options.anotherProducer ? { id: "r" } : null),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      createMany: jest.fn().mockResolvedValue({ count: 1 })
    },
    activityLog: { create: jest.fn() }
  };
  const prisma = {
    production: { findUnique: jest.fn().mockResolvedValue({ id: "p1", title: "공연", organizationId: null }) },
    user: { findMany: jest.fn().mockResolvedValue([{ id: USER_ID, email: "a@b.c", name: "가", status: "ACTIVE" }]) },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown, opts?: unknown) => {
      void opts;
      return fn(tx);
    })
  };
  const mail = { queueEmail: jest.fn(), fromEmail: jest.fn() };
  const notifications = { createNotifications: jest.fn() };
  const productionNotifications = new ProductionNotificationsService(prisma as never, {} as never, mail as never, notifications as never);
  const service = new ProductionMembersService(prisma as never, new ProductionAccessService(prisma as never), mail as never, notifications as never, productionNotifications);
  return { service, tx, prisma };
}

const dto = (roles: ProductionRole[]) =>
  ({ userIds: [USER_ID], roles, primaryRole: roles[0], sendNotification: false }) as AddMembersDto;

describe("ProductionMembersService.addMembers", () => {
  it("rejects stripping the last producer from an existing member", async () => {
    const { service, tx } = build({ existing: { id: "m1" }, anotherProducer: false });
    await expect(service.addMembers("p1", dto([ProductionRole.ACTOR]), admin)).rejects.toThrow(BadRequestException);
    expect(tx.membershipRole.deleteMany).not.toHaveBeenCalled();
  });

  it("allows changing an existing member when another producer remains, with a 20s timeout", async () => {
    const { service, tx, prisma } = build({ existing: { id: "m1" }, anotherProducer: true });
    await expect(service.addMembers("p1", dto([ProductionRole.ACTOR]), admin)).resolves.toEqual({ count: 1 });
    expect(tx.membershipRole.deleteMany).toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted
    });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.membershipRole.findFirst.mock.invocationCallOrder[0]);
  });

  it("does not check producers for brand-new members", async () => {
    const { service, tx } = build({ existing: null, anotherProducer: false });
    await service.addMembers("p1", dto([ProductionRole.ACTOR]), admin);
    expect(tx.membershipRole.findFirst).not.toHaveBeenCalled();
  });
});

it("serializes simultaneous role changes and removals on the same production before checking the last producer", async () => {
  const producers = new Set(["m1", "m2"]);
  const production = { id: "p1", title: "공연", organizationId: null };
  let lockTail = Promise.resolve();
  const query = jest.fn();
  const prisma = { $transaction: jest.fn(async (run) => {
    let release: (() => void) | undefined;
    try {
      return await run({
        $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
          query(sql.join("?"), values);
          const before = lockTail;
          lockTail = new Promise<void>((resolve) => { release = resolve; });
          await before;
          return [{ id: production.id }];
        },
        membership: {
          findUnique: async ({ where: { id } }: { where: { id: string } }) => ({
            id, productionId: production.id, production, primaryRole: ProductionRole.PRODUCER,
            roles: [{ role: ProductionRole.PRODUCER }], user: { id: `user-${id}`, email: "member@example.test", name: "기획자" }
          }),
          update: jest.fn(), delete: jest.fn()
        },
        membershipRole: {
          findFirst: async ({ where }: { where: { membership: { id: { not: string } } } }) =>
            [...producers].find((id) => id !== where.membership.id.not) ?? null,
          deleteMany: async ({ where }: { where: { membershipId: string } }) => { producers.delete(where.membershipId); },
          createMany: jest.fn()
        },
        runSheetItem: { updateMany: jest.fn() }, checklistAssignment: { deleteMany: jest.fn() },
        attendance: { deleteMany: jest.fn() }, castAssignment: { deleteMany: jest.fn() },
        staffAssignment: { deleteMany: jest.fn() }, activityLog: { create: jest.fn() }
      });
    } finally { release?.(); }
  }) };
  const mail = { queueEmail: jest.fn().mockResolvedValue({ id: "mail", status: "QUEUED" }), fromEmail: jest.fn() };
  const notifications = { createNotification: jest.fn().mockResolvedValue({ id: "notification" }) };
  const productionNotifications = new ProductionNotificationsService(prisma as never, { get: jest.fn() } as never, mail as never, notifications as never);
  const service = new ProductionMembersService(prisma as never, new ProductionAccessService(prisma as never), mail as never, notifications as never, productionNotifications);
  const outcomes = await Promise.allSettled([
    service.updateMember("p1", "m1", { roles: [ProductionRole.ACTOR] }, admin),
    service.removeMember("p1", "m2", admin)
  ]);
  expect(query).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenCalledWith(expect.stringMatching(/FROM productions WHERE id = \?.*FOR NO KEY UPDATE/), ["p1"]);
  expect(outcomes.map((item) => item.status)).toEqual(["fulfilled", "rejected"]);
  expect(outcomes[1]).toMatchObject({ reason: expect.objectContaining({ message: "마지막 기획자 권한은 해제할 수 없어요" }) });
  expect([...producers]).toEqual(["m2"]);
});

describe("AddMembersDto", () => {
  const check = (userIds: string[]) =>
    validate(plainToInstance(AddMembersDto, { userIds, roles: ["ACTOR"], primaryRole: "ACTOR" }));

  it("accepts uuid ids", async () => {
    expect(await check([USER_ID])).toHaveLength(0);
  });
  it("rejects non-uuid ids and more than 200 ids", async () => {
    expect(await check(["not-a-uuid"])).not.toHaveLength(0);
    const many = Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(await check(many)).not.toHaveLength(0);
  });
});
