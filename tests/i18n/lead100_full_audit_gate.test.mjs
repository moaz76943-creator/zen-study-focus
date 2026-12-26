// Gate: runs tools/audit_100_languages_full.mjs on every CI pass so all 100
// languages (RTL ar/fa/ps/ur + LTR 96 others) are re-audited for missing keys,
// untranslated fallbacks, duplicate "Name • Name" labels, RTL direction
// agreement, Hebrew exclusion, placeholder parity, non-Western-digit bans,
// and runtime pack freshness. Regressions land here instead of in shipped UI.
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');

test('tools/audit_100_languages_full.mjs reports ZERO issues across all 100 languages', async () => {
  const stdout = await new Promise((done) => {
    const child = spawn(process.execPath, [resolve(root, 'tools/audit_100_languages_full.mjs')], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('exit', () => done(out));
  });
  assert.ok(stdout.includes('OK: ZERO ISSUES FOUND'), 'full 100-language audit failed:\n' + stdout);
});
