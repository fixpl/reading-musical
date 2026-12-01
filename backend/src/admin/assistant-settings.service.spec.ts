import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { GUARDS_METADATA, HEADERS_METADATA } from "@nestjs/common/constants";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { Prisma, type SystemSetting } from "@prisma/client";
import { PLATFORM_ROLES_KEY } from "../common/decorators/platform-roles.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import type { RequestUser } from "../common/types/request-user";
import type { PrismaService } from "../prisma/prisma.service";
import { AssistantSettingsController } from "./assistant-settings.controller";
import { PublishAssistantSettingsDto, SaveAssistantSettingsDto } from "./assistant-settings.dto";
import { AssistantSettingsService, type AssistantSettingsContent } from "./assistant-settings.service";

const operator: RequestUser = { id: "owner", name: "운영자", email: "owner@example.invalid", platformRole: "SUPER_ADMIN" };
const article = () => ({
  id: randomUUID(), title: "공연 신청 상담", keywords: ["상담", "신청 확인"], summary: "신청 내용을 확인하고 답변을 준비해요.",
  steps: ["공연 신청 목록에서 신청을 골라 주세요.", "희망 날짜를 확인해 주세요."], path: "/admin/inquiries", production: false
});
const content = (): AssistantSettingsContent => ({ organizationName: "아트브릿지", responseStyle: "guided", instructions: "확인할 일이 많으면 순서를 나눠 안내해 주세요.", articles: [article()] });
const copy = <T>(value: T): T => structuredClone(value);

function setup(initial: SystemSetting | null = null) {
  let row = initial;
  const tx = {
    systemSetting: {
      findUnique: jest.fn(async () => copy(row)),
      create: jest.fn(async ({ data }) => {
        if (row) throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
        row = { ...data, createdAt: new Date() };
        return copy(row);
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        if (!row || JSON.stringify(where.value.equals) !== JSON.stringify(row.value)) return { count: 0 };
        row = { ...row, ...data };
        return { count: 1 };
      })
    },
    activityLog: { create: jest.fn().mockResolvedValue({}) }
  };
  const db = { ...tx, $transaction: jest.fn(async (work: (db: typeof tx) => unknown) => {
    const before = copy(row);
    try { return await work(tx); }
    catch (error) { row = before; throw error; }
  }) };
  return { db, service: new AssistantSettingsService(db as unknown as PrismaService), row: () => copy(row) };
}

describe("assistant operator knowledge settings", () => {
  test("empty reads do not create settings and contain no unpublished instructions", async () => {
    const { db, service } = setup();
    await expect(service.getSettings(operator)).resolves.toMatchObject({
      revision: null, draft: { organizationName: "", responseStyle: "guided", instructions: "", articles: [] }, published: null, updatedAt: null
    });
    await expect(service.getPublished()).resolves.toBeNull();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.systemSetting.create).not.toHaveBeenCalled();
  });

  test.each(["MEMBER", "ORG_ADMIN"] as const)("%s cannot read, save or publish even through direct service calls", async role => {
    const { db, service } = setup();
    const member = { ...operator, platformRole: role };
    await expect(service.getSettings(member)).rejects.toThrow(ForbiddenException);
    await expect(service.save({ revision: null, content: content() }, member)).rejects.toThrow(ForbiddenException);
    await expect(service.publish({ revision: randomUUID() }, member)).rejects.toThrow(ForbiddenException);
    expect(db.systemSetting.findUnique).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("drafts stay separate from published content and publish only the saved revision", async () => {
    const { service, db } = setup();
    const initial = content();
    const saved = await service.save({ revision: null, content: initial }, operator);
    expect(saved.revision).toMatch(/^[a-f\d-]{36}$/);
    expect(saved.published).toBeNull();
    await expect(service.getPublished()).resolves.toBeNull();
    const published = await service.publish({ revision: saved.revision! }, operator);
    expect(published.revision).not.toBe(saved.revision);
    expect(published.published?.content).toEqual(initial);
    expect(published.published?.version).not.toBe(published.revision);
    expect(published.published?.publishedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    await expect(service.getPublished()).resolves.toEqual(published.published);
    expect(db.activityLog.create.mock.calls.map(([call]) => call.data.action)).toEqual(["assistant.settings.draft", "assistant.settings.publish"]);
  });

  test("editing or removing draft articles does not change the last published version", async () => {
    const { service } = setup();
    const saved = await service.save({ revision: null, content: content() }, operator);
    const published = await service.publish({ revision: saved.revision! }, operator);
    const next = await service.save({ revision: published.revision, content: { ...content(), articles: [], instructions: "다른 초안" } }, operator);
    expect(next.draft.articles).toEqual([]);
    expect(next.published).toEqual(published.published);
    await expect(service.getPublished()).resolves.toEqual(published.published);
    next.published!.content.articles[0].summary = "브라우저의 변경";
    expect((await service.getPublished())?.content.articles[0].summary).not.toBe("브라우저의 변경");
  });

  test("stale saves and publishing without a saved draft are conflicts", async () => {
    const { service, db } = setup();
    await expect(service.publish({ revision: randomUUID() }, operator)).rejects.toThrow(ConflictException);
    const saved = await service.save({ revision: null, content: content() }, operator);
    await expect(service.save({ revision: null, content: content() }, operator)).rejects.toThrow(ConflictException);
    await expect(service.publish({ revision: randomUUID() }, operator)).rejects.toThrow(ConflictException);
    expect((await service.getSettings(operator)).revision).toBe(saved.revision);
    expect(db.activityLog.create).toHaveBeenCalledTimes(1);
  });

  test("a lost CAS never writes an activity record or reports a published version", async () => {
    const { service, db } = setup();
    const saved = await service.save({ revision: null, content: content() }, operator);
    db.systemSetting.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.publish({ revision: saved.revision! }, operator)).rejects.toThrow(ConflictException);
    expect(db.activityLog.create).toHaveBeenCalledTimes(1);
    expect((await service.getSettings(operator)).published).toBeNull();
  });

  test("initial creation races become conflicts", async () => {
    const { service, db } = setup();
    db.systemSetting.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));
    await expect(service.save({ revision: null, content: content() }, operator)).rejects.toThrow(ConflictException);
    expect(db.activityLog.create).not.toHaveBeenCalled();
  });

  test("failed audit writes roll back both draft changes and publishing", async () => {
    const { service, db } = setup();
    db.activityLog.create.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(service.save({ revision: null, content: content() }, operator)).rejects.toThrow("audit unavailable");
    await expect(service.getSettings(operator)).resolves.toMatchObject({ revision: null });
    const saved = await service.save({ revision: null, content: content() }, operator);
    db.activityLog.create.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(service.publish({ revision: saved.revision! }, operator)).rejects.toThrow("audit unavailable");
    await expect(service.getPublished()).resolves.toBeNull();
    expect((await service.getSettings(operator)).revision).toBe(saved.revision);
  });

  test("audit metadata excludes copied article text, organization names and instructions", async () => {
    const { service, db } = setup();
    const saved = await service.save({ revision: null, content: content() }, operator);
    await service.publish({ revision: saved.revision! }, operator);
    const logs = JSON.stringify(db.activityLog.create.mock.calls);
    expect(logs).not.toContain("아트브릿지");
    expect(logs).not.toContain("공연 신청 상담");
    expect(logs).not.toContain("확인할 일이 많으면");
    expect(logs).toContain("articleCount");
  });

  test.each([
    { path: "https://example.invalid", production: false },
    { path: "/admin/members/another-user", production: false },
    { path: "/admin/inquiries", production: true },
    { path: "/schedule", production: false },
    { path: "/admin/inquiries?secret=private", production: false },
    { path: "/../admin", production: false }
  ])("rejects external, dynamic and mismatched routes: %j", async patch => {
    const { service, db } = setup();
    await expect(service.save({ revision: null, content: { ...content(), articles: [{ ...article(), ...patch }] } }, operator)).rejects.toThrow(BadRequestException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("accepts a production-relative route without capturing an individual performance ID", async () => {
    const { service } = setup();
    await expect(service.save({ revision: null, content: { ...content(), articles: [{ ...article(), path: "/manage/casting", production: true }] } }, operator))
      .resolves.toMatchObject({ draft: { articles: [{ path: "/manage/casting", production: true }] } });
  });

  test.each(["/manage/recruitment", "/manage/planning"])("connects an operator procedure to %s only within a production", async path => {
    const { service } = setup();
    const saved = await service.save({ revision: null, content: { ...content(), articles: [{ ...article(), path, production: true }] } }, operator);
    expect(saved.draft.articles[0]).toMatchObject({ path, production: true });
    await expect(service.save({ revision: saved.revision, content: { ...content(), articles: [{ ...article(), path, production: false }] } }, operator))
      .rejects.toThrow(BadRequestException);
    expect((await service.getSettings(operator)).draft.articles[0]).toMatchObject({ path, production: true });
  });

  test("rejects duplicate IDs, empty steps, controls and excessive document size", async () => {
    const { service, db } = setup();
    const repeated = article();
    const invalid = [
      { ...content(), articles: [repeated, repeated] },
      { ...content(), articles: [{ ...article(), steps: [] }] },
      { ...content(), articles: [{ ...article(), keywords: [" "] }] },
      { ...content(), instructions: "설정\u0000" },
      { ...content(), articles: Array.from({ length: 12 }, () => ({ ...article(), steps: ["가".repeat(500), "나".repeat(500)] })) }
    ];
    for (const candidate of invalid) await expect(service.save({ revision: null, content: candidate }, operator)).rejects.toThrow(BadRequestException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test.each([null, {}, { schemaVersion: 2 }, { schemaVersion: 1, revision: randomUUID(), draft: content() }])("damaged or unknown stored documents are never replaced: %j", async value => {
    const initial = { key: "assistant.knowledge", value, valueType: "JSON", description: null, updatedById: null, createdAt: new Date(), updatedAt: new Date() } as SystemSetting;
    const { service, db } = setup(initial);
    await expect(service.getSettings(operator)).rejects.toThrow(ServiceUnavailableException);
    await expect(service.getPublished()).rejects.toThrow(ServiceUnavailableException);
    await expect(service.save({ revision: null, content: content() }, operator)).rejects.toThrow(ServiceUnavailableException);
    expect(db.systemSetting.create).not.toHaveBeenCalled();
    expect(db.systemSetting.updateMany).not.toHaveBeenCalled();
  });

  test("controller routes require an authenticated platform operator and disable response caching", () => {
    expect(Reflect.getMetadata(PLATFORM_ROLES_KEY, AssistantSettingsController)).toEqual(["SUPER_ADMIN"]);
    expect(Reflect.getMetadata(GUARDS_METADATA, AssistantSettingsController)).toEqual([JwtAuthGuard, RolesGuard]);
    for (const method of ["get", "save", "publish"] as const) {
      expect(Reflect.getMetadata(HEADERS_METADATA, AssistantSettingsController.prototype[method])).toEqual(expect.arrayContaining([{ name: "Cache-Control", value: "no-store" }]));
    }
  });

  test("DTO validation requires all nested fields and rejects unknown keys", async () => {
    const good = { revision: null, content: content() };
    expect(await validate(plainToInstance(SaveAssistantSettingsDto, good), { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
    const malformed = [
      { content: content() }, { ...good, revision: "old" }, { ...good, content: { ...content(), responseStyle: "automatic" } },
      { ...good, content: { ...content(), articles: [{ ...article(), production: "false" }] } },
      { ...good, content: { ...content(), articles: [{ ...article(), steps: [" "] }] } },
      { ...good, content: { ...content(), systemPrompt: "override" } }
    ];
    for (const candidate of malformed) expect((await validate(plainToInstance(SaveAssistantSettingsDto, candidate), { whitelist: true, forbidNonWhitelisted: true })).length).toBeGreaterThan(0);
    expect((await validate(plainToInstance(PublishAssistantSettingsDto, { revision: null }))).length).toBeGreaterThan(0);
  });
});
