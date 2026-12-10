/**
 * DEEP FOCUS - Early RTL direction boot hint.
 * File: test/i18n_early_dir_boot.test.js (gate-collected: *.test.js)
 *
 * index.html declares dir="ltr"; the authoritative signed config is applied by
 * app.js at the end of <body>, so a persisted RTL language (ar/fa/ur/ps) used
 * to flash an LTR layout. js/i18n_early_dir.js runs in <head> (before the
 * first stylesheet) and applies a read-only direction/lang hint from the
 * persisted config. app.js remains authoritative; this test pins the hint's
 * behavior: correct direction for all four RTL locales, mirror fallback,
 * excluded-locale rejection, and zero storage writes.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const BOOT_REL = 'android/app/src/main/assets/web/js/i18n_early_dir.js';
const bootSrc = fs.readFileSync(path.join(ROOT, BOOT_REL), 'utf8');

function runBoot(storageData) {
  const writes = [];
  const attrs = {};
  const sandbox = {
    window: {},
    document: {
      documentElement: {
        setAttribute(k, v) { attrs[k] = v; },
      },
    },
    localStorage: storageData === null ? undefined : {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null; },
      setItem(k, v) { writes.push(['setItem', k, v]); },
      removeItem(k) { writes.push(['removeItem', k]); },
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(bootSrc, sandbox, { filename: BOOT_REL });
  return { attrs, writes, hint: sandbox.dfEarlyLocaleHint || null };
}

const packet = (lang) => JSON.stringify({ payload: JSON.stringify({ lang }), sig: 'deadbeef' });
const KEY = 'zen_fortress_cfg_v21';
const MIRROR = KEY + '_mirror';

let n = 0;
function check(name, fn) { fn(); n += 1; console.log(`ok ${n} - ${name}`); }

check('index.html loads the boot hint in <head> before the first stylesheet', () => {
  const html = fs.readFileSync(path.join(ROOT, 'android/app/src/main/assets/web/index.html'), 'utf8');
  const headEnd = html.indexOf('</head>');
  const bootAt = html.indexOf('src="js/i18n_early_dir.js"');
  const cssAt = html.indexOf('rel="stylesheet"');
  assert.ok(bootAt > -1 && bootAt < headEnd, 'boot hint script must load inside <head>');
  assert.ok(bootAt < cssAt, 'boot hint must load before the first stylesheet so direction is set pre-paint');
  assert.ok(html.indexOf('storage_write_guard.js') < bootAt, 'storage guard must stay first (batch50 ordering invariant)');
});

check('boot hint source is read-only (no storage writes)', () => {
  assert.ok(!/setItem|removeItem|clear\(\)/.test(bootSrc), 'boot hint must never write to storage');
});

check('saved ar/fa/ur/ps apply dir=rtl pre-paint', () => {
  for (const code of ['ar', 'fa', 'ur', 'ps']) {
    const r = runBoot({ [KEY]: packet(code) });
    assert.strictEqual(r.attrs.dir, 'rtl', `${code}: expected dir=rtl`);
    assert.strictEqual(r.attrs.lang, code, `${code}: expected lang=${code}`);
    assert.deepStrictEqual(r.writes, [], `${code}: boot hint must not write storage`);
  }
});

check('saved LTR language applies dir=ltr and lang', () => {
  const r = runBoot({ [KEY]: packet('de') });
  assert.strictEqual(r.attrs.dir, 'ltr');
  assert.strictEqual(r.attrs.lang, 'de');
});

check('regional RTL code (ar-EG) normalizes to ar + rtl', () => {
  const r = runBoot({ [KEY]: packet('ar-EG') });
  assert.strictEqual(r.attrs.dir, 'rtl');
  assert.strictEqual(r.attrs.lang, 'ar');
});

check('corrupt primary falls back to the healthy mirror', () => {
  const r = runBoot({ [KEY]: '{not json', [MIRROR]: packet('ur') });
  assert.strictEqual(r.attrs.dir, 'rtl');
  assert.strictEqual(r.attrs.lang, 'ur');
});

check('plain (unsigned) JSON config shape is tolerated as a hint', () => {
  const r = runBoot({ [KEY]: JSON.stringify({ lang: 'fa' }) });
  assert.strictEqual(r.attrs.dir, 'rtl');
});

check('missing/corrupt storage never throws and sets nothing', () => {
  for (const data of [null, {}, { [KEY]: ' garbage ', [MIRROR]: '42' }, { [KEY]: JSON.stringify({ payload: 7 }) }]) {
    const r = runBoot(data);
    assert.deepStrictEqual(r.attrs, {}, 'no attributes may be set without a valid saved language');
  }
});

check('excluded and malformed codes are ignored', () => {
  for (const bad of ['he', 'iw', 'yi', '../../x', 'a', 'english!!', 42]) {
    const r = runBoot({ [KEY]: packet(bad) });
    assert.deepStrictEqual(r.attrs, {}, `code ${JSON.stringify(bad)} must be ignored`);
  }
});

console.log(`--- Early RTL boot hint PASSED (${n} checks) ---`);
