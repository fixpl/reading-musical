import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { Prisma, type LlmConfiguration } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { readLlmSettings, type LlmSettings } from "./ai-contract";
import { llmConnectionIssue } from "./llm-request";
import { probeLlmCapabilities } from "./llm-capability-probe";
import { normalizeManagedLlmUrl, managedLlmFetch } from "./managed-llm-fetch";
import type { LlmConfigDto } from "./llm-config.dto";

const active = { id: "active" };
const changed = () => new ConflictException("다른 관리자가 AI 설정을 변경했습니다. 최신 설정을 불러온 뒤 다시 시도해 주세요.");

@Injectable()
export class LlmConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async revision(): Promise<string | null> {
    return (await this.prisma.llmConfiguration.findUnique({ where: active, select: { revision: true } }))?.revision ?? null;
  }

  async describe() {
    const saved = await this.prisma.llmConfiguration.findUnique({
      where: active, select: { baseUrl: true, model: true, revision: true, updatedAt: true }
    });
    if (saved) return { ...saved, source: "admin" as const, hasApiKey: true };
    try {
      const settings = readLlmSettings(process.env);
      return { source: "environment" as const, baseUrl: settings.baseURL, model: settings.model, hasApiKey: true, revision: null, updatedAt: null };
    } catch {
      return { source: "none" as const, baseUrl: "", model: "", hasApiKey: false, revision: null, updatedAt: null };
    }
  }

  async resolve(): Promise<LlmSettings> {
    const saved = await this.prisma.llmConfiguration.findUnique({ where: active });
    if (!saved) {
      try { return readLlmSettings(process.env); }
      catch { throw new ServiceUnavailableException("운영 관리자에게 AI 연결 설정을 요청해 주세요."); }
    }
    return this.managedSettings(saved.baseUrl, saved.model, this.decrypt(saved));
  }

  async save(dto: LlmConfigDto, userId: string) {
    const { saved, baseUrl, apiKey } = await this.candidate(dto);
    const data = {
      baseUrl, model: dto.model, revision: randomUUID(), updatedById: userId,
      // 키는 주소에 묶여 암호화된다. 저장본 주소가 정규화 전 형태(…/chat/completions)여도 새 주소로 다시 암호화한다.
      encryptedApiKey: dto.apiKey === undefined && saved?.baseUrl === baseUrl ? saved.encryptedApiKey : this.encrypt(apiKey, baseUrl)
    };
    try {
      if (saved) {
        const result = await this.prisma.llmConfiguration.updateMany({ where: { ...active, revision: saved.revision }, data });
        if (result.count !== 1) throw changed();
      } else {
        await this.prisma.llmConfiguration.create({ data: { ...active, ...data } });
      }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw changed();
      throw error;
    }
    return this.describe();
  }

  async restoreEnvironment(revision: string | null) {
    if (revision === null) throw changed();
    const result = await this.prisma.llmConfiguration.deleteMany({ where: { ...active, revision } });
    if (result.count !== 1) throw changed();
    return this.describe();
  }

  async test(dto: LlmConfigDto) {
    const { baseUrl, apiKey } = await this.candidate(dto);
    const started = Date.now();
    try {
      const result = await probeLlmCapabilities(this.managedSettings(baseUrl, dto.model, apiKey));
      return { ...result, latencyMs: result.ok ? Date.now() - started : null };
    } catch (error) {
      return { ok: false, latencyMs: null, checks: { response: false, tools: false, structured: false },
        error: llmConnectionIssue(error) ?? "연결을 확인하지 못했어요. 공개 HTTPS 주소와 모델 ID를 확인해 주세요." };
    }
  }

  private async candidate(dto: LlmConfigDto) {
    let baseUrl: string;
    try { baseUrl = normalizeManagedLlmUrl(dto.baseUrl); }
    catch { throw new BadRequestException("Base URL은 공개 DNS 이름을 사용하는 HTTPS 주소여야 합니다."); }
    const saved = await this.prisma.llmConfiguration.findUnique({ where: active });
    if ((saved?.revision ?? null) !== dto.revision) throw changed();
    if (dto.apiKey !== undefined) return { saved, baseUrl, apiKey: dto.apiKey };
    if (!saved || this.comparableUrl(saved.baseUrl) !== baseUrl) throw new BadRequestException("새 Base URL을 사용하려면 해당 API Key를 입력해 주세요.");
    return { saved, baseUrl, apiKey: this.decrypt(saved) };
  }

  private comparableUrl(value: string) {
    try { return normalizeManagedLlmUrl(value); } catch { return value; }
  }

  private managedSettings(baseUrl: string, model: string, apiKey: string): LlmSettings {
    const settings = readLlmSettings({ LLM_BASE_URL: baseUrl, LLM_MODEL: model, LLM_API_KEY: apiKey });
    return { ...settings, seed: undefined, fetch: managedLlmFetch(baseUrl) };
  }

  private encryptionKey() {
    const secret = process.env.LLM_CONFIG_ENCRYPTION_KEY || process.env.JWT_ACCESS_SECRET;
    if (!secret) throw new ServiceUnavailableException("서버의 AI 설정 암호화 키를 확인해 주세요.");
    return Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), "reading-musical:llm-config:v1", 32));
  }

  private encrypt(apiKey: string, baseUrl: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey(), iv);
    cipher.setAAD(Buffer.from(baseUrl));
    const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
    return ["v1", ...[iv, cipher.getAuthTag(), ciphertext].map(value => value.toString("base64url"))].join(".");
  }

  private decrypt(saved: Pick<LlmConfiguration, "baseUrl" | "encryptedApiKey">) {
    try {
      const [version, iv, tag, encrypted] = saved.encryptedApiKey.split(".");
      if (version !== "v1") throw new Error("Invalid envelope");
      const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey(), Buffer.from(iv, "base64url"));
      decipher.setAAD(Buffer.from(saved.baseUrl));
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
    } catch {
      throw new ServiceUnavailableException("저장된 AI 설정을 읽을 수 없습니다. API Key를 다시 입력해 주세요.");
    }
  }
}
