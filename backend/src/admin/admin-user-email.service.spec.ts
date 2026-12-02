import { BadRequestException, NotFoundException } from "@nestjs/common";
import { AdminUserEmailService } from "./admin-user-email.service";

const actor = { id: "admin", email: "admin@example.com", name: "운영자", platformRole: "SUPER_ADMIN" } as never;
const target = { id: "u1", email: "old@example.com", name: "홍길동", organizationId: null };

function fixture(options: { target?: typeof target | null; taken?: boolean; invitations?: number } = {}) {
  const tx = {
    $queryRaw: jest.fn(),
    user: {
      findUnique: jest.fn(async () => (options.target === undefined ? target : options.target)),
      findFirst: jest.fn(async () => (options.taken ? { id: "other" } : null)),
      update: jest.fn()
    },
    authSession: { updateMany: jest.fn() },
    invitation: { count: jest.fn(async () => options.invitations ?? 0) },
    emailDelivery: { create: jest.fn() },
    activityLog: { create: jest.fn() }
  };
  const prisma = { $transaction: async (callback: (client: typeof tx) => unknown) => callback(tx) };
  return { service: new AdminUserEmailService(prisma as never), tx };
}
const dto = { email: "new@example.com", reason: "전화로 본인 확인(가입자 이름·연락처 일치)" };

it("changes the email, ends every login, notifies both addresses, and records who did it and why", async () => {
  const { service, tx } = fixture({ invitations: 2 });
  expect(await service.change("u1", dto, actor)).toEqual({ ok: true, pendingInvitations: 2 });
  expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { email: "new@example.com" } });
  expect(tx.authSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ revokedReason: "ADMIN_EMAIL_CHANGE" }) }));
  const mails = tx.emailDelivery.create.mock.calls.map(([call]) => call.data);
  expect(mails.map((mail: { toEmail: string }) => mail.toEmail)).toEqual(["old@example.com", "new@example.com"]);
  expect(mails[0].bodyText).not.toContain("new@example.com");
  const log = tx.activityLog.create.mock.calls[0][0].data;
  expect(log).toMatchObject({ actorId: "admin", action: "admin.user.email.change", entityId: "u1", reason: dto.reason });
  expect(JSON.stringify(log)).not.toContain("old@example.com");
  expect(JSON.stringify(log)).not.toContain("new@example.com");
});

it("refuses to change the operator's own email, an unknown member, the same address, and an address in use", async () => {
  await expect(fixture().service.change("admin", dto, actor)).rejects.toBeInstanceOf(BadRequestException);
  await expect(fixture({ target: null }).service.change("u1", dto, actor)).rejects.toBeInstanceOf(NotFoundException);
  await expect(fixture().service.change("u1", { ...dto, email: "OLD@example.com" }, actor)).rejects.toThrow("다른 주소");
  const taken = fixture({ taken: true });
  await expect(taken.service.change("u1", dto, actor)).rejects.toThrow("이미 다른 회원");
  expect(taken.tx.user.update).not.toHaveBeenCalled();
});
