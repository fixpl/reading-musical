const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../backend/node_modules/typescript');

function load(relative, globals = {}) {
  const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/lib/components/assistant', relative), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', ...Object.keys(globals), code)(module, module.exports, ...Object.values(globals));
  return module.exports;
}

function harness() {
  const timers = new Map();
  let sequence = 0;
  const { SpeechInput } = load('speech-input.ts', {
    setTimeout: callback => { const id = ++sequence; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id)
  });
  const recognitions = [];
  class Recognition {
    constructor() { recognitions.push(this); }
    start() { this.started = true; }
    stop() { this.stopped = true; }
    abort() { this.aborted = true; this.onend?.(); }
  }
  const state = { scope: 'admin-a|conversation-a|show-a', available: true, preview: '', phase: 'idle', message: '', sent: [] };
  const speech = new SpeechInput({ scope: () => state.scope, available: () => state.available,
    preview: text => { state.preview = text; }, state: (phase, message) => Object.assign(state, { phase, message }),
    complete: text => state.sent.push(text) });
  const result = (text, final = true) => ({ resultIndex: 0, results: { length: 1, 0: { isFinal: final, 0: { transcript: text } } } });
  return { speech, state, Recognition, recognitions, result, timers };
}

test('확정 문장과 정상 종료가 갖춰져야 기존 입력 뒤에 붙여 한 번 전송한다', () => {
  const h = harness();
  h.speech.start(h.Recognition, '현재 공연의');
  const r = h.recognitions[0];
  assert.equal(r.lang, 'ko-KR');
  assert.equal(r.continuous, false);
  r.onresult(h.result('준비를', false));
  assert.equal(h.state.preview, '현재 공연의 준비를');
  assert.deepEqual(h.state.sent, []);
  const lateResult = r.onresult;
  const repeatedEnd = r.onend;
  r.onresult(h.result('준비를 확인해 줘'));
  r.onspeechend();
  assert.equal(h.state.phase, 'finishing');
  assert.ok(r.stopped);
  assert.deepEqual(h.state.sent, []);
  repeatedEnd();
  repeatedEnd();
  lateResult(h.result('늦은 중복 결과'));
  assert.deepEqual(h.state.sent, ['현재 공연의 준비를 확인해 줘']);
  assert.equal(h.timers.size, 0);
});

for (const error of ['not-allowed', 'service-not-allowed', 'network', 'no-speech', 'aborted']) {
  test(error + ' 뒤 end가 와도 전송하지 않고 원래 작성 내용을 보존한다', () => {
    const h = harness();
    h.speech.start(h.Recognition, '기존 작성 내용');
    const r = h.recognitions[0];
    const end = r.onend;
    r.onresult(h.result('부분 인식 결과'));
    r.onerror({ error });
    end();
    assert.equal(h.state.preview, '기존 작성 내용');
    assert.deepEqual(h.state.sent, []);
    assert.equal(h.state.phase, 'idle');
    assert.equal(h.timers.size, 0);
  });
}

test('미확정 문장만 있거나 무음이면 전송하지 않는다', () => {
  const h = harness();
  h.speech.start(h.Recognition, '기존 내용');
  const r = h.recognitions[0];
  r.onresult(h.result('확정되지 않은 결과', false));
  r.onend();
  assert.deepEqual(h.state.sent, []);
  assert.equal(h.state.preview, '기존 내용');
});

for (const boundary of ['scope', 'available', 'cancel']) {
  test(boundary + ' 변경 후 늦은 확정 결과가 다른 대화로 전송되지 않는다', () => {
    const h = harness();
    h.speech.start(h.Recognition, '기존 내용');
    const r = h.recognitions[0];
    const result = r.onresult;
    const end = r.onend;
    if (boundary === 'scope') h.state.scope = 'admin-b|conversation-b|show-b';
    else if (boundary === 'available') h.state.available = false;
    else h.speech.cancel();
    result(h.result('다른 대상에 보내면 안 되는 질문'));
    end();
    assert.deepEqual(h.state.sent, []);
    assert.equal(h.state.preview, '기존 내용');
    assert.equal(h.timers.size, 0);
  });
}

test('새 인식을 시작한 뒤 이전 인식의 오류와 종료는 새 세션을 중단하지 않는다', () => {
  const h = harness();
  h.speech.start(h.Recognition, '이전');
  const old = h.recognitions[0];
  const lateError = old.onerror;
  const lateEnd = old.onend;
  h.speech.cancel();
  h.speech.start(h.Recognition, '새로운');
  lateError({ error: 'network' });
  lateEnd();
  const current = h.recognitions[1];
  current.onresult(h.result('질문'));
  current.onend();
  assert.deepEqual(h.state.sent, ['새로운 질문']);
});

test('인식이 응답하지 않으면 타이머를 정리하고 키보드 입력으로 돌아간다', () => {
  const h = harness();
  h.speech.start(h.Recognition, '작성 중');
  [...h.timers.values()][0]();
  assert.equal(h.state.phase, 'idle');
  assert.equal(h.state.preview, '작성 중');
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.state.sent, []);
});

test('1000자를 넘는 검토 문장은 새로고침용 입력 보관에서 사라지지 않는다', () => {
  const values = new Map();
  const storage = load('conversation-storage.ts', { localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } });
  const long = '가'.repeat(1001);
  storage.storeConversationState('admin-a', 'conversation-a', { 'conversation-a': long });
  assert.equal(storage.loadConversationState('admin-a').drafts['conversation-a'], long);
  assert.deepEqual(storage.loadConversationState('admin-b').drafts, {});
});
