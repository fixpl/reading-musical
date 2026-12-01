import { setTimeout as sleep } from "node:timers/promises";
import { Logger } from "@nestjs/common";
import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import type { LlmSettings } from "./ai-contract";

type RequestOptions = { timeout?: number; maxRetries?: number; signal?: AbortSignal; skipIfBusy?: boolean };

// All EXAONE consumers in this process share the configured provider key.
const EXAONE_INTERVAL_MS = 1_000;
let exaoneTail = Promise.resolve();
let exaonePending = 0;
let exaoneNextStart = 0;

const logger = new Logger("LlmRequest");
// 공급자·모델마다 받지 못하는 선택 옵션이 있다. 거절되면 그 옵션만 빼고 한 번 다시 보내고, 기억해 두었다가 다음 요청부터 빼고 보낸다.
const OPTIONAL_PARAMS = ["reasoning_effort", "chat_template_kwargs", "seed", "temperature", "top_p", "store"];
const REJECTED_LIMIT = 64;
const rejectedParams = new Map<string, Set<string>>();

function withoutParams<T extends object>(input: T, names: ReadonlySet<string>): T {
  if (!names.size) return input;
  return Object.fromEntries(Object.entries(input).filter(([name]) => !names.has(name))) as T;
}

async function createWithParamFallback(
  settings: LlmSettings, client: OpenAI, input: ChatCompletionCreateParamsNonStreaming, options: { signal?: AbortSignal }
) {
  const key = `${settings.baseURL} ${settings.model}`;
  const optional = new Set([...OPTIONAL_PARAMS, ...Object.keys(settings.extra ?? {})]);
  const params = withoutParams(input, rejectedParams.get(key) ?? new Set());
  try {
    return await client.chat.completions.create(params, options);
  } catch (error) {
    if (!(error instanceof OpenAI.APIError) || (error.status !== 400 && error.status !== 422)) throw error;
    const present = Object.keys(params).filter(name => optional.has(name));
    if (!present.length) throw error;
    const text = `${error.param ?? ""} ${error.message}`;
    const named = present.filter(name => text.includes(name));
    const drop = new Set(named.length ? named : present);
    const response = await client.chat.completions.create(withoutParams(params, drop), options);
    const known = rejectedParams.get(key) ?? new Set<string>();
    for (const name of drop) known.add(name);
    if (!rejectedParams.has(key) && rejectedParams.size >= REJECTED_LIMIT) rejectedParams.delete(rejectedParams.keys().next().value as string);
    rejectedParams.set(key, known);
    logger.warn(`${settings.model}: 공급자가 거절한 선택 옵션을 빼고 다시 보냈어요 (${[...drop].join(", ")})`);
    return response;
  }
}

export class LlmBusyError extends Error {
  constructor(message = "AI 요청이 진행 중입니다. 완료 후 연결 상태를 확인해 주세요.") {
    super(message);
  }
}

function enqueueExaone<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  exaonePending += 1;
  const request = exaoneTail.then(() => { signal?.throwIfAborted(); return work(); });
  const settled = () => { exaonePending -= 1; };
  exaoneTail = request.then(settled, settled);
  if (!signal) return request;

  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void request.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function retryAfterMs(headers: Headers | undefined, attempt: number): number {
  const milliseconds = headers?.get("retry-after-ms")?.trim();
  if (milliseconds && /^\d+(?:\.\d+)?$/.test(milliseconds) && Number.isFinite(Number(milliseconds))) {
    return Math.ceil(Number(milliseconds));
  }
  const value = headers?.get("retry-after")?.trim();
  if (value) {
    const delay = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    if (Number.isFinite(delay)) return Math.max(0, Math.ceil(delay));
  }
  return 3_000 * 2 ** attempt;
}

export async function requestChatCompletion(settings: LlmSettings, input: ChatCompletionCreateParamsNonStreaming, options: RequestOptions = {}) {
  const { timeout = settings.timeout, maxRetries = settings.maxRetries, signal, skipIfBusy } = options;
  if (settings.isExaone && skipIfBusy && exaonePending > 0) throw new LlmBusyError();
  const client = new OpenAI({
    apiKey: settings.apiKey, baseURL: settings.baseURL, timeout, maxRetries: settings.isExaone ? 0 : maxRetries,
    fetch: settings.fetch, ...(settings.fetch ? { logLevel: "off" as const } : {})
  });
  if (settings.usesCompletionTokens) {
    const { max_tokens, temperature: _temperature, top_p: _topP, seed: _seed, ...request } = input;
    return createWithParamFallback(settings, client, {
      ...request, max_completion_tokens: max_tokens ?? request.max_completion_tokens, store: false
    }, { signal });
  }
  if (!settings.isExaone) return createWithParamFallback(settings, client, input, { signal });

  return enqueueExaone(async () => {
    const deadline = performance.now() + timeout;
    const timeoutSignal = AbortSignal.timeout(timeout);
    const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    try {
      for (let attempt = 0; ; attempt += 1) {
        if (exaoneNextStart >= deadline) throw new LlmBusyError("EXAONE이 대기 중입니다. 잠시 후 다시 시도해 주세요.");
        const wait = exaoneNextStart - performance.now();
        if (wait > 0) await sleep(Math.ceil(wait), undefined, { signal: requestSignal });
        requestSignal.throwIfAborted();
        exaoneNextStart = performance.now() + EXAONE_INTERVAL_MS;
        try {
          return await client.chat.completions.create(input, { signal: requestSignal });
        } catch (error) {
          // A transport timeout can leave an accepted inference running at the provider.
          if (!(error instanceof OpenAI.APIError) || error.status !== 429) throw error;
          exaoneNextStart = Math.max(exaoneNextStart, performance.now() + retryAfterMs(error.headers, attempt));
          if (attempt >= maxRetries || exaoneNextStart >= deadline || error.headers?.get("x-day-rate-limit-remaining") === "0") throw error;
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (timeoutSignal.aborted) throw new OpenAI.APIConnectionTimeoutError();
      throw error;
    }
  }, signal);
}

export function probeLlmConnection(settings: LlmSettings) {
  const reasoningModel = settings.isExaone || settings.usesCompletionTokens;
  return requestChatCompletion(settings, {
    ...settings.extra, model: settings.model, messages: [{ role: "user", content: reasoningModel ? "Reply OK." : "ok" }],
    max_tokens: reasoningModel ? 128 : 8, stream: false
  }, { timeout: 25_000, maxRetries: 0, skipIfBusy: true }).then(response => {
    if (!response?.choices?.length) throw new Error("Invalid AI provider response");
    return response;
  });
}

export function llmRateLimitMessage(error: unknown): string | undefined {
  if (!(error instanceof OpenAI.APIError) || error.status !== 429) return;
  // 한도 초과와 달리 크레딧 소진은 기다려도 풀리지 않는다 — 결제·충전이 필요하다고 분명히 알린다.
  if (/insufficient_quota|no credits|credit_balance|billing/i.test(`${error.code ?? ""} ${error.message}`)) {
    return "AI 공급자의 크레딧·결제 한도가 소진됐어요. 운영 관리자가 공급자 결제 상태를 확인하거나 다른 API 키로 바꿔 주세요.";
  }
  return /concurren|in.flight|동시/i.test(error.message)
    ? "AI 공급자가 동시 요청 한도에 도달했습니다 (429). 잠시 후 다시 시도해 주세요."
    : "AI 공급자의 호출 한도에 도달했습니다 (429). 잠시 후 다시 시도해 주세요.";
}

export function llmConnectionIssue(error: unknown): string | undefined {
  if (error instanceof LlmBusyError) return error.message;
  if (!(error instanceof OpenAI.APIError)) return;
  if (error.status === 401) return "AI 공급자가 API Key를 거부했습니다. 운영 콘솔의 AI 연결 설정을 확인해 주세요.";
  if (error.status === 410) return "공급자가 이 주소 또는 모델의 요청을 더 이상 받지 않아요 (410). Base URL과 사용 가능한 모델 ID를 확인해 주세요.";
  if (error.status === 403 || error.status === 404) return "설정된 AI 모델에 접근할 수 없습니다. 모델 ID와 프로젝트 권한을 확인해 주세요.";
  if (error.status === 503 || error.status === 529) return `AI 공급자가 지금 요청이 몰려 응답하지 못해요 (${error.status}). 잠시 후 다시 시도하거나 다른 모델을 선택해 주세요.`;
  if (error instanceof OpenAI.APIConnectionTimeoutError) return "AI 공급자가 제한 시간 안에 응답하지 않았어요. 무료·공용 모델은 대기열이 길 수 있으니 잠시 후 다시 시도하거나 다른 모델을 선택해 주세요.";
  return llmRateLimitMessage(error);
}

/** 테스트용: 거절된 옵션 기억을 비운다. */
export function resetRejectedLlmParams() { rejectedParams.clear(); }
