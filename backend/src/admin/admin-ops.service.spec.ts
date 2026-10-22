import { AdminOpsService, mailConfiguration } from "./admin-ops.service";

function fixture(sections: unknown[], backgroundAssetId: string | null = null) {
  const prisma = {
    production: { findMany: jest.fn().mockResolvedValue([{ id: "show", title: "공연", backgroundAssetId }]) },
    performanceSection: { findMany: jest.fn().mockResolvedValue(sections) },
    membership: { groupBy: jest.fn().mockResolvedValue([{ productionId: "show", _count: { _all: 2 } }]) },
    script: { groupBy: jest.fn().mockResolvedValue([]) },
    trackCue: { groupBy: jest.fn().mockResolvedValue([]) },
    scheduleEvent: { groupBy: jest.fn().mockResolvedValue([]) },
    activityLog: { groupBy: jest.fn().mockResolvedValue([]) }
  };
  return new AdminOpsService(prisma as never);
}
const section = (id: string, parentId: string | null, backgroundMode: string, connected = false) => ({ id, parentId, productionId: "show", backgroundMode, media: connected ? [{ asset: { kind: "VIDEO" } }] : [] });

test("manual leaf sections count; inherited background counts; partial media remains incomplete", async () => {
  const service = fixture([section("parent", null, "OWN", true), section("inherited", "parent", "INHERIT"), section("manual", null, "OWN"), section("no-video-needed", null, "NONE")]);
  const { items } = await service.overview();
  expect(items[0].steps.find(step => step.key === "script")).toMatchObject({ done: true, detail: "장면 3개" });
  expect(items[0].steps.find(step => step.key === "video")).toMatchObject({ done: false, detail: "1/2개 장면" });
  expect(items[0].attention).toContain("영상·배경 연결이 필요한 장면이 1개 있습니다.");
  expect(items[0].attention).toContain("담당 행동 큐가 등록되지 않았습니다.");
});
test("explicit background NONE is complete without adding imaginary missing videos", async () => {
  const { items } = await fixture([section("scene", null, "NONE")]).overview();
  expect(items[0].steps.find(step => step.key === "video")).toMatchObject({ done: true, detail: "해당 없음" });
});
test("production background satisfies inherited sections but not a missing OWN background", async () => {
  const { items } = await fixture([section("scene", null, "INHERIT"), section("own", null, "OWN")], "global-video").overview();
  expect(items[0].steps.find(step => step.key === "video")).toMatchObject({ done: false, detail: "1/2개 장면" });
});

test("Resend status uses its own sender and key rather than requiring an SMTP host", () => {
  expect(mailConfiguration({ MAIL_TRANSPORT: "resend", RESEND_FROM_EMAIL: "아트브릿지 <ops@example.test>", RESEND_API_KEY: "qa-key" }))
    .toEqual({ transport: "resend", from: "아트브릿지 <ops@example.test>", real: true });
  expect(mailConfiguration({ MAIL_TRANSPORT: "resend", RESEND_FROM_EMAIL: "ops@example.test" }).real).toBe(false);
  expect(mailConfiguration({ MAIL_TRANSPORT: "resend", MAIL_FROM: "ops@example.test", RESEND_API_KEY: "qa-key" }).real).toBe(false);
});
test("development json and local SMTP are distinguished from configured external SMTP", () => {
  expect(mailConfiguration({ MAIL_TRANSPORT: "json", MAIL_HOST: "smtp.example.test" }).real).toBe(false);
  expect(mailConfiguration({ MAIL_HOST: "localhost" }).real).toBe(false);
  expect(mailConfiguration({ MAIL_HOST: "::1" }).real).toBe(false);
  expect(mailConfiguration({ MAIL_HOST: "smtp.example.test" }).real).toBe(true);
});
