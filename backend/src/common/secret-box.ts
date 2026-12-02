import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * 관리자 화면에서 입력한 API Key 같은 비밀값을 DB에 저장하기 전에 암호화한다.
 * 키는 서버 Secret(LLM_CONFIG_ENCRYPTION_KEY, 없으면 JWT_ACCESS_SECRET)에서 용도별로 파생하고,
 * `context`(예: 서비스 이름)를 인증 데이터에 묶어 다른 용도로 옮겨 쓴 값은 풀리지 않게 한다.
 */
function derivedKey(purpose: string, secret = process.env.LLM_CONFIG_ENCRYPTION_KEY || process.env.JWT_ACCESS_SECRET) {
  if (!secret) throw new Error("ENCRYPTION_SECRET_MISSING");
  return Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), `reading-musical:${purpose}:v1`, 32));
}

export function encryptSecret(plain: string, purpose: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivedKey(purpose), iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", ...[iv, cipher.getAuthTag(), ciphertext].map(value => value.toString("base64url"))].join(".");
}

export function decryptSecret(blob: string, purpose: string, context: string): string {
  const [version, iv, tag, encrypted] = blob.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted) throw new Error("INVALID_ENVELOPE");
  const decipher = createDecipheriv("aes-256-gcm", derivedKey(purpose), Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}
