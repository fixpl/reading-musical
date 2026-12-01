/* 실제 Svelte handler의 지연 응답·화면 전환을 실행하는 오프라인 회귀. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('../../frontend/node_modules/typescript');
const root = path.resolve(__dirname, '../..');
const memberPage = 'frontend/src/routes/admin/members/[id]/+page.svelte';
const settingsPage = 'frontend/src/routes/app/p/[pid]/manage/settings/+page.svelte';
const submit = { preventDefault() {} };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

function handlers(relative, names, bindings, states, navigation) {
  const full = fs.readFileSync(path.join(root, relative), 'utf8');
  const script = full.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
  const parsed = ts.createSourceFile(relative, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const functions = names.map(name => {
    const declaration = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.ok(declaration, `${relative}: ${name}`);
    return declaration.getText(parsed);
  });
  const before = parsed.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.expression.getText(parsed) === 'beforeNavigate');
  assert.ok(before, `${relative}: navigation guard`);
  const setters = states.map(name => `if (Object.hasOwn(next, '${name}')) ${name} = next.${name};`).join('\n');
  const source = `${functions.join('\n')}\n${before.getText(parsed)}\nreturn { ${names.join(', ')}, read: () => ({ ${states.join(', ')} }), set: next => { ${setters} } };`;
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const scope = { beforeNavigate: callback => navigation.push(callback), ...bindings };
  return new Function(...Object.keys(scope), compiled)(...Object.values(scope));
}

function memberFixture(response) {
  const calls = [], messages = [], navigation = [];
  const owner = { id: 'admin-a' }, session = { owner: 'admin-a' };
  const initial = {
    disposed: false, memberId: 'member-a', overview: { user: { id: 'member-a' } },
    passwordOpen: true, passwordSaving: false, passwordVersion: 0,
    passwordMode: 'generate', manualPassword: '', issuedPassword: ''
  };
  const view = handlers(memberPage, ['resetPassword', 'currentPasswordRequest', 'openPassword', 'submitPassword'], {
    ...initial, viewSession: session,
    captureSession: () => session, isCurrentSession: original => original.owner === owner.id,
    apiRequest: (...args) => { calls.push(args); return response(...args); },
    toast: { success: text => messages.push(text), error: text => messages.push(text), info: text => messages.push(text) }
  }, Object.keys(initial), navigation);
  return { view, calls, messages, navigation, owner };
}

test('비밀번호 발급은 한 번만 보내고 응답을 확인한 뒤 원문 입력을 지운다', async () => {
  const response = deferred(), app = memberFixture(() => response.promise);
  app.view.set({ passwordMode: 'manual', manualPassword: 'SyntheticOnly1!' });
  const pending = app.view.submitPassword(submit);
  await app.view.submitPassword(submit);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0][0], '/admin/users/member-a/password');
  assert.equal(JSON.parse(app.calls[0][1].body).password, 'SyntheticOnly1!');
  let cancelled = false;
  app.navigation[0]({ cancel: () => { cancelled = true; } });
  assert.equal(cancelled, true);
  response.resolve({ password: 'SyntheticResult1!' });
  await pending;
  assert.equal(app.view.read().issuedPassword, 'SyntheticResult1!');
  assert.equal(app.view.read().manualPassword, '');
  assert.equal(app.view.read().passwordSaving, false);
});

test('회원 전환 뒤 도착한 이전 회원의 비밀번호를 표시하지 않는다', async () => {
  const response = deferred(), app = memberFixture(() => response.promise);
  const pending = app.view.submitPassword(submit);
  app.view.set({ memberId: 'member-b', overview: { user: { id: 'member-b' } } });
  app.view.resetPassword();
  response.resolve({ password: 'PreviousMember1!' });
  await pending;
  assert.equal(app.view.read().issuedPassword, '');
  assert.equal(app.view.read().passwordOpen, false);
  assert.equal(app.messages.length, 0);
});

test('같은 회원을 다시 열어도 이전 발급 응답은 새 발급 상태를 바꾸지 않는다', async () => {
  const first = deferred(), second = deferred();
  let count = 0;
  const app = memberFixture(() => ++count === 1 ? first.promise : second.promise);
  const previous = app.view.submitPassword(submit);
  app.view.resetPassword();
  app.view.openPassword('generate');
  const current = app.view.submitPassword(submit);
  first.resolve({ password: 'OldResult1!' });
  await previous;
  assert.equal(app.view.read().issuedPassword, '');
  assert.equal(app.view.read().passwordSaving, true);
  second.resolve({ password: 'CurrentResult1!' });
  await current;
  assert.equal(app.view.read().issuedPassword, 'CurrentResult1!');
});

test('계정 전환과 화면 폐기 뒤에는 발급 결과와 완료 안내를 남기지 않는다', async () => {
  for (const dispose of [false, true]) {
    const response = deferred(), app = memberFixture(() => response.promise);
    const pending = app.view.submitPassword(submit);
    if (dispose) app.view.set({ disposed: true }); else app.owner.id = 'admin-b';
    response.resolve({ password: 'UnrelatedResult1!' });
    await pending;
    assert.equal(app.view.read().issuedPassword, '');
    assert.equal(app.messages.length, 0);
  }
});

const production = (id, title = '저장된 공연') => ({
  id, title, venue: '저장된 장소', synopsis: '저장된 소개', startDate: null, endDate: null,
  currentPhase: 'PLANNING', visibility: 'DRAFT'
});
function settingsFixture(response) {
  const calls = [], messages = [], navigation = [];
  const owner = { id: 'admin-a' }, session = { owner: 'admin-a' };
  const initial = {
    pid: 'production-a', production: production('production-a'), disposed: false,
    mutationVersion: 0, saving: false, canManage: true, title: '입력한 공연', venue: '입력한 장소',
    synopsis: '입력한 소개', startDate: '', endDate: '', currentPhase: 'PLANNING',
    basicDirty: true, basicSnapshot: 'draft-a', baseline: 'saved-a', approvedLeave: null
  };
  const window = { confirm: () => false };
  const view = handlers(settingsPage, ['applyProduction', 'currentMutation', 'save', 'setVisibility'], {
    ...initial, viewSession: session, window,
    captureSession: () => session, isCurrentSession: original => original.owner === owner.id,
    apiRequest: (...args) => { calls.push(args); return response(...args); },
    toast: { success: text => messages.push(text), error: text => messages.push(text), info: text => messages.push(text) }
  }, Object.keys(initial), navigation);
  return { view, calls, messages, navigation, owner, window };
}

test('공연 기본정보는 PATCH 결과를 반영하고 후속 GET으로 초안을 덮어쓰지 않는다', async () => {
  const response = deferred(), app = settingsFixture(() => response.promise);
  const pending = app.view.save(submit);
  assert.equal(app.view.read().saving, true);
  response.resolve(production('production-a', '정규화된 공연'));
  await pending;
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0][1].method, 'PATCH');
  assert.equal(app.view.read().title, '정규화된 공연');
  assert.equal(app.view.read().saving, false);
  assert.equal(JSON.parse(app.view.read().baseline).title, '정규화된 공연');
});

test('공연 또는 계정 전환 뒤 지연된 기본정보 응답은 새 화면을 덮어쓰지 않는다', async () => {
  for (const change of ['production', 'owner', 'epoch', 'disposed']) {
    const response = deferred(), app = settingsFixture(() => response.promise);
    const pending = app.view.save(submit);
    const newDraft = { title: '새 화면 입력', production: production('production-b'), saving: true };
    if (change === 'production') app.view.set({ ...newDraft, pid: 'production-b' });
    if (change === 'epoch') app.view.set({ ...newDraft, mutationVersion: 100 });
    if (change === 'owner') { app.owner.id = 'admin-b'; app.view.set(newDraft); }
    if (change === 'disposed') app.view.set({ ...newDraft, disposed: true });
    response.resolve(production('production-a', '이전 공연 응답'));
    await pending;
    assert.equal(app.view.read().title, '새 화면 입력', change);
    assert.equal(app.view.read().production.id, 'production-b', change);
    assert.equal(app.view.read().saving, true, change);
    assert.equal(app.messages.length, 0, change);
  }
});

test('공연 저장 실패와 운영 상태 변경은 미저장 기본정보를 유지한다', async () => {
  const failed = settingsFixture(async () => { throw new Error('연결 실패'); });
  await failed.view.save(submit);
  assert.equal(failed.view.read().title, '입력한 공연');
  assert.equal(failed.view.read().baseline, 'saved-a');
  assert.equal(failed.view.read().saving, false);
  const app = settingsFixture(async () => ({ ...production('production-a'), visibility: 'PUBLISHED' }));
  await app.view.setVisibility('PUBLISHED');
  assert.equal(app.view.read().production.visibility, 'PUBLISHED');
  assert.equal(app.view.read().title, '입력한 공연');
  assert.equal(app.view.read().baseline, 'saved-a');
});

test('기본정보 이탈 보호는 취소·승인 재진입·계정 전환을 구분한다', () => {
  const app = settingsFixture(async () => production('production-a'));
  const from = { url: new URL('https://app.example/app/p/production-a/manage/settings') };
  const to = { url: new URL('https://app.example/admin/productions') };
  let cancelled = 0, asked = 0;
  const navigation = { from, to, willUnload: false, cancel: () => cancelled++ };
  app.window.confirm = () => { asked++; return false; };
  app.navigation[0](navigation);
  assert.equal(cancelled, 1);
  app.window.confirm = () => { asked++; return true; };
  app.navigation[0](navigation);
  app.navigation[0](navigation);
  assert.equal(asked, 2, '공연 소개 확인 후 같은 이동을 재개할 때 기본정보를 다시 묻지 않는다');
  app.view.set({ basicSnapshot: 'edited-again' });
  app.navigation[0](navigation);
  assert.equal(asked, 3, '승인 뒤 내용을 바꾸면 다시 확인한다');
  app.owner.id = 'admin-b';
  app.navigation[0]({ ...navigation, willUnload: true });
  assert.equal(cancelled, 1, '인증 경계 변경을 미저장 초안으로 막지 않는다');
});
