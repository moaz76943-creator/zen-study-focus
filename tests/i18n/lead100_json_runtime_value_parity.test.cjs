'use strict';
/**
 * LEAD 100-language localization gate: JSON pack ↔ runtime pack value parity.
 *
 * The existing audit tests (100_locale_full_audit, rtl_locale_coverage) verify
 * runtime pack keysHash and value COUNT, but never compare runtime values
 * against i18n/packs/*.json. A partial regeneration (or a hand-edited JSON not
 * followed by tools/i18n/build_packs.cjs) would silently ship divergent UI
 * text while every existing test still passes. This suite closes that gap for
 * ALL 100 official locales (RTL and LTR alike) and additionally locks in
 * placeholder consistency and Western-digit hygiene at the runtime layer,
 * which today is only asserted for the four RTL languages.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const official = reg.languages;
assert.equal(official.length, 100, 'registry must have 100 languages');

const src = JSON.parse(readRepo('i18n/source_en.json'));
const srcKeys = Object.keys(src);

const keysFile = readWeb('locales/ui/_keys.js');
const KEYS_HASH = keysFile.match(/"hash":"([0-9a-f]+)"/)[1];
const keysSandbox = { window: {} };
vm.runInNewContext(keysFile, keysSandbox);
// Cross-realm arrays (vm context) fail deepStrictEqual on prototype, so copy.
const RUNTIME_KEYS = Array.from(keysSandbox.window.DF_UI_KEYS.k);

function loadRuntimePack(code) {
  const sandbox = { window: {} };
  vm.runInNewContext(readWeb('locales/ui/' + code + '.js'), sandbox);
  return sandbox.window.DF_UI_PACKS?.[code] || null;
}

const BAD_DIGITS = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u0AE6-\u0AEF\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\u0E50-\u0E59\u0ED0-\u0ED9\u1040-\u1049\u17E0-\u17E9\u1040-\u1049]/;
const HEBREW = /[\u0590-\u05FF]/;
const ph = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');

test('_keys.js key list mirrors source_en.json order', () => {
  assert.deepEqual(RUNTIME_KEYS, srcKeys, '_keys.js key order must match source_en.json');
});

test('every runtime value mirrors its JSON pack translation (all 100 locales)', () => {
  const failing = [];
  for (const l of official) {
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    const rt = loadRuntimePack(l.code);
    if (!rt) { failing.push(`${l.code}:missing-runtime`); continue; }
    if (rt.keysHash !== KEYS_HASH) { failing.push(`${l.code}:stale-hash`); continue; }
    if (rt.v.length !== srcKeys.length) { failing.push(`${l.code}:len-${rt.v.length}`); continue; }
    for (let i = 0; i < srcKeys.length; i++) {
      const k = srcKeys[i];
      if (t[k] !== rt.v[i]) {
        failing.push(`${l.code}:${k.slice(0, 30)}`);
        if (failing.length > 20) break;
      }
    }
    if (failing.length > 20) break;
  }
  assert.equal(failing.length, 0, 'runtime values diverging from JSON packs: ' + failing.join(', '));
});

test('runtime placeholder consistency for all 100 locales (not only RTL)', () => {
  const failing = [];
  for (const l of official) {
    const rt = loadRuntimePack(l.code);
    if (!rt) { failing.push(`${l.code}:missing`); continue; }
    for (let i = 0; i < srcKeys.length; i++) {
      if (ph(rt.v[i]) !== ph(srcKeys[i])) {
        failing.push(`${l.code}:${srcKeys[i].slice(0, 30)}`);
        if (failing.length > 10) break;
      }
    }
  }
  assert.equal(failing.length, 0, 'runtime placeholder drift: ' + failing.join(', '));
});

test('runtime packs stay on Western digits and ship no Hebrew script (all 100 locales)', () => {
  const failing = [];
  for (const l of official) {
    const rt = loadRuntimePack(l.code);
    if (!rt) { failing.push(`${l.code}:missing`); continue; }
    for (let i = 0; i < srcKeys.length; i++) {
      const v = rt.v[i];
      if (typeof v !== 'string' || !v.trim()) { failing.push(`${l.code}:empty@${i}`); break; }
      if (BAD_DIGITS.test(v)) { failing.push(`${l.code}:digits:${srcKeys[i].slice(0, 30)}`); break; }
      if (HEBREW.test(v)) { failing.push(`${l.code}:hebrew:${srcKeys[i].slice(0, 30)}`); break; }
    }
  }
  assert.equal(failing.length, 0, 'runtime hygiene violations: ' + failing.join(', '));
});

test('language picker labels never render as "Name • Name" duplicates', () => {
  // The dedupe rule: identical en/native names collapse to one label.
  const dupCodes = official
    .filter((l) => String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase())
    .map((l) => l.code);
  assert.ok(dupCodes.length >= 8, 'expected at least the known duplicate-name locales');
  for (const c of ['en', 'af', 'eo', 'fil', 'ha', 'ig', 'mg', 'rw']) {
    assert.ok(dupCodes.includes(c), `${c} must be recognised as a duplicate-name locale`);
  }
  const appJs = readWeb('app.js');
  assert.match(appJs, /labelEn\.toLowerCase\(\) === labelNative\.toLowerCase\(\)/,
    'button label dedupe rule must stay in app.js');
  assert.match(appJs, /native\.style\.display\s*=\s*'none'/,
    'picker duplicate native line must stay hidden');
});
