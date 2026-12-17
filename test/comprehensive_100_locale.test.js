/**
 * DEEP FOCUS - Comprehensive 100-Locale Localization & QA Audit
 * File: test/comprehensive_100_locale.test.js (gate-collected: *.test.js)
 *
 * One authoritative audit for all 100 supported languages (RTL + LTR):
 *  1. Catalog integrity (i18n/languages.json)
 *  2. Pack parity vs the English source keys (no missing/extra keys,
 *     placeholder parity, no empty / Hebrew-script / non-Western-digit values)
 *  3. Untranslated-fallback policy (identical-to-English only for reviewed
 *     universal tokens or per-language cognates in i18n_cognate_exemptions.json)
 *  4. Duplicate-label prevention ("English - English" and X-by-X values)
 *  5. RTL content (Arabic-script coverage) + registry/LANG_CATALOG parity
 *  6. Runtime pack sync (locales/ui generated packs, locale bundle)
 *  7. Core-20 surface parity (locale_packs/core_20.json vs locales/*.json)
 *  8. RTL layout guards in app.js / index.html (logical properties)
 * Hebrew (he/iw/yi) must stay excluded everywhere; see global_i18n_registry.
 */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let sectionCount = 0;
function section(name, fn) {
  fn();
  sectionCount += 1;
  console.log(`ok ${sectionCount} - ${name}`);
}

const catalogRaw = readJson('i18n/languages.json');
const languages = catalogRaw.languages;
const source = readJson('i18n/source_en.json');
const sourceKeys = Object.keys(source);
const exemptions = readJson('test/i18n_cognate_exemptions.json');
const UNIVERSAL = new Set(exemptions.universal);
const CASE_ADAPTATIONS = exemptions.caseAdaptations || {};
const NORMALIZED_ADAPTATIONS = exemptions.normalizedAdaptations || { universal: [], packs: {} };
const NORMALIZED_UNIVERSAL = new Set(NORMALIZED_ADAPTATIONS.universal || []);
const CORE_UNIVERSAL = new Set(exemptions.core20Universal);
const RTL_CODES = ['ar', 'fa', 'ur', 'ps'];
// Languages whose English name and native name are legitimately identical;
// every rendering path must dedupe these instead of showing the name twice.
const EXPECTED_DUP_NAME_CODES = ['af', 'en', 'eo', 'fil', 'ha', 'ig', 'mg', 'rw'];
const PACK_STATUSES = ['source', 'human-reviewed', 'native-speaker-reviewed', 'expert-reviewed', 'ai-pending-review', 'machine-unverified'];
const PLURAL_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
// Invariants mirrored from tools/i18n/build_packs.cjs validate().
const HEBREW_SCRIPT = /[֐-׿]/;
const NON_WESTERN_DIGITS = /[٠-٩۰-۹०-९০-৯૦-૯௦-௯౦-౯೦-೯൦-൯๐-๙໐-໙၀-၉០-៩༠-༩]/;
const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const placeholders = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');
// Lowercase letters/digits/marks only: 'Spaced-Repetition-System' and
// 'Spaced Repetition System' normalize identically, so compounding- or
// hyphenation-camouflaged English cannot slip past the exact/case checks.
const normalizedForm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\p{M}_]/gu, '');

const packCodes = fs.readdirSync(path.join(ROOT, 'i18n/packs'))
  .filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
const packs = {};
for (const code of packCodes) packs[code] = readJson(`i18n/packs/${code}.json`);

// ------------------------------------------------------------------ 1. Catalog
section('languages.json: exactly 100 unique, well-formed locales', () => {
  assert.strictEqual(languages.length, 100, 'catalog must list exactly 100 languages');
  const codes = languages.map((l) => l.code);
  assert.strictEqual(new Set(codes).size, 100, 'language codes must be unique');
  for (const lang of languages) {
    assert.ok(/^[a-z-]{2,}$/.test(lang.code), `bad code ${lang.code}`);
    assert.ok(lang.enName && lang.enName.trim(), `${lang.code}: enName required`);
    assert.ok(lang.nativeName && lang.nativeName.trim(), `${lang.code}: nativeName required`);
    assert.ok(lang.script && lang.script.trim(), `${lang.code}: script required`);
    assert.ok(['ltr', 'rtl'].includes(lang.dir), `${lang.code}: dir must be ltr|rtl`);
    assert.ok(Array.isArray(lang.plural) && lang.plural.length > 0, `${lang.code}: plural categories required`);
    for (const p of lang.plural) assert.ok(PLURAL_CATEGORIES.has(p), `${lang.code}: unknown plural category ${p}`);
    assert.ok(PACK_STATUSES.includes(lang.status), `${lang.code}: unknown status ${lang.status}`);
    assert.ok(!['he', 'iw', 'yi'].includes(lang.code), `${lang.code}: excluded locale must not be catalogued`);
  }
  assert.deepStrictEqual(
    languages.filter((l) => l.dir === 'rtl').map((l) => l.code).sort(),
    [...RTL_CODES].sort(),
    'RTL set must be exactly ar/fa/ur/ps',
  );
  assert.deepStrictEqual([...packCodes].sort(), [...codes].sort(), 'every catalogued language needs a pack and vice versa');
});

section('duplicate-name languages are exactly the known identical-name set', () => {
  const dup = languages
    .filter((l) => l.enName.trim().toLowerCase() === l.nativeName.trim().toLowerCase())
    .map((l) => l.code).sort();
  assert.deepStrictEqual(dup, [...EXPECTED_DUP_NAME_CODES].sort());
});

section('languages.json: documented note and regional variant mappings', () => {
  assert.ok(catalogRaw.note && /Hebrew is permanently excluded/.test(catalogRaw.note),
    'languages.json note must document the Hebrew exclusion');
  const variants = catalogRaw.variants || {};
  assert.deepStrictEqual(Object.keys(variants).sort(), ['jw', 'prs'], 'variant keys must be exactly jw, prs');
  assert.deepStrictEqual(variants.jw, 'jv', 'jw must resolve to jv');
  assert.deepStrictEqual(variants.prs, 'fa', 'prs must resolve to fa');
  for (const [variant, base] of Object.entries(variants)) {
    assert.ok(!languages.some((l) => l.code === variant),
      `${variant} is a regional variant and must not be catalogued separately`);
    assert.ok(languages.some((l) => l.code === base), `${variant} must resolve to a base language ${base}`);
  }
  // No pack may exist for a variant code.
  for (const code of Object.keys(variants)) {
    assert.ok(!packCodes.includes(code), `${code} is a variant, not a base language; no pack expected`);
  }
});

// ------------------------------------------------------------------ 2. Pack parity
section('every pack has exactly the English source keys (no missing/extra)', () => {
  const en = packs.en;
  assert.ok(en, 'en pack (source) must exist');
  assert.strictEqual(en.status, 'source');
  for (const k of sourceKeys) assert.strictEqual(en.t[k], k, `en pack must be the identity for ${k}`);
  for (const code of packCodes) {
    const pack = packs[code];
    assert.ok(PACK_STATUSES.includes(pack.status), `${code}: bad pack status ${pack.status}`);
    assert.ok(typeof pack.translator === 'string' && pack.translator.trim(), `${code}: translator credit required`);
    assert.deepStrictEqual(
      Object.keys(pack.t).sort(), [...sourceKeys].sort(),
      `${code}: pack keys must equal the ${sourceKeys.length} English source keys`,
    );
  }
});

section('pack values: non-empty, placeholder parity, no Hebrew script/digits, no undefined/null', () => {
  for (const code of packCodes) {
    if (code === 'en') continue;
    for (const [k, v] of Object.entries(packs[code].t)) {
      assert.strictEqual(typeof v, 'string', `${code}: ${k} must be a string`);
      assert.ok(v.trim().length > 0, `${code}: ${k} must not be empty`);
      assert.strictEqual(placeholders(v), placeholders(k), `${code}: placeholder mismatch in ${k}`);
      assert.ok(!HEBREW_SCRIPT.test(v), `${code}: Hebrew script leaked into ${k}`);
      assert.ok(!NON_WESTERN_DIGITS.test(v), `${code}: non-Western digit in ${k}`);
      assert.ok(!/^(undefined|null)$/i.test(v.trim()), `${code}: ${k} is the literal ${v}`);
    }
  }
});

// ------------------------------------------------------- 3. Untranslated policy
section('untranslated fallbacks: only reviewed universal tokens / per-language cognates', () => {
  const allowedByLang = exemptions.packs || {};
  for (const code of Object.keys(allowedByLang)) {
    assert.ok(packCodes.includes(code), `exemption fixture lists unknown pack ${code}`);
  }
  for (const code of packCodes) {
    if (code === 'en') continue;
    const allowed = new Set([...UNIVERSAL, ...(allowedByLang[code] || [])]);
    const identical = sourceKeys.filter((k) => packs[code].t[k] === packs.en.t[k]);
    for (const k of identical) {
      assert.ok(allowed.has(k), `${code}: untranslated English fallback for ${JSON.stringify(k)} (translate it or add a reviewed cognate exemption)`);
    }
    // The fixture must stay honest: every exemption still matches pack data.
    for (const k of allowedByLang[code] || []) {
      assert.strictEqual(packs[code].t[k], packs.en.t[k], `${code}: stale cognate exemption for ${JSON.stringify(k)} (now translated; drop it)`);
    }
  }
});

section('case-only tweaks of English are not translations (orthographic casing only via caseAdaptations)', () => {
  for (const code of Object.keys(CASE_ADAPTATIONS)) {
    assert.ok(packCodes.includes(code), `caseAdaptations fixture lists unknown pack ${code}`);
  }
  for (const code of packCodes) {
    if (code === 'en') continue;
    const adapted = new Set(CASE_ADAPTATIONS[code] || []);
    const caseOnly = sourceKeys.filter((k) => {
      const v = packs[code].t[k];
      return typeof v === 'string' && v !== k && v.toLowerCase() === k.toLowerCase();
    });
    for (const k of caseOnly) {
      assert.ok(adapted.has(k),
        `${code}: value for ${JSON.stringify(k)} differs from English only by casing (translate it, add a reviewed caseAdaptations entry, or remove the casing tweak)`);
    }
    // Honesty in the other direction: every listed adaptation must still be a case-only difference.
    for (const k of adapted) {
      const v = packs[code].t[k];
      assert.ok(typeof v === 'string' && v !== k && v.toLowerCase() === k.toLowerCase(),
        `${code}: stale caseAdaptations entry for ${JSON.stringify(k)} (value is ${JSON.stringify(v)}; drop or fix the fixture)`);
    }
  }
});

section('punctuation/spacing-only tweaks of English are disguised fallbacks (normalizedAdaptations only)', () => {
  const normPacks = NORMALIZED_ADAPTATIONS.packs || {};
  for (const code of Object.keys(normPacks)) {
    assert.ok(packCodes.includes(code), `normalizedAdaptations fixture lists unknown pack ${code}`);
  }
  for (const code of packCodes) {
    if (code === 'en') continue;
    const adapted = new Set([...NORMALIZED_UNIVERSAL, ...(normPacks[code] || [])]);
    const caseAdapted = new Set(CASE_ADAPTATIONS[code] || []);
    for (const k of sourceKeys) {
      const v = packs[code].t[k];
      if (typeof v !== 'string' || v === k || !/[A-Za-z]{3}/.test(k)) continue;
      if (normalizedForm(v) !== normalizedForm(k)) continue;
      // Pure casing differences are owned (and reviewed) by caseAdaptations above.
      if (v.toLowerCase() === k.toLowerCase() && caseAdapted.has(k)) continue;
      assert.ok(adapted.has(k),
        `${code}: value for ${JSON.stringify(k)} differs from English only by punctuation/spacing (translate it or add a reviewed normalizedAdaptations entry)`);
    }
    // Honesty: every per-pack entry must still be a normalized-only difference
    // (not exact and not case-only — those belong to the other lists).
    for (const k of normPacks[code] || []) {
      const v = packs[code].t[k];
      assert.ok(typeof v === 'string' && v !== k && v.toLowerCase() !== k.toLowerCase() && normalizedForm(v) === normalizedForm(k),
        `${code}: stale normalizedAdaptations entry for ${JSON.stringify(k)} (value is ${JSON.stringify(v)}; drop or fix the fixture)`);
    }
  }
  // Universal honesty: at least one pack must actually use the punctuation variant.
  for (const k of NORMALIZED_UNIVERSAL) {
    const used = packCodes.some((code) => code !== 'en' && typeof packs[code].t[k] === 'string'
      && packs[code].t[k] !== k && packs[code].t[k].toLowerCase() !== k.toLowerCase()
      && normalizedForm(packs[code].t[k]) === normalizedForm(k));
    assert.ok(used, `stale normalizedAdaptations.universal entry for ${JSON.stringify(k)} (no pack uses the punctuation variant)`);
  }
});

// ------------------------------------------------------- 4. Duplicate labels
section('no pack value is a duplicated "X - X" label', () => {
  for (const code of packCodes) {
    for (const [k, v] of Object.entries(packs[code].t)) {
      if (!v.includes('•')) continue;
      const parts = v.split('•').map((s) => s.trim()).filter(Boolean);
      const allSame = parts.length > 1 && parts.every((p) => p.toLowerCase() === parts[0].toLowerCase());
      assert.ok(!allSame, `${code}: duplicated label ${JSON.stringify(v)} for ${k}`);
    }
  }
});

section('app.js dedupes identical English/native names in header and picker', () => {
  const app = readText('android/app/src/main/assets/web/app.js');
  assert.ok(app.includes("labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn"),
    'current-language header must not render "English • English"');
  assert.ok(app.includes("String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase()"),
    'language picker must hide the duplicated native-name line');
});

// ------------------------------------------------------------------ 5. RTL + registry
section('RTL packs are Arabic-script end-to-end (except universal tokens)', () => {
  for (const code of RTL_CODES) {
    for (const [k, v] of Object.entries(packs[code].t)) {
      if (UNIVERSAL.has(k)) continue;
      assert.notStrictEqual(v, packs.en.t[k], `${code}: ${k} left in English`);
      assert.ok(ARABIC_SCRIPT.test(v), `${code}: ${k} contains no Arabic-script text`);
    }
  }
});

section('global_i18n_registry matches languages.json (codes, names, RTL, Hebrew ban)', () => {
  const Registry = require(path.join(ROOT, 'android/app/src/main/assets/web/js/global_i18n_registry.js'));
  const byCode = new Map(languages.map((l) => [l.code, l]));
  assert.strictEqual(Registry.SUPPORTED_LOCALES.length, 100, 'registry must hold exactly 100 locales');
  for (const loc of Registry.SUPPORTED_LOCALES) {
    const meta = Registry.getLocaleMetadata(loc.code);
    const expected = byCode.get(loc.code);
    assert.ok(expected, `registry locale ${loc.code} missing from languages.json`);
    assert.strictEqual(meta.isRtl, expected.dir === 'rtl', `${loc.code}: registry isRtl must match languages.json dir`);
    assert.strictEqual(meta.name, expected.nativeName, `${loc.code}: registry name must match nativeName`);
    assert.strictEqual(Registry.isExcludedLocale(loc.code), false, `${loc.code} must not be excluded`);
  }
  assert.strictEqual(Registry.isExcludedLocale('he'), true, 'he must stay excluded');
  assert.strictEqual(Registry.isExcludedLocale('iw'), true, 'iw must stay excluded');
  assert.strictEqual(Registry.translate('he', 'timer_start'), 'Start Focus', 'excluded locale must fall back to English');
});

section('embedded LANG_CATALOG in app.js matches languages.json', () => {
  const app = readText('android/app/src/main/assets/web/app.js');
  const start = app.indexOf('const LANG_CATALOG = [');
  assert.ok(start >= 0, 'LANG_CATALOG definition not found in app.js');
  const segment = app.slice(start, app.indexOf('];', start));
  // Parse per-entry blocks (field order/extras vary, e.g. the jv entry carries script/plural/status).
  const blocks = segment.split(/\{\s*(?="code":)/).slice(1);
  const field = (block, name) => {
    const m = block.match(new RegExp(`"${name}":\\s*"([^"]+)"`));
    return m ? m[1] : null;
  };
  assert.strictEqual(blocks.length, 100, `expected 100 LANG_CATALOG entries, parsed ${blocks.length}`);
  const byCode = new Map(languages.map((l) => [l.code, l]));
  const seen = new Set();
  for (const block of blocks) {
    const code = field(block, 'code');
    const enName = field(block, 'enName');
    const nativeName = field(block, 'nativeName');
    const dir = field(block, 'dir');
    const expected = byCode.get(code);
    assert.ok(expected, `LANG_CATALOG ${code} missing from languages.json`);
    assert.strictEqual(enName, expected.enName, `${code}: LANG_CATALOG enName drifted from languages.json`);
    assert.strictEqual(nativeName, expected.nativeName, `${code}: LANG_CATALOG nativeName drifted from languages.json`);
    assert.strictEqual(dir, expected.dir, `${code}: LANG_CATALOG dir drifted from languages.json`);
    seen.add(code);
  }
  assert.strictEqual(seen.size, 100, 'LANG_CATALOG codes must be unique');
});

// ------------------------------------------------------- 6. Runtime pack sync
function loadWindowScript(rel) {
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(readText(rel), sandbox, { filename: rel });
  return sandbox.window;
}

section('generated locales/ui packs are in sync with i18n/packs (keys hash + values)', () => {
  const expectedHash = crypto.createHash('sha256').update(JSON.stringify(sourceKeys)).digest('hex').slice(0, 12);
  const keysWindow = loadWindowScript('android/app/src/main/assets/web/locales/ui/_keys.js');
  assert.strictEqual(keysWindow.DF_UI_KEYS.hash, expectedHash, '_keys.js hash is stale: rebuild with tools/i18n/build_packs.cjs');
  assert.deepStrictEqual([...keysWindow.DF_UI_KEYS.k], sourceKeys, '_keys.js key order must equal source_en.json order');
  for (const code of packCodes) {
    const win = loadWindowScript(`android/app/src/main/assets/web/locales/ui/${code}.js`);
    const uiPack = win.DF_UI_PACKS[code];
    assert.ok(uiPack, `${code}: runtime ui pack missing`);
    assert.strictEqual(uiPack.keysHash, expectedHash, `${code}: ui pack keysHash stale`);
    assert.strictEqual(uiPack.status, packs[code].status, `${code}: ui pack status drifted`);
    assert.strictEqual(uiPack.v.length, sourceKeys.length, `${code}: ui pack value count drifted`);
    sourceKeys.forEach((k, i) => {
      assert.strictEqual(uiPack.v[i], packs[code].t[k], `${code}: ui pack value drifted for ${k} (rebuild runtime packs)`);
    });
  }
});

section('locale_bundle.js is in sync with locale_packs/ + locales/ sources', () => {
  const web = path.join(ROOT, 'android/app/src/main/assets/web');
  const bundle = { packs: {}, files: {} };
  for (const f of fs.readdirSync(path.join(web, 'locale_packs')).filter((n) => n.endsWith('.json')).sort()) {
    bundle.packs[f] = readJson(`android/app/src/main/assets/web/locale_packs/${f}`);
  }
  for (const f of fs.readdirSync(path.join(web, 'locales')).filter((n) => n.endsWith('.json')).sort()) {
    bundle.files[f.replace(/\.json$/, '')] = readJson(`android/app/src/main/assets/web/locales/${f}`);
  }
  const expected = '/* GENERATED by tools/build_locale_bundle.mjs - do not edit. Mirrors locales/*.json and locale_packs/*.json\n' +
    '   for the Android WebView, where fetch()/XHR of file:// assets is blocked. */\n' +
    'window.__DF_LOCALE_BUNDLE = ' + JSON.stringify(bundle) + ';\n';
  assert.strictEqual(readText('android/app/src/main/assets/web/locale_packs/locale_bundle.js'), expected,
    'locale_bundle.js is stale: run node tools/build_locale_bundle.mjs');
});

// ------------------------------------------------------- 7. Core-20 surface
section('core-20 packs: key/dir parity, mirrors, and untranslated policy', () => {
  const core = readJson('android/app/src/main/assets/web/locale_packs/core_20.json');
  const coreCodes = Object.keys(core).sort();
  const fileCodes = fs.readdirSync(path.join(ROOT, 'android/app/src/main/assets/web/locales'))
    .filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.strictEqual(coreCodes.length, 20, 'core surface must hold exactly 20 locales');
  assert.deepStrictEqual(fileCodes, coreCodes, 'locales/*.json files must mirror core_20.json codes');
  const byCode = new Map(languages.map((l) => [l.code, l]));
  const enKeys = Object.keys(core.en).sort();
  for (const code of coreCodes) {
    const pack = core[code];
    assert.deepStrictEqual(Object.keys(pack).sort(), enKeys, `${code}: core pack keys must match en`);
    assert.strictEqual(pack.dir, byCode.get(code).dir, `${code}: core dir must match languages.json`);
    const onDisk = readJson(`android/app/src/main/assets/web/locales/${code}.json`);
    assert.deepStrictEqual(onDisk, pack, `${code}: locales/${code}.json must mirror core_20.json`);
    if (code === 'en') continue;
    const allowed = new Set([...CORE_UNIVERSAL, ...((exemptions.core20 || {})[code] || []), 'dir', 'name', 'english']);
    for (const k of Object.keys(core.en)) {
      if (pack[k] === core.en[k]) {
        assert.ok(allowed.has(k), `core ${code}: untranslated English fallback for ${k}`);
      }
      if (typeof pack[k] === 'string' && pack[k].trim()) {
        assert.ok(!HEBREW_SCRIPT.test(pack[k]), `core ${code}: Hebrew script in ${k}`);
        assert.ok(!NON_WESTERN_DIGITS.test(pack[k]), `core ${code}: non-Western digit in ${k}`);
      }
    }
  }
});

// ------------------------------------------------------- 8. RTL layout guards
section('RTL layout: no hardcoded direction:rtl islands; logical properties used', () => {
  const app = readText('android/app/src/main/assets/web/app.js');
  assert.ok(!app.includes('padding-right:12px;direction:rtl;text-align:right'),
    'flashcard translation column must not force RTL/physical padding (use logical properties)');
  assert.ok(!app.includes('padding:16px;direction:rtl;text-align:right'),
    'quiz answer panel must not force RTL (use text-align:start)');
  assert.ok(app.includes('border-inline-end:1px solid #f1f5f9;padding-inline-end:12px;text-align:start'),
    'flashcard translation column must use border/padding-inline-end + text-align:start');
  assert.ok(app.includes('html[dir="rtl"] body{direction:rtl;text-align:start;}'),
    'dfApplyRtlA11yStyles RTL body must use logical text-align:start');
  assert.ok(app.includes('html[dir="ltr"] body{direction:ltr;text-align:start;}'),
    'dfApplyRtlA11yStyles LTR body must use logical text-align:start');
  assert.ok(!app.includes('text-align:${isRtl?\'right\':\'left\'}'),
    'dfApplyRtlA11yStyles must not use physical right/left body alignment');
  const html = readText('android/app/src/main/assets/web/index.html');
  assert.ok(html.includes('[dir="rtl"] input, [dir="rtl"] textarea, [dir="rtl"] select'),
    'index.html must keep RTL input alignment polish');
  assert.ok(html.includes('[dir="rtl"] input[type="date"], [dir="rtl"] input[lang="en-GB"]'),
    'index.html must keep the LTR date/numeric-field exception inside RTL');
  assert.ok(html.includes('[dir="rtl"] .modal-close'),
    'index.html must keep the RTL modal-close mirroring rule');
});

console.log(`--- Comprehensive 100-locale audit PASSED (${sectionCount} sections, 100 languages) ---`);
