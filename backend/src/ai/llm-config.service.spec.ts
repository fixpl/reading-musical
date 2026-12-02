import { LlmConfigService } from "./llm-config.service";
import type { LlmConfigDto } from "./llm-config.dto";
import * as capability from "./llm-capability-probe";

const baseUrl = "https://gateway.example.com/v1";
const apiKey = "synthetic-api-key";
const initial: LlmConfigDto = { revision: null, baseUrl, model: "test-model", apiKey };

function fixture() {
  type Row = { id: string; baseUrl: string; model: string; revision: string; updatedById: string; encryptedApiKey: string; updatedAt: Date };
  let row: Row | null = null;
  const store = {
    findUnique: jest.fn(async ({ select }: { select?: Partial<Record<keyof Row, boolean>> }) =>
      row && (select ? Object.fromEntries(Object.keys(select).map(key => [key, row?.[key as keyof Row]])) : row)),
    create: jest.fn(async ({ data }: { data: Omit<Row, "updatedAt"> }) => { row = { ...data, updatedAt: new Date() }; }),
    updateMany: jest.fn(async ({ where, data }: { where: { revision: string }; data: Partial<Row> }) => {
      if (!row || row.revision !== where.revision) return { count: 0 };
      row = { ...row, ...data };
      return { count: 1 };
    }),
    deleteMany: jest.fn(async ({ where }: { where: { revision: string } }) => {
      if (!row || row.revision !== where.revision) return { count: 0 };
      row = null;
      return { count: 1 };
    })
  };
  return { config: new LlmConfigService({ llmConfiguration: store } as never), store, stored: () => row };
}

beforeEach(() => jest.replaceProperty(process, "env", {
  LLM_CONFIG_ENCRYPTION_KEY: "synthetic-encryption-secret",
  LLM_BASE_URL: "https://env.example.com/v1", LLM_MODEL: "env-model", LLM_API_KEY: "synthetic-env-key"
}));
afterEach(() => jest.restoreAllMocks());

test("stored credentials are encrypted, masked, and used across service instances", async () => {
  const { config, store, stored } = fixture();
  const saved = await config.save({ ...initial, baseUrl: baseUrl + "/" }, "admin");
  expect(saved).toMatchObject({ source: "admin", baseUrl, model: initial.model, hasApiKey: true });
  expect(JSON.stringify(saved)).not.toContain(apiKey);
  expect(stored()?.encryptedApiKey).toMatch(/^v1\./);
  expect(stored()?.encryptedApiKey).not.toContain(apiKey);
  const secondInstance = new LlmConfigService({ llmConfiguration: store } as never);
  expect(await secondInstance.resolve()).toMatchObject({ apiKey, model: initial.model, baseURL: baseUrl });
});

test("keeps the key on model-only edits, requires a new key for a changed address, and rejects stale saves", async () => {
  const { config } = fixture();
  const saved = await config.save(initial, "admin");
  const edited = await config.save({ revision: saved.revision, baseUrl, model: "another-model" }, "admin");
  expect(await config.resolve()).toMatchObject({ apiKey, model: "another-model" });
  await expect(config.save({ revision: edited.revision, baseUrl: baseUrl + "/different", model: "other" }, "admin"))
    .rejects.toThrow(/API Key/);
  await expect(config.save({ ...initial, revision: saved.revision }, "admin")).rejects.toThrow(/다른 관리자/);
});

test("ignores the server LLM_* environment: without a saved admin setting there is no connection", async () => {
  const { config } = fixture();
  expect(await config.describe()).toMatchObject({ source: "none", baseUrl: "", model: "", hasApiKey: false });
  await expect(config.resolve()).rejects.toThrow(/AI 연결 설정/);
});

test("이미 …/chat/completions로 저장된 설정도 키를 다시 넣지 않고 쓰고, 다시 저장하면 기본 주소로 정리한다", async () => {
  const { config, store, stored } = fixture();
  const legacy = baseUrl + "/chat/completions";
  const encryptedApiKey = (config as unknown as { encrypt(key: string, url: string): string }).encrypt(apiKey, legacy);
  await store.create({ data: { id: "row", baseUrl: legacy, model: "m1", revision: "r1", updatedById: "admin", encryptedApiKey } });
  expect(await config.resolve()).toMatchObject({ apiKey, baseURL: baseUrl, model: "m1" });
  const next = await config.save({ revision: "r1", baseUrl: legacy, model: "m2" }, "admin");
  expect(next).toMatchObject({ baseUrl: baseUrl, model: "m2" });
  expect(stored()?.baseUrl).toBe(baseUrl);
  expect(await config.resolve()).toMatchObject({ apiKey, baseURL: baseUrl, model: "m2" });
});

test("rejects private destinations and supports key replacement after secret rotation", async () => {
  const { config } = fixture();
  await expect(config.save({ ...initial, baseUrl: "https://localhost/" }, "admin")).rejects.toThrow(/공개 DNS/);
  const saved = await config.save(initial, "admin");
  process.env.LLM_CONFIG_ENCRYPTION_KEY = "rotated-secret";
  await expect(config.resolve()).rejects.toThrow(/다시 입력/);
  await config.save({ ...initial, revision: saved.revision }, "admin");
  expect(await config.resolve()).toMatchObject({ apiKey });
});

test("operator connection tests report all copilot checks without saving the candidate", async () => {
  const { config, store } = fixture();
  const checks = { response: true, tools: true, structured: true };
  const probe = jest.spyOn(capability, "probeLlmCapabilities").mockResolvedValue({ ok: true, checks, error: null });
  const result = await config.test(initial);
  expect(result).toMatchObject({ ok: true, checks, error: null });
  expect(result.latencyMs).toEqual(expect.any(Number));
  expect(probe).toHaveBeenCalledWith(expect.objectContaining({ model: initial.model, apiKey, baseURL: baseUrl }));
  expect(store.create).not.toHaveBeenCalled();
  expect(store.updateMany).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toContain(apiKey);
});

test("a text-only model is not reported as a usable copilot connection", async () => {
  const { config } = fixture();
  const checks = { response: true, tools: false, structured: false };
  jest.spyOn(capability, "probeLlmCapabilities").mockResolvedValue({ ok: false, checks, error: "업무 도구 호출을 확인하지 못했어요." });
  expect(await config.test(initial)).toEqual({ ok: false, checks, latencyMs: null, error: "업무 도구 호출을 확인하지 못했어요." });
});
