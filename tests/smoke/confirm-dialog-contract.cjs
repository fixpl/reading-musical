const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lib = path.join(__dirname, '../../frontend/src/lib/components');
const read = (file) => fs.readFileSync(path.join(lib, file), 'utf8');

test('confirm dialog keeps the boolean ask API and adds the reason option', () => {
  const dialog = read('ui/confirm-dialog/confirm-dialog.svelte');
  assert.match(dialog, /export function ask\(message: string, heading\?: string, acceptLabel\?: string\): Promise<boolean>/);
  assert.match(dialog, /export function ask\(options: ConfirmOptions\): Promise<ConfirmResult>/);
  assert.match(dialog, /Textarea/);
  assert.match(dialog, /reasonOptions\?\.required/);
  assert.match(dialog, /data-confirm-action/);
  const index = read('ui/confirm-dialog/index.ts');
  for (const name of ['ConfirmDialog', 'ConfirmOptions', 'ConfirmResult', 'ConfirmReasonOptions', 'ConfirmAsk']) assert.match(index, new RegExp(name));
  assert.match(index, /reason\?: ConfirmReasonOptions/);
  assert.match(index, /destructive\?: boolean/);
});
test('confirm dialog closes with 돌아가기 and no admin wrapper remains', () => {
  const dialog = read('ui/confirm-dialog/confirm-dialog.svelte');
  assert.match(dialog, />돌아가기<\/AlertDialog\.Cancel>/);
  assert.equal(fs.existsSync(path.join(lib, 'admin/ConfirmAction.svelte')), false);
});
test('button default is the 44px touch size and touch stays as an alias', () => {
  const button = read('ui/button/button.svelte');
  assert.match(button, /default: "h-11 [^"]*px-4 text-sm/);
  assert.match(button, /touch: "h-11 [^"]*px-4 text-sm/);
  assert.match(button, /"icon-touch": "size-11"/);
  assert.match(button, /size: "default"/);
  assert.match(button, /icon: "size-11"/);
});
test('checklist asks for reasons with the dialog instead of window.prompt', () => {
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/routes/app/p/[pid]/checklist/+page.svelte'), 'utf8');
  assert.doesNotMatch(page, /window\.prompt/);
  assert.equal((page.match(/required: true/g) || []).length, 2);
  assert.match(page, /<ConfirmDialog bind:this=\{confirmation\}/);
});
