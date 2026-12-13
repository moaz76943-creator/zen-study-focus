'use strict';
// Lead 100-language audit — RTL direction consistency across every shipped classifier.
//
// The registry (i18n/languages.json) is authoritative: exactly ar/fa/ur/ps are RTL
// (Kurdish `ku` is Latin-script LTR; prs/sd/ug/ckb/yi/he/iw are not supported locales).
// Several shipped scripts carried their own divergent RTL lists — app.js
// dfApplyTranslations even classified `ku` as RTL, which flipped the whole document
// for Kurdish users, and goals_studio treated excluded `yi` as RTL. The sibling
// suites pin registry/catalog/guard agreement; this suite pins the remaining
// shipped classifiers (app.js helpers, goals/analytics studios, locale-20 recovery,
// sovereign bidi engine) to the same set, behaviourally where loadable.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

const official = JSON.parse(readRepo('i18n/languages.json')).languages;
const dirByCode = new Map(official.map((l) => [l.code, l.dir]));
const EXPECTED_RTL = ['ar', 'fa', 'ps', 'ur'];
assert.deepEqual(
  official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort(),
  EXPECTED_RTL,
  'registry RTL set changed; update this audit deliberately',
);
const UNSUPPORTED = ['prs', 'sd', 'ug', 'ckb', 'yi', 'he', 'iw', 'dv', 'ks'];

function topLevel(source, startMarker) {
  const i = source.indexOf(startMarker);
  assert.ok(i >= 0, 'missing ' + startMarker);
  let depth = 0; let j = source.indexOf('{', i); const k0 = j;
  for (let k = k0; k < source.length; k++) {
    if (source[k] === '{') depth++;
    else if (source[k] === '}' && --depth === 0) return source.slice(i, k + 1);
  }
  throw new Error('unterminated ' + startMarker);
}
function stringCodes(literal) {
  return [...literal.matchAll(/'([a-z]{2,3})'|"([a-z]{2,3})"/g)].map((m) => m[1] || m[2]);
}

const app = readWeb('app.js');

test('app.js DF_RTL_BASE_CODES / DF_RTL_LOCALES are exactly the registry RTL set', () => {
  const baseSlice = app.slice(
    app.indexOf('const DF_RTL_BASE_CODES'),
    app.indexOf(']);', app.indexOf('const DF_RTL_BASE_CODES')) + 3,
  );
  assert.deepEqual([...new Set(stringCodes(baseSlice))].sort(), EXPECTED_RTL);
  const win = app.match(/window\.DF_RTL_LOCALES = \[([^\]]*)\]/);
  assert.ok(win, 'window.DF_RTL_LOCALES literal not found');
  assert.deepEqual([...new Set(stringCodes(win[1]))].sort(), EXPECTED_RTL);
});

test('app.js dfIsRtlLocale matches the registry dir for all 100 locales', () => {
  const catalog = app.slice(app.indexOf('const LANG_CATALOG = ['), app.indexOf('const DICT = {'));
  const helpers = [
    app.slice(app.indexOf('const DF_RTL_BASE_CODES'), app.indexOf(']);', app.indexOf('const DF_RTL_BASE_CODES')) + 3),
    topLevel(app, 'function dfIsRtlLocale('),
  ].join('\n');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(helpers + '\n' + catalog + '\nthis.__f = dfIsRtlLocale;', ctx);
  for (const l of official) {
    assert.equal(ctx.__f(l.code), l.dir === 'rtl', l.code + ' dfIsRtlLocale mismatch');
  }
  assert.equal(ctx.__f('ku'), false, 'Latin Kurmanji must stay LTR');
  for (const code of UNSUPPORTED) assert.equal(ctx.__f(code), false, code + ' must not be RTL');
});

test('app.js dfApplyTranslations applies registry direction for all 100 locales (ku stays LTR)', () => {
  const fnText = topLevel(app, 'window.dfApplyTranslations = function');
  const ctx = {
    window: {},
    document: { documentElement: { dir: '', lang: '' }, querySelectorAll: () => [] },
  };
  vm.createContext(ctx);
  vm.runInContext(fnText, ctx);
  const apply = ctx.window.dfApplyTranslations;
  assert.equal(typeof apply, 'function');
  for (const l of official) {
    const r = apply(l.code);
    assert.equal(r.isRtl, l.dir === 'rtl', l.code + ' dfApplyTranslations isRtl mismatch');
    assert.equal(ctx.document.documentElement.dir, l.dir, l.code + ' document dir mismatch');
  }
  assert.equal(apply('ku').isRtl, false, 'Kurdish (ku, Latn) must not flip the document to RTL');
});

test('goals_studio gsDirection matches the registry (excluded yi is not RTL)', () => {
  const fnText = topLevel(readWeb('goals_studio.js'), 'function gsDirection(');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fnText + '\nthis.__f = gsDirection;', ctx);
  for (const l of official) {
    assert.equal(ctx.__f(l.code), l.dir, l.code + ' gsDirection mismatch');
  }
  for (const code of UNSUPPORTED) assert.equal(ctx.__f(code), 'ltr', code + ' must be LTR');
  assert.equal(ctx.__f('ar-EG'), 'rtl', 'region subtag of an RTL locale stays RTL');
  assert.equal(ctx.__f('ku'), 'ltr', 'Latin Kurmanji must stay LTR');
});

test('sovereign bidi engine classifies all 100 locales by the registry', () => {
  require(path.join(web, 'modules/sovereign_bidi_engine.js'));
  const engine = globalThis.SovereignBidiEngine;
  assert.ok(engine && typeof engine.isRtlLanguage === 'function', 'SovereignBidiEngine missing');
  for (const l of official) {
    assert.equal(engine.isRtlLanguage(l.code), l.dir === 'rtl', l.code + ' bidi engine mismatch');
  }
  for (const code of UNSUPPORTED) assert.equal(engine.isRtlLanguage(code), false, code + ' must not be RTL');
  assert.equal(engine.setDirection('ku'), 'ltr', 'Kurdish must resolve LTR');
  assert.equal(engine.setDirection('ar'), 'rtl', 'Arabic must resolve RTL');
});

test('localization_20_recovery direction agrees with the registry for its 20 locales', () => {
  const api = require(path.join(web, 'localization_20_recovery.js'));
  for (const code of api.LANGUAGES) {
    assert.equal(api.direction(code), dirByCode.get(code), code + ' locale-20 direction mismatch');
  }
  assert.equal(api.direction('prs'), 'ltr', 'unsupported prs must resolve LTR (English fallback)');
});

test('remaining shipped RTL literals contain no codes outside ar/fa/ps/ur', () => {
  const sites = [
    ['analytics_studio.js', /const RTL=new Set\(\[([^\]]*)\]\)/],
    ['localization_20_recovery.js', /const RTL = new Set\(\[([^\]]*)\]\)/],
    ['tasks_studio.js', /\[([^\]]*)\]\.includes\(code\)\?'rtl':'ltr'/],
    ['notes_studio.js', /NS_RTL_LOCALES=new Set\(\[([^\]]*)\]\)/],
    ['js/academic_journal_pdf_exporter_engine.js', /\[([^\]]*)\]\.indexOf\(loc\)/],
    ['modules/sovereign_bidi_engine.js', /RTL_LANGUAGES = \[([^\]]*)\]/],
    ['completion_alert_settings.js', /\[([^\]]*)\]\.includes\(locale\)\?'rtl':'ltr'/],
    ['notes_editor_ui.js', /new Set\(\[([^\]]*)\]\)\.has\(/],
    ['locale_premium_v22.js', /const rtl = Object\.freeze\(\[([^\]]*)\]\)/],
    ['modules/flashcards/flashcards_ui.js', /\[([^\]]*)\]\.indexOf\(rawLang\(\)\)/],
  ];
  for (const [file, re] of sites) {
    const m = readWeb(file).match(re);
    assert.ok(m, file + ': RTL literal not found (pattern drift)');
    assert.deepEqual(
      [...new Set(stringCodes(m[1]))].sort(), EXPECTED_RTL,
      file + ': RTL set drifted from the registry',
    );
  }
  const goals = readWeb('goals_studio.js').match(/\['ar','fa','ur','ps'[^\]]*\]\.includes\(code\)\?'rtl':'ltr'/);
  assert.ok(goals, 'goals_studio.js: gsDirection literal drifted');
});

test('completion tone picker RTL regex is exactly the registry RTL set', () => {
  const src = readWeb('js/completion_tone_picker.js');
  const m = src.match(/\/\^\(([^)]*)\)\$\//);
  assert.ok(m, 'completion_tone_picker.js: RTL regex literal not found (pattern drift)');
  assert.deepEqual([...new Set(m[1].split('|'))].sort(), EXPECTED_RTL);
});

test('flashcards_ui no longer hard-codes Arabic-only direction', () => {
  const src = readWeb('modules/flashcards/flashcards_ui.js');
  assert.ok(!src.includes("setAttribute('dir', lang() === 'ar'"), 'flashcards_ui still treats only ar as RTL for direction');
  assert.ok(src.includes("['ar','fa','ur','ps'].indexOf(rawLang())"), 'flashcards_ui dir must use the canonical RTL set on rawLang()');
});

test('universal hotswap language filter allows exactly the 100 registry locales', () => {
  const src = readWeb('modules/i18n/universal_i18n_hotswap.js');
  assert.ok(!src.includes('ALLOWED_54'), 'stale ALLOWED_54 (54 of 100 locales) still present');
  const m = src.match(/ALLOWED_100 = new Set\(\[([^\]]*)\]\)/);
  assert.ok(m, 'ALLOWED_100 literal not found in universal_i18n_hotswap.js');
  const codes = [...new Set(stringCodes(m[1]))].sort();
  assert.deepEqual(codes, official.map((l) => l.code).sort(), 'hotswap allowlist drifted from the 100-language registry');
  assert.ok(codes.includes('fil'), 'Filipino (fil) must be allowed, not hidden');
  assert.ok(!codes.includes('tl'), "unregistered 'tl' must not be in the allowlist (registry code is 'fil')");
});
