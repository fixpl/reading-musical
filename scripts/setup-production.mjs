// 대본 파일(.docx/.pdf/.txt)과 영상 폴더로 공연을 한 번에 구성하는 개발용 도구.
// 로컬 개발 서버(sh dev.sh)가 떠 있어야 하며, 관리자 계정은 backend/.env의 SEED_ADMIN_* 를 읽는다. 값은 출력하지 않는다.
//
//   node scripts/setup-production.mjs draft  --script <파일> --title <공연 제목>      # 생성·AI 분석(적용 전 초안 저장). --reuse-draft true 로 저장된 초안 재사용
//   node scripts/setup-production.mjs apply                                          # 초안을 대본·역할·큐로 적용하고 장·막 구성 생성
//   node scripts/setup-production.mjs media  --media <폴더> --map <매핑.json>         # 영상 업로드 후 장·막에 반복 배경으로 연결
//
// 진행 상태는 .local-dev/setup-production.json 에 저장된다(공연 ID·초안). 같은 단계를 다시 실행해도 이미 끝난 부분은 건너뛴다.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const statePath = join(root, '.local-dev', 'setup-production.json');
const [command, ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(rest.flatMap((value, index) => (value.startsWith('--') ? [[value.slice(2), rest[index + 1]]] : [])));

const env = parseEnv(await readFile(join(root, 'backend', '.env'), 'utf8'));
const api = `http://127.0.0.1:${env.PORT || 3000}${env.API_PREFIX || '/api/v1'}`;
const state = await readFile(statePath, 'utf8').then(JSON.parse, () => ({}));
const save = async () => { await mkdir(join(root, '.local-dev'), { recursive: true }); await writeFile(statePath, JSON.stringify(state, null, 2)); };
const log = (...args) => console.log('[setup]', ...args);

let token = '';
async function request(path, { method = 'GET', body, form, headers = {} } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: form ?? (body ? JSON.stringify(body) : undefined)
  });
  const text = await response.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${typeof data === 'object' ? JSON.stringify(data?.message ?? data) : data}`);
  return data;
}

async function login() {
  const result = await request('/auth/login', { method: 'POST', body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD } });
  token = result.tokens.accessToken;
  log(`관리자 로그인 (${result.user.platformRole})`);
}

const mimeOf = (name) => ({
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.pdf': 'application/pdf', '.txt': 'text/plain',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/x-m4a'
})[extname(name).toLowerCase()] ?? 'application/octet-stream';

async function draft() {
  if (!flags.script || !flags.title) throw new Error('--script 와 --title 이 필요합니다.');
  await login();
  if (!state.productionId) {
    const created = await request('/productions', { method: 'POST', body: { title: flags.title, venue: flags.venue } });
    state.productionId = created.id ?? created.production?.id;
    await save();
    log(`공연 생성: ${state.productionId}`);
  }
  const pid = state.productionId;
  if (flags['reuse-draft'] && state.draft) { state.scriptTitle = flags.title; await save(); log('저장된 AI 초안을 그대로 사용합니다.'); return; }
  const buffer = await readFile(resolve(flags.script));
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeOf(flags.script) }), basename(flags.script));
  const extracted = await request(`/productions/${pid}/ai/extract`, { method: 'POST', form });
  log(`대본 텍스트 추출: ${extracted.chars}자`);

  const response = await fetch(`${api}/productions/${pid}/ai/cue-draft/stream`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: extracted.text })
  });
  if (!response.ok) throw new Error(`AI 분석 요청 실패 ${response.status} ${await response.text()}`);
  let result = null;
  let buffered = '';
  for await (const chunk of response.body) {
    buffered += Buffer.from(chunk).toString('utf8');
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      if (event.type === 'progress') log(`AI 분석 ${event.done}/${event.total}`);
      if (event.type === 'error') throw new Error(`AI 분석 실패: ${event.message}`);
      if (event.type === 'result') result = event;
    }
  }
  if (!result) throw new Error('AI 응답이 비어 있습니다.');
  state.draft = result.draft;
  state.scriptTitle = flags.title;
  await save();
  log('AI 초안 저장', JSON.stringify(result.stats));
  summarize(result.draft);
}

function summarize(draftValue) {
  for (const act of draftValue.acts) {
    console.log(`막: ${act.title}`);
    for (const scene of act.scenes) {
      const ms = scene.lines.reduce((sum, line) => sum + (line.durationMs ?? 0), 0);
      console.log(`   - ${scene.title}  줄 ${scene.lines.length} · 큐 ${scene.cues.length} · 추정 ${(ms / 1000).toFixed(0)}초`);
    }
  }
}

async function apply() {
  if (!state.draft || !state.productionId) throw new Error('먼저 draft 단계를 실행하세요.');
  await login();
  const pid = state.productionId;
  if (!state.scriptId) {
    const applied = await request(`/productions/${pid}/ai/cue-draft/apply`, { method: 'POST', body: { scriptTitle: state.scriptTitle, draft: state.draft } });
    state.scriptId = applied.scriptId;
    await save();
    log('대본·역할·큐 적용', JSON.stringify(applied));
  }
  if (!state.composed) {
    const board = await request(`/productions/${pid}/composition`);
    const preview = await request(`/productions/${pid}/composition/imports/preview`, { method: 'POST', body: { scriptId: state.scriptId } });
    const result = await request(`/productions/${pid}/composition/imports/apply`, { method: 'POST', body: { expectedRevision: board.revision, sections: preview.sections } });
    state.composed = true;
    await save();
    log(`장·막 구성 ${result.ids.length}개 생성`);
  }
}

async function media() {
  if (!state.productionId) throw new Error('먼저 draft/apply 단계를 실행하세요.');
  if (!flags.media || !flags.map) throw new Error('--media 와 --map 이 필요합니다.');
  await login();
  const pid = state.productionId;
  const mapping = JSON.parse(await readFile(resolve(flags.map), 'utf8'));
  state.assets ??= {};
  const upload = async (file) => {
    if (state.assets[file]) return state.assets[file];
    const body = await readFile(join(resolve(flags.media), file));
    const type = mimeOf(file);
    const created = await request('/assets', { method: 'POST', body: { purpose: 'CUE_MEDIA', productionId: pid, fileName: file, mimeType: type, size: body.length } });
    const url = created.upload.url.startsWith('http') ? created.upload.url : `${api.replace(/\/api\/v1$/, '')}${created.upload.url}`;
    const put = await fetch(url, { method: created.upload.method || 'PUT', headers: { 'content-type': type }, body });
    if (!put.ok) throw new Error(`업로드 실패 ${file} ${put.status}`);
    state.assets[file] = created.asset.id;
    await save();
    log(`업로드 ${file} (${(body.length / 1048576).toFixed(1)}MB)`);
    return created.asset.id;
  };
  // 매핑에 쓰이지 않은 영상도 라이브러리에 올려 장·막 화면에서 고를 수 있게 한다.
  for (const file of mapping.library ?? []) await upload(file);

  for (const item of mapping.sections) {
    const board = await request(`/productions/${pid}/composition`);
    const section = board.sections.find((candidate) => new RegExp(item.match).test(candidate.title) && !candidate.deletedAt);
    if (!section) { log(`구간 없음: ${item.match}`); continue; }
    const linked = new Set((section.media ?? []).map((link) => link.slot));
    for (const slot of ['BACKGROUND', 'MUSIC']) {
      const file = item[slot === 'BACKGROUND' ? 'video' : 'music'];
      if (!file || linked.has(slot)) continue;
      const assetId = await upload(file);
      const durationMs = section.timing?.durationMs;
      const { revision } = await request(`/productions/${pid}/composition`); // 앞선 연결이 개정 번호를 올리므로 저장 직전에 다시 읽는다.
      await request(`/productions/${pid}/composition/sections/${section.id}/media`, { method: 'POST', body: {
        expectedRevision: revision, assetId, slot, label: file.replace(/\.[^.]+$/, ''), loop: true,
        ...(durationMs ? { durationMs } : {}), volume: slot === 'MUSIC' ? 0.6 : 0
      } });
      log(`연결: ${section.title} ← ${file} (${slot}, 반복)`);
    }
  }
}

const commands = { draft, apply, media };
if (!commands[command]) { console.error('사용법: node scripts/setup-production.mjs <draft|apply|media> [--옵션 값]'); process.exit(2); }
await commands[command]().catch((error) => { console.error('[setup] 실패:', error.message); process.exit(1); });
