'use strict';
// Lead 100-language localization/QA audit regressions.
// Covers the gaps closed by the lead audit: previously unbound index.html strings and
// notes-editor strings are now catalog keys translated in all 100 packs; Pashto is an
// RTL language in DF22 (it was missing there and fell back to English); the notes
// editor consults the shared UI catalog beyond its en/ar table; and the RTL/physical
// CSS fixes (logical border/inset, RTL date-input alignment, Completion Sound case)
// cannot silently regress.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const crypto = require('crypto');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const official = reg.languages;
const source = JSON.parse(readRepo('i18n/source_en.json'));
const sourceKeys = Object.keys(source);
const placeholders = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');

// Keys added by the lead audit (notes-editor table + previously unbound index.html).
const AUDIT_KEYS = [
  'All notebooks', 'All notes', 'All tags', 'Answer',
  'Complete each recall question and answer before saving', 'Contents', 'Copied',
  'Could not copy note', 'Could not save note', 'Delete forever',
  'Delete permanently? An exported backup is required.',
  'Draft and legacy body are kept separately', 'Exit focus', 'Link note', 'Linked notes',
  'Nature Sounds', 'No notes in this view', 'Note exceeds maximum size', 'Note saved',
  'Open {0}D Spatial Audio Studio',
  'Preview limited to {0} lines; original note is unchanged.',
  'Pure, calming, and immersive natural soundscapes', 'Recall question', 'Referenced by',
  'Search notes',
  'This note changed after you opened it. Copy your unsaved edits or reopen the latest version.',
  'Toggle night calm mode to protect your eyes', 'Trash', 'Unavailable linked note', 'Write',
  '{0} FPS Engine',
];

const NON_WESTERN_DIGIT = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0CE6-\u0CEF\u0D66-\u0D6F\u0E50-\u0E59\uFF10-\uFF19]/;
const HEBREW_SCRIPT = /[֐-׿]/;

test('source catalog contains every lead-audit key and publishes no junk keys', () => {
  for (const k of AUDIT_KEYS) assert.ok(sourceKeys.includes(k), 'missing source key: ' + k);
  for (const junk of ['ar', 'object', 'string', 'undefined', 'STEM', 'Note #{{0}}']) {
    assert.ok(!sourceKeys.includes(junk), 'junk key must not be published: ' + junk);
  }
  assert.ok(!sourceKeys.some((k) => /\{\{\d+\}\}/.test(k)), 'double-brace placeholder keys must not be published');
});

test('all 100 packs are complete for the audit keys: translated, placeholders intact, Western digits', () => {
  assert.equal(official.length, 100);
  for (const l of official) {
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t;
    for (const k of sourceKeys) {
      assert.ok(typeof t[k] === 'string' && t[k].length > 0, l.code + ' missing/empty key: ' + k);
    }
    if (l.code === 'en') continue;
    for (const k of AUDIT_KEYS) {
      const v = t[k];
      assert.notEqual(v, k, l.code + ' audit key still English: ' + k);
      assert.equal(placeholders(v), placeholders(k), l.code + ' placeholder mismatch: ' + k);
      assert.ok(!NON_WESTERN_DIGIT.test(v), l.code + ' non-Western digit in: ' + k);
      assert.ok(!HEBREW_SCRIPT.test(v), l.code + ' Hebrew script in: ' + k);
    }
  }
});

test('runtime UI packs and _keys.js are in sync with the JSON catalog (719 keys, hash)', () => {
  const keysSrc = readWeb('locales/ui/_keys.js');
  const ctx = { window: {} };
  vm.runInNewContext(keysSrc, ctx);
  const K = ctx.window.DF_UI_KEYS;
  assert.equal(JSON.stringify(Array.from(K.k)), JSON.stringify(sourceKeys), '_keys.js order must equal source_en.json order');
  const expectHash = crypto.createHash('sha256').update(JSON.stringify(sourceKeys)).digest('hex').slice(0, 12);
  assert.equal(K.hash, expectHash);
  for (const code of ['ar', 'ps', 'ur', 'fa', 'de', 'haw']) {
    const packCtx = { window: {} };
    vm.runInNewContext(readWeb('locales/ui/' + code + '.js'), packCtx);
    const p = packCtx.window.DF_UI_PACKS[code];
    assert.equal(p.keysHash, K.hash, code + ' runtime pack hash mismatch');
    assert.equal(p.v.length, sourceKeys.length, code + ' runtime pack length mismatch');
    // Every audit key must be translated (not identical to English) in the runtime pack.
    const pack = JSON.parse(readRepo('i18n/packs/' + code + '.json'));
    for (const k of AUDIT_KEYS) {
      const idx = sourceKeys.indexOf(k);
      assert.equal(p.v[idx], pack.t[k], code + ' runtime/json mismatch: ' + k);
    }
  }
});

test('DF22 reports Pashto as RTL (premium-20 tables unchanged; ps uses the en row by design)', () => {
  const ctx = { window: {} };
  vm.runInNewContext(readWeb('locale_premium_v22.js'), ctx);
  const api = ctx.window.DF22Locale;
  assert.equal(api.dir('ps'), 'rtl');
  assert.equal(api.dir('ar'), 'rtl');
  assert.equal(api.dir('fa'), 'rtl');
  assert.equal(api.dir('ur'), 'rtl');
  assert.equal(api.dir('en'), 'ltr');
  // DF22 is the approved-20 premium module: exactly 20 tables (qa_activation_gate pins this).
  // Pashto is not a premium-20 language, so t() falls back to the en row — but dir() must
  // still be rtl so consumers never lay ps out LTR (the bug this audit fixed).
  assert.equal(Object.keys(api.translations).length, 20);
  assert.equal(api.t('ps', 'tasks'), api.t('en', 'tasks'));
});

test('notes editor consults the shared catalog beyond its en/ar table', () => {
  const src = readWeb('notes_editor_ui.js');
  assert.ok(src.includes('DFUiCatalog'), 'notes_editor_ui must consult DFUiCatalog');
  assert.ok(src.includes('editor_'), 'DF99 editor_ scope lookup must be retained');
});

test('index.html regressions: Completion Sound case and logical RTL properties', () => {
  const html = readWeb('index.html');
  assert.ok(html.includes('aria-label="Completion Sound"'), 'aria-label must match the catalog key exactly');
  assert.ok(!html.includes('aria-label="Completion sound"'), 'lowercase variant must not return');
  // Learning-card accent borders must be logical (start side), not physical right.
  assert.ok(!/\.learning-rich-card\.theme-[a-z]+\s*\{[^}]*border-right/.test(html),
    'learning cards must not use physical border-right');
  assert.ok(html.includes('border-inline-start: 5px solid #8b5cf6'), 'violet learning card must use border-inline-start');
  // Stile knob must travel along the inline axis so RTL mirrors correctly.
  assert.ok(!/\.stile-knob\s*\{[^}]*\bleft\s*:/.test(html), 'stile knob must not use physical left');
  assert.ok(/inset-inline-start:\s*3px/.test(html), 'stile knob must use inset-inline-start');
  // Date/numeric inputs stay left-aligned (LTR Western digits) even inside RTL.
  assert.ok(html.includes('[dir="rtl"] input[type="date"], [dir="rtl"] input[lang="en-GB"]'),
    'RTL date-input alignment exception missing');
});

test('duplicate label guard and RTL registry set remain intact', () => {
  const app = readWeb('app.js');
  assert.ok(app.includes("labelEn.toLowerCase() === labelNative.toLowerCase()"),
    'header duplicate-label collapse guard missing in app.js');
  const rtl = official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
  assert.deepEqual(rtl, ['ar', 'fa', 'ps', 'ur']);
});
