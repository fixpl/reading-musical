import { randomUUID } from "node:crypto";
import { ConflictException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { decryptSecret, encryptSecret } from "../common/secret-box";
import type { MailSettingsDto } from "./mail-config.dto";
import { mailReadiness } from "./mail-dispatch-policy";
import { ResendDeliveryError, sendResendEmail } from "./resend-mail.transport";

const KEY = "mail.resend";
const PURPOSE = "mail-config";
type Stored = { fromEmail: string; replyTo: string | null; encryptedApiKey: string; revision: string };
export type ConfigReader = { get<T = string>(key: string): T | undefined };

const changed = () => new ConflictException("다른 관리자가 메일 설정을 변경했어요. 최신 설정을 불러온 뒤 다시 시도해 주세요.");
const isStored = (value: unknown): value is Stored => {
  const item = value as Partial<Stored> | null;
  return Boolean(item && typeof item.fromEmail === "string" && typeof item.encryptedApiKey === "string" && typeof item.revision === "string");
};

/**
 * 메일 발송(Resend) 설정. 관리자 화면에서 저장한 보내는 주소·API Key를 우선 쓰고, 저장한 값이 없으면 서버 환경변수(RESEND_*)를 쓴다.
 * 개발 서버가 운영 DB를 함께 쓰는 경우 실제 회원에게 메일이 나가지 않도록, 운영(NODE_ENV=production)이거나
 * MAIL_USE_ADMIN_SETTINGS=true일 때만 저장한 설정을 적용한다. API Key는 암호화해 저장하고 조회 응답에 싣지 않는다.
 */
@Injectable()
export class MailConfigService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private adminSettingsActive() {
    return this.config.get("NODE_ENV") === "production" || String(this.config.get("MAIL_USE_ADMIN_SETTINGS") ?? "").toLowerCase() === "true";
  }

  private async stored() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: KEY } });
    return row && isStored(row.value) ? { ...row.value, updatedAt: row.updatedAt } : null;
  }

  private apiKeyOf(stored: Stored) {
    try { return decryptSecret(stored.encryptedApiKey, PURPOSE, stored.fromEmail.toLowerCase()); }
    catch { throw new ServiceUnavailableException("저장된 메일 설정을 읽을 수 없어요. API Key를 다시 입력해 주세요."); }
  }

  async revision(): Promise<string | null> { return (await this.stored())?.revision ?? null; }

  /** 화면에 보여 줄 현재 설정. API Key는 포함하지 않는다. */
  async describe() {
    const stored = await this.stored();
    const env = this.envResend();
    return {
      source: stored ? ("admin" as const) : env ? ("environment" as const) : ("none" as const),
      fromEmail: stored?.fromEmail ?? env?.from ?? "",
      replyTo: stored?.replyTo ?? env?.replyTo ?? "",
      hasApiKey: Boolean(stored || env),
      revision: stored?.revision ?? null,
      updatedAt: stored?.updatedAt ?? null,
      // 저장한 설정이 실제로 쓰이는지(개발 환경에서는 쓰이지 않는다).
      applied: stored ? this.adminSettingsActive() : Boolean(env),
      sendingEnabled: String(this.config.get("MAIL_SENDING_ENABLED") ?? "true").toLowerCase() === "true"
    };
  }

  private envResend() {
    const apiKey = this.config.get<string>("RESEND_API_KEY")?.trim();
    const from = this.config.get<string>("RESEND_FROM_EMAIL")?.trim();
    return apiKey && from && (this.config.get<string>("MAIL_TRANSPORT") || "").trim().toLowerCase() === "resend"
      ? { apiKey, from, replyTo: this.config.get<string>("RESEND_REPLY_TO")?.trim() || null } : null;
  }

  /** 발송에 쓸 설정 값 읽기. 저장한 설정이 있으면 Resend로 덮어쓰고, 나머지 값은 환경변수를 그대로 쓴다. */
  async effective(): Promise<ConfigReader> {
    if (!this.adminSettingsActive()) return this.config;
    const stored = await this.stored();
    if (!stored) return this.config;
    const overlay: Record<string, string> = {
      MAIL_TRANSPORT: "resend", RESEND_API_KEY: this.apiKeyOf(stored), RESEND_FROM_EMAIL: stored.fromEmail, RESEND_REPLY_TO: stored.replyTo ?? "",
      MAIL_FROM: stored.fromEmail
    };
    return { get: <T = string>(key: string) => (key in overlay ? overlay[key] : this.config.get(key)) as T | undefined };
  }

  async readiness() { return mailReadiness(await this.effective()); }

  async save(dto: MailSettingsDto, userId: string) {
    const fromEmail = dto.fromEmail.trim();
    const replyTo = dto.replyTo?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${KEY}, 0))`;
      const row = await tx.systemSetting.findUnique({ where: { key: KEY } });
      const current = row && isStored(row.value) ? row.value : null;
      if ((current?.revision ?? null) !== dto.revision) throw changed();
      let encryptedApiKey = current?.encryptedApiKey;
      if (dto.apiKey) encryptedApiKey = encryptSecret(dto.apiKey.trim(), PURPOSE, fromEmail.toLowerCase());
      else if (current && current.fromEmail.toLowerCase() !== fromEmail.toLowerCase()) {
        // 키는 보내는 주소에 묶여 암호화돼 있어 주소가 바뀌면 같은 키를 다시 입력받아야 한다.
        encryptedApiKey = encryptSecret(this.apiKeyOf(current), PURPOSE, fromEmail.toLowerCase());
      }
      if (!encryptedApiKey) throw new ConflictException("처음 저장할 때는 Resend API Key를 입력해 주세요.");
      const value: Stored = { fromEmail, replyTo, encryptedApiKey, revision: randomUUID() };
      await tx.systemSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, value, valueType: "JSON", description: "메일 발송(Resend) 설정", updatedById: userId },
        update: { value, updatedById: userId }
      });
    });
    return this.describe();
  }

  /** 입력한 설정으로 관리자 본인에게 테스트 메일을 보내 본다. 저장하지 않으며 발송 대기열도 거치지 않는다. */
  async test(dto: MailSettingsDto, toEmail: string) {
    const stored = await this.stored();
    let apiKey = dto.apiKey?.trim();
    if (!apiKey && stored) apiKey = this.apiKeyOf(stored);
    if (!apiKey) apiKey = this.envResend()?.apiKey;
    if (!apiKey) return { ok: false, error: "API Key를 입력해 주세요." };
    const started = Date.now();
    try {
      await sendResendEmail({
        credential: apiKey, idempotencyKey: `mail-settings-test/${randomUUID()}`, from: dto.fromEmail.trim(),
        replyTo: dto.replyTo?.trim() || undefined, to: toEmail, subject: "[아트브릿지] 메일 설정 테스트",
        text: "이 메일이 보이면 Resend 메일 설정이 정상이에요.\n관리자 화면에서 메일 설정을 확인하려고 보낸 메일이에요. 답장하지 않으셔도 돼요."
      });
      return { ok: true, error: null, latencyMs: Date.now() - started, sentTo: toEmail };
    } catch (error) {
      return { ok: false, latencyMs: null, error: this.explain(error) };
    }
  }

  private explain(error: unknown) {
    if (!(error instanceof ResendDeliveryError)) return "메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.";
    if (error.status === 401 || error.status === 403) return "Resend가 이 API Key나 보내는 주소를 허용하지 않았어요. 키가 맞는지, 보내는 도메인을 Resend에서 인증했는지 확인해 주세요.";
    if (error.status === 422) return "보내는 주소나 받는 주소 형식을 Resend가 받아들이지 않았어요. 주소를 확인해 주세요.";
    if (error.status === 429) return "Resend의 발송 한도에 도달했어요. 잠시 후 다시 시도해 주세요.";
    return error.retryable ? "Resend에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." : "Resend가 요청을 거절했어요. 설정을 확인해 주세요.";
  }
}
