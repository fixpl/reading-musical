import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { FunctionTool, ResponseInput } from "openai/resources/responses/responses";
import type { LlmSettings } from "./ai-contract";
import { llmConnectionIssue, requestChatCompletion } from "./llm-request";

export type LlmCapabilityChecks = { response: boolean; tools: boolean; structured: boolean };
export type LlmCapabilityResult = { ok: boolean; checks: LlmCapabilityChecks; error: string | null };

const marker = "connection-check";
const toolName = "request_connection_check";
const schema = {
  type: "object", properties: { status: { type: "string", enum: ["ok"] } },
  required: ["status"], additionalProperties: false
};
const tool: FunctionTool = {
  type: "function", name: toolName, strict: true,
  description: "Check the response protocol only. This tool has no side effects and reads no data.",
  parameters: {
    type: "object", properties: { marker: { type: "string", enum: [marker], maxLength: 32 } },
    required: ["marker"], additionalProperties: false
  }
};
const instructions = "This is a connection protocol test with synthetic data only. First call request_connection_check with marker connection-check. " +
  "After receiving its result, return one JSON object conforming to this schema, without commentary: " + JSON.stringify(schema);
const question = "Check the connection. Call request_connection_check, then return the JSON result.";

function validArguments(raw: string) {
  if (raw.length > 200) return false;
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === 1 && (value as { marker?: unknown }).marker === marker;
  } catch { return false; }
}

function validResult(raw: string) {
  if (raw.length > 200) return false;
  const text = raw.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? raw;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === 1 && (value as { status?: unknown }).status === "ok";
  } catch { return false; }
}

function failure(checks: LlmCapabilityChecks, error?: unknown): LlmCapabilityResult {
  const issue = llmConnectionIssue(error);
  const detail = !checks.response ? "모델 응답을 확인하지 못했어요. 공개 HTTPS 주소와 모델 ID를 확인해 주세요."
    : !checks.tools ? "기본 응답은 받았지만 업무 도구 호출을 확인하지 못했어요. 도구 호출을 지원하는 모델인지 확인해 주세요."
    : "업무 도구 호출은 확인했지만 정해진 형식의 답변을 받지 못했어요. 이 모델의 구조화 답변 지원을 확인해 주세요.";
  return { ok: false, checks, error: issue ?? detail };
}

/** Match the harness transport and validate a harmless two-turn tool/JSON exchange. */
export async function probeLlmCapabilities(settings: LlmSettings): Promise<LlmCapabilityResult> {
  const checks: LlmCapabilityChecks = { response: false, tools: false, structured: false };
  // One operator action has one deadline, including provider queueing and both turns.
  const signal = AbortSignal.timeout(Math.min(settings.timeout, 45_000));
  const timeout = Math.min(settings.timeout, 25_000);
  const maxTokens = Math.min(settings.maxTokens, 1_024);
  try {
    if (settings.isOpenAiTerra) {
      const client = new OpenAI({
        apiKey: settings.apiKey, baseURL: settings.baseURL, maxRetries: 0,
        fetch: settings.fetch, ...(settings.fetch ? { logLevel: "off" as const } : {})
      });
      const input: ResponseInput = [{ role: "user", content: question }];
      const parameters = {
        model: settings.model, instructions, store: false, reasoning: { effort: "low" as const },
        include: ["reasoning.encrypted_content" as const], max_output_tokens: maxTokens,
        parallel_tool_calls: false, text: { format: { type: "json_schema" as const, name: "connection_result", strict: true, schema } }
      };
      const first = await client.responses.create({
        ...parameters, input, tools: [tool], tool_choice: { type: "function", name: toolName }
      }, { signal, timeout });
      checks.response = first?.status === "completed" && Array.isArray(first.output);
      if (!checks.response) return failure(checks);
      const calls = first.output.filter(item => item.type === "function_call");
      const call = calls[0];
      if (calls.length !== 1 || call.name !== toolName || !call.call_id || !validArguments(call.arguments) ||
          first.output.some(item => item.type !== "reasoning" && item.type !== "function_call" && item.type !== "message")) return failure(checks);
      checks.tools = true;
      for (const item of first.output) {
        if (item.type === "reasoning" || item.type === "function_call" || item.type === "message") input.push(item);
      }
      input.push({ type: "function_call_output", call_id: call.call_id, output: '{"ok":true}' });
      const final = await client.responses.create({ ...parameters, input, tools: [] }, { signal, timeout });
      checks.structured = final.status === "completed" && !final.output.some(item => item.type === "function_call") && validResult(final.output_text);
    } else {
      const messages: ChatCompletionMessageParam[] = [
        { role: "system", content: instructions }, { role: "user", content: question }
      ];
      const parameters = { ...settings.extra, model: settings.model, stream: false as const, max_tokens: maxTokens };
      const options = { signal, timeout, maxRetries: 0, skipIfBusy: true };
      // Compatible providers use the same prompt schema and local parser as the harness.
      const first = await requestChatCompletion(settings, {
        ...parameters, messages,
        tools: [{ type: "function", function: { name: tool.name, description: tool.description ?? undefined, parameters: tool.parameters ?? {} } }],
        tool_choice: { type: "function", function: { name: toolName } }
      }, options);
      const choice = first.choices?.[0];
      const message = choice?.message;
      checks.response = Boolean(message && (choice.finish_reason === "stop" || choice.finish_reason === "tool_calls"));
      if (!checks.response) return failure(checks);
      const calls = message.tool_calls ?? [];
      const call = calls[0];
      if (choice.finish_reason !== "tool_calls" || calls.length !== 1 || call.type !== "function" ||
          call.function.name !== toolName || !call.id || !validArguments(call.function.arguments)) return failure(checks);
      checks.tools = true;
      messages.push({ role: "assistant", content: message.content, tool_calls: calls });
      messages.push({ role: "tool", tool_call_id: call.id, content: '{"ok":true}' });
      const final = await requestChatCompletion(settings, { ...parameters, messages }, options);
      const finalChoice = final.choices?.[0];
      checks.structured = Boolean(finalChoice?.finish_reason === "stop" && !finalChoice.message.tool_calls?.length &&
        validResult(finalChoice.message.content ?? ""));
    }
    return checks.structured ? { ok: true, checks, error: null } : failure(checks);
  } catch (error) {
    return failure(checks, error);
  }
}
