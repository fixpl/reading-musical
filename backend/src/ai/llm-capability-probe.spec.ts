import { readLlmSettings, type LlmSettings } from "./ai-contract";
import { probeLlmCapabilities } from "./llm-capability-probe";
import { probeLlmConnection, requestChatCompletion } from "./llm-request";

const settings = readLlmSettings({
  LLM_BASE_URL: "https://gateway.example.com/v1", LLM_MODEL: "test-model", LLM_API_KEY: "synthetic-key"
});
const toolName = "request_connection_check";
const complete = (content = '{"status":"ok"}') => Response.json({
  choices: [{ finish_reason: "stop", message: { role: "assistant", content } }]
});
const toolCall = (argumentsText = '{"marker":"connection-check"}', name = toolName) => Response.json({
  choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [
    { id: "connection-call", type: "function", function: { name, arguments: argumentsText } }
  ] } }]
});

afterEach(() => jest.restoreAllMocks());

test("checks the same two-turn tool and schema exchange used by compatible providers", async () => {
  const requests: Record<string, unknown>[] = [];
  const fetch = jest.fn(async (_input: unknown, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return requests.length === 1 ? toolCall() : complete();
  });
  const result = await probeLlmCapabilities({ ...settings, fetch: fetch as LlmSettings["fetch"] });
  expect(result).toEqual({ ok: true, checks: { response: true, tools: true, structured: true }, error: null });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(requests[0]).toMatchObject({
    model: settings.model, stream: false,
    tool_choice: { type: "function", function: { name: toolName } },
    tools: [{ type: "function", function: { parameters: { required: ["marker"], additionalProperties: false } } }]
  });
  expect(requests[0]).not.toHaveProperty("response_format");
  expect(requests[1]).not.toHaveProperty("tools");
  expect(requests[1].messages).toEqual(expect.arrayContaining([
    { role: "tool", tool_call_id: "connection-call", content: '{"ok":true}' }
  ]));
  expect(JSON.stringify(requests)).not.toContain("synthetic-key");
});

test("does not call a basic text model compatible with the copilot", async () => {
  const fetch = jest.fn(async () => complete("OK"));
  const result = await probeLlmCapabilities({ ...settings, fetch });
  expect(result).toMatchObject({ ok: false, checks: { response: true, tools: false, structured: false } });
  expect(result.error).toContain("도구 호출");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([
  '{"marker":"another-marker"}', '{"marker":"connection-check","extra":"data"}', "not-json", "[]"
])("rejects invalid function arguments without running a tool: %s", async args => {
  const fetch = jest.fn(async () => toolCall(args));
  expect(await probeLlmCapabilities({ ...settings, fetch })).toMatchObject({
    ok: false, checks: { response: true, tools: false, structured: false }
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("rejects an invented tool", async () => {
  const fetch = jest.fn(async () => toolCall('{"marker":"connection-check"}', "send_email"));
  expect(await probeLlmCapabilities({ ...settings, fetch })).toMatchObject({
    ok: false, checks: { response: true, tools: false, structured: false }
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each(['{"status":"ok","extra":true}', '{"status":true}', 'synthetic-secret-in-error', "[]"])(
  "rejects final output outside the schema without echoing it: %s", async text => {
    const fetch = jest.fn().mockImplementationOnce(async () => toolCall()).mockImplementationOnce(async () => complete(text));
    const result = await probeLlmCapabilities({ ...settings, fetch });
    expect(result).toMatchObject({ ok: false, checks: { response: true, tools: true, structured: false } });
    expect(result.error).toContain("구조화 답변");
    expect(result.error).not.toContain(text);
    expect(fetch).toHaveBeenCalledTimes(2);
  }
);

test("validates the native Responses tool exchange and strict final schema", async () => {
  const requests: Record<string, unknown>[] = [];
  const fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
    expect(String(input)).toBe("https://api.openai.com/v1/responses");
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ object: "response", id: "response-" + requests.length, status: "completed", model: "gpt-6.1-terra",
      output: requests.length === 1 ? [{
        type: "function_call", id: "function-item", call_id: "native-call", name: toolName, arguments: '{"marker":"connection-check"}'
      }] : [{ type: "message", id: "answer", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: '{"status":"ok"}', annotations: [] }] }]
    });
  });
  const native = readLlmSettings({ LLM_BASE_URL: "https://api.openai.com/v1", LLM_MODEL: "gpt-6.1-terra", LLM_API_KEY: "synthetic-key" });
  expect(await probeLlmCapabilities({ ...native, fetch: fetch as LlmSettings["fetch"] })).toEqual({
    ok: true, checks: { response: true, tools: true, structured: true }, error: null
  });
  expect(requests[0]).toMatchObject({
    store: false, tools: [{ strict: true, parameters: { additionalProperties: false, required: ["marker"] } }],
    text: { format: { type: "json_schema", strict: true, schema: { additionalProperties: false, required: ["status"] } } }
  });
  expect(requests[1].input).toEqual(expect.arrayContaining([
    { type: "function_call_output", call_id: "native-call", output: '{"ok":true}' }
  ]));
});

test("reports authentication failure without exposing the provider's secret-bearing body or retrying", async () => {
  const fetch = jest.fn(async () => Response.json({ error: { message: "synthetic-private-provider-message", type: "invalid_key" } }, { status: 401 }));
  const result = await probeLlmCapabilities({ ...settings, fetch });
  expect(result).toMatchObject({ ok: false, checks: { response: false, tools: false, structured: false } });
  expect(result.error).toContain("API Key");
  expect(result.error).not.toContain("synthetic-private");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("keeps the health probe a single basic request", async () => {
  const fetch = jest.fn(async (_input: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("response_format");
    return complete("OK");
  });
  await probeLlmConnection({ ...settings, fetch: fetch as LlmSettings["fetch"] });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("uses one bounded deadline and does not retry a timed-out capability request", async () => {
  const fetch = jest.fn(async (_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  const result = await probeLlmCapabilities({ ...settings, timeout: 30, fetch: fetch as LlmSettings["fetch"] });
  expect(result).toMatchObject({ ok: false, checks: { response: false, tools: false, structured: false } });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("does not enqueue a capability probe behind an active EXAONE request", async () => {
  let finish!: (response: Response) => void;
  let started!: () => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  const active = new Promise<void>(resolve => { started = resolve; });
  const fetch = jest.fn(async () => { started(); return pending; });
  const exaone = { ...readLlmSettings({ LLM_BASE_URL: "https://api.exaone.ai/v1", LLM_MODEL: "k-exaone_v2.5", LLM_API_KEY: "synthetic-key" }), fetch };
  const request = requestChatCompletion(exaone, { model: exaone.model, messages: [{ role: "user", content: "ok" }], stream: false });
  await active;
  try {
    const result = await probeLlmCapabilities(exaone);
    expect(result).toMatchObject({ ok: false, checks: { response: false, tools: false, structured: false } });
    expect(result.error).toContain("진행 중");
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    finish(complete("OK"));
    await request;
  }
});
