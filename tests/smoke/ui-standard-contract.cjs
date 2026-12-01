const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = path.join(__dirname, '../../frontend/src');
const read = (rel) => fs.readFileSync(path.join(src, rel), 'utf8');
const ui = (name, file) => read(`lib/components/ui/${name}/${file}`);

test('page and state components exist with the standard props', () => {
  for (const [name, exportName] of [
    ['page-header', 'PageHeader'], ['error-panel', 'ErrorPanel'], ['loading-block', 'LoadingBlock'],
    ['empty-state', 'EmptyState'], ['form-field', 'FormField'],
  ]) {
    assert.match(ui(name, 'index.ts'), new RegExp(`as ${exportName}\\b`), `${name} export`);
  }
  assert.match(ui('page-container', 'index.ts'), /PageContainer/);
  assert.match(ui('status-badge', 'index.ts'), /StatusBadge/);

  const header = ui('page-header', 'page-header.svelte');
  assert.match(header, /<h1 class="text-base font-semibold/);
  assert.match(header, /actions/);

  const container = ui('page-container', 'page-container.svelte');
  assert.match(container, /narrow: "max-w-xl"/);
  assert.match(container, /default: "max-w-5xl"/);
  assert.match(container, /wide: "max-w-6xl"/);

  const error = ui('error-panel', 'error-panel.svelte');
  assert.match(error, /role="alert"/);
  assert.match(error, /onRetry/);
  assert.match(error, />다시 시도</);

  assert.match(ui('loading-block', 'loading-block.svelte'), /lines/);
  assert.match(ui('empty-state', 'empty-state.svelte'), /border-dashed/);
  const field = ui('form-field', 'form-field.svelte');
  assert.match(field, /<Label for=\{forId\}>/);
  assert.match(field, /hint/);
  assert.match(field, /error/);
});

test('status badge maps every tone to tokens, never raw palette colours', () => {
  const badge = ui('status-badge', 'status-badge.svelte');
  for (const tone of ['neutral', 'success', 'warning', 'danger', 'info']) assert.match(badge, new RegExp(`\\b${tone}\\b`));
  assert.doesNotMatch(badge, /\b(?:bg|text|border)-(?:red|green|amber|yellow|blue|emerald|sky)-\d/);
  const css = read('app.css');
  const root = css.slice(css.indexOf('\n:root {'), css.indexOf('\n.dark {'));
  const dark = css.slice(css.indexOf('\n.dark {'), css.indexOf('@theme'));
  for (const token of ['--success', '--warning']) {
    assert.ok(root.includes(`${token}:`), `${token} light`);
    assert.ok(dark.includes(`${token}:`), `${token} dark`);
  }
  assert.match(css, /--color-success: var\(--success\)/);
  assert.match(css, /--color-warning: var\(--warning\)/);
});

test('pilot screens use the standard error panel and expose an h1', () => {
  const screens = [
    'routes/app/schedule/+page.svelte',
    'routes/app/p/[pid]/manage/settings/+page.svelte',
    'routes/app/p/[pid]/manage/casting/+page.svelte',
  ];
  for (const screen of screens) {
    const text = read(screen);
    assert.match(text, /\$lib\/components\/ui\/error-panel/, screen);
    assert.match(text, /<ErrorPanel/, screen);
  }
  assert.match(read('routes/app/notifications/+page.svelte'), /<PageHeader title="알림"/);
  assert.match(read('routes/admin/members/[id]/+page.svelte'), /<h1[\s>]/);
});

// ── 디자인 일관성 기준: 크기·글자·색·선택 상자 ───────────────────────────────
const walk = (dir) => fs.readdirSync(path.join(src, dir), { withFileTypes: true }).flatMap((entry) => {
  const rel = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return walk(rel);
  return rel.endsWith('.svelte') && !rel.endsWith('.stories.svelte') ? [rel] : [];
});
const screens = [...walk('routes'), ...walk('lib/components')].filter((file) => !file.startsWith('lib/components/ui/'));

test('button and input default to the 44px standard and keep a compact size for dense tools', () => {
  const button = ui('button', 'button.svelte');
  assert.match(button, /default: "h-11 /);
  assert.match(button, /touch: "h-11 /);
  assert.match(button, /sm: "h-9 /);
  assert.match(button, /icon: "size-11"/);
  assert.doesNotMatch(button, /text-\[[0-9.]+(?:px|rem)\]/);
  assert.match(ui('input', 'input.svelte'), /h-11 rounded-lg border/);
  assert.match(ui('select', 'select-trigger.svelte'), /data-\[size=default\]:h-11/);
});

test('type scale has no off-scale font sizes and the 2xs step is defined once', () => {
  const css = read('app.css');
  assert.match(css, /--text-2xs: 0\.6875rem/);
  const offenders = screens.filter((file) => /text-\[[0-9.]+(?:px|rem)\]/.test(read(file)));
  assert.deepEqual(offenders, [], `임의 글자 크기 대신 text-2xs/xs/sm/base를 쓰세요: ${offenders.join(', ')}`);
});

test('screens use theme tokens for status colours instead of raw palette classes', () => {
  // 큐 트랙·랜딩 데모·대본 읽기 형광펜·영상 자리 표시처럼 색 자체가 내용인 곳만 예외로 둔다.
  const allowed = new Set(['lib/components/app/cue-studio.svelte', 'lib/components/landing/HeroDemo.svelte', 'routes/app/p/[pid]/script/+page.svelte', 'lib/components/stories/StoryVideo.svelte']);
  const raw = /\b(?:bg|text|border|ring)-(?:s-)?(?:red|rose|orange|amber|yellow|green|emerald|teal|sky|blue|indigo|violet|purple|zinc|slate|gray)-\d{2,3}/;
  const offenders = screens.filter((file) => !allowed.has(file) && raw.test(read(file)));
  assert.deepEqual(offenders, [], `상태 색은 destructive/warning/success/primary 토큰을 쓰세요: ${offenders.join(', ')}`);
});

test('selects share one component and no screen styles a raw select', () => {
  assert.match(ui('native-select', 'index.ts'), /NativeSelect/);
  const native = ui('native-select', 'native-select.svelte');
  assert.match(native, /h-11/);
  assert.match(native, /data-slot="native-select"/);
  const offenders = screens.filter((file) => /<select\b/.test(read(file)));
  assert.deepEqual(offenders, [], `<select> 대신 NativeSelect를 쓰세요: ${offenders.join(', ')}`);
});
