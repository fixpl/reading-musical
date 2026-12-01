import OpenAI from "openai";
import { readLlmSettings } from "./ai-contract";
import { llmConnectionIssue, requestChatCompletion, resetRejectedLlmParams } from "./llm-request";

const settings = readLlmSettings({
  LLM_BASE_URL: "https://api.exaone.ai/v1", LLM_MODEL: "k-exaone_v2.5", LLM_API_KEY: "synthetic-key"
});
const request = (text: string) => ({ model: settings.model, messages: [{ role: "user" as const, content: text }], stream: false as const });
const success = () => Response.json({ choices: [{ finish_reason: "stop", message: { content: "OK" } }] });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

afterEach(() => { jest.restoreAllMocks(); resetRejectedLlmParams(); });

test("queues EXAONE requests until the active request finishes and skips a cancelled waiter", async () => {
  const started = deferred<void>();
  const reply = deferred<Response>();
  const fetch = jest.spyOn(globalThis, "fetch").mockImplementationOnce(() => {
    started.resolve();
    return reply.promise;
  }).mockImplementation(async () => success());
  const first = requestChatCompletion(settings, request("first"));
  await started.promise;
  const abort = new AbortController();
  const cancelled = requestChatCompletion(settings, request("cancelled"), { signal: abort.signal });
  const next = requestChatCompletion(settings, request("next"));
  try {
    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    reply.resolve(success());
    await Promise.all([first, next]);
  }
  const sent = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).messages[0].content);
  expect(sent).toEqual(["first", "next"]);
});

test("waits for the provider Retry-After before retrying a rejected EXAONE request", async () => {
  const starts: number[] = [];
  const fetch = jest.spyOn(globalThis, "fetch").mockImplementation(async () => {
    starts.push(performance.now());
    return starts.length === 1
      ? Response.json({ result_code: "rate_limit_exceeded", description: "service is busy, too many concurrent requests" }, {
        status: 429, headers: { "retry-after-ms": "1300" }
      })
      : success();
  });
  await requestChatCompletion(settings, request("retry"));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1_290);
});

test("does not resubmit when EXAONE may already have accepted a request", async () => {
  const fetch = jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("connection lost"));
  await expect(requestChatCompletion(settings, request("uncertain delivery"))).rejects.toBeInstanceOf(OpenAI.APIConnectionError);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("explains HTTP 410 and tells operators which connection fields to check", () => {
  const error = new OpenAI.APIError(410, undefined, undefined, new Headers());
  expect(llmConnectionIssue(error)).toMatch(/410.*Base URL.*모델 ID/);
});

test("reports an exhausted provider balance differently from a rate limit", () => {
  const exhausted = new OpenAI.APIError(429, { code: "insufficient_quota", message: "You have no credits remaining." }, "quota", new Headers());
  const limited = new OpenAI.APIError(429, { message: "Too many requests" }, "limit", new Headers());
  expect(llmConnectionIssue(exhausted)).toMatch(/크레딧|결제/);
  expect(llmConnectionIssue(limited)).toMatch(/호출 한도/);
});

test("과부하(529)와 응답 시간 초과를 접근 권한 문제와 구분해 안내한다", () => {
  const overloaded = new OpenAI.APIError(529, undefined, "529 status code (no body)", new Headers());
  expect(llmConnectionIssue(overloaded)).toMatch(/요청이 몰려.*529/);
  expect(llmConnectionIssue(new OpenAI.APIConnectionTimeoutError())).toMatch(/제한 시간.*다른 모델/);
});

describe("모델이 받지 못하는 선택 옵션", () => {
  const nvidia = readLlmSettings({ LLM_BASE_URL: "https://integrate.api.nvidia.com/v1", LLM_MODEL: "moonshotai/kimi-k3.1-pro", LLM_API_KEY: "synthetic-key" });
  const send = () => requestChatCompletion(nvidia, { ...nvidia.extra, model: nvidia.model, messages: [{ role: "user", content: "ok" }], stream: false });
  const sentBodies = (fetch: jest.SpyInstance) => fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);

  test("거절된 옵션만 빼고 한 번 다시 보내고 이후 요청에서는 처음부터 뺀다", async () => {
    const fetch = jest.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => JSON.parse(String(init?.body)).reasoning_effort
      ? Response.json({ error: { message: "Unsupported parameter: reasoning_effort" } }, { status: 400 })
      : success());
    await send();
    await send();
    const bodies = sentBodies(fetch);
    expect(bodies).toHaveLength(3);
    expect(bodies[0]).toHaveProperty("reasoning_effort", "low");
    expect(bodies[1]).not.toHaveProperty("reasoning_effort");
    expect(bodies[2]).not.toHaveProperty("reasoning_effort");
  });

  test("선택 옵션과 관계없는 400 오류는 다시 보내지 않고 그대로 알린다", async () => {
    const fetch = jest.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ error: { message: "messages is required" } }, { status: 400 }));
    await expect(requestChatCompletion(nvidia, { model: nvidia.model, messages: [{ role: "user", content: "ok" }], stream: false })).rejects.toMatchObject({ status: 400 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
