// 대본 "이렇게 읽었어요" 요약이 서버 제목 규칙과 같게 막·곡을 세는지 확인한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const ts = require(path.join(root, "frontend/node_modules/typescript"));
const source = fs.readFileSync(path.join(root, "frontend/src/lib/domain/script-outline.ts"), "utf8");
const moduleBox = { exports: {} };
new Function("module", "exports", ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(moduleBox, moduleBox.exports);
const { outlineOf } = moduleBox.exports;

const text = [
  "오프닝", "찬란한 기억",
  "넘버 1   Lippen schweigen", "해설자　어느 저녁, 두 사람.",
  "I장", "각자의 섬",
  "넘버 3   Being Alive",
  "넘버 9   식탁 앞의 말  (무반주 대사)",
  "♪  큐 B — 해설자가 물러서는 동안 현이 pp로. 아빠, 천천히 일어선다.",
  "♪ 내 이름은 하윤",
  "커튼콜", "여운",
  "연출 메모",
  "넘버 9 — 배우 지시",
  "엄마 — 둘째 정점은 낮춘다."
].join("\n");
const outline = outlineOf(text);
assert.equal(outline.acts, 3, "오프닝·I장·커튼콜 3개 막");
assert.deepEqual(outline.items.filter((item) => item.kind === "곡").map((item) => item.title),
  ["넘버 1   Lippen schweigen".replace(/\s+/g, " "), "넘버 3 Being Alive", "넘버 9 식탁 앞의 말 (무반주 대사)", "내 이름은 하윤"],
  "큐 지시(♪ 큐 B)와 연출 메모 아래 소제목은 곡이 아니에요");
assert.equal(outline.items.filter((item) => item.kind === "메모").length, 1);
console.log("script outline contract passed");
