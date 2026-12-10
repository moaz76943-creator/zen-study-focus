'use strict';
// Lead 100-language localization audit (expanded): behavioural checks beyond the
// pattern-matching suites. Covers all 100 supported languages (4 RTL + 96 LTR):
//   1. Pack parity vs the English source key set (missing/extra/empty keys,
//      placeholder drift, non-Western digits, Hebrew) via the shipped validator,
//      plus runtime pack (_keys.js + locales/ui/*.js) alignment with the sources.
//   2. Untranslated fallbacks: a value identical to English is only allowed for
//      curated units / proper nouns / cognates / established loanwords, and no
//      language may exceed the identical-string ceiling.
//   3. Duplicate labels: the shipped picker/button dedupe expression, executed
//      against every registry entry, never yields "English • English" style text.
//   4. RTL/LTR alignment: no unconditional `direction:rtl` inline styles remain in
//      app.js injected UI (they forced RTL layout on LTR users); the conditional
//      html[dir="rtl"] stylesheet generation is the only permitted site. The
//      language picker CSS uses logical properties.
//   5. Spelling-quiz UI: rendered HTML (executed) contains no hardcoded Arabic,
//      uses catalog keys present in all 100 packs, and its input follows dir=auto.
//   6. Western-digit normalisation: i18n_ui_catalog.js west() (executed) covers
//      the same Nd zero-points as app.js toWest(), incl. Indic/Khmer/Lao systems.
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
const srcEn = JSON.parse(readRepo('i18n/source_en.json'));
const enPack = JSON.parse(readRepo('i18n/packs/en.json'));
const { validate, keysHash } = require(path.join(repo, 'tools/i18n/build_packs.cjs'));
const app = readWeb('app.js');

function topLevel(source, startMarker) {
  const i = source.indexOf(startMarker);
  assert.ok(i >= 0, 'missing ' + startMarker);
  let depth = 0;
  for (let k = source.indexOf('{', i); k < source.length; k++) {
    if (source[k] === '{') depth++;
    else if (source[k] === '}' && --depth === 0) return source.slice(i, k + 1);
  }
  throw new Error('unterminated ' + startMarker);
}

test('exactly 100 languages; registry RTL set is ar/fa/ps/ur', () => {
  assert.equal(official.length, 100);
  assert.equal(new Set(official.map((l) => l.code)).size, 100);
  assert.deepEqual(official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort(), ['ar', 'fa', 'ps', 'ur']);
});

test('every pack: exact source key set, valid per shipped validator, runtime pack aligned', () => {
  const srcKeys = Object.keys(srcEn);
  assert.deepEqual(Object.keys(enPack.t).sort(), [...srcKeys].sort(), 'en pack key set != source key set');
  const keysFile = JSON.parse(readWeb('locales/ui/_keys.js').match(/=\s*(\{.*\})\s*;?\s*$/s)[1]);
  assert.equal(keysFile.hash, keysHash, '_keys.js hash stale');
  assert.deepEqual([...keysFile.k].sort(), [...srcKeys].sort(), '_keys.js key set != source key set');
  for (const l of official) {
    const pack = JSON.parse(readRepo(`i18n/packs/${l.code}.json`));
    assert.deepEqual(validate(l.code, pack), [], l.code + ' pack invalid');
    assert.deepEqual(Object.keys(pack.t).sort(), [...srcKeys].sort(), l.code + ' missing/extra keys vs source');
    const rt = JSON.parse(readWeb(`locales/ui/${l.code}.js`).match(/=\s*(\{.*\})\s*;?\s*$/s)[1]);
    assert.equal(rt.keysHash, keysHash, l.code + ' runtime pack stale');
    assert.equal(rt.v.length, keysFile.k.length, l.code + ' runtime pack length');
    keysFile.k.forEach((k, i) => assert.equal(rt.v[i], pack.t[k], `${l.code} runtime/pack drift at ${k}`));
  }
});

test('identical-to-English values are limited to curated units/proper nouns/cognates', () => {
  // Keys whose English form is also correct (wpm/Hz/TXT units, brand names,
  // or cognates/established loanwords in the languages where they occur).
  const ALLOWED = new Set(['Analytics', 'Calendar', 'Checklist', 'Custom ⚡', 'Date', 'Deck', 'Deep Work',
    'Deep work {0}/{1}', 'Description', 'Edit', 'Filter', 'Filters', 'Flashcards', 'Focus · min', 'Heading',
    'Import', 'Intervals {0}/{1}', 'Medium', 'Minutes ({0}-{1})', 'Nature', 'Note #{0}', 'Notes', 'November {0}',
    'Original', 'Period', 'Preview', 'Progress', 'Reset', 'Sessions', 'Sets', 'Sport', 'Sport: {0} min', 'Start',
    'Status', 'Stop', 'Studio Suite', 'Sun', 'Sun {0}-{1}-{2}', 'Tag', 'Term → Definition', 'Timer', 'Total',
    'Type', 'Water {0}/{1}', 'Zen Sanctuary', 'Zen Study Suite', 'fixation', 'lexical', 'min', 'minutes',
    'peripheral', 'regression', 'subvocal', '{0} WPM', '{0}Hz AMOLED', '⏹ Stop', '✏️ Pen', '✨ Mix',
    '✨ Studios', '🎯 Target:', '📥 TXT', '🔉 Volume', '🔖 Bookmark', '🖍️ Highlighter']);
  for (const l of official) {
    if (l.code === 'en') continue;
    const t = JSON.parse(readRepo(`i18n/packs/${l.code}.json`)).t;
    const identical = Object.keys(srcEn).filter((k) => t[k] === enPack.t[k]);
    assert.ok(identical.length <= 22, `${l.code}: ${identical.length} strings identical to English (ceiling 22)`);
    for (const k of identical) assert.ok(ALLOWED.has(k), `${l.code}: untranslated fallback for ${JSON.stringify(k)}`);
  }
  // Maltese previously shipped these as raw English.
  const mt = JSON.parse(readRepo('i18n/packs/mt.json')).t;
  assert.equal(mt['Settings'], 'Issettjar');
  assert.equal(mt['Workout'], 'Eżerċizzju');
  assert.equal(mt['Workout {0}/{1}'], 'Eżerċizzju {0}/{1}');
  assert.equal(mt['Preview'], 'Previżjoni');
});

test('duplicate "Name • Name" labels never render for any of the 100 languages', () => {
  const m = app.match(/String\(l\.enName\)\.trim\(\)\.toLowerCase\(\) === String\(l\.nativeName\)\.trim\(\)\.toLowerCase\(\)/);
  assert.ok(m, 'picker dedupe expression missing from app.js');
  const isDup = new Function('l', `return ${m[0]};`);
  for (const l of official) {
    const label = isDup(l) ? l.enName.trim() : `${l.enName.trim()} • ${l.nativeName.trim()}`;
    const [a, b] = label.split(' • ');
    assert.ok(b === undefined || a.toLowerCase() !== b.toLowerCase(), `${l.code}: duplicate label ${label}`);
  }
  // The in-app LANG_CATALOG must carry the same names/dir as the registry.
  const a = app.indexOf('const LANG_CATALOG = [');
  const cat = JSON.parse(app.slice(a + 'const LANG_CATALOG = '.length, app.indexOf('];', a) + 1));
  const byCode = new Map(cat.map((c) => [c.code, c]));
  for (const l of official) {
    const c = byCode.get(l.code);
    assert.ok(c, l.code + ' missing from LANG_CATALOG');
    assert.equal(c.enName, l.enName, l.code + ' enName drift');
    assert.equal(c.nativeName, l.nativeName, l.code + ' nativeName drift');
    assert.equal(c.dir, l.dir, l.code + ' dir drift');
  }
});

test('no unconditional direction:rtl inline styles in app.js injected UI', () => {
  const bad = app.split('\n').filter((l) => l.includes('direction:rtl;') && !l.includes('html[dir='));
  assert.deepEqual(bad, [], 'unconditional direction:rtl remains:\n' + bad.slice(0, 3).join('\n'));
  assert.ok(app.includes('html[dir=') && app.includes('body{direction:rtl;text-align:right;}'), 'conditional RTL stylesheet generation missing');
});

test('language picker CSS uses logical (direction-aware) alignment', () => {
  const html = readWeb('index.html');
  const row = html.slice(html.indexOf('.lang-row-btn {'), html.indexOf('.lang-row-btn.active'));
  assert.match(row, /text-align:\s*start/, 'picker rows must use text-align:start');
  assert.ok(!/text-align:\s*left/.test(row), 'picker rows must not pin text-align:left');
  assert.match(html, /\.lang-list-scroll \{[^}]*padding-inline-end/, 'picker scroll must use padding-inline-end');
});

test('spelling-quiz card renders catalog-keyed strings with no hardcoded Arabic', () => {
  const fnText = topLevel(app, 'function dfRenderSpellingQuizCardHtml(');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fnText + '\nthis.__f = dfRenderSpellingQuizCardHtml;', ctx);
  const htmlOut = ctx.__f({ meaning: 'book', word: 'Buch' });
  assert.ok(!/[\u0600-\u06FF]/.test(htmlOut), 'spelling card still contains hardcoded Arabic');
  for (const s of ['Type your answer', 'Check spelling', 'Reveal answer', 'Back (translation / answer)'])
    assert.ok(htmlOut.includes(s), 'spelling card missing catalog key text: ' + s);
  assert.match(htmlOut, /dir="auto"/, 'foreign-word input must use dir=auto');
  assert.ok(!htmlOut.includes('direction:rtl') && !htmlOut.includes('direction:ltr'), 'spelling card pins direction');
  // Feedback messages come from keys translated in all 100 packs.
  const checkText = topLevel(app, 'function dfCheckSpellingInput(');
  assert.ok(!/[\u0600-\u06FF]/.test(checkText), 'dfCheckSpellingInput still contains hardcoded Arabic');
  for (const l of official) {
    const t = JSON.parse(readRepo(`i18n/packs/${l.code}.json`)).t;
    for (const k of ['Type your answer', 'Check spelling', 'Reveal answer', 'Correct', 'Incorrect', 'Almost — check the spelling'])
      assert.ok(typeof t[k] === 'string' && t[k].trim(), `${l.code} missing spelling key ${k}`);
  }
});

test('card example tray uses logical border/alignment', () => {
  const trayAt = app.indexOf('df-card-example-tray');
  assert.ok(trayAt > 0, 'example tray not found');
  const tray = app.slice(trayAt, trayAt + 400);
  assert.ok(tray.includes('border-inline-start'), 'example tray must use border-inline-start');
  assert.ok(!tray.includes('border-right'), 'example tray still uses border-right');
  assert.ok(tray.includes('text-align:start'), 'example tray must use text-align:start');
});

test('i18n_ui_catalog west() covers the same digit zero-points as app.js toWest()', () => {
  const catalog = readWeb('i18n_ui_catalog.js');
  const zerosOf = (src) => {
    // Resolve `NAME = <decimal>` constants, then read the bracketed list as numbers.
    const consts = {};
    for (const m of src.matchAll(/const\s+([A-Z_]+)\s*=\s*(\d+)/g)) consts[m[1]] = Number(m[2]);
    const listAt = src.indexOf('[');
    const list = src.slice(listAt, src.indexOf(']', listAt));
    return list.split(',').map((tok) => {
      tok = tok.trim();
      if (!tok) return null;
      return tok in consts ? consts[tok].toString(16) : tok.replace(/^0x/i, '');
    }).filter(Boolean).map((h) => parseInt(h, 16));
  };
  const appZeros = zerosOf(app.slice(app.indexOf('const ARABIC_ZERO_OFFSET')));
  const catStart = catalog.indexOf('var WEST_ZEROS');
  assert.ok(catStart > 0, 'catalog WEST_ZEROS missing');
  const catSlice = catalog.slice(catStart, catalog.indexOf('function base(', catStart));
  assert.deepEqual(zerosOf(catSlice), appZeros, 'catalog/app digit zero-points drifted');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(catSlice + '\nthis.__west = west;', ctx);
  assert.equal(ctx.__west('૧૨૩ ૪૫૬'), '123 456', 'Gujarati digits not normalised');
  assert.equal(ctx.__west('௧௨ ౧౨ ೧೨'), '12 12 12', 'Tamil/Telugu/Kannada digits not normalised');
  assert.equal(ctx.__west('๑๒ ໑໒ ១២'), '12 12 12', 'Thai/Lao/Khmer digits not normalised');
  assert.equal(ctx.__west('٤٥٦ ۱۲۳'), '456 123', 'Arabic-Indic/Persian digits regressed');
});
