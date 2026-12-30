'use strict';
// Lead 100-language final audit regressions.
// Covers the gaps found by the closing audit pass that the sibling suites did not pin:
//   1. quick_training.js silently fell back to English for Malay (ms) and Oromo (om) —
//      its table covered only 98 of the 100 supported languages.
//   2. index.html lost the final Android 15 systemBars dock-guard <style> block in a
//      merge (the guard must load last, after every polish stylesheet).
//   3. Seven packs shipped the English-capitalised month name ("November {0}") where the
//      language writes months lowercase (sv/da/no/hu/sk/sl/et).
//   4. No other shipped script may construct a "Name • Name" language label outside the
//      deduped builders in app.js.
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
const srcKeys = Object.keys(JSON.parse(readRepo('i18n/source_en.json')));

test('quick-training table covers all 100 supported languages with full rows', () => {
  const src = readWeb('quick_training.js');
  const seg = src.slice(src.indexOf('const QUICK_KEYS'), src.indexOf('let quickTraining'));
  assert.ok(seg.length > 1000, 'quick-training tables not found');
  const ctx = {};
  vm.runInNewContext(seg + ';this.QT=QUICK_TRANSLATIONS;this.QK=QUICK_KEYS;', ctx);
  assert.equal(official.length, 100);
  for (const l of official) {
    const row = ctx.QT[l.code];
    assert.ok(Array.isArray(row), 'quick-training missing language: ' + l.code);
    assert.equal(row.length, ctx.QK.length, l.code + ' quick-training row length mismatch');
    for (let i = 0; i < row.length; i++) {
      assert.ok(typeof row[i] === 'string' && row[i].trim(), l.code + ' quick-training empty at ' + ctx.QK[i]);
      assert.ok(!/[٠-٩۰-۹०-९]/.test(row[i]), l.code + ' quick-training non-Western digit at ' + ctx.QK[i]);
    }
  }
  // The two languages this audit added must be genuine translations, not English copies.
  for (const code of ['ms', 'om']) {
    const differing = ctx.QT[code].filter((v, i) => v !== ctx.QT.en[i]).length;
    assert.ok(differing >= 30, code + ' quick-training row is still mostly English (' + differing + ' differ)');
  }
});

test('index.html loads the final systemBars dock guard last', () => {
  const html = readWeb('index.html');
  const guardAt = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(guardAt > 0, 'final systemBars dock guard missing from index.html');
  const v27At = html.indexOf('styles/df_polish_v27.css');
  assert.ok(v27At > 0 && guardAt > v27At, 'dock guard must load after df_polish_v27.css (last in <head>)');
  const guard = html.slice(guardAt, html.indexOf('</style>', guardAt));
  assert.match(guard, /max-width:\s*min\(320px,\s*calc\(100vw - 102px\)\) !important/, 'Studios pill FAB-zone and Scratchpad-zone cap missing');
  assert.match(guard, /\.bottom-nav-capsule\s*\{[^}]*bottom:\s*var\(--df-dock-bottom/, 'capsule dock rule missing');
  assert.match(guard, /\.floating-plus-fab\s*\{[^}]*bottom:\s*var\(--df-fab-bottom/, 'FAB dock rule missing');
  const guardCss = guard.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/env\(safe-area-inset/.test(guardCss), 'dock guard must not re-add native insets via env()');
});

test('lowercase-month languages use their own month casing in pack and runtime', () => {
  const novIdx = srcKeys.indexOf('November {0}');
  assert.ok(novIdx >= 0, 'November key missing from source catalog');
  for (const code of ['sv', 'da', 'no', 'hu', 'sk', 'sl', 'et']) {
    const pack = JSON.parse(readRepo('i18n/packs/' + code + '.json'));
    assert.equal(pack.t['November {0}'], 'november {0}', code + ' month casing');
    const ctx = { window: {} };
    vm.runInNewContext(readWeb('locales/ui/' + code + '.js'), ctx);
    assert.equal(ctx.window.DF_UI_PACKS[code].v[novIdx], 'november {0}', code + ' runtime month casing');
  }
  // Languages that capitalise month names keep the capitalised form.
  for (const code of ['de', 'id', 'ms']) {
    const pack = JSON.parse(readRepo('i18n/packs/' + code + '.json'));
    assert.equal(pack.t['November {0}'], 'November {0}', code + ' month casing must stay capitalised');
  }
});

test('no shipped script outside app.js builds a bullet language label', () => {
  const candidates = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        // Generated bundles and runtime packs are data tables, not label builders.
        if (ent.name !== 'locales' && ent.name !== 'locale_packs') walk(p);
      } else if (/\.js$/.test(ent.name)) candidates.push(p);
    }
  };
  walk(web);
  for (const f of candidates) {
    if (path.basename(f) === 'app.js') continue;
    const txt = fs.readFileSync(f, 'utf8');
    const buildsLabel = /\$\{[^}]*enName[^}]*\}\s*•\s*\$\{[^}]*nativeName/.test(txt) ||
      /\$\{[^}]*nativeName[^}]*\}\s*•\s*\$\{[^}]*enName/.test(txt);
    assert.ok(!buildsLabel, path.relative(web, f) + ' constructs a bullet language label without dedupe');
  }
  // app.js is the single deduped builder and must keep both guards.
  const app = readWeb('app.js');
  assert.match(app, /labelEn\.toLowerCase\(\) === labelNative\.toLowerCase\(\)/, 'app.js button dedupe missing');
  assert.match(app, /String\(l\.enName\)\.trim\(\)\.toLowerCase\(\) === String\(l\.nativeName\)\.trim\(\)\.toLowerCase\(\)/, 'app.js picker dedupe missing');
});
