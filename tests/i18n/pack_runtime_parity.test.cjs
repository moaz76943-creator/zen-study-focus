'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

// Canonical source key ordering used by build_packs.cjs
const repo = path.resolve(__dirname, '../..');
const src = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const sourceKeys = Object.keys(src);
const keysHash = crypto.createHash('sha256').update(JSON.stringify(sourceKeys)).digest('hex').slice(0, 12);

// Load the official 100-language list
const langs = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8')).languages;

const packDir = path.join(repo, 'i18n', 'packs');
const localesDir = path.join(repo, 'android/app/src/main/assets/web/locales/ui');

test('pack runtime values match source keys for all 100 official locales', () => {
  const failures = [];
  for (const lang of langs) {
    const code = lang.code;
    if (code === 'en') continue; // handled separately; en pack value = key
    // Load pack
    const pack = JSON.parse(fs.readFileSync(packDir + '/' + code + '.json', 'utf8'));
    const packT = pack.t || {};
    // Load runtime bundle
    const lf = path.join(localesDir, code + '.js');
    if (!fs.existsSync(lf)) {
      failures.push(code + ': runtime ui bundle missing');
      continue;
    }
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(lf, 'utf8'), ctx);
    const entry = ctx.window.DF_UI_PACKS[code];
    if (!entry) {
      failures.push(code + ': DF_UI_PACKS entry missing');
      continue;
    }
    // Verify keysHash matches
    const runtimeKeysHash = entry.keysHash;
    if (runtimeKeysHash !== keysHash) {
      failures.push(code + ': runtime keysHash mismatch (drift?)');
    }
    // Verify status matches pack status
    if (entry.status !== pack.status) {
      failures.push(code + ': status drift pack=' + pack.status + ' runtime=' + entry.status);
    }
    // Verify v[i] === packT[sourceKeys[i]] for all source keys
    const v = entry.v || [];
    if (v.length !== sourceKeys.length) {
      failures.push(code + ': v length ' + v.length + ' vs source ' + sourceKeys.length);
      continue; // can't compare elementwise
    }
    for (let i = 0; i < sourceKeys.length; i++) {
      const expected = packT[sourceKeys[i]];
      const actual = v[i];
      if (actual !== expected) {
        failures.push(
          code + ': value[' + i + '] drift: source key="' +
          sourceKeys[i].slice(0, 30) + '" expected="' + expected + '" actual="' + actual + '"'
        );
      }
    }
  }
  assert.equal(failures.length, 0, 'pack↔runtime parity failures: ' + failures.join('; '));
});
