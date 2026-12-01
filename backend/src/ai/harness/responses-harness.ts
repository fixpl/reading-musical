import { createHash, randomUUID } from "node:crypto";
import { Logger, ServiceUnavailableException } from "@nestjs/common";
import OpenAI from "openai";
import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import type { FunctionTool, ResponseInput } from "openai/resources/responses/responses";
import { readLlmSettings, type LlmSettings } from "../ai-contract";
import { requestChatCompletion } from "../llm-request";
import { loadSkill, type Skill } from "./skill";

const logger = new Logger("ResponsesHarness");
type Property = { type: "string"; description: string; maxLength: number; enum?: readonly string[] };
export type AgentTool = {
  name: string;
  label?: string;
  description: string;
  properties: Record<string, Property>;
  execute: (args: Record<string, string>, signal: AbortSignal) => Promise<unknown> | unknown;
};
export type AgentRun = {
  id: string; skill: Skill; calls: string[]; model: string;
  receipts?: Array<{ name: string; label?: string; outcome: string; ms: number }>;
};

function definition(tool: AgentTool): FunctionTool {
  return {
    type: "function", name: tool.name, description: tool.description, strict: true,
    parameters: {
      type: "object", properties: tool.properties,
      required: Object.keys(tool.properties), additionalProperties: false
    }
  };
}

function parseArgs(raw: string, tool: AgentTool): Record<string, string> | null {
  if (raw.length > 2_000) return null;
  let args: unknown;
  try { args = JSON.parse(raw); } catch { return null; }
  const properties = Object.entries(tool.properties);
  if (typeof args !== "object" || args === null || Array.isArray(args) ||
      Object.keys(args).length !== properties.length) return null;
  const values = args as Record<string, unknown>;
  for (const [key, property] of properties) {
    const value = values[key];
    if (!Object.hasOwn(values, key) || typeof value !== "string" || value.length > property.maxLength ||
        (property.enum && !property.enum.includes(value))) return null;
  }
  return values as Record<string, string>;
}

const FINAL_TURN_NOTICE = "[도구 호출 종료] 더 이상 도구를 호출하지 말고, 지금까지 확인한 도구 결과만으로 지정한 JSON 형식의 최종 답을 작성하세요.";

function terraSettings() {
  let settings: LlmSettings;
  try { settings = readLlmSettings(process.env); }
  catch { throw new ServiceUnavailableException("서버의 Terra 연결 설정을 확인해 주세요."); }
  if (!settings.isOpenAiTerra) throw new ServiceUnavailableException("이 기능은 서버에 Terra를 연결하면 사용할 수 있어요.");
  return settings;
}

/** A request owns its context, tools, deadline and receipts. Results carry no authority to write. */
export async function runResponses<T>(options: {
  skill: Skill;
  /** 질문에 맞게 서버가 고른 업무 스킬. 공통 스킬 뒤에 붙는다. */
  playbooks?: readonly Skill[];
  settings?: LlmSettings;
  input: unknown;
  tools: AgentTool[];
  firstTool?: string;
  /** A workflow may require a read-only follow-up once its first lookup has verified a single target. */
  nextTool?: () => string | undefined;
  /** Some tools build the complete operator review on the server, without another model turn. */
  resultAfterTool?: () => T | undefined;
  schema: Record<string, unknown>;
  parse: (text: string) => T;
  signal?: AbortSignal;
}): Promise<{ value: T; run: AgentRun }> {
  const settings = options.settings ?? terraSettings();
  const nativeResponses = settings.isOpenAiTerra;
  const maxCallsPerTurn = nativeResponses ? 1 : 6;
  const id = randomUUID();
  const calls: string[] = [];
  const receipts: NonNullable<AgentRun["receipts"]> = [];
  const started = Date.now();
  const deadline = AbortSignal.timeout(Math.min(settings.timeout, 120_000));
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const tools = new Map(options.tools.map(tool => [tool.name, tool]));
  const declared = options.tools.map(definition);
  const seen = new Set<string>();
  const callIds = new Set<string>();
  const userMessage = { role: "user" as const, content: JSON.stringify(options.input) };
  const input: ResponseInput = [userMessage];
  const chat: ChatCompletionMessageParam[] = [userMessage];
  let exit = "failed";
  let sourceHash: string | undefined;
  let instructionHash: string | undefined;
  try {
    const skill = await loadSkill(options.skill);
    // 공통 규칙은 요청마다 같게 앞에 두고, 업무별 스킬은 고정된 순서로 뒤에 붙인다(프리픽스 캐시).
    const playbooks = await Promise.all((options.playbooks ?? []).map(async name => ({ name, ...(await loadSkill(name)) })));
    const instructions = `선택된 업무 스킬: ${options.skill}\n\n${skill.body}` +
      playbooks.map(item => `\n\n# 업무 스킬: ${item.name}\n${item.body}`).join("");
    sourceHash = playbooks.length ? createHash("sha256").update([skill, ...playbooks].map(item => item.sourceHash).join("\n")).digest("hex") : skill.sourceHash;
    instructionHash = createHash("sha256").update(instructions).digest("hex");
    const client = nativeResponses ? new OpenAI({
      apiKey: settings.apiKey, baseURL: settings.baseURL, maxRetries: 0,
      fetch: settings.fetch, ...(settings.fetch ? { logLevel: "off" as const } : {})
    }) : null;
    const chatTools: ChatCompletionTool[] = declared.map(tool => ({
      type: "function", function: { name: tool.name, description: tool.description ?? undefined, parameters: tool.parameters ?? {} }
    }));
    if (!client) {
      chat.unshift({
        role: "system",
        content: `${instructions}\n\nReturn the final answer as one JSON object conforming to this schema. Do not include commentary.\n${JSON.stringify(options.schema)}`
      });
    }
    const runTurn = async (finalTurn: boolean, firstTool?: string) => {
      if (client) {
        const response = await client.responses.create({
          model: settings.model, instructions, input, store: false,
          reasoning: { effort: "low" }, include: ["reasoning.encrypted_content"],
          max_output_tokens: Math.min(settings.maxTokens, 6_000),
          tools: finalTurn ? [] : declared, parallel_tool_calls: false,
          ...(firstTool ? { tool_choice: { type: "function" as const, name: firstTool } } : {}),
          text: { format: { type: "json_schema", name: "agent_result", strict: true, schema: options.schema } }
        }, { signal, timeout: Math.min(settings.timeout, 120_000) });
        return {
          complete: response.status === "completed", text: response.output_text, model: response.model,
          calls: response.output.filter(item => item.type === "function_call")
            .map(call => ({ id: call.call_id, name: call.name, args: call.arguments })),
          append: (results: { id: string; output: string }[]) => {
            for (const item of response.output) {
              if (item.type === "reasoning" || item.type === "function_call" || item.type === "message") input.push(item);
              else throw new Error("unsupported_response_item");
            }
            for (const { id, output } of results) input.push({ type: "function_call_output", call_id: id, output });
          }
        };
      }
      const response = await requestChatCompletion(settings, {
        ...settings.extra, model: settings.model, stream: false, messages: chat,
        max_tokens: Math.min(settings.maxTokens, 6_000),
        ...(!finalTurn && chatTools.length ? { tools: chatTools } : {}),
        ...(firstTool ? { tool_choice: { type: "function" as const, function: { name: firstTool } } } : {})
      }, { signal, maxRetries: 0, timeout: Math.min(settings.timeout, 120_000) });
      const choice = response.choices?.[0];
      const message = choice?.message;
      const calls = message?.tool_calls ?? [];
      const text = message?.content?.trim() ?? "";
      return {
        complete: Boolean(message && (choice.finish_reason === "stop" || choice.finish_reason === "tool_calls") &&
          calls.every(call => call.type === "function")),
        text: text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? text,
        model: response.model || settings.model,
        calls: calls.flatMap(call => call.type === "function" ? [{ id: call.id, name: call.function.name, args: call.function.arguments }] : []),
        append: (results: { id: string; output: string }[]) => {
          chat.push({ role: "assistant", content: message.content, tool_calls: calls });
          for (const { id, output } of results) chat.push({ role: "tool", tool_call_id: id, content: output });
        }
      };
    };
    for (let turn = 0; turn <= 3; turn += 1) {
      signal.throwIfAborted();
      const finalTurn = turn === 3;
      if (finalTurn && turn > 0) {
        // 도구를 더 부를 수 없는 마지막 턴에는 그 사실을 모델에 알려 지금까지의 결과로 마무리하게 한다.
        input.push({ role: "user", content: FINAL_TURN_NOTICE });
        chat.push({ role: "user", content: FINAL_TURN_NOTICE });
      }
      const firstTool = turn === 0 ? options.firstTool : finalTurn ? undefined : options.nextTool?.();
      const response = await runTurn(finalTurn, firstTool);
      signal.throwIfAborted();
      if (!response.complete) { exit = "incomplete_response"; throw new Error(exit); }
      const requested = response.calls;
      if (requested.length === 0) {
        if (firstTool) { exit = "required_tool_missing"; throw new Error(exit); }
        exit = "invalid_final_output";
        const value = options.parse(response.text);
        exit = "completed";
        return { value, run: { id, skill: options.skill, calls, model: response.model, receipts } };
      }
      // Responses API는 한 번에 하나만 요청하게 강제한다. 채팅 호환 공급자는 이를 따르지 않는 경우가 있어,
      // 한 턴에 허용하는 호출 수를 코드로 제한하고 초과분에는 오류 결과를 돌려준다.
      if (finalTurn || (nativeResponses && requested.length !== 1)) { exit = "tool_limit"; throw new Error(exit); }
      const results: { id: string; output: string }[] = [];
      const outcomes: string[] = [];
      for (const [position, call] of requested.entries()) {
        const tool = tools.get(call.name);
        if (!tool || !call.id || callIds.has(call.id) || (firstTool && tool.name !== firstTool)) { exit = "invalid_tool_call"; throw new Error(exit); }
        callIds.add(call.id);
        if (position >= maxCallsPerTurn) {
          receipts.push({ name: tool.name, ...(tool.label ? { label: tool.label } : {}), outcome: "tool_limit", ms: 0 });
          results.push({ id: call.id, output: JSON.stringify({ error: "tool_limit" }) });
          outcomes.push("tool_limit");
          continue;
        }
        const args = parseArgs(call.args, tool);
        const fingerprint = args === null ? "" : JSON.stringify([tool.name, Object.entries(args).sort()]);
        const clock = Date.now();
        let outcome = "invalid_arguments";
        let output = JSON.stringify({ error: outcome });
        if (args && seen.has(fingerprint)) {
          outcome = "duplicate_call";
          output = JSON.stringify({ error: outcome });
        } else if (args) {
          seen.add(fingerprint);
          try {
            signal.throwIfAborted();
            const data = JSON.stringify(await tool.execute(args, signal)) ?? "null";
            outcome = data.length <= 18_000 ? "ok" : "result_limit";
            output = outcome === "ok" ? data : JSON.stringify({ error: outcome });
            if (outcome === "ok") calls.push(tool.name);
          } catch {
            signal.throwIfAborted();
            outcome = "tool_failed";
            output = JSON.stringify({ error: outcome });
          }
        }
        receipts.push({ name: tool.name, ...(tool.label ? { label: tool.label } : {}), outcome, ms: Date.now() - clock });
        outcomes.push(outcome);
        if (outcome === "ok" && options.resultAfterTool) {
          const value = options.resultAfterTool();
          if (value !== undefined) {
            exit = "completed";
            return { value, run: { id, skill: options.skill, calls, model: response.model, receipts } };
          }
        }
        results.push({ id: call.id, output });
      }
      response.append(results);
      // 같은 호출만 되풀이하면 남은 턴을 낭비하지 않고 확보한 결과로 바로 마무리하게 한다.
      if (turn < 2 && outcomes.length > 0 && outcomes.every(item => item === "duplicate_call" || item === "tool_limit")) turn = 2;
    }
    throw new Error("turn limit");
  } catch (error) {
    if (options.signal?.aborted) { exit = "cancelled"; throw error; }
    if (deadline.aborted) {
      exit = "timeout";
      throw new ServiceUnavailableException({ code: "AI_PROVIDER_UNAVAILABLE", retryable: true, message: "AI 확인 시간이 길어졌어요. 잠시 후 다시 시도해 주세요." });
    }
    if (error instanceof ServiceUnavailableException) { exit = "skill_unavailable"; throw error; }
    if (error instanceof OpenAI.APIError) {
      exit = `provider_${error.status ?? "connection"}`;
      const retryable = error.status === undefined || error.status === 408 || error.status === 429 || error.status >= 500;
      throw new ServiceUnavailableException({ code: retryable ? "AI_PROVIDER_UNAVAILABLE" : "AI_PROVIDER_CONFIGURATION", retryable,
        message: retryable ? "AI 확인을 마치지 못했어요. 잠시 후 다시 시도해 주세요." : "AI 연결 설정이나 모델을 확인해 주세요." });
    }
    throw new ServiceUnavailableException({ code: "AI_RESPONSE_INVALID", retryable: false, message: "AI 확인을 마치지 못했어요. 잠시 후 다시 시도해 주세요." });
  } finally {
    logger.log({ runId: id, model: settings.model, skill: options.skill, sourceHash, instructionHash, receipts, exit, ms: Date.now() - started });
  }
}
