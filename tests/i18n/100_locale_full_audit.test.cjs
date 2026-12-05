'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repo = path.resolve('.');
const webRoot = 'android/app/src/main/assets/web';

const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const readWeb = (p) => fs.readFileSync(path.join(repo, webRoot, p), 'utf8');

const langData = JSON.parse(readRepo('i18n/languages.json'));
const official = langData.languages;

const srcData = JSON.parse(readRepo('i18n/source_en.json'));
const srcKeys = Object.keys(srcData);

function loadRuntimePack(code) {
  const f = path.join(repo, webRoot, 'locales/ui', code + '.js');
  if (!fs.existsSync(f)) return null;
  const sandbox = { window: {} };
  try {
    vm.runInNewContext(readWeb('locales/ui/' + code + '.js'), sandbox);
  } catch (e) { return null; }
  return sandbox.window.DF_UI_PACKS?.[code] || null;
}

const COGNATE_ALLOWLIST = new Set([
  'Analytics', 'Calendar', 'Checklist', 'Cool-down stretch.', 'Custom ⚡', 'Date', 'Deck', 'Deep Work',
  'Deep work {0}/{1}', 'Description', 'Edit', 'Filter', 'Filters', 'Flashcards', 'Focus · min', 'Heading',
  'Import', 'Intervals {0}/{1}', 'Medium', 'Minutes ({0}-{1})', 'Multiple choice', 'Nature', 'Note #{0}',
  'Notes', 'November {0}', 'Original', 'Period', 'Preview', 'Progress', 'Reset', 'Sessions', 'Sets',
  'Settings', 'Sport', 'Sport: {0} min', 'Start', 'Status', 'Stop', 'Studio Suite', 'Sun', 'Sun {0}-{1}-{2}',
  'Tag', 'Term → Definition', 'Timer', 'Total', 'Type', 'Water {0}/{1}', 'Workout', 'Workout {0}/{1}',
  'Zen Sanctuary', 'Zen Study Suite', 'e.g., Action Potential, Dijkstra Algorithm, Photosynthesis, SVD...',
  'fixation', 'lexical', 'min', 'minutes', 'peripheral', 'regression', 'subvocal', '{0} WPM', '{0}Hz AMOLED',
  '⏹ Stop', '✏️ Pen', '✨ Mix', '✨ Studios', '🎧 {0}D Spatial & {1}Hz',
  '🎧 {0}D Spatial & {1}Hz ↗', '🎯 Target:', '📥 TXT', '🔉 Volume', '🔖 Bookmark', '🖍️ Highlighter',
  '🧠 {0}Hz / {1}Hz Bio-Frequencies'
]);
const COGNATE_PATTERNS = [/^Type LaTeX or formula \(e\.g\./];

test('registry has exactly 100 languages', () => {
  assert.equal(official.length, 100, 'registry must have 100 languages');
  const codes = new Set(official.map(l => l.code));
  assert.equal(codes.size, 100, 'all codes must be unique');
});

test('RTL languages in registry are ar, fa, ps, ur', () => {
  const rtlRegistry = official.filter(l => l.dir === 'rtl').map(l => l.code).sort();
  assert.deepEqual(rtlRegistry, ['ar', 'fa', 'ps', 'ur'], 'RTL set must be ar, fa, ps, ur');
});

test('excluded languages not in registry', () => {
  for (const code of ['he', 'iw', 'yi', 'heb']) {
    assert.ok(!official.some(l => l.code === code), `${code} must be excluded`);
  }
});

test('all 100 pack files exist', () => {
  const packsDir = path.join(repo, 'i18n/packs');
  const files = fs.readdirSync(packsDir).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 100, `expected 100 pack files, got ${files.length}`);
  for (const l of official) {
    assert.ok(fs.existsSync(path.join(packsDir, l.code + '.json')), `missing pack: ${l.code}.json`);
  }
});

test('all packs have complete source keys', () => {
  const failing = [];
  for (const l of official) {
    if (l.code === 'en') continue;
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    const missing = srcKeys.filter(k => !(typeof t[k] === 'string' && t[k].trim()));
    if (missing.length) failing.push(`${l.code}:${missing.length}`);
  }
  assert.equal(failing.length, 0, 'languages with missing keys: ' + failing.join(', '));
});

test('no untranslated English fallbacks outside allowlist', () => {
  const failing = [];
  for (const l of official) {
    if (l.code === 'en') continue;
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    const bad = srcKeys.filter(k => {
      if (t[k] !== k || !/[A-Za-z]{3}/.test(k)) return false;
      if (COGNATE_ALLOWLIST.has(k) || COGNATE_PATTERNS.some(re => re.test(k))) return false;
      return true;
    });
    if (bad.length) failing.push(`${l.code}:${bad.length}`);
  }
  assert.equal(failing.length, 0, 'languages with untranslated fallbacks: ' + failing.join(', '));
});

test('duplicate-name languages identified', () => {
  const dupCodes = official
    .filter(l => l.enName.trim().toLowerCase() === l.nativeName.trim().toLowerCase())
    .map(l => l.code);
  for (const c of ['en', 'af', 'eo', 'fil', 'ha', 'ig', 'mg', 'rw']) {
    assert.ok(dupCodes.includes(c), `${c} must be in duplicate set`);
  }
});

test('no duplicate "English • English" in runtime packs', () => {
  const failing = [];
  for (const l of official) {
    const f = path.join(repo, webRoot, 'locales/ui', l.code + '.js');
    if (!fs.existsSync(f)) continue;
    const txt = readWeb('locales/ui/' + l.code + '.js');
    if (txt.includes('English • English')) failing.push(l.code);
  }
  assert.equal(failing.length, 0, 'duplicate English•English in: ' + failing.join(', '));
});

test('RTL direction agrees across registry and guard', () => {
  const rtlRegistry = official.filter(l => l.dir === 'rtl').map(l => l.code).sort();
  const guardMod = require(path.join(repo, webRoot, 'js/localization_fallback_guard.js'));
  const rtlGuard = guardMod.RTL_LOCALES.map(String);
  assert.ok(Array.isArray(rtlGuard), 'RTL_LOCALES is an array');
  const missing = rtlRegistry.filter(c => !rtlGuard.includes(c));
  assert.equal(missing.length, 0, 'registry RTL missing from guard: ' + missing.join(', '));
});

test('app.js contains language button dedupe pattern', () => {
  const appJs = readWeb('app.js');
  assert.match(appJs, /labelEn\.toLowerCase\(\) === labelNative\.toLowerCase\(\)/, 'button label dedupe pattern missing');
  assert.match(appJs, /String\(l\.enName\)\.trim\(\)\.toLowerCase\(\) === String\(l\.nativeName\)\.trim\(\)\.toLowerCase\(\)/, 'picker row dedupe pattern missing');
  assert.match(appJs, /native\.style\.display\s*=\s*'none'/, 'picker row hide duplicate missing');
});

test('dfIsRtlLocale covers all RTL languages', () => {
  const appJs = readWeb('app.js');
  for (const code of ['ar', 'fa', 'ps', 'ur']) {
    assert.ok(appJs.includes(`'${code}'`) || appJs.includes(`"${code}"`), `dfIsRtlLocale base codes missing ${code}`);
  }
});

test('runtime packs have matching keysHash and complete values', () => {
  const keysFile = readWeb('locales/ui/_keys.js');
  const hash = keysFile.match(/"hash":"([0-9a-f]+)"/)[1];
  const failing = [];
  for (const l of official) {
    const pack = loadRuntimePack(l.code);
    if (!pack) { failing.push(`${l.code}:missing`); continue; }
    if (pack.keysHash !== hash) failing.push(`${l.code}:hash ${pack.keysHash}`);
    else if (pack.v.length !== srcKeys.length) failing.push(`${l.code}:len ${pack.v.length}`);
  }
  assert.equal(failing.length, 0, 'runtime pack issues: ' + failing.slice(0, 10).join(', '));
});

test('no Hebrew script in shipped sources', () => {
  const HEBREW = /[\u0590-\u05FF]/;
  const shippedFiles = [
    'app.js', 'quick_training.js', 'i18n_ui_catalog.js',
    'js/global_i18n_registry.js', 'js/df99_reviewed_packs.js',
    'js/localization_fallback_guard.js', 'locales/ui/_keys.js',
  ];
  const failing = [];
  for (const f of shippedFiles) {
    const txt = readWeb(f);
    if (HEBREW.test(txt)) failing.push(f);
  }
  assert.equal(failing.length, 0, 'Hebrew script in: ' + failing.join(', '));
});

test('no non-Western digits in any pack', () => {
  const BAD_DIGITS = /[٠-٩۰-۹]/;
  const failing = [];
  for (const l of official) {
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    for (const [k, v] of Object.entries(t)) {
      if (typeof v === 'string' && BAD_DIGITS.test(v)) { failing.push(`${l.code}:${k}`); break; }
    }
  }
  assert.equal(failing.length, 0, 'non-Western digits in: ' + failing.slice(0, 10).join(', '));
});