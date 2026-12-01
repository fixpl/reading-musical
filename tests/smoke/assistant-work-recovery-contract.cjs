const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../backend/node_modules/typescript');

const component = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/lib/components/assistant/AssistantWorkCard.svelte'), 'utf8');
const script = component.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
const source = ts.createSourceFile('AssistantWorkCard.ts', script, ts.ScriptTarget.ES2022, true);
const names = ['recover', 'refreshTarget', 'handleFailure', 'write'];
const functions = names.map(name => {
  const node = source.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  assert.ok(node, 'actual function ' + name);
  return node.getText(source);
}).join('\n');
const compiled = ts.transpileModule(`
 let record = null, preview = initialPreview, body = '생성된 원래 문구';
 let recovering = true, recoveryFailed = false, error = '', obsolete = false, unavailable = false;
 let busy = false, valid = true, dirty = true, changed = false, reviewing = false, message = '', priorTarget = null;
 const requestId = clientRequestId;
 ${functions}
 return { recover, write, handleFailure, setReviewed: () => { reviewing = true; dirty = false; }, state: () => ({ record, body, recovering, recoveryFailed, error, changed }) };
`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
class ApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }
const clientRequestId = 'e34e7216-b5e2-49fb-886b-53a70aca33d7';
const session = { owner: 'admin-a' };
const stored = { id: 'draft-a', body: '관리자가 고친 안내문', previewKey: 'version-a', revision: 3, status: 'SAVED', recipientCount: 2, emailCount: 2, mailStatus: { sent: 2 } };
function harness(read) {
 const calls = { lookup: [], persist: [], confirmed: 0 };
 const preview = { previewKey: 'version-a', recipientCount: 2 };
 const create = new Function('readDraftByRequest', 'getPreview', 'persistDraft', 'confirmDraft', 'session', 'clientRequestId', 'initialPreview', 'ApiError', 'onChanged', compiled);
 const card = create(async id => { calls.lookup.push(id); return read(); }, async () => preview,
  async (record, _preview, body, key) => { calls.persist.push({ record, body, key }); return { ...stored, body }; },
  async record => { calls.confirmed++; return { ...record, status: 'CONFIRMED' }; }, session, clientRequestId, preview, ApiError, () => {});
 return { card, calls };
}

test('문답의 고정 요청 ID로 수정된 저장 초안과 revision을 복원한다', async () => {
 const h = harness(async () => ({ ...stored }));
 await h.card.recover();
 assert.deepEqual(h.calls.lookup, [clientRequestId]);
 assert.equal(h.card.state().record.id, 'draft-a');
 assert.equal(h.card.state().record.revision, 3);
 assert.equal(h.card.state().body, '관리자가 고친 안내문');
 assert.equal(h.card.state().recovering, false);
});

test('새로 연 문답의 CONFIRMED와 메일 상태를 복원하고 재확정하지 않는다', async () => {
 const h = harness(async () => ({ ...stored, status: 'CONFIRMED' }));
 await h.card.recover();
 h.card.setReviewed();
 await h.card.write(true);
 assert.equal(h.card.state().record.status, 'CONFIRMED');
 assert.equal(h.card.state().record.mailStatus.sent, 2);
 assert.equal(h.calls.persist.length, 0);
 assert.equal(h.calls.confirmed, 0);
});

test('최초 조회의404만 미저장 초안을 허용하며 생성에도 같은 문답 요청 ID를 사용한다', async () => {
 const h = harness(async () => { throw new ApiError('없음', 404); });
 await h.card.recover();
 assert.equal(h.card.state().record, null);
 assert.equal(h.card.state().recoveryFailed, false);
 await h.card.write(false);
 assert.equal(h.calls.persist[0].key, clientRequestId);
});

test('저장 상태 조회가 실패하면 새 초안 저장과 발송을 막는다', async () => {
 const h = harness(async () => { throw new ApiError('일시적인 서버 오류', 503); });
 await h.card.recover();
 await h.card.write(false);
 await h.card.write(true);
 assert.equal(h.card.state().recoveryFailed, true);
 assert.equal(h.calls.persist.length, 0);
 assert.equal(h.calls.confirmed, 0);
});

test('다른 기기의 동시 저장으로409가 오면 기존 확정 초안을 다시 불러온다', async () => {
 const h = harness(async () => ({ ...stored, status: 'CONFIRMED' }));
 await h.card.handleFailure(new ApiError('이미 사용된 요청', 409, 'WORK_DRAFT_REQUEST_REUSED'));
 assert.equal(h.card.state().record.status, 'CONFIRMED');
 assert.equal(h.calls.persist.length, 0);
 assert.equal(h.calls.confirmed, 0);
});
