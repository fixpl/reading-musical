import { runResponses, type AgentTool } from "./responses-harness";
import { readLlmSettings } from "../ai-contract";

const textSchema = { type: "object", required: ["answer"], additionalProperties: false, properties: { answer: { type: "string" } } };
const parse = (output: string) => (JSON.parse(output) as { answer: string }).answer;
const toolCall = (id: string, args = '{"cueId":"C1"}', name = "find_candidate") => ({
  type: "function_call", id, call_id: id, name, arguments: args, status: "completed"
});

test("uses Chat Completions tools with a saved-compatible provider and validates the final result", async () => {
  const tool = testTool();
  const requests: Array<Record<string, unknown>> = [];
  const settings = {
    ...readLlmSettings({ LLM_BASE_URL: "https://gateway.example.com/v1", LLM_MODEL: "synthetic-model", LLM_API_KEY: "synthetic" }),
    fetch: async (url: unknown, init?: RequestInit) => {
      expect(String(url)).toBe("https://gateway.example.com/v1/chat/completions");
      requests.push(JSON.parse(String(init?.body)));
      const call = { type: "function", id: "call_1", function: { name: tool.name, arguments: '{"cueId":"C1"}' } };
      return Response.json({ model: "synthetic-model", choices: [requests.length === 1
        ? { finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [call] } }
        : { finish_reason: "stop", message: { role: "assistant", content: "```json\n{\"answer\":\"found\"}\n```" } }] });
    }
  };
  const result = await runResponses({ settings, skill: "cue-sheet-match", input: {}, tools: [tool], firstTool: tool.name, parse, schema: textSchema });
  expect(result).toMatchObject({ value: "found", run: { model: "synthetic-model", calls: [tool.name] } });
  expect(requests[0]).toMatchObject({ tool_choice: { type: "function", function: { name: tool.name } } });
  expect(requests[1].messages).toContainEqual({ role: "tool", tool_call_id: "call_1", content: '{"scene":"S1"}' });
});
test("Chat Completions 공급자가 도구를 여러 개 한꺼번에 불러도 한 턴 상한 안에서 처리하고 초과분은 오류로 돌려준다", async () => {
  const tool = testTool();
  const requests: Array<{ messages: Array<Record<string, unknown>> }> = [];
  const calls = Array.from({ length: 8 }, (_, index) => ({ type: "function", id: `call_${index}`, function: { name: tool.name, arguments: JSON.stringify({ cueId: `C${index}` }) } }));
  const settings = {
    ...readLlmSettings({ LLM_BASE_URL: "https://gateway.example.com/v1", LLM_MODEL: "synthetic-model", LLM_API_KEY: "synthetic" }),
    fetch: async (_url: unknown, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return Response.json({ model: "synthetic-model", choices: [requests.length === 1
        ? { finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: calls } }
        : { finish_reason: "stop", message: { role: "assistant", content: "{\"answer\":\"found\"}" } }] });
    }
  };
  const result = await runResponses({ settings, skill: "cue-sheet-match", input: {}, tools: [tool], firstTool: tool.name, parse, schema: textSchema });
  expect(result.value).toBe("found");
  expect(tool.execute).toHaveBeenCalledTimes(6);
  const replies = requests[1].messages.filter(message => message.role === "tool");
  expect(replies).toHaveLength(8);
  expect(replies[7]).toMatchObject({ tool_call_id: "call_7", content: '{"error":"tool_limit"}' });
  expect(result.run.receipts?.filter(receipt => receipt.outcome === "tool_limit")).toHaveLength(2);
});

test("같은 도구 호출만 되풀이하면 남은 턴을 쓰지 않고 마지막 턴 안내와 함께 마무리한다", async () => {
  const tool = testTool();
  const requests: Array<{ messages: Array<{ role: string; content?: string }>; tools?: unknown }> = [];
  const call = (id: string) => ({ type: "function", id, function: { name: tool.name, arguments: '{"cueId":"C1"}' } });
  const settings = {
    ...readLlmSettings({ LLM_BASE_URL: "https://gateway.example.com/v1", LLM_MODEL: "synthetic-model", LLM_API_KEY: "synthetic" }),
    fetch: async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      requests.push(body);
      return Response.json({ model: "synthetic-model", choices: [requests.length <= 2
        ? { finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [call(`call_${requests.length}`)] } }
        : { finish_reason: "stop", message: { role: "assistant", content: "{\"answer\":\"found\"}" } }] });
    }
  };
  const result = await runResponses({ settings, skill: "cue-sheet-match", input: {}, tools: [tool], parse, schema: textSchema });
  expect(result.value).toBe("found");
  expect(requests).toHaveLength(3);
  expect(tool.execute).toHaveBeenCalledTimes(1);
  expect(requests[2].tools).toBeUndefined();
  expect(requests[2].messages.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("도구 호출 종료") });
});

const answer = { type: "message", id: "msg_1", role: "assistant", status: "completed", content: [
  { type: "output_text", text: '{"answer":"found"}', annotations: [] }
] };

function mockResponses(...items: unknown[]) {
  const requests: Array<{ instructions: string; input: Array<Record<string, unknown>>; tools: unknown[]; store: boolean; tool_choice: unknown }> = [];
  const fetch = jest.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    expect(String(url)).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(options?.body));
    requests.push(body);
    return Response.json({ object: "response", id: "resp_test", status: "completed", model: "gpt-6.1-terra", output: [items[requests.length - 1]] });
  });
  return { fetch, requests };
}

function testTool() {
  return {
    name: "find_candidate", description: "Look up a synthetic scene",
    properties: { cueId: { type: "string", description: "Cue ID", maxLength: 8 } },
    execute: jest.fn(() => ({ scene: "S1" }))
  } satisfies AgentTool;
}

describe("Terra Responses harness", () => {
  const settings = readLlmSettings({ LLM_BASE_URL: "https://api.openai.com/v1", LLM_MODEL: "gpt-6.1-terra", LLM_API_KEY: "synthetic" });
  afterEach(() => jest.restoreAllMocks());

  test("loads a shipped skill and returns the local tool result to Terra in the next turn", async () => {
    const { requests } = mockResponses(toolCall("call_1"), answer);
    const tool = testTool();
    const result = await runResponses({
      settings, skill: "cue-sheet-match", input: { cues: [] }, tools: [tool], firstTool: tool.name, parse, schema: textSchema
    });
    expect(result).toMatchObject({ value: "found", run: { model: "gpt-6.1-terra", calls: ["find_candidate"] } });
    expect(tool.execute).toHaveBeenCalledWith({ cueId: "C1" }, expect.any(AbortSignal));
    expect(requests[0]).toMatchObject({ store: false, tool_choice: { type: "function", name: "find_candidate" } });
    expect(requests[0].instructions).toContain("find_scene_candidates");
    expect(requests[1].input).toContainEqual({ type: "function_call_output", call_id: "call_1", output: '{"scene":"S1"}' });
  });

  test("returns a verified server review without asking the model to reproduce it", async () => {
    const { requests } = mockResponses(toolCall("review_1"));
    const tool = testTool();
    const result = await runResponses({
      settings, skill: "cue-sheet-match", input: {}, tools: [tool], parse, schema: textSchema,
      resultAfterTool: () => tool.execute.mock.calls.length ? "server review" : undefined
    });
    expect(result).toMatchObject({ value: "server review", run: { calls: [tool.name] } });
    expect(requests).toHaveLength(1);
  });

  test("rejects extra arguments, skips duplicate work, and withdraws tools on the last turn", async () => {
    const { requests } = mockResponses(toolCall("call_1", '{"cueId":"C1","file":"another-show"}'), toolCall("call_2"), toolCall("call_3"), answer);
    const tool = testTool();
    await runResponses({ settings, skill: "cue-sheet-match", input: {}, tools: [tool], parse, schema: textSchema });
    expect(tool.execute).toHaveBeenCalledTimes(1);
    expect(requests.at(-1)?.tools).toEqual([]);
    expect(requests.at(-1)?.input).toEqual(expect.arrayContaining([
      expect.objectContaining({ call_id: "call_1", output: '{"error":"invalid_arguments"}' }),
      expect.objectContaining({ call_id: "call_3", output: '{"error":"duplicate_call"}' })
    ]));
  });

  test("stops before executing a tool outside the run's allowed list", async () => {
    mockResponses(toolCall("call_1", "{}", "publish_production"));
    const tool = testTool();
    await expect(runResponses({ settings, skill: "production-operations", input: {}, tools: [tool], parse, schema: textSchema })).rejects.toThrow("AI 확인을 마치지 못했어요");
    expect(tool.execute).not.toHaveBeenCalled();
  });
});
