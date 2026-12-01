import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { Prisma, type SystemSetting } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { setSkillExtraResolver, withExtraInstructions } from "./harness/skill";
import { isOverrideInstruction } from "./prompt-safety";
import { MEDIA_MATCH_DEFAULT, PROMPT_EXTRA_LIMIT, PROMPT_KEYS, PROMPT_META, type PromptKey, type PromptMeta } from "./prompt-registry";

const SETTING_KEY = "ai.prompts";
const CACHE_MS = 10_000;
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const changed = () => new ConflictException("다른 관리자가 AI 작업 지침을 바꿨어요. 최신 내용을 불러온 뒤 다시 저장해 주세요.");

type StoredItem = { extra: string; updatedAt: string; updatedById: string };
type Stored = { schemaVersion: 2; revision: string; items: Partial<Record<PromptKey, StoredItem>> };

/** 화면과 API에 내보내는 값. 내장 지침 본문은 포함하지 않는다. */
export type PromptView = PromptMeta & {
  extra: string;
  hasExtra: boolean;
  updatedAt: string | null;
  limit: number;
};
export type PromptSnapshot = { revision: string | null; items: PromptView[] };

function isKey(value: string): value is PromptKey {
  return (PROMPT_KEYS as readonly string[]).includes(value);
}

function parse(row: SystemSetting | null): Stored | null {
  if (!row) return null;
  const value = row.value as Partial<Stored> | null;
  if (!value || value.schemaVersion !== 2 || typeof value.revision !== "string" || !value.items || typeof value.items !== "object") return null;
  const items: Stored["items"] = {};
  for (const key of PROMPT_KEYS) {
    const item = value.items[key];
    if (item && typeof item.extra === "string" && item.extra.trim()) items[key] = item;
  }
  return { schemaVersion: 2, revision: value.revision, items };
}

/** 추가 지침 검증: 길이·제어문자·내장 규칙을 무시하게 만드는 문장. 모델 응답은 서버가 다시 검증하므로 명백한 문제만 막는다. */
export function validatePromptExtra(raw: unknown): string {
  if (typeof raw !== "string") throw new BadRequestException("추가 지침 내용을 확인해 주세요.");
  const content = raw.replace(/\r\n?/g, "\n").trim();
  if (!content) throw new BadRequestException("추가 지침이 비어 있어요. 지우려면 ‘추가 지침 지우기’를 눌러 주세요.");
  if (content.length > PROMPT_EXTRA_LIMIT) throw new BadRequestException(`추가 지침은 ${PROMPT_EXTRA_LIMIT.toLocaleString("ko-KR")}자까지 저장할 수 있어요.`);
  if (controls.test(content)) throw new BadRequestException("추가 지침에 쓸 수 없는 제어 문자가 있어요.");
  if (isOverrideInstruction(content)) throw new BadRequestException("기본 규칙이나 응답 형식을 바꾸거나 내부 지침을 공개하게 하는 문장은 저장할 수 없어요.");
  return content;
}

@Injectable()
export class PromptConfigService implements OnModuleInit {
  private cache: { at: number; value: Stored | null } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    // 하네스·대본 분석이 쓰는 loadSkill이 저장된 추가 지침을 내장 지침 뒤에 붙이게 한다.
    setSkillExtraResolver(name => this.extraFor(name));
  }

  /** 저장된 추가 지침(편집 가능한 항목만). 없으면 null. DB 오류는 내장 지침만 쓰도록 null로 대체해 작업이 멈추지 않게 한다. */
  async extraFor(key: string): Promise<string | null> {
    if (!isKey(key) || !PROMPT_META[key].editable) return null;
    try {
      return (await this.load()).value?.items[key]?.extra ?? null;
    } catch {
      return null;
    }
  }

  /** 영상·음원 연결에 쓰는 지침: 내장 지침 + 운영자 추가 지침. */
  async mediaMatchInstructions(): Promise<string> {
    return withExtraInstructions(MEDIA_MATCH_DEFAULT, await this.extraFor("media-match"));
  }

  async snapshot(): Promise<PromptSnapshot> {
    const stored = parse(await this.prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } }));
    return this.view(stored);
  }

  async save(key: string, revision: string | null, rawContent: unknown, actorId: string): Promise<PromptSnapshot> {
    const promptKey = this.editableKey(key);
    const extra = validatePromptExtra(rawContent);
    return this.write(revision, actorId, "ai.prompt.save", promptKey, current => ({
      schemaVersion: 2, revision: randomUUID(),
      items: { ...(current?.items ?? {}), [promptKey]: { extra, updatedAt: new Date().toISOString(), updatedById: actorId } }
    }), extra);
  }

  async reset(key: string, revision: string | null, actorId: string): Promise<PromptSnapshot> {
    const promptKey = this.editableKey(key);
    return this.write(revision, actorId, "ai.prompt.reset", promptKey, current => {
      const items = { ...(current?.items ?? {}) };
      delete items[promptKey];
      return { schemaVersion: 2, revision: randomUUID(), items };
    });
  }

  private editableKey(key: string): PromptKey {
    if (!isKey(key)) throw new NotFoundException("알 수 없는 AI 작업 지침이에요.");
    if (!PROMPT_META[key].editable) throw new BadRequestException("이 지침은 추가 지침을 받지 않아요.");
    return key;
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const value = parse(await this.prisma.systemSetting.findUnique({ where: { key: SETTING_KEY } }));
    this.cache = { at: Date.now(), value };
    return this.cache;
  }

  private view(stored: Stored | null): PromptSnapshot {
    const items = PROMPT_KEYS.map((key): PromptView => {
      const item = PROMPT_META[key].editable ? stored?.items[key] : undefined;
      return { ...PROMPT_META[key], extra: item?.extra ?? "", hasExtra: Boolean(item), updatedAt: item?.updatedAt ?? null, limit: PROMPT_EXTRA_LIMIT };
    });
    return { revision: stored?.revision ?? null, items };
  }

  private async write(
    revision: string | null, actorId: string, action: string, key: PromptKey,
    update: (current: Stored | null) => Stored, content?: string
  ): Promise<PromptSnapshot> {
    try {
      const result = await this.prisma.$transaction(async tx => {
        const before = await tx.systemSetting.findUnique({ where: { key: SETTING_KEY } });
        const current = parse(before);
        if ((current?.revision ?? null) !== revision) throw changed();
        const next = update(current);
        const data = { value: next as unknown as Prisma.InputJsonValue, updatedById: actorId };
        if (before) {
          const done = await tx.systemSetting.updateMany({
            where: { key: SETTING_KEY, value: { equals: before.value === null ? Prisma.JsonNull : before.value } }, data
          });
          if (done.count !== 1) throw changed();
        } else {
          await tx.systemSetting.create({ data: { key: SETTING_KEY, ...data, valueType: "JSON", description: "AI 작업 추가 지침 (운영 관리자 전용)" } });
        }
        // 지침 본문은 활동 기록에 남기지 않고 길이와 해시만 남긴다.
        await tx.activityLog.create({ data: {
          actorId, action, entity: "SystemSetting", entityId: SETTING_KEY,
          beforeJson: { revision: current?.revision ?? null, prompt: key },
          afterJson: {
            revision: next.revision, prompt: key,
            ...(content ? { length: content.length, hash: createHash("sha256").update(content).digest("hex").slice(0, 16) } : {})
          }
        } });
        return next;
      });
      this.cache = { at: Date.now(), value: result };
      return this.view(result);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) throw changed();
      throw error;
    }
  }
}
