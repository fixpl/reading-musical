import { ConflictException } from "@nestjs/common";
import { MailConfigService } from "./mail-config.service";
import * as transport from "./resend-mail.transport";

const apiKey = "re_SyntheticKey_1234567890abcdef";
const initial = { revision: null, fromEmail: "아트브릿지 <no-reply@example.com>", apiKey };

function fixture(env: Record<string, string> = { NODE_ENV: "production" }) {
  let row: { key: string; value: unknown; updatedAt: Date } | null = null;
  const tx = {
    $queryRaw: jest.fn(),
    systemSetting: {
      findUnique: jest.fn(async () => row),
      upsert: jest.fn(async ({ create, update }: { create: { key: string; value: unknown }; update: { value: unknown } }) => {
        row = { key: create.key, value: row ? update.value : create.value, updatedAt: new Date("2026-12-02T00:00:00Z") };
      })
    }
  };
  const prisma = { ...tx, $transaction: async (callback: (client: typeof tx) => unknown) => callback(tx) };
  const config = { get: (key: string) => env[key] };
  return { service: new MailConfigService(prisma as never, config as never), stored: () => row };
}

beforeEach(() => { process.env.JWT_ACCESS_SECRET = "synthetic-jwt-secret"; });
afterEach(() => jest.restoreAllMocks());

test("encrypts the key, never returns it, and applies the stored settings in production", async () => {
  const { service, stored } = fixture();
  const saved = await service.save(initial, "admin");
  expect(saved).toMatchObject({ source: "admin", fromEmail: initial.fromEmail, hasApiKey: true, applied: true });
  expect(JSON.stringify(saved)).not.toContain(apiKey);
  expect(JSON.stringify(stored()?.value)).not.toContain(apiKey);
  const reader = await service.effective();
  expect(reader.get("MAIL_TRANSPORT")).toBe("resend");
  expect(reader.get("RESEND_API_KEY")).toBe(apiKey);
  expect(reader.get("RESEND_FROM_EMAIL")).toBe(initial.fromEmail);
  expect(await service.readiness()).toMatchObject({ ready: true, transport: "resend" });
});

test("does not send real mail from a development server that shares the production database", async () => {
  const { service } = fixture({ NODE_ENV: "development", MAIL_TRANSPORT: "json" });
  expect(await service.save(initial, "admin")).toMatchObject({ source: "admin", applied: false });
  const reader = await service.effective();
  expect(reader.get("MAIL_TRANSPORT")).toBe("json");
  expect(reader.get("RESEND_API_KEY")).toBeUndefined();
});

test("uses MAIL_USE_ADMIN_SETTINGS to opt a non-production server in", async () => {
  const { service } = fixture({ NODE_ENV: "development", MAIL_USE_ADMIN_SETTINGS: "true" });
  await service.save(initial, "admin");
  expect((await service.effective()).get("MAIL_TRANSPORT")).toBe("resend");
});

test("requires a key on the first save and rejects stale revisions", async () => {
  const { service } = fixture();
  await expect(service.save({ revision: null, fromEmail: "no-reply@example.com" }, "admin")).rejects.toBeInstanceOf(ConflictException);
  const saved = await service.save(initial, "admin");
  await expect(service.save({ ...initial, revision: null }, "admin")).rejects.toThrow(/다른 관리자/);
  await expect(service.save({ revision: saved.revision, fromEmail: initial.fromEmail }, "admin")).resolves.toMatchObject({ hasApiKey: true });
});

test("keeps the key when only the reply address changes and re-binds it when the sender changes", async () => {
  const { service } = fixture();
  const saved = await service.save(initial, "admin");
  const edited = await service.save({ revision: saved.revision, fromEmail: initial.fromEmail, replyTo: "help@example.com" }, "admin");
  expect((await service.effective()).get("RESEND_API_KEY")).toBe(apiKey);
  await service.save({ revision: edited.revision, fromEmail: "다른 이름 <other@example.com>" }, "admin");
  const reader = await service.effective();
  expect(reader.get("RESEND_API_KEY")).toBe(apiKey);
  expect(reader.get("RESEND_FROM_EMAIL")).toBe("다른 이름 <other@example.com>");
});

test("falls back to the server environment when nothing is saved", async () => {
  const { service } = fixture({ NODE_ENV: "production", MAIL_TRANSPORT: "resend", RESEND_API_KEY: apiKey, RESEND_FROM_EMAIL: "env@example.com" });
  expect(await service.describe()).toMatchObject({ source: "environment", fromEmail: "env@example.com", hasApiKey: true });
  expect((await service.effective()).get("RESEND_FROM_EMAIL")).toBe("env@example.com");
});

test("sends the test mail only to the administrator and explains provider rejections without leaking details", async () => {
  const { service } = fixture();
  const send = jest.spyOn(transport, "sendResendEmail").mockResolvedValueOnce({ messageId: "m" } as never);
  expect(await service.test(initial, "admin@example.com")).toMatchObject({ ok: true, sentTo: "admin@example.com" });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ credential: apiKey, to: "admin@example.com", from: initial.fromEmail }));
  send.mockRejectedValueOnce(new transport.ResendDeliveryError("INVALID", false, 403));
  const failed = await service.test(initial, "admin@example.com");
  expect(failed).toMatchObject({ ok: false, error: expect.stringContaining("도메인") });
  expect(JSON.stringify(failed)).not.toContain(apiKey);
});
