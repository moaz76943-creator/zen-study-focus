// i18n_js_logical_styles.test.js — closes the gap left by the stylesheet-only
// RTL guard (i18n_100_surface_audit #9 scans .css files and <style> blocks):
// shipped JavaScript can also apply PHYSICAL direction styles at runtime via
// cssText, style properties, and innerHTML templates. In a direction-aware
// container those break RTL alignment (the RSVP pivot spans and the cognitive
// profiler score block were instances: physical right/left in a flipping
// grid/flex row pushed text to the outer edge instead of hugging the anchor).
//
//   1. Full scan of shipped JS for physical direction declarations, with an
//      exact reviewed set (the symmetric --safe-left/--safe-right padding
//      pair in app.js). The PDF exporter builds a standalone print document
//      and sets <html dir> explicitly, so its conditional physical alignment
//      is a reviewed exception that must stay singular and paired with dir.
//   2. RSVP pivot: direction flips for Arabic-script words, spans logical.
//   3. Cognitive profiler score block: logical end alignment.
//   4. Regional RTL variants (ar-EG, fa-IR, ur-PK, ps-AF) resolve RTL in
//      BOTH the fallback guard and app.js dfIsRtlLocale (behavioral, by
//      extracting and evaluating the shipped functions); he/iw stay blocked.
//
// Run: node test/i18n_js_logical_styles.test.js   (exit 0 = pass)
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'android/app/src/main/assets/web');
const readWeb = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');
const readRepo = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`ok - ${name}`); }
  catch (e) { failed++; console.log(`FAIL - ${name}: ${e.message}`); }
}

function walkJs(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJs(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. JS-applied physical direction styles: exact reviewed set only.
// ---------------------------------------------------------------------------
check('1) shipped JS applies no physical direction styles beyond the reviewed safe-area pair', () => {
  const files = walkJs(WEB).filter((p) => !p.includes(path.join('locales') + path.sep));
  assert.ok(files.length > 40, `scan matched only ${files.length} JS files — walk is broken`);
  const hits = new Map(); // "file :: prop:value" -> count
  const add = (file, key) => {
    const k = `${file} :: ${key}`;
    hits.set(k, (hits.get(k) || 0) + 1);
  };
  for (const f of files) {
    const rel = path.relative(WEB, f).split(path.sep).join('/');
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/text-align\s*:\s*(left|right)\b/g)) add(rel, `text-align:${m[1]}`);
    for (const m of src.matchAll(/(?:margin|padding)-(left|right)\s*:\s*([^;'"`\n]+)/g)) {
      add(rel, `${m[0].split(':')[0].trim()}:${m[2].trim()}`);
    }
    for (const m of src.matchAll(/\.style\.(marginLeft|marginRight|paddingLeft|paddingRight)\s*=/g)) add(rel, `style.${m[1]}`);
    for (const m of src.matchAll(/\.style\.textAlign\s*=\s*['"](left|right)['"]/g)) add(rel, `style.textAlign:${m[1]}`);
    for (const m of src.matchAll(/\bfloat\s*:\s*(left|right)\b/g)) add(rel, `float:${m[1]}`);
  }
  // Reviewed exact set: the symmetric safe-area padding pair injected by
  // app.js (consumes the same --safe-left/--safe-right vars the stylesheet
  // guard in i18n_100_surface_audit #9 already accepts).
  const REVIEWED = new Map([
    ['app.js :: padding-left:var(--safe-left) !important', 1],
    ['app.js :: padding-right:var(--safe-right) !important', 1],
  ]);
  for (const [k, n] of REVIEWED) {
    assert.equal(hits.get(k) || 0, n, `reviewed physical declaration drifted: ${k} (found ${hits.get(k) || 0})`);
    hits.delete(k);
  }
  assert.deepEqual([...hits.keys()], [], 'unreviewed JS-applied physical direction styles remain');
});

// PDF exporter exception: standalone print document, <html dir> set explicitly,
// one conditional physical alignment. Must stay singular and dir-paired.
check('1b) PDF exporter physical alignment stays the single reviewed conditional', () => {
  const src = readWeb('js/academic_journal_pdf_exporter_engine.js');
  assert.equal((src.match(/isRtl \? 'right' : 'left'/g) || []).length, 1,
    'PDF exporter conditional alignment must appear exactly once');
  assert.ok(src.includes('dir="\' + (isRtl ? \'rtl\' : \'ltr\') + \'"'),
    'PDF document must keep setting <html dir> alongside the physical alignment');
});

// ---------------------------------------------------------------------------
// 2. RSVP pivot spans: logical alignment that survives the direction flip.
// ---------------------------------------------------------------------------
check('2) RSVP pivot spans use logical end/start and hug the anchor in both scripts', () => {
  const app = readWeb('app.js');
  assert.ok(app.includes("preSpan.style.cssText = 'text-align:end;color:#334155;white-space:pre;'"),
    'RSVP prefix span must be text-align:end');
  assert.ok(app.includes("sufSpan.style.cssText = 'text-align:start;color:#334155;white-space:pre;'"),
    'RSVP suffix span must be text-align:start');
  assert.ok(!/text-align:(left|right)\b/.test(app), 'app.js must not reintroduce physical pivot alignment');
  // The row direction flips for Arabic-script words; that flip is what makes
  // logical alignment correct (physical alignment hugged the outer edges).
  assert.ok(app.includes("direction:' + (/[\u0600-\u06FF]/.test(w) ? 'rtl' : 'ltr')"),
    'RSVP row direction flip for Arabic-script words missing');
  // Simulate: in the 1fr/auto/1fr grid the prefix cell hugs the anchor edge
  // when its alignment resolves to the cell edge facing the center column.
  const physicalEdge = (logical, dir) =>
    logical === 'start' ? (dir === 'rtl' ? 'right' : 'left') : (dir === 'rtl' ? 'left' : 'right');
  for (const dir of ['ltr', 'rtl']) {
    // LTR: prefix cell is left of anchor -> must resolve 'right'.
    // RTL: prefix cell is right of anchor -> must resolve 'left'.
    assert.equal(physicalEdge('end', dir), dir === 'ltr' ? 'right' : 'left', `prefix hug wrong for ${dir}`);
    assert.equal(physicalEdge('start', dir), dir === 'ltr' ? 'left' : 'right', `suffix hug wrong for ${dir}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Cognitive profiler score block: logical end inside a flipping flex row.
// ---------------------------------------------------------------------------
check('3) cognitive profiler score block uses logical text-align:end', () => {
  const src = readWeb('modules/analytics/cognitive_profiler.js');
  assert.ok(!/text-align\s*:\s*(left|right)\b/.test(src), 'profiler must not pin physical alignment');
  assert.ok(src.includes('<div style="text-align:end;">'), 'profiler score block must use text-align:end');
});

// ---------------------------------------------------------------------------
// 4. Regional RTL variants resolve RTL in guard and app.js (behavioral).
// ---------------------------------------------------------------------------
check('4) regional RTL variants (ar-EG/fa-IR/ur-PK/ps-AF) resolve RTL everywhere', () => {
  const guard = require(path.join(WEB, 'js/localization_fallback_guard.js'));
  for (const v of ['ar', 'ar-EG', 'ar_SA', 'fa-IR', 'ur-PK', 'ps-AF', 'AR']) {
    assert.equal(guard.isRtlLocale(v), true, `guard isRtlLocale(${v}) must be true`);
    assert.equal(guard.isLocaleAllowed(v), true, `guard isLocaleAllowed(${v}) must be true`);
  }
  for (const v of ['en', 'en-US', 'de-DE', 'zh-Hans-CN']) {
    assert.equal(guard.isLocaleAllowed(v), true, `guard isLocaleAllowed(${v}) must be true`);
    assert.equal(guard.isRtlLocale(v), false, `guard isRtlLocale(${v}) must be false`);
  }
  for (const v of ['he', 'he-IL', 'iw']) {
    assert.equal(guard.isLocaleAllowed(v), false, `guard must keep ${v} excluded`);
  }

  // Extract the shipped app.js implementation and evaluate it behaviorally.
  const app = readWeb('app.js');
  const start = app.indexOf('const DF_RTL_BASE_CODES');
  const end = app.indexOf('window.dfIsRtlLocale = dfIsRtlLocale;', start);
  assert.ok(start >= 0 && end > start, 'DF_RTL_BASE_CODES/dfIsRtlLocale block not found in app.js');
  const slice = app.slice(start, end);
  const ctx = { LANG_CATALOG: [], window: {} };
  vm.createContext(ctx);
  vm.runInContext(`${slice}\nthis.__f = dfIsRtlLocale;`, ctx);
  for (const v of ['ar', 'ar-EG', 'fa-IR', 'ur-PK', 'ps-AF', 'ar-Arab', 'ur_PK']) {
    assert.equal(ctx.__f(v), true, `app dfIsRtlLocale(${v}) must be true`);
  }
  for (const v of ['en', 'en-US', 'de', 'he', 'iw-IL', '']) {
    assert.equal(ctx.__f(v), false, `app dfIsRtlLocale(${v}) must be false`);
  }
});

// ---------------------------------------------------------------------------
// 5. Guard catalog parity with the authoritative 100-language registry.
// ---------------------------------------------------------------------------
check('5) fallback-guard supported/RTL sets match languages.json exactly', () => {
  const guard = require(path.join(WEB, 'js/localization_fallback_guard.js'));
  const reg = JSON.parse(readRepo('i18n/languages.json')).languages;
  assert.deepEqual([...guard.SUPPORTED_LOCALES].sort(), reg.map((l) => l.code).sort(),
    'guard SUPPORTED_LOCALES drifted from languages.json');
  assert.deepEqual([...guard.RTL_LOCALES].sort(),
    reg.filter((l) => l.dir === 'rtl').map((l) => l.code).sort(),
    'guard RTL_LOCALES drifted from languages.json');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
