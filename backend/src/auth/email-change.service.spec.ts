import { BadRequestException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { EmailChangeService, maskEmail } from "./email-change.service";

const user = { id: "u1", email: "old@example.com", name: "홍길동", status: "ACTIVE", passwordHash: bcrypt.hashSync("Correct-pass1!", 4) };

function fixture(overrides: { taken?: boolean } = {}) {
  const tx = {
    $queryRaw: jest.fn(),
    user: {
      findUniqueOrThrow: jest.fn(async () => user),
      findFirst: jest.fn(async () => (overrides.taken ? { id: "other" } : null)),
      update: jest.fn()
    },
    authSession: { updateMany: jest.fn() },
    emailDelivery: { create: jest.fn() }
  };
  const prisma = { ...tx, $transaction: async (callback: (client: typeof tx) => unknown) => callback(tx) };
  const registration = {
    readiness: jest.fn(async () => ({ ready: true })),
    requestForEmailChange: jest.fn(async () => ({ challengeId: "c1", expiresAt: new Date(), retryAfterSeconds: 60 })),
    confirmForEmailChange: jest.fn(async () => undefined)
  };
  return { service: new EmailChangeService(prisma as never, registration as never), tx, registration };
}

describe("request", () => {
  it("sends a code to the new address after the password check", async () => {
    const { service, registration } = fixture();
    await service.request("u1", { email: "new@example.com", password: "Correct-pass1!" });
    expect(registration.requestForEmailChange).toHaveBeenCalledWith("u1", "new@example.com", { ready: true });
  });
  it("rejects a wrong password, the same address, and an address another member uses with the same wording", async () => {
    const wrong = fixture();
    await expect(wrong.service.request("u1", { email: "new@example.com", password: "nope" })).rejects.toThrow("비밀번호");
    const same = fixture();
    await expect(same.service.request("u1", { email: "OLD@example.com", password: "Correct-pass1!" })).rejects.toBeInstanceOf(BadRequestException);
    const taken = fixture({ taken: true });
    await expect(taken.service.request("u1", { email: "new@example.com", password: "Correct-pass1!" })).rejects.toThrow("사용할 수 없는 이메일");
    expect(taken.registration.requestForEmailChange).not.toHaveBeenCalled();
  });
});

describe("confirm", () => {
  it("changes the email, signs out every session, and tells the old address with a masked new one", async () => {
    const { service, tx, registration } = fixture();
    const result = await service.confirm("u1", { email: "new@example.com", challengeId: "c1", code: "123456" });
    expect(result).toEqual({ ok: true, email: "new@example.com", reloginRequired: true });
    expect(registration.confirmForEmailChange).toHaveBeenCalledWith("u1", { email: "new@example.com", challengeId: "c1", code: "123456" });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { email: "new@example.com" } });
    expect(tx.authSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ revokedReason: "EMAIL_CHANGE" }) }));
    const mail = tx.emailDelivery.create.mock.calls[0][0].data;
    expect(mail).toMatchObject({ toEmail: "old@example.com", templateKey: "auth.email_changed" });
    expect(mail.bodyText).not.toContain("new@example.com");
    expect(mail.bodyText).toContain("ne***@example.com");
  });
  it("does not change anything when the code is wrong", async () => {
    const { service, tx, registration } = fixture();
    registration.confirmForEmailChange.mockRejectedValueOnce(new Error("invalid"));
    await expect(service.confirm("u1", { email: "new@example.com", challengeId: "c1", code: "000000" })).rejects.toThrow("invalid");
    expect(tx.user.update).not.toHaveBeenCalled();
  });
  it("refuses when the address was taken in the meantime", async () => {
    const { service, tx } = fixture({ taken: true });
    await expect(service.confirm("u1", { email: "new@example.com", challengeId: "c1", code: "123456" })).rejects.toThrow("사용할 수 없는 이메일");
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});

test("shows only the first two letters of the local part", () => {
  expect(maskEmail("abcdef@example.com")).toBe("ab***@example.com");
});
