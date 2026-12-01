const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../backend/node_modules/typescript');
const { webcrypto } = require('node:crypto');

// 실제 상태 모듈을 실행하고 HTTP 응답과 시간만 제어한다.
const source = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/lib/components/assistant/conversation-state.svelte.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
const context = { path: '/admin', productionId: undefined };
const row = (id, updatedAt = '2026-11-29T01:00:00.000Z') => ({ id, title: id, pending: false, createdAt: updatedAt, updatedAt });
const turn = (id, status = 'SUCCEEDED') => ({ id, clientRequestId: id, question: id, context, contextLabel: '전체 공연 업무', status, answer: status === 'SUCCEEDED' ? { answer: '확인한 결과', draft: null, evidence: null } : null, error: null, createdAt: '2026-11-29T01:00:' + id.replace(/\D/g, '').padStart(2, '0') + '.000Z', completedAt: null });
const clone = value => structuredClone(value);
const settle = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

function harness(initial = []) {
  const data = new Map(initial.map(detail => [detail.conversation.id, clone(detail)]));
  const session = { owner: 'admin-a', generation: 0, signal: new AbortController().signal };
  const timers = new Map();
  const calls = { sent: [], cancel: [], saved: [], read: [], list: 0 };
  const doc = { hidden: false, listeners: new Set(), addEventListener(type, fn) { if (type === 'visibilitychange') this.listeners.add(fn); }, removeEventListener(type, fn) { this.listeners.delete(fn); } };
  let lastDelay;
  let nextTimer = 0;
  let owner = session.owner;
  let listOverride;
  let sendOverride;
  let readOverride;
  let createOverride;
  let stored = { selectedId: null, drafts: {} };
  const api = {
    isGenerating: value => ['QUEUED', 'RUNNING'].includes(value.status),
    listConversations: async (...args) => (calls.list++, listOverride) ? listOverride(...args) : { items: [...data.values()].map(detail => ({ ...detail.conversation, pending: detail.turns.some(api.isGenerating) })), nextCursor: null },
    readConversation: async (id, _session, _signal, before) => {
      calls.read.push({ id, before });
      const overridden = readOverride?.(id, before);
      if (overridden !== undefined) return overridden;
      const detail = data.get(id);
      if (!detail) throw new ApiError('대화를 찾지 못했어요.', 404);
      const result = clone(detail);
      if (before) { result.turns = result.turns.filter(item => item.id < before).slice(-2); result.olderCursor = null; }
      else if (result.turns.length > 2) { result.turns = result.turns.slice(-2); result.olderCursor = result.turns[0].id; }
      return result;
    },
    createConversation: async () => { if (createOverride) return createOverride(); const conversation = row('new-' + data.size); data.set(conversation.id, { conversation, turns: [], olderCursor: null }); return clone(conversation); },
    renameConversation: async (id, title) => { const detail = data.get(id); detail.conversation.title = title; return clone(detail.conversation); },
    deleteConversation: async id => { data.delete(id); return { deleted: true }; },
    sendConversationQuestion: async (id, payload) => {
      calls.sent.push(clone(payload));
      if (sendOverride) return sendOverride(id, payload);
      const item = { ...turn('turn-' + data.get(id).turns.length, 'QUEUED'), clientRequestId: payload.clientRequestId, question: payload.question, context: clone(payload.context) };
      data.get(id).turns.push(item);
      return clone(item);
    },
    cancelConversationQuestion: async (id, turnId) => { calls.cancel.push(turnId); const item = data.get(id).turns.find(value => value.id === turnId); item.status = 'CANCELLED'; return clone(item); }
  };
  const storage = {
    loadConversationState: () => clone(stored),
    storeConversationState: (id, selectedId, drafts) => { calls.saved.push({ owner: id, selectedId, drafts: clone(drafts) }); }
  };
  const customRequire = name => {
    if (name === '$lib/api/client') return { ApiError };
    if (name === '$lib/api/session') return { captureSession: () => session, isCurrentSession: () => owner === session.owner };
    if (name === '$lib/api/assistant-conversations') return api;
    if (name === './conversation-storage') return storage;
    throw new Error('Unexpected runtime import ' + name);
  };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', '$state', 'setTimeout', 'clearTimeout', 'crypto', 'document', compiled)(customRequire, module, module.exports, value => value, (callback, delay) => { const id = ++nextTimer; timers.set(id, callback); lastDelay = delay; return id; }, id => timers.delete(id), webcrypto, doc);
  const model = new module.exports.AssistantConversations();
  return {
    model, data, calls,
    setOwner: value => { owner = value; },
    setStored: value => { stored = clone(value); },
    setList: value => { listOverride = value; },
    setSend: value => { sendOverride = value; },
    setRead: value => { readOverride = value; },
    setCreate: value => { createOverride = value; },
    setHidden: value => { doc.hidden = value; },
    fireVisibility: () => { for (const fn of [...doc.listeners]) fn(); },
    timerCount: () => timers.size,
    delay: () => lastDelay,
    async poll() { const first = timers.entries().next().value; assert.ok(first, 'poll scheduled'); timers.delete(first[0]); first[1](); await settle(); },
    dispose: () => model.dispose()
  };
}
const detail = (id, turns = []) => ({ conversation: row(id), turns, olderCursor: null });

test('개인 저장된 대화를 다시 열고 대화별 미전송 입력을 보존한다', async () => {
  const h = harness([detail('a'), detail('b')]);
  h.setStored({ selectedId: 'b', drafts: { a: '공연 A의 작성 중 질문', b: '공연 B의 작성 중 질문' } });
  await h.model.start();
  assert.equal(h.model.selectedId, 'b');
  assert.equal(h.model.question, '공연 B의 작성 중 질문');
  await h.model.choose('a');
  assert.equal(h.model.question, '공연 A의 작성 중 질문');
  h.model.setQuestion('다시 작성한 질문');
  assert.equal(h.calls.saved.at(-1).owner, 'admin-a');
  assert.equal(h.calls.saved.at(-1).drafts.a, '다시 작성한 질문');
  h.dispose();
});

test('접수 응답이 끊겨 같은 질문을 재전송해도 clientRequestId를 유지한다', async () => {
  const h = harness([detail('a')]);
  await h.model.start();
  h.setSend(async () => { throw new Error('연결 종료'); });
  h.model.setQuestion('준비 상태를 알려 줘');
  await h.model.send('준비 상태를 알려 줘', context);
  await h.model.send('준비 상태를 알려 줘', context);
  assert.equal(h.calls.sent.length, 2);
  assert.equal(h.calls.sent[0].clientRequestId, h.calls.sent[1].clientRequestId);
  assert.equal(h.model.question, '준비 상태를 알려 줘');
  h.dispose();
});

test('대화 전환과 화면 폐기는 서버 생성 취소 API를 호출하지 않는다', async () => {
  const h = harness([detail('a'), detail('b')]);
  await h.model.start();
  await h.model.send('현재 공연을 확인해 줘', { path: '/app/p/show-a', productionId: 'show-a' });
  assert.equal(h.model.pending.context.productionId, 'show-a');
  await h.model.choose('b');
  assert.equal(h.model.active.turns.length, 0);
  h.dispose();
  assert.deepEqual(h.calls.cancel, []);
});

test('다른 대화로 이동한 뒤 늦게 도착한 폴링은 선택과 내용을 덮어쓰지 않는다', async () => {
  const h = harness([detail('a', [turn('1')]), detail('b', [turn('2')])]);
  await h.model.start();
  h.model.setVisible(true);
  const pending = deferred();
  h.setList(() => pending.promise);
  await h.poll();
  await h.model.choose('b');
  pending.resolve({ items: [row('a')], nextCursor: null });
  await settle();
  assert.equal(h.model.selectedId, 'b');
  assert.equal(h.model.active.turns[0].id, '2');
  assert.ok(h.model.rows.some(item => item.id === 'b'));
  h.dispose();
});

test('동일 서버 답변을 폴링해도 카드의 편집 중 일정 검토를 유지한다', async () => {
  const h = harness([detail('a', [turn('1')])]);
  await h.model.start();
  h.model.active.turns[0].answer.answer = '화면에서 검토 중인 내용';
  h.model.setVisible(true);
  await h.poll();
  assert.equal(h.model.active.turns[0].answer.answer, '화면에서 검토 중인 내용');
  h.dispose();
});

test('문의 파기로 갱신된 과거 페이지는 캐시에서도 삭제하고 최신 서버 내용을 반영한다', async () => {
  const h = harness([detail('a', [turn('1'), turn('2'), turn('3'), turn('4')])]);
  await h.model.start();
  await h.model.older();
  assert.deepEqual(h.model.active.turns.map(item => item.id), ['1', '2', '3', '4']);
  const server = h.data.get('a');
  server.turns = server.turns.filter(item => item.id !== '1');
  server.conversation.updatedAt = '2026-11-29T02:00:00.000Z';
  h.model.setVisible(true);
  await h.poll();
  assert.deepEqual(h.model.active.turns.map(item => item.id), ['2', '3', '4']);
  assert.equal(h.model.active.olderCursor, null);
  h.dispose();
});

test('명시적인 중단만 서버 취소를 호출하고 대화 삭제는 해당 캐시를 정리한다', async () => {
  const h = harness([detail('a'), detail('b')]);
  await h.model.start();
  await h.model.send('미응답자를 확인해 줘', context);
  const id = h.model.pending.id;
  await h.model.cancel();
  assert.deepEqual(h.calls.cancel, [id]);
  assert.equal(h.model.active.turns[0].status, 'CANCELLED');
  await h.model.remove(h.model.active.conversation);
  assert.equal(h.model.selectedId, null);
  assert.ok(h.model.rows.every(item => item.id !== 'a'));
  assert.ok(h.model.rows.some(item => item.id === 'b'));
  h.dispose();
});

test('계정이 바뀐 뒤 도착한 답변과 저장 기록을 현재 화면에 반영하지 않는다', async () => {
  const h = harness([detail('a')]);
  await h.model.start();
  const pending = deferred();
  h.setSend(() => pending.promise);
  const savedBefore = h.calls.saved.length;
  const work = h.model.send('공연 준비 확인', context);
  h.setOwner('admin-b');
  pending.resolve(turn('late', 'QUEUED'));
  await work;
  assert.equal(h.model.active.turns.length, 0);
  assert.equal(h.calls.saved.length, savedBefore);
  h.dispose();
});

const selectionSource = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/lib/components/assistant/conversation-selection.ts'), 'utf8');
const selectionCompiled = ts.transpileModule(selectionSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const selectionModule = { exports: {} };
new Function('module', 'exports', selectionCompiled)(selectionModule, selectionModule.exports);
const { resolvedConversationSelection } = selectionModule.exports;
const selectedEvent = { id: 'event-a', title: '리허설', productionId: 'show-a', productionTitle: '공연 A', startAt: '', endAt: '' };

test('한 일정 조회 뒤 같은 화면·대화의 직접 후속 질문은 해결된 일정 ID를 이어받는다', async () => {
  const h = harness([detail('a')]);
  await h.model.start();
  const origins = new Map();
  const currentPage = '/app/p/show-a/schedule|show-a';
  let selectedContext;
  h.model.onSubmitted = (conversationId, payload, pageScope) => origins.set(payload.clientRequestId, { conversationId, pageScope });
  h.model.onUpdated = () => {
    const latest = h.model.active.turns.at(-1);
    const resolved = resolvedConversationSelection(latest, origins.get(latest.clientRequestId), h.model.selectedId, currentPage);
    if (resolved) selectedContext = resolved.context;
  };
  await h.model.send('이 공연의 일정을 찾아 줘', { path: '/app/p/show-a/schedule', productionId: 'show-a' }, currentPage);
  const server = h.data.get('a');
  const answer = server.turns.at(-1);
  answer.status = 'SUCCEEDED';
  answer.context = { ...answer.context, eventId: 'event-a' };
  answer.answer = { answer: '리허설을 찾았어요.', draft: null, evidence: null, schedule: { focus: selectedEvent, matches: [selectedEvent], preview: null, hasMore: false, reviewRequested: false } };
  server.conversation.updatedAt = '2026-11-29T02:00:00.000Z';
  h.model.setVisible(true);
  await h.poll();
  assert.equal(selectedContext.eventId, 'event-a');
  await h.model.send('그 일정을 한 시간 늦춰 줘', selectedContext, currentPage);
  assert.equal(h.calls.sent.at(-1).context.eventId, 'event-a');
  h.dispose();
});

test('성공 답변이 늦게 와도 다른 공연·대화에는 이전 선택 대상을 계승하지 않는다', () => {
  const item = { ...turn('1'), context: { path: '/app/p/show-a/schedule', productionId: 'show-a', eventId: 'event-a' }, answer: { answer: '', draft: null, evidence: null, schedule: { focus: selectedEvent } } };
  const origin = { conversationId: 'a', pageScope: 'page-a' };
  assert.equal(resolvedConversationSelection(item, origin, 'b', 'page-a'), null);
  assert.equal(resolvedConversationSelection(item, origin, 'a', 'page-b'), null);
  assert.equal(resolvedConversationSelection(item, undefined, 'a', 'page-a'), null);
  assert.equal(resolvedConversationSelection({ ...item, status: 'RUNNING' }, origin, 'a', 'page-a'), null);
});

test('A의 POST 응답이 B 상세 조회 중 도착해도 B가 로딩 상태에 갇히지 않는다', async () => {
  for (const replyFirst of [true, false]) {
    const h = harness([detail('a'), detail('b', [turn('2')])]);
    await h.model.start();
    const post = deferred();
    const read = deferred();
    h.setSend(() => post.promise);
    h.setRead(id => id === 'b' ? read.promise : undefined);
    const sending = h.model.send('공연 준비 확인', context);
    const choosing = h.model.choose('b');
    assert.equal(h.model.loading, true);
    if (replyFirst) {
      post.resolve(turn('late-a', 'QUEUED'));
      await sending;
      read.resolve(clone(h.data.get('b')));
      await choosing;
    } else {
      read.resolve(clone(h.data.get('b')));
      await choosing;
      post.resolve(turn('late-a', 'QUEUED'));
      await sending;
    }
    assert.equal(h.model.selectedId, 'b');
    assert.equal(h.model.loading, false);
    assert.equal(h.model.active.turns[0].id, '2');
    h.dispose();
  }
});

test('새 대화 생성 중 선택한 B를 늦은 생성 응답이 가로채거나 로딩을 막지 않는다', async () => {
  const h = harness([detail('a'), detail('b', [turn('2')])]);
  await h.model.start();
  const creating = deferred();
  const reading = deferred();
  h.setCreate(() => creating.promise);
  h.setRead(id => id === 'b' ? reading.promise : undefined);
  const create = h.model.create();
  const choose = h.model.choose('b');
  creating.resolve(row('new-background'));
  await create;
  assert.equal(h.model.selectedId, 'b');
  reading.resolve(clone(h.data.get('b')));
  await choose;
  assert.equal(h.model.loading, false);
  assert.equal(h.model.active.turns[0].id, '2');
  assert.ok(h.model.rows.some(item => item.id === 'new-background'));
  h.dispose();
});

test('목록 API의 일시적인404를 개별 대화 삭제로 해석해 초안을 버리지 않는다', async () => {
  const h = harness([detail('a', [turn('1')])]);
  await h.model.start();
  h.model.setQuestion('보내기 전 입력');
  h.setList(async () => { throw new ApiError('경로를 준비하고 있어요.', 404); });
  h.model.setVisible(true);
  await h.poll();
  assert.equal(h.model.selectedId, 'a');
  assert.equal(h.model.question, '보내기 전 입력');
  assert.equal(h.model.active.turns.length, 1);
  h.dispose();
});

test('유휴 상태에서는 폴링 간격을 15초→30초→60초로 늘리고 생성 중에는 2.5초를 유지한다', async () => {
  const h = harness([detail('a', [turn('1')])]);
  await h.model.start();
  h.model.setVisible(true);
  const seen = [];
  for (let i = 0; i < 5; i++) { await h.poll(); seen.push(h.delay()); }
  assert.deepEqual(seen, [15000, 30000, 60000, 60000, 60000]);
  // 질문을 보내면 처음 간격으로 돌아가고, 생성 중에는 2.5초마다 확인한다.
  await h.model.send('준비 상태를 알려 줘', context);
  await h.poll();
  assert.equal(h.delay(), 2500);
  await h.poll();
  assert.equal(h.delay(), 2500);
  h.data.get('a').turns.at(-1).status = 'SUCCEEDED';
  h.data.get('a').conversation.updatedAt = '2026-11-29T02:00:00.000Z';
  await h.poll();
  assert.equal(h.model.pending, undefined);
  assert.equal(h.delay(), 15000);
  // 대화 선택과 패널 열기도 처음 간격으로 복귀시킨다.
  await h.poll();
  assert.equal(h.delay(), 30000);
  await h.model.choose('a');
  assert.equal(h.delay(), 15000);
  await h.poll();
  assert.equal(h.delay(), 30000);
  await h.poll();
  assert.equal(h.delay(), 60000);
  h.model.setVisible(false);
  h.model.setVisible(true);
  await h.poll();
  assert.equal(h.delay(), 15000);
  h.dispose();
});

test('유휴 폴링은 목록만 읽고 updatedAt이 같으면 상세를 호출하지 않는다', async () => {
  const h = harness([detail('a', [turn('1')])]);
  await h.model.start();
  h.model.setVisible(true);
  const reads = h.calls.read.length;
  const lists = h.calls.list;
  await h.poll();
  await h.poll();
  assert.equal(h.calls.list, lists + 2);
  assert.equal(h.calls.read.length, reads);
  // 서버의 updatedAt이 달라지면 상세를 읽어 반영한다.
  const server = h.data.get('a');
  server.turns.push(turn('2'));
  server.conversation.updatedAt = '2026-11-29T02:00:00.000Z';
  await h.poll();
  assert.equal(h.calls.read.length, reads + 1);
  assert.deepEqual(h.model.active.turns.map(item => item.id), ['1', '2']);
  h.dispose();
});

test('유휴 폴링 중 서버에서 삭제된 선택 대화는 상세 404로 정리한다', async () => {
  const h = harness([detail('a', [turn('1')]), detail('b')]);
  await h.model.start();
  h.model.setVisible(true);
  h.data.delete('a');
  await h.poll();
  assert.equal(h.model.selectedId, null);
  assert.ok(h.model.rows.every(item => item.id !== 'a'));
  h.dispose();
});

test('탭이 숨겨진 동안은 요청하지 않고 다시 보일 때 즉시 확인한다', async () => {
  const h = harness([detail('a', [turn('1')])]);
  await h.model.start();
  h.model.setVisible(true);
  h.setHidden(true);
  const lists = h.calls.list;
  const reads = h.calls.read.length;
  await h.poll();
  await h.poll();
  assert.equal(h.calls.list, lists);
  assert.equal(h.calls.read.length, reads);
  const server = h.data.get('a');
  server.turns.push(turn('2'));
  server.conversation.updatedAt = '2026-11-29T02:00:00.000Z';
  h.setHidden(false);
  h.fireVisibility();
  await h.poll();
  assert.equal(h.calls.list, lists + 1);
  assert.deepEqual(h.model.active.turns.map(item => item.id), ['1', '2']);
  h.dispose();
  h.fireVisibility();
  assert.equal(h.calls.list, lists + 1);
});
