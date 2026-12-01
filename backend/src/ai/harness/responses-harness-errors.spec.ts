import { ServiceUnavailableException } from "@nestjs/common";
import { readLlmSettings } from "../ai-contract";
import { runResponses } from "./responses-harness";

test.each([[401, false], [429, true], [503, true]])("provider status %i carries a safe retry decision", async (status, retryable) => {
  const settings = { ...readLlmSettings({ LLM_BASE_URL: "https://provider.example/v1", LLM_MODEL: "synthetic", LLM_API_KEY: "synthetic" }),
    fetch: async () => Response.json({ error: { message: "sensitive provider detail", type: "test" } }, { status }) };
  let failure: unknown;
  try {
    await runResponses({ settings, skill: "production-operations", input: {}, tools: [],
      schema: { type: "object", properties: {}, additionalProperties: false }, parse: text => JSON.parse(text) });
  } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(ServiceUnavailableException);
  const result = (failure as ServiceUnavailableException).getResponse();
  expect(result).toMatchObject({ retryable, code: retryable ? "AI_PROVIDER_UNAVAILABLE" : "AI_PROVIDER_CONFIGURATION" });
  expect(JSON.stringify(result)).not.toContain("sensitive provider detail");
});

test("receipts describe actual tool calls using operator labels and contain no arguments or result body", async () => {
  let request = 0;
  const settings = { ...readLlmSettings({ LLM_BASE_URL: "https://provider.example/v1", LLM_MODEL: "synthetic", LLM_API_KEY: "synthetic" }),
    fetch: async () => Response.json({ choices: [{ finish_reason: ++request === 1 ? "tool_calls" : "stop", message: request === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "call", type: "function", function: { name: "read_record", arguments: "{}" } }] }
      : { role: "assistant", content: '{"answer":"확인했어요"}' } }] }) };
  const result = await runResponses({ settings, skill: "production-operations", input: {},
    tools: [{ name: "read_record", label: "업무 기록 조회", description: "Read", properties: {}, execute: () => ({ private: "operator data" }) }],
    schema: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"], additionalProperties: false },
    parse: text => JSON.parse(text) });
  expect(result.run.receipts).toEqual([{ name: "read_record", label: "업무 기록 조회", outcome: "ok", ms: expect.any(Number) }]);
  expect(JSON.stringify(result.run)).not.toContain("operator data");
});
