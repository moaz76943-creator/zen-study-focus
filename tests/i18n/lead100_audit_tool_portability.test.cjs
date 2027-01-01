'use strict';
// Lead 100-language QA expansion: audit-tool portability + duplicate-label gate.
//
// tools/check_duplicate_labels.mjs previously hardcoded the checkout path
// (/home/runner/work/zen-study-focus/zen-study-focus) so it only worked when
// the checkout happened to live there, and failed from any other cwd. This
// gate pins the fix: the tool must resolve the repo relative to its own file,
// run clean from any working directory, and keep reporting ZERO duplicate
// labels across all 100 languages (LTR + RTL). tools/comprehensive_audit.mjs
// (missing keys / placeholder parity / untranslated fallbacks over all 99
// non-English packs) is wired into the gate as well.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');

function runTool(rel, cwd) {
  const script = path.join(repo, rel);
  assert.ok(fs.existsSync(script), `${rel} not found`);
  const r = spawnSync(process.execPath, [script], {
    cwd: cwd || repo,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(r.status, 0, `${rel} exited ${r.status} (cwd=${cwd})\n${r.stderr || ''}${r.stdout}`);
  return r.stdout || '';
}

test('check_duplicate_labels.mjs is path-portable: runs clean from repo root AND tools/', () => {
  for (const cwd of [repo, path.join(repo, 'tools')]) {
    const out = runTool('tools/check_duplicate_labels.mjs', cwd);
    assert.match(out, /Total duplicate label issues: 0/, `duplicate labels found (cwd=${cwd})`);
  }
});

test('comprehensive_audit.mjs reports zero missing keys, placeholders and fallbacks', () => {
  const out = runTool('tools/comprehensive_audit.mjs', repo);
  assert.match(out, /Total missing keys: 0/, 'missing keys found');
  assert.match(out, /Languages with placeholder problems: 0/, 'placeholder mismatch found');
  assert.match(out, /Total untranslated fallbacks \(excluding allowlist\): 0/, 'untranslated fallbacks found');
  assert.match(out, /RTL languages: ar, fa, ps, ur/, 'RTL set must stay ar/fa/ps/ur');
});
