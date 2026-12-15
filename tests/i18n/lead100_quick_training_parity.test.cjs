'use strict';
// Lead 100-language parity regressions (v21):
//  1. Quick-training surface: all 100 languages x 36 keys must be present,
//     non-empty and actually translated. An exact or casing-only copy of the
//     English quick-training string is an untranslated fallback unless it is a
//     reviewed cognate/loanword registered in test/i18n_cognate_exemptions.json
//     (quickTraining section); the fixture is kept honest by asserting every
//     exemption still matches a real identical QT cell.
//  2. Locale ORDER parity: i18n/languages.json, the app.js LANG_CATALOG, the
//     fallback guard's SUPPORTED_LOCALES and i18n_ui_catalog.js's
//     DF_OFFICIAL_LANGS must list the 100 codes in the same order (the picker
//     renders in catalog order; registry drift hid the jv entry 3 places
//     early in two of the four lists).
//  3. Hebrew-script exclusion covers the DF99 runtime packs loaded by
//     index.html (js/df99_filled_packs.js, js/df99_multiscreen_i18n.js), not
//     only the reviewed sources.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const official = reg.languages;
const catalogOf = (l) => l.catalogCode || (reg.variants || {})[l.code] || l.code;
const guard = require(path.join(web, 'js/localization_fallback_guard.js'));

const appSource = readWeb('app.js');
const catStart = appSource.indexOf('const LANG_CATALOG = [');
const catEnd = appSource.indexOf('const DICT = {', catStart);
assert.ok(catStart >= 0 && catEnd > catStart, 'LANG_CATALOG block not found in app.js');
const catalog = vm.runInNewContext(appSource.slice(catStart, catEnd) + ';LANG_CATALOG');

function loadQuickTraining() {
  const src = readWeb('quick_training.js');
  const seg = src.slice(src.indexOf('const QUICK_KEYS'), src.indexOf('let quickTraining'));
  const ctx = {};
  vm.runInNewContext(seg + ';this.QT=QUICK_TRANSLATIONS;this.QK=QUICK_KEYS;', ctx);
  return { keys: ctx.QK, packs: ctx.QT };
}
const { keys: QT_KEYS, packs: QT } = loadQuickTraining();
const EXEMPTIONS = JSON.parse(readRepo('test/i18n_cognate_exemptions.json'));

test('quick-training: every official language has a full, non-empty row', () => {
  assert.equal(official.length, 100);
  assert.equal(QT_KEYS.length, 36, 'quick-training key count drift');
  for (const l of official) {
    const row = QT[l.code];
    assert.ok(Array.isArray(row), l.code + ' missing from QUICK_TRANSLATIONS');
    assert.equal(row.length, QT_KEYS.length, l.code + ' quick-training row length');
    for (let i = 0; i < row.length; i++) {
      assert.equal(typeof row[i], 'string', `${l.code} quick-training ${QT_KEYS[i]} not a string`);
      assert.ok(row[i].trim(), `${l.code} quick-training ${QT_KEYS[i]} empty`);
    }
  }
});

test('quick-training: no untranslated English fallback in any of the 100 languages', () => {
  const en = QT.en;
  const qtExempt = EXEMPTIONS.quickTraining || {};
  const problems = [];
  for (const l of official) {
    if (l.code === 'en') continue;
    const allowed = new Set(qtExempt[l.code] || []);
    QT[l.code].forEach((v, i) => {
      const identical = v === en[i] || v.trim().toLowerCase() === en[i].trim().toLowerCase();
      if (identical && !allowed.has(en[i])) {
        problems.push(`${l.code} quick-training ${QT_KEYS[i]} renders English: ${JSON.stringify(v)}`);
      }
    });
  }
  assert.deepEqual(problems, [], 'quick-training English fallbacks:\n' + problems.join('\n'));
});

test('quick-training cognate fixture stays honest (every exemption is a real identical cell)', () => {
  const en = QT.en;
  const qtExempt = EXEMPTIONS.quickTraining || {};
  const officialCodes = new Set(official.map((l) => l.code));
  for (const [code, englishStrings] of Object.entries(qtExempt)) {
    assert.ok(officialCodes.has(code), `quickTraining exemption for non-official code ${code}`);
    assert.ok(Array.isArray(englishStrings) && englishStrings.length, code + ' quickTraining exemptions must be a non-empty list');
    for (const english of englishStrings) {
      const idx = en.indexOf(english);
      assert.ok(idx >= 0, `${code}: quickTraining exemption ${JSON.stringify(english)} is not an English quick-training string (stale exemption)`);
      assert.equal(QT[code][idx], english, `${code}: quickTraining exemption ${JSON.stringify(english)} no longer identical in QT (stale exemption)`);
    }
  }
  // The reviewed cognates this fixture currently carries (see _comment).
  assert.deepEqual(qtExempt, {
    ca: ['Intervals 20/10'],
    fil: ['Round'],
    nl: ['Sets'],
  }, 'quickTraining cognate set drift');
});

test('registry, LANG_CATALOG and guard agree on locale order (all 100)', () => {
  const regOrder = official.map((l) => catalogOf(l));
  // catalog was evaluated in a vm realm; Array.from materializes a main-realm
  // array so deepStrictEqual's prototype check is not tripped by the realm gap.
  const catOrder = Array.from(catalog, (c) => c.code);
  assert.deepEqual(regOrder, catOrder, 'registry order != LANG_CATALOG order');
  assert.deepEqual(regOrder, Array.from(guard.SUPPORTED_LOCALES), 'registry order != guard SUPPORTED_LOCALES order');
  const uiCat = readWeb('i18n_ui_catalog.js');
  const m = uiCat.match(/DF_OFFICIAL_LANGS = (\[[^\]]*\])/);
  assert.ok(m, 'DF_OFFICIAL_LANGS not found in i18n_ui_catalog.js');
  assert.deepEqual(JSON.parse(m[1]), regOrder, 'registry order != DF_OFFICIAL_LANGS order');
  assert.equal(regOrder[regOrder.length - 1], 'jv', 'jv must be the final catalog entry');
});

test('Hebrew script absent from DF99 runtime packs shipped to the webview', () => {
  const HEBREW = /[\u0590-\u05FF]/;
  const shipped = [
    'js/df99_reviewed_packs.js',
    'js/df99_filled_packs.js',
    'js/df99_multiscreen_i18n.js',
    'js/global_i18n_registry.js',
    'js/localization_fallback_guard.js',
    'i18n_ui_catalog.js',
    'locales/ui/_keys.js',
    'quick_training.js',
  ];
  for (const f of shipped) {
    assert.ok(!HEBREW.test(readWeb(f)), 'Hebrew script in ' + f);
  }
});
