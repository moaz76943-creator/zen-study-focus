'use strict';
// Lead 100-language audit — structural parity, fallback, duplicate-label and
// RTL-direction invariants for ALL 100 supported languages (RTL + LTR).
//
// What this pins that sibling suites did not:
//   1. Pack key sets are EXACTLY the source key set (no missing, no extra),
//      values are non-empty strings, and {n} placeholders survive translation.
//   2. The shipped runtime bundles (locales/ui/_keys.js + per-language .js)
//      are byte-for-byte value-identical to packs/*.json in source-key order.
//   3. A translation identical to its English key is allowed ONLY for the
//      audited allowlist below (units, brands, emoji labels, and words whose
//      correct spelling in the target language genuinely matches English —
//      e.g. fr date/description/nature, loanwords in fil). Any NEW identical
//      value is an untranslated fallback and fails here.
//   4. Semantic-collision ratchet: distinct English keys sharing one
//      translation beyond the benign classes (case/plural/hyphen variants,
//      heading/title, min/minutes) must not exceed the audited baseline.
//      Most remaining collisions are synonym-acceptable in their UI
//      conventions (e.g. fr Annuler for Cancel/Undo); the ratchet stops
//      growth without churn-forcing retrains of verified packs.
//   5. No language ever renders as "Name • Name": for every registry entry
//      the simulated button/picker label must not repeat a side, and app.js
//      must keep both dedupe guards (button label + picker row hide).
//   6. RTL set is consistent everywhere: languages.json dir=rtl set ==
//      DF_RTL_BASE_CODES == DF_RTL_LOCALES in app.js, and every official
//      language resolves dir via the registry — no language is rtl in one
//      place and ltr in another.
//   7. RTL input alignment is logical: the task-827 polish block aligns
//      text inputs with text-align:start (not physical right, which would
//      misalign Latin/plaintext content in RTL), while date/number fields
//      keep their forced-LTR exemption.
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
const source = JSON.parse(readRepo('i18n/source_en.json'));
const sourceKeys = Object.keys(source);
const app = readWeb('app.js');
const html = readWeb('index.html');
const packsDir = path.join(repo, 'i18n/packs');
const packFiles = fs.readdirSync(packsDir).filter((f) => f.endsWith('.json')).sort();

// Keys audited as legitimately identical to English in at least one language:
// SI/file units, product names, emoji-prefixed labels, and verified cognates
// or loanwords (Timer/Status/Total in the many languages that borrow them).
const IDENTICAL_ALLOWED = new Set([
  '📥 TXT', '{0} WPM', '{0}Hz AMOLED', 'min', 'Sport', 'Timer', 'Sport: {0} min',
  'Status', 'Zen Study Suite', 'Original', '🔉 Volume', 'Total', 'Tag', 'subvocal',
  'Flashcards', 'Start', 'November {0}', '✏️ Pen', 'Type', '✨ Mix', '✨ Studios',
  '🎯 Target:', 'Stop', '⏹ Stop', 'lexical', 'Reset', 'Filters', 'Medium',
  'Water {0}/{1}', 'Filter', 'Notes', 'Term → Definition', 'regression',
  'Checklist', 'Focus · min', 'Zen Sanctuary', '🔖 Bookmark', '🖍️ Highlighter',
  'Edit', 'Progress', 'Import', 'Intervals {0}/{1}', 'Sessions', 'Note #{0}',
  'Deep Work', 'Analytics', 'Custom ⚡', 'Deck', 'Heading', 'Preview',
  'peripheral', 'Date', 'Description', 'Minutes ({0}-{1})', 'Nature',
  'fixation', 'minutes', 'Sun', 'Sun {0}-{1}-{2}', 'Studio Suite',
  'Deep work {0}/{1}', 'Sets', 'Calendar', 'Period',
]);

const DANGEROUS_DUP_BASELINE = 218;

function normKey(k) {
  return k.toLowerCase().replace(/-/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/\bminutes?\b/g, 'min').replace(/\bmins\b/g, 'min')
    .replace(/s\b/g, '').trim();
}

function placeholders(s) {
  return (String(s).match(/\{\d+\}/g) || []).sort().join(' ');
}

test('exactly 100 official languages with complete, unique registry entries', () => {
  assert.equal(official.length, 100);
  const codes = official.map((l) => l.code);
  assert.equal(new Set(codes).size, 100, 'duplicate language codes in registry');
  for (const l of official) {
    assert.ok(l.enName && l.enName.trim(), l.code + ': enName');
    assert.ok(l.nativeName && l.nativeName.trim(), l.code + ': nativeName');
    assert.ok(l.script, l.code + ': script');
    assert.ok(['ltr', 'rtl'].includes(l.dir), l.code + ': dir must be ltr|rtl, got ' + l.dir);
    assert.ok(Array.isArray(l.plural) && l.plural.includes('other'), l.code + ': plural must include other');
  }
  const packCodes = packFiles.map((f) => f.slice(0, -5));
  assert.deepEqual([...packCodes].sort(), [...codes].sort(),
    'pack files must correspond 1:1 to registry codes');
});

test('every pack: exact source key set, non-empty values, placeholder parity', () => {
  const srcSet = new Set(sourceKeys);
  for (const f of packFiles) {
    const pack = JSON.parse(fs.readFileSync(path.join(packsDir, f), 'utf8'));
    const t = pack.t;
    assert.ok(t && typeof t === 'object', f + ': missing t table');
    const keys = Object.keys(t);
    const missing = sourceKeys.filter((k) => !(k in t));
    const extra = keys.filter((k) => !srcSet.has(k));
    assert.deepEqual(missing, [], f + ': missing keys');
    assert.deepEqual(extra, [], f + ': extra keys not in source');
    for (const k of sourceKeys) {
      const v = t[k];
      assert.ok(typeof v === 'string' && v.trim().length > 0, f + ': empty/non-string value for ' + JSON.stringify(k));
      assert.equal(placeholders(v), placeholders(k),
        f + ': placeholder mismatch for ' + JSON.stringify(k) + ' -> ' + JSON.stringify(v));
    }
  }
});

test('no untranslated fallbacks outside the audited identical-allowlist', () => {
  const offenders = [];
  for (const f of packFiles) {
    const code = f.slice(0, -5);
    if (code === 'en') continue; // source pack is English by definition
    const t = JSON.parse(fs.readFileSync(path.join(packsDir, f), 'utf8')).t;
    for (const k of sourceKeys) {
      if (t[k] === k && !IDENTICAL_ALLOWED.has(k)) offenders.push(code + ': ' + JSON.stringify(k));
    }
  }
  assert.deepEqual(offenders, [], 'untranslated fallbacks (value === English key) outside allowlist');
});

test('duplicate-translation collisions do not exceed the audited baseline', () => {
  let dangerous = 0;
  const sample = [];
  for (const f of packFiles) {
    const code = f.slice(0, -5);
    if (code === 'en') continue;
    const t = JSON.parse(fs.readFileSync(path.join(packsDir, f), 'utf8')).t;
    const byValue = new Map();
    for (const k of sourceKeys) {
      if (!byValue.has(t[k])) byValue.set(t[k], []);
      byValue.get(t[k]).push(k);
    }
    for (const [v, ks] of byValue) {
      if (ks.length < 2) continue;
      const norms = new Set(ks.map(normKey));
      const headingTitle = ks.every((k) => ['heading', 'title'].includes(k.toLowerCase()));
      if (norms.size === 1 || headingTitle) continue; // benign variant class
      dangerous++;
      if (sample.length < 5) sample.push(code + ': ' + ks.join(' / ') + ' = ' + v);
    }
  }
  console.log('  dangerous duplicate groups: ' + dangerous + ' (baseline ' + DANGEROUS_DUP_BASELINE + ')');
  assert.ok(dangerous <= DANGEROUS_DUP_BASELINE,
    'semantic duplicate collisions grew beyond baseline: ' + dangerous + ' > ' + DANGEROUS_DUP_BASELINE + '; e.g. ' + sample.join('; '));
});

test('runtime ui bundles are in sync with packs and source key order', () => {
  const load = (file) => {
    const ctx = { window: {} };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx);
    return ctx.window;
  };
  const keysWin = load(path.join(web, 'locales/ui/_keys.js'));
  // Spread into this realm: vm-context arrays fail deepStrictEqual on prototype.
  assert.deepEqual([...keysWin.DF_UI_KEYS.k], sourceKeys, 'runtime key order drifted from source_en.json');
  for (const l of official) {
    const file = path.join(web, 'locales/ui/' + l.code + '.js');
    assert.ok(fs.existsSync(file), 'missing runtime bundle for ' + l.code);
    const win = load(file);
    const bundle = win.DF_UI_PACKS[l.code];
    assert.ok(bundle && Array.isArray(bundle.v), l.code + ': runtime bundle malformed');
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json')).t;
    assert.deepEqual([...bundle.v], sourceKeys.map((k) => pack[k]),
      l.code + ': runtime bundle values drifted from pack');
  }
});

test('no language renders as "Name • Name" (button label or picker row)', () => {
  // Behavioural: simulate both label builders for every official language.
  for (const l of official) {
    const en = String(l.enName).trim();
    const nat = String(l.nativeName).trim();
    const button = en.toLowerCase() === nat.toLowerCase() ? en : en + ' • ' + nat;
    const sides = button.split(' • ');
    assert.ok(sides.every((s) => s.trim()), l.code + ': empty label side');
    assert.ok(new Set(sides.map((s) => s.toLowerCase())).size === sides.length,
      l.code + ': duplicate label side in ' + JSON.stringify(button));
  }
  // The shipped builders must keep the dedupe guards (button + picker row).
  assert.match(app, /labelEn\.toLowerCase\(\) === labelNative\.toLowerCase\(\)/,
    'language-button dedupe guard missing from app.js');
  assert.match(app, /String\(l\.enName\)\.trim\(\)\.toLowerCase\(\) === String\(l\.nativeName\)\.trim\(\)\.toLowerCase\(\)/,
    'picker-row dedupe guard missing from app.js');
  assert.ok(!/English • English/.test(html), 'index.html hardcodes a duplicated English label');
});

test('RTL language set is identical in registry and both app.js direction tables', () => {
  const regRtl = official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
  assert.deepEqual(regRtl, ['ar', 'fa', 'ps', 'ur'], 'registry RTL set changed; update app.js tables + this test together');
  const quoted = (seg) => [...seg.matchAll(/'([a-z]{2})'/g)].map((m) => m[1]).sort();
  const baseSeg = app.slice(app.indexOf('DF_RTL_BASE_CODES'), app.indexOf('function dfIsRtlLocale'));
  assert.deepEqual(quoted(baseSeg), regRtl, 'DF_RTL_BASE_CODES drifted from registry');
  const arrSeg = app.slice(app.indexOf('window.DF_RTL_LOCALES'), app.indexOf('window.dfUpdateLayoutDirection'));
  const arrQuoted = [...arrSeg.matchAll(/"([a-z]{2})"/g)].map((m) => m[1]).sort();
  assert.deepEqual(arrQuoted, regRtl, 'DF_RTL_LOCALES drifted from registry');
  const fbSeg = app.slice(app.indexOf('dfConfigureLayoutDirection'), app.indexOf('dfValidateScriptSafety'));
  for (const code of regRtl) {
    assert.ok(fbSeg.includes("'" + code + "'"), 'dfConfigureLayoutDirection fallback missing ' + code);
  }
});

test('RTL text inputs align logically; date/number fields keep the LTR exemption', () => {
  const block = html.slice(html.indexOf('id="task-827-rtl-polish"'), html.indexOf('</style>', html.indexOf('id="task-827-rtl-polish"')));
  assert.ok(block.length > 0, 'task-827 RTL polish block missing');
  assert.match(block, /\[dir="rtl"\] input, \[dir="rtl"\] textarea, \[dir="rtl"\] select \{\s*text-align: start;/,
    'RTL inputs must use logical text-align:start (physical right misaligns Latin/plaintext)');
  assert.match(block, /\[dir="ltr"\] input, \[dir="ltr"\] textarea, \[dir="ltr"\] select \{\s*text-align: start;/,
    'LTR inputs must use logical text-align:start');
  assert.match(block, /\[dir="rtl"\] input\[type="date"\], \[dir="rtl"\] input\[lang="en-GB"\](?:, \[dir="rtl"\] input\[type="number"\])?/,
    'date/number/lang=en-GB exemption missing from RTL block');
  assert.ok(block.includes('[dir="rtl"] input[type="number"]'),
    'number inputs must keep the forced-LTR exemption inside RTL');
  assert.ok(!/\[dir="rtl"\] input, \[dir="rtl"\] textarea, \[dir="rtl"\] select \{\s*text-align: right;/.test(block),
    'physical text-align:right still applied to RTL inputs');
});

test('language picker rows isolate bidi runs for English and native names', () => {
  assert.match(html, /\.lang-en-title \{[^}]*unicode-bidi: isolate;/, 'picker English name must isolate bidi');
  assert.match(html, /\.lang-native-sub \{[^}]*unicode-bidi: isolate;/, 'picker native name must isolate bidi');
  assert.match(html, /\.lang-code-monogram \{[^}]*direction: ltr;/, 'picker monogram must stay LTR');
  assert.match(html, /\.lang-names-col \{[^}]*min-width: 0;/, 'picker names column must not overflow the row');
});
