import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { Prisma, type SystemSetting } from "@prisma/client";
import type { RequestUser } from "../common/types/request-user";
import { PrismaService } from "../prisma/prisma.service";
import { PROGRAM_MANUAL_VERSION } from "./assistant-program-manual";
import { ASSISTANT_ADMIN_PATHS, ASSISTANT_PRODUCTION_PATHS, type AssistantSettingsContentDto, type PublishAssistantSettingsDto, type SaveAssistantSettingsDto } from "./assistant-settings.dto";

export type AssistantSettingsContent = AssistantSettingsContentDto;
export type PublishedAssistantSettings = { version: string; publishedAt: string; content: AssistantSettingsContent };
export type AssistantSettingsSnapshot = {
  revision: string | null;
  draft: AssistantSettingsContent;
  published: PublishedAssistantSettings | null;
  updatedAt: string | null;
  builtinVersion: string;
};

type StoredSettings = { schemaVersion: 1; revision: string; draft: AssistantSettingsContent; published: PublishedAssistantSettings | null };
const SETTING_KEY = "assistant.knowledge";
const CONTENT_LIMIT = 24_000;
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const invalid = () => new BadRequestException("운영 안내서의 입력값을 확인해 주세요.");
const changed = () => new ConflictException("다른 관리자가 운영 안내서를 바꿨어요. 최신 내용을 불러온 뒤 다시 저장해 주세요.");
const emptyContent = (): AssistantSettingsContent => ({ organizationName: "", responseStyle: "guided", instructions: "", articles: [] });

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

function keys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw invalid();
}

function text(value: unknown, limit: number, required = true): string {
  if (typeof value !== "string" || value.length > limit || controls.test(value)) throw invalid();
  const result = value.trim();
  if (required && !result) throw invalid();
  return result;
}

function list(value: unknown, maxLength: number): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) throw invalid();
  return value.map(item => text(item, maxLength));
}

/** Saved documents are validated again: a damaged/unknown schema must not be overwritten. */
function content(value: unknown): AssistantSettingsContent {
  const input = object(value);
  keys(input, ["organizationName", "responseStyle", "instructions", "articles"]);
  if (Buffer.byteLength(JSON.stringify(input), "utf8") > CONTENT_LIMIT) throw new BadRequestException("운영 안내서는 전체 24KB까지 저장할 수 있어요. 내용을 나누거나 줄여 주세요.");
  if (input.responseStyle !== "guided" && input.responseStyle !== "concise") throw invalid();
  if (!Array.isArray(input.articles) || input.articles.length > 24) throw invalid();
  const ids = new Set<string>();
  const articles = input.articles.map(value => {
    const article = object(value);
    keys(article, ["id", "title", "keywords", "summary", "steps", "path", "production"]);
    if (typeof article.id !== "string" || !uuid.test(article.id) || typeof article.production !== "boolean" || typeof article.path !== "string") throw invalid();
    const id = article.id.toLowerCase();
    if (ids.has(id)) throw new BadRequestException("같은 안내 항목이 중복돼 있어요. 목록을 확인해 주세요.");
    ids.add(id);
    const allowed: readonly string[] = article.production ? ASSISTANT_PRODUCTION_PATHS : ASSISTANT_ADMIN_PATHS;
    if (!allowed.includes(article.path)) throw new BadRequestException("안내에 연결할 화면을 목록에서 골라 주세요.");
    return {
      id, title: text(article.title, 100), keywords: list(article.keywords, 40), summary: text(article.summary, 500),
      steps: list(article.steps, 500), path: article.path, production: article.production
    };
  });
  return { organizationName: text(input.organizationName, 80, false), responseStyle: input.responseStyle, instructions: text(input.instructions, 2000, false), articles };
}

function stored(row: SystemSetting): StoredSettings {
  try {
    const value = object(row.value);
    keys(value, ["schemaVersion", "revision", "draft", "published"]);
    if (row.valueType !== "JSON" || value.schemaVersion !== 1 || typeof value.revision !== "string" || !uuid.test(value.revision)) throw invalid();
    let published: PublishedAssistantSettings | null = null;
    if (value.published !== null) {
      const source = object(value.published);
      keys(source, ["version", "publishedAt", "content"]);
      if (typeof source.version !== "string" || !uuid.test(source.version) || typeof source.publishedAt !== "string" || !Number.isFinite(Date.parse(source.publishedAt))) throw invalid();
      published = { version: source.version, publishedAt: source.publishedAt, content: content(source.content) };
    }
    return { schemaVersion: 1, revision: value.revision, draft: content(value.draft), published };
  } catch {
    throw new ServiceUnavailableException("저장된 운영 안내서를 읽지 못했어요. 시스템 담당자에게 확인을 요청해 주세요.");
  }
}

@Injectable()
export class AssistantSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(user: RequestUser): Promise<AssistantSettingsSnapshot> {
    this.assertOperator(user);
    const row = await this.prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } });
    return this.snapshot(row ? stored(row) : null, row?.updatedAt ?? null);
  }

  async getPublished(): Promise<PublishedAssistantSettings | null> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } });
    return row ? stored(row).published : null;
  }

  async save(dto: SaveAssistantSettingsDto, user: RequestUser): Promise<AssistantSettingsSnapshot> {
    this.assertOperator(user);
    if (dto.revision !== null && (typeof dto.revision !== "string" || !uuid.test(dto.revision))) throw invalid();
    const draft = content(dto.content);
    return this.write(dto.revision, user.id, "assistant.settings.draft", current => ({
      schemaVersion: 1, revision: randomUUID(), draft, published: current?.published ?? null
    }));
  }

  async publish(dto: PublishAssistantSettingsDto, user: RequestUser): Promise<AssistantSettingsSnapshot> {
    this.assertOperator(user);
    if (typeof dto.revision !== "string" || !uuid.test(dto.revision)) throw invalid();
    return this.write(dto.revision, user.id, "assistant.settings.publish", current => {
      if (!current) throw changed();
      return { ...current, revision: randomUUID(), published: { version: randomUUID(), publishedAt: new Date().toISOString(), content: content(current.draft) } };
    });
  }

  private async write(revision: string | null, actorId: string, action: string, update: (current: StoredSettings | null) => StoredSettings) {
    try {
      return await this.prisma.$transaction(async tx => {
        const before = await tx.systemSetting.findUnique({ where: { key: SETTING_KEY } });
        const current = before ? stored(before) : null;
        if ((current?.revision ?? null) !== revision) throw changed();
        const next = update(current);
        const now = new Date();
        const data = { value: next as unknown as Prisma.InputJsonValue, updatedById: actorId, updatedAt: now };
        if (before) {
          const result = await tx.systemSetting.updateMany({
            where: { key: SETTING_KEY, value: { equals: before.value === null ? Prisma.JsonNull : before.value } }, data
          });
          if (result.count !== 1) throw changed();
        } else {
          await tx.systemSetting.create({ data: { key: SETTING_KEY, ...data, valueType: "JSON", description: "AI 도우미 운영 안내 (관리자 전용)" } });
        }
        // Keep copied instructions and article text out of activity logs.
        await tx.activityLog.create({ data: {
          actorId, action, entity: "SystemSetting", entityId: SETTING_KEY,
          beforeJson: { revision: current?.revision ?? null, articleCount: current?.draft.articles.length ?? 0 },
          afterJson: { revision: next.revision, articleCount: next.draft.articles.length, publishedVersion: next.published?.version ?? null }
        } });
        return this.snapshot(next, now);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) throw changed();
      throw error;
    }
  }

  private snapshot(value: StoredSettings | null, updatedAt: Date | null): AssistantSettingsSnapshot {
    return structuredClone({
      revision: value?.revision ?? null, draft: value?.draft ?? emptyContent(), published: value?.published ?? null,
      updatedAt: updatedAt?.toISOString() ?? null, builtinVersion: PROGRAM_MANUAL_VERSION
    });
  }

  private assertOperator(user: RequestUser) {
    if (user.platformRole !== "SUPER_ADMIN") throw new ForbiddenException("운영 관리자만 사용할 수 있어요.");
  }
}
