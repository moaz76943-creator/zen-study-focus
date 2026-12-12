'use strict';
// Lead 100-language audit — direction-application sites & secondary surfaces.
//
// The 720-key catalog (i18n/packs) is pinned by test/comprehensive_100_locale.test.js.
// This suite pins the surfaces that audit does not reach:
//   1. Every app.js site that applies document direction must agree with the
//      registry RTL set ({ar, fa, ps, ur}) — via dfIsRtlLocale() with the
//      registry codes only as a typeof fallback, never as a competing list.
//   2. Body alignment must be logical (text-align:start). Forcing physical
//      right/left on <body> breaks [dir=ltr] islands (digits, code, dates)
//      inside RTL pages and vice versa.
//   3. No shipped script may join enName/nativeName with a bullet outside the
//      deduped header builder — "English • English" must stay impossible for
//      the eight identical-name languages (af, en, eo, fil, ha, ig, mg, rw).
//   4. Spaced-separator duplicate labels ("X • X") in pack values, across all
//      separators — while unspaced reduplication ("araw-araw", "kwafi-kwafi")
//      is grammatical and must never be flagged or "fixed".
//   5. Secondary shipped surfaces stay structurally sound: locale_rows.js
//      row parity, Android res/values-* key + format-specifier parity (with
//      the documented English fallback for unshipped locales), and DF99
//      packs free of Hebrew script / non-Western digits.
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
const RTL_CODES = official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
const HEBREW = /[\u0590-\u05FF]/;
const NON_WESTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\u0DE6-\u0DEF\u0E50-\u0E59\u0ED0-\u0ED9\u1040-\u1049\u17E0-\u17E9\u1810-\u1819]/;

const appSource = readWeb('app.js');

test('registry RTL set is exactly the four Arabic-script locales', () => {
  assert.deepEqual(RTL_CODES, ['ar', 'fa', 'ps', 'ur']);
});

test('body alignment is logical everywhere direction is applied in app.js', () => {
  assert.ok(!/style\.textAlign\s*=\s*isRtl\s*\?\s*['"]right['"]/.test(appSource),
    'physical body text-align (right/left ternary) must not return — use text-align:start');
  assert.ok(!/style\.textAlign\s*=\s*isRTL\s*\?\s*"right"/.test(appSource),
    'physical body text-align (right/left ternary) must not return — use text-align:start');
  const logical = appSource.match(/style\.textAlign\s*=\s*(?:'start'|"start")/g) || [];
  assert.ok(logical.length >= 3,
    `expected >=3 logical body text-align sites (locale apply, layout config, layout update), found ${logical.length}`);
});

test('legacy dict direction sites resolve through dfIsRtlLocale, not a private list', () => {
  const viaHelper = appSource.match(/dfIsRtlLocale\(lang\)/g) || [];
  assert.ok(viaHelper.length >= 3,
    `expected dfIsRtlLocale(lang) at setLanguage + both dict apply sites, found ${viaHelper.length}`);
  // The typeof fallbacks may only ever list the registry RTL codes.
  for (const m of appSource.matchAll(/dfIsRtlLocale\(lang\)\s*:\s*(\[[^\]]*\]|\([^)]*\))/g)) {
    for (const code of m[1].match(/['"]([a-z]{2})['"]/g) || []) {
      assert.ok(RTL_CODES.includes(code.replace(/['"]/g, '')),
        `direction fallback lists non-registry-RTL code ${code}`);
    }
  }
});

test('dfConfigureLayoutDirection fallback lists exactly the registry RTL codes', () => {
  const seg = appSource.slice(appSource.indexOf('dfConfigureLayoutDirection'), appSource.indexOf('dfValidateScriptSafety'));
  assert.ok(seg.length > 100, 'dfConfigureLayoutDirection segment not found');
  for (const code of RTL_CODES) {
    assert.ok(seg.includes(`'${code}'`), `fallback missing registry RTL code ${code}`);
  }
  assert.ok(!seg.includes("'ckb'") && !seg.includes("'sd'"),
    'fallback must not grow private RTL codes outside the registry');
});

test('early-boot direction hint matches the registry RTL set', () => {
  const early = readWeb('js/i18n_early_dir.js');
  const m = early.match(/var RTL_CODES\s*=\s*\{([^}]*)\}/);
  assert.ok(m, 'i18n_early_dir.js RTL_CODES object not found');
  const codes = [...m[1].matchAll(/([a-z]{2})\s*:/g)].map((x) => x[1]).sort();
  assert.deepEqual(codes, RTL_CODES, 'early-boot RTL set drifted from languages.json');
});

test('only the deduped header builder joins enName/nativeName with a bullet', () => {
  const joins = appSource.match(/•\s*\$\{labelNative\}/g) || [];
  assert.equal(joins.length, 1, 'expected exactly one "• ${labelNative}" join (the deduped ternary)');
  assert.ok(appSource.includes('labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn'),
    'header dedupe ternary missing');
  assert.ok(appSource.includes("aria-label', toWest(`${meta.iso} ${labelText}`)"),
    'header aria-label must reuse the deduped labelText, not a raw name join');
  for (const f of fs.readdirSync(path.join(web, 'js')).filter((x) => x.endsWith('.js'))) {
    const src = readWeb(`js/${f}`);
    assert.ok(!/\$\{[^}]*enName[^}]*\}\s*•\s*\$\{[^}]*nativeName/.test(src), `${f} builds an undeduped bullet label`);
    assert.ok(!/\$\{[^}]*nativeName[^}]*\}\s*•\s*\$\{[^}]*enName/.test(src), `${f} builds an undeduped bullet label`);
  }
});

test('no spaced-separator duplicate labels in any pack value (all separators)', () => {
  const splitRe = /\s*[•·]\s*|\s+[-–—]\s+/;
  for (const l of official) {
    const pack = JSON.parse(readRepo(`i18n/packs/${l.code}.json`));
    for (const [k, v] of Object.entries(pack.t)) {
      if (typeof v !== 'string' || !/[•·]|\s[-–—]\s/.test(v)) continue;
      const parts = v.split(splitRe).map((s) => s.trim()).filter(Boolean);
      const allSame = parts.length > 1 && parts.every((p) => p.toLowerCase() === parts[0].toLowerCase());
      assert.ok(!(allSame && /[A-Za-z]{3}/.test(parts[0])), `${l.code}: duplicated label ${JSON.stringify(v)} for ${k}`);
    }
  }
});

test('unspaced reduplication is grammatical and preserved (not a duplicate label)', () => {
  const fil = JSON.parse(readRepo('i18n/packs/fil.json')).t;
  const ha = JSON.parse(readRepo('i18n/packs/ha.json')).t;
  assert.equal(fil.Daily, 'Araw-araw');
  assert.equal(fil.Monthly, 'Buwan-buwan');
  assert.equal(ha.Duplicates, 'Kwafi-kwafi');
});

test('locale_rows.js: uniform row lengths, no empties, no Hebrew/bad digits', () => {
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(readWeb('locale_rows.js'), sandbox);
  const keys = sandbox.window.ZEN_LOCALE_FIELD_KEYS;
  const rows = sandbox.window.ZEN_LOCALE_ROWS;
  assert.ok(Array.isArray(keys) && keys.length > 0, 'ZEN_LOCALE_FIELD_KEYS missing');
  for (const [code, row] of Object.entries(rows)) {
    assert.equal(row.length, keys.length, `${code}: locale_rows length must equal field-key count`);
    row.forEach((v, i) => {
      assert.ok(typeof v === 'string' && v.trim(), `${code}: empty locale_rows value at ${keys[i]}`);
      assert.ok(!HEBREW.test(v), `${code}: Hebrew script in locale_rows ${keys[i]}`);
      assert.ok(!NON_WESTERN_DIGITS.test(v), `${code}: non-Western digit in locale_rows ${keys[i]}`);
    });
  }
});

test('Android res: shipped locales at key/format parity, no excluded locale dirs', () => {
  const resDir = path.join(repo, 'android/app/src/main/res');
  const parseStrings = (p) => {
    const xml = fs.readFileSync(p, 'utf8');
    const map = {};
    for (const m of xml.matchAll(/<string name="([^"]+)">([^<]*)<\/string>/g)) map[m[1]] = m[2];
    return map;
  };
  const en = parseStrings(path.join(resDir, 'values/strings.xml'));
  const enKeys = Object.keys(en).sort();
  const registryCodes = new Set(official.map((l) => l.code));
  for (const entry of fs.readdirSync(resDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('values-')) continue;
    const code = entry.name.slice('values-'.length).split('-r')[0].toLowerCase();
    assert.ok(!['he', 'iw', 'yi'].includes(code), `excluded locale shipped natively: ${entry.name}`);
    assert.ok(registryCodes.has(code), `${entry.name}: native locale not in the 100-language registry`);
    const strings = parseStrings(path.join(resDir, entry.name, 'strings.xml'));
    assert.deepEqual(Object.keys(strings).sort(), enKeys, `${entry.name}: string keys must match values/strings.xml`);
    for (const k of enKeys) {
      const fmt = (s) => (String(s).match(/%\d+\$[sd]/g) || []).sort().join(',');
      assert.equal(fmt(strings[k]), fmt(en[k]), `${entry.name}/${k}: format specifiers drifted from English`);
      assert.ok(!HEBREW.test(strings[k]), `${entry.name}/${k}: Hebrew script in native string`);
    }
  }
});

test('DF99 reviewed packs: no Hebrew script or non-Western digits anywhere', () => {
  const df99 = JSON.parse(readRepo('assets/i18n/df99_reviewed_packs.json'));
  const walk = (node, where) => {
    if (typeof node === 'string') {
      assert.ok(!HEBREW.test(node), `Hebrew script in DF99 ${where}: ${node.slice(0, 60)}`);
      assert.ok(!NON_WESTERN_DIGITS.test(node), `non-Western digit in DF99 ${where}: ${node.slice(0, 60)}`);
      return;
    }
    if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, `${where}.${k}`);
  };
  for (const [code, pack] of Object.entries(df99)) walk(pack, code);
});
