'use strict';
// Regression gate for the standalone lead 100-language audits.
// `node tools/run_tests.mjs` only executes *.test.cjs files, so the two lead
// audit entry points (`audit_i18n.js` and `tools/audit_100_languages_full.mjs`)
// could previously drift silently. This wires both into the gate and asserts
// they still report ZERO ISSUES across all 100 languages (RTL + LTR):
// missing keys, untranslated fallbacks, duplicate labels ("English • English"),
// RTL direction/alignment, Hebrew-script bans, digit hygiene, placeholder
// parity and runtime pack freshness.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');

function runAudit(script) {
  const r = spawnSync(process.execPath, [script], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(r.status, 0, `${script} exited ${r.status}\n${r.stderr || ''}\n${r.stdout}`);
  return r.stdout || '';
}

test('audit_i18n.js reports zero issues across all 100 languages', () => {
  const out = runAudit('audit_i18n.js');
  assert.match(out, /Total languages: 100/, 'audit must cover 100 languages');
  assert.match(out, /Missing keys total: 0/, 'no missing keys allowed');
  assert.match(out, /English fallbacks total \(unallowlisted\): 0/, 'no untranslated fallbacks allowed');
  assert.match(out, /Duplicate label keys total: 0/, 'no duplicate labels allowed');
  assert.match(out, /OK: ZERO ISSUES FOUND/, 'audit_i18n.js must finish clean');
});

test('tools/audit_100_languages_full.mjs reports zero issues across all 100 languages', () => {
  const out = runAudit('tools/audit_100_languages_full.mjs');
  assert.match(out, /OK: ZERO ISSUES FOUND/, 'full 100-language audit must finish clean');
});
