import { LlmConfigService } from "./llm-config.service";
import type { LlmConfigDto } from "./llm-config.dto";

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
  await expect(config.restoreEnvironment(saved.revision)).rejects.toThrow(/다른 관리자/);
  expect(await config.restoreEnvironment(edited.revision)).toMatchObject({ source: "environment", model: "env-model" });
  expect(await config.resolve()).toMatchObject({ apiKey: "synthetic-env-key" });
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
