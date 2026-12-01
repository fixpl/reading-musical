import { bindSourceTimes, modelRequestDefaults, readLlmSettings, scriptSource } from "./ai-contract";

const draftOf = (lines: Array<{ text: string; sourceLine: number }>) => ({
  acts: [{ scenes: [{ lines: lines.map((line) => ({ ...line, startMs: null, durationMs: null })), cues: [] }] }]
});

describe("bindSourceTimes", () => {
  const source = scriptSource("제목\n엄마 안녕\n[ 조명 변화 ]\n아빠 어서와").lines;

  test("rejects a draft that silently drops an original line", () => {
    const draft = draftOf([{ text: "엄마 안녕", sourceLine: 2 }, { text: "아빠 어서와", sourceLine: 4 }]);
    expect(() => bindSourceTimes(draft, source)).toThrow("누락");
  });

  test("keeps dropped original lines as notes in source order instead of failing", () => {
    const draft = draftOf([{ text: "엄마 안녕", sourceLine: 2 }, { text: "아빠 어서와", sourceLine: 4 }]);
    bindSourceTimes(draft, source, undefined, { keepMissingAsNotes: true });
    const lines = draft.acts[0].scenes[0].lines as Array<{ text: string; kind?: string; sourceLine: number }>;
    expect(lines.map((line) => line.sourceLine)).toEqual([1, 2, 3, 4]);
    expect(lines.find((line) => line.sourceLine === 3)).toMatchObject({ kind: "메모", text: "[ 조명 변화 ]" });
  });
});


test("restores the entire timed dialogue, stripping only its confirmed speaker", () => {
  const draft = { acts: [{ scenes: [{ lines: [{ kind: "대사", speaker: "배우", text: "문을 열기 전에",
    sourceLine: 1, startMs: null, durationMs: null }], cues: [] }] }] };
  bindSourceTimes(draft, scriptSource("[00:02 - 00:05] 배우: 문을 열기 전에 조명을 끄고 나서 세 걸음 걸어요.").lines);
  expect(draft.acts[0].scenes[0].lines[0]).toMatchObject({ text: "문을 열기 전에 조명을 끄고 나서 세 걸음 걸어요.", startMs: 2000, durationMs: 3000 });
});

test("preserves original punctuation and spacing and does not cut inner brackets", () => {
  const draft = draftOf([{ text: "조명을 끈다", sourceLine: 1 }]);
  bindSourceTimes(draft, scriptSource("잠시 정적 [ 조명을 끈다 ]   이어서 퇴장").lines);
  expect(draft.acts[0].scenes[0].lines[0].text).toBe("잠시 정적 [ 조명을 끈다 ]   이어서 퇴장");
});

describe("LLM 연결 주소·모델별 요청 옵션", () => {
  const env = { LLM_API_KEY: "k", LLM_BASE_URL: "https://integrate.api.nvidia.com/v1/chat/completions", LLM_MODEL: "moonshotai/kimi-k3.1-pro" };

  test("공급자 예시 주소(…/chat/completions)를 붙여 넣어도 기본 주소로 읽는다", () => {
    expect(readLlmSettings(env).baseURL).toBe("https://integrate.api.nvidia.com/v1");
    expect(readLlmSettings({ ...env, LLM_BASE_URL: "https://integrate.api.nvidia.com/v1/" }).baseURL).toBe("https://integrate.api.nvidia.com/v1");
  });

  test("NVIDIA kimi-k3는 추론 강도를 낮추고, deepseek-v4는 thinking을 끈다", () => {
    expect(readLlmSettings(env).extra).toEqual({ reasoning_effort: "low" });
    expect(modelRequestDefaults("integrate.api.nvidia.com", "deepseek-ai/deepseek-v4-pro-0813")).toEqual({ chat_template_kwargs: { thinking: false } });
  });

  test("다른 공급자·모델에는 옵션을 붙이지 않는다", () => {
    expect(modelRequestDefaults("api.openai.com", "moonshotai/kimi-k3.1-pro")).toEqual({});
    expect(modelRequestDefaults("integrate.api.nvidia.com", "nvidia/nemotron-3.5-lightning-30b-a3b")).toEqual({});
  });
});
