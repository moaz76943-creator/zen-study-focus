// i18n_100_surface_audit.test.js — lead-engineer audit of EVERY localization
// surface for all 100 supported languages (LTR + RTL), complementing
// comprehensive_100_locale.test.js (the 720-key catalog) and
// tests/i18n/lead100_df99_and_rtl_regressions.test.cjs (df99 coverage, app.js
// injected UI). This file guards the surfaces those two do not:
//
//   1. Duplicate language labels ("English • English") — simulated with the
//      EXACT runtime dedup logic over languages.json AND the embedded
//      LANG_CATALOG in app.js (drift between the two is also a failure).
//   2. df99 placeholder parity vs the studio English tables — a value may
//      carry {n} tokens ONLY where the English reference does (the original
//      df99 notes.23 bug rendered a raw "{0}" for 12 languages because
//      nsUpdateCount concatenates "<count> <label>" with no substitution).
//   3. Studio-internal Arabic tables (timer/goals/notes/tasks/analytics):
//      DF99Locale.t() returns the caller's fallback untouched for ar/en, so
//      the studios' own en/ar tables ARE the Arabic product surface. They
//      must be key/length complete and genuinely Arabic (no English leaks,
//      no load-time-evaluated expressions posing as literals).
//   4. Legacy layer value quality — app.js DICT, ZEN_LOCALE_ROWS,
//      QUICK_TRANSLATIONS, DF22Locale: identical-to-English values are
//      allowed ONLY for the reviewed cognate set below; placeholder parity,
//      Hebrew-script and non-Western-digit bans apply to every layer.
//   5. ZEN_LOCALE_EXTRAS starter content: structural parity in all 17
//      languages and no value duplicated across >=10 languages (the
//      signature of an untranslated English fallback chain).
//   6. RTL CSS guard — physical margin/padding/text-align/float declarations
//      in index.html <style> blocks and web stylesheets are allowed ONLY
//      inside [dir="rtl"] rules, as symmetric pairs, as clearance/safe-area
//      custom-property values (paired with physically pinned dock elements),
//      or as the reviewed exact pairs below.
//   7. DOM inventory guard — every static UI text captured in
//      i18n/inventory_en.json must resolve to a source_en key (number-aware
//      normalization) or be in the reviewed by-design set (language-chip
//      labels, starter previews inside content hosts, RSVP demo passage).
//      The reviewed set itself must stay exact: no stale entries, no entries
//      that have since become real catalog keys.
//   8. Store metadata — all 79 Play-listing locales ship the 3 listing
//      files non-empty; title/short are localized everywhere; the 9 major
//      locales keep hand-localized full descriptions (the remaining locales
//      intentionally carry the en-US full text per the "major locales"
//      generator policy in localize_major_full_descriptions.mjs).
//
// Run: node test/i18n_100_surface_audit.test.js   (exit 0 = pass)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'android/app/src/main/assets/web');
const readText = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readWeb = (rel) => readFileSync(join(WEB, rel), 'utf8');
const readJson = (rel) => JSON.parse(readText(rel));

let passed = 0, failed = 0;
function check(name, fn) {
  try {
    const r = fn();
    if (r === false) throw new Error('returned false');
    passed++; console.log(`ok - ${name}`);
  } catch (e) {
    failed++; console.log(`FAIL - ${name}: ${e.message}`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// Hebrew script (U+0590–U+05FF) never ships; non-Western decimal digits are
// normalized to Western digits by the runtime (toWest), so pack/layer values
// must already be Western. Built from codepoints to avoid encoding drift.
const HEBREW = /[֐-׿]/;
const NONWEST = new RegExp('[' + [0x0660, 0x06F0, 0x07C0, 0x0966, 0x09E6, 0x0A66, 0x0AE6, 0x0B66, 0x0BE6, 0x0C66, 0x0CE6, 0x0D66, 0x0DE6, 0x0E50, 0x0ED0, 0x0F20, 0x1040, 0x1090, 0x17E0, 0x1810, 0xFF10, 0xA9D0, 0x1BB0]
  .map(z => '\\u' + z.toString(16).padStart(4, '0') + '-\\u' + (z + 9).toString(16).padStart(4, '0')).join('') + ']', 'u');
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const INJECT = /<script|javascript:|onerror\s*=|<img|<svg/i;
const ph = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');

// String-aware balanced-literal extractor (same technique as the generators).
function extractLiteral(src, startIdx) {
  const open = src[startIdx];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = null, esc = false;
  for (let i = startIdx; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  throw new Error('unbalanced literal at ' + startIdx);
}
const evalLit = (t) => vm.runInNewContext('(' + t + ')', { window: {} });
function objectAfter(src, marker) {
  const at = src.indexOf(marker);
  assert(at >= 0, 'marker not found: ' + marker);
  return evalLit(extractLiteral(src, src.indexOf('{', at + marker.length)));
}
function loadWindow(rel) {
  const sandbox = { console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readWeb(rel), sandbox, { filename: rel });
  return sandbox;
}
function qualityCheck(area, code, key, enV, v) {
  assert(typeof v === 'string' && v.trim(), `${area} ${code} [${key}] empty/non-string value`);
  assert(!HEBREW.test(v), `${area} ${code} [${key}] contains Hebrew script`);
  assert(!NONWEST.test(v), `${area} ${code} [${key}] contains non-Western digits: ${JSON.stringify(v.slice(0, 50))}`);
  assert(!INJECT.test(v), `${area} ${code} [${key}] injection-shaped value: ${JSON.stringify(v.slice(0, 50))}`);
  assert(ph(v) === ph(enV), `${area} ${code} [${key}] placeholder mismatch (en=${ph(enV)} got=${ph(v)}): ${JSON.stringify(v.slice(0, 60))}`);
}

// ---------------------------------------------------------------------------
// 1. Duplicate labels — simulate the exact runtime builders over both data
//    sources. The header builder (app.js ~3671) and the picker builder
//    (renderLanguageList) both dedup ONLY on case-insensitive equality with
//    NO trimming, so stray whitespace in either source would print
//    "English • English " — this simulation uses the same predicate.
// ---------------------------------------------------------------------------
check('1) no "English • English" style duplicate labels in either catalog source', () => {
  const langs = readJson('i18n/languages.json').languages;
  assert(langs.length === 100, `languages.json has ${langs.length} entries, expected 100`);
  const app = readWeb('app.js');
  const at = app.indexOf('const LANG_CATALOG = [');
  assert(at >= 0, 'embedded LANG_CATALOG not found in app.js');
  const embedded = evalLit(extractLiteral(app, app.indexOf('[', at)));
  assert(embedded.length === 100, `embedded LANG_CATALOG has ${embedded.length} entries, expected 100`);
  const byCode = new Map(langs.map(l => [l.code, l]));
  for (const e of embedded) {
    const l = byCode.get(e.code);
    assert(l, `embedded catalog code ${e.code} missing from languages.json`);
    assert(e.enName === l.enName && e.nativeName === l.nativeName && e.dir === l.dir,
      `embedded catalog drift for ${e.code}: (${e.enName}|${e.nativeName}|${e.dir}) vs (${l.enName}|${l.nativeName}|${l.dir})`);
  }
  // Runtime predicate, verbatim semantics (toLowerCase equality, no trim):
  const headerLabel = (enName, nativeName) =>
    enName.toLowerCase() === nativeName.toLowerCase() ? enName : `${enName} • ${nativeName}`;
  for (const l of langs) {
    for (const src of [l, embedded.find(e => e.code === l.code)]) {
      assert(src.enName === src.enName.trim() && src.nativeName === src.nativeName.trim(),
        `${l.code}: name has leading/trailing whitespace (${JSON.stringify(src.enName)} / ${JSON.stringify(src.nativeName)}) — runtime dedup does not trim`);
      const label = headerLabel(src.enName, src.nativeName);
      const parts = label.split(' • ').map(s => s.trim());
      assert(!(parts.length > 1 && parts.every(p => p.toLowerCase() === parts[0].toLowerCase())),
        `${l.code}: duplicate label ${JSON.stringify(label)}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Shared: studio English references + df99 registration capture.
// ---------------------------------------------------------------------------
function studioTables() {
  const timerSrc = readWeb('timer_settings.js');
  const timer = objectAfter(timerSrc, 'TSET_I18N');
  const goals = objectAfter(readWeb('goals_studio.js'), 'GOAL_UI');
  const notes = objectAfter(readWeb('notes_studio.js'), 'NS_STRINGS');
  const tasks = objectAfter(readWeb('tasks_studio.js'), 'const labels=');
  const anaSrc = readWeb('analytics_studio.js');
  const anaAt = anaSrc.indexOf('const EN=Object.freeze(');
  assert(anaAt >= 0, 'analytics EN table not found');
  const anaEn = evalLit(extractLiteral(anaSrc, anaSrc.indexOf('{', anaAt)));
  const anaArAt = anaSrc.indexOf('const AR=');
  const anaAr = anaArAt >= 0 ? evalLit(extractLiteral(anaSrc, anaSrc.indexOf('{', anaArAt))) : null;
  return { timer, goals, notes, tasks, anaEn, anaAr };
}
function df99Packs() {
  const regs = [];
  const sandbox = { console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.DF99Locale = { register: (l, f, d) => { regs.push([l, f, d]); return true; } };
  vm.createContext(sandbox);
  for (const rel of ['js/df99_reviewed_packs.js', 'js/df99_filled_packs.js'])
    vm.runInContext(readWeb(rel), sandbox, { filename: rel });
  const byLang = {};
  for (const [l, f, d] of regs) (byLang[l] = byLang[l] || {})[f] = d;
  return byLang;
}

// ---------------------------------------------------------------------------
// 2. df99 placeholder parity + value hygiene (all 98 non-ar packs).
// ---------------------------------------------------------------------------
check('2) df99 values: placeholder parity, non-empty, no Hebrew/digits/injection', () => {
  const { timer, goals, notes, tasks, anaEn } = studioTables();
  const ENREF = {
    timer: Object.fromEntries(timer.en.map((v, i) => [String(i), v])),
    goals: goals.en,
    notes: Object.fromEntries(notes.en.map((v, i) => [String(i), v])),
    tasks: tasks.en,
    analytics: anaEn,
    analyticsDomain: { work: 'Work', study: 'Study', read: 'Reading', sport: 'Workout' },
  };
  const byLang = df99Packs();
  const codes = Object.keys(byLang);
  assert(codes.length === 98 && !('ar' in byLang) && !('en' in byLang),
    `expected 98 df99 packs (en serves as source, ar via studio fallbacks), got ${codes.length}`);
  for (const code of codes) {
    for (const fam of Object.keys(ENREF)) {
      const dict = byLang[code][fam] || {};
      for (const [k, enV] of Object.entries(ENREF[fam])) qualityCheck(`df99:${fam}`, code, k, enV, dict[k]);
      // notes.23 is rendered "<count> <label>" with no substitution: a raw
      // "{0}" (or any brace) in ANY language is an on-screen defect.
      if (fam === 'notes') {
        assert(!String(dict['23']).includes('{'), `${code} notes[23] still carries a placeholder token: ${JSON.stringify(dict['23'])}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 3. Studio internal ar tables: complete + genuinely Arabic. The bridge
//    returns the studio fallback untouched for ar, so these tables are the
//    Arabic surface for timer/goals/notes/tasks/analytics.
// ---------------------------------------------------------------------------
check('3) studio ar tables: en/ar parity, Arabic script, no English leftovers', () => {
  const t = studioTables();
  const pairs = [
    ['timer', t.timer.en, t.timer.ar],
    ['goals', t.goals.en, t.goals.ar],
    ['notes', t.notes.en, t.notes.ar],
    ['tasks', t.tasks.en, t.tasks.ar],
    ['analytics', t.anaEn, t.anaAr],
  ];
  for (const [name, en, ar] of pairs) {
    assert(en && typeof en === 'object', `${name}: en table missing`);
    assert(ar && typeof ar === 'object', `${name}: ar table MISSING (bridge returns studio fallback for ar)`);
    if (Array.isArray(en) || Array.isArray(ar)) {
      assert(Array.isArray(en) && Array.isArray(ar) && en.length === ar.length,
        `${name}: en/ar length mismatch (${en.length} vs ${ar && ar.length})`);
      en.forEach((e, i) => {
        const a = ar[i];
        assert(typeof a === 'string' && a.trim(), `${name} ar[${i}] empty (en=${JSON.stringify(e)})`);
        if (/[A-Za-z]{3}/.test(e)) assert(ARABIC.test(a), `${name} ar[${i}] has no Arabic script: ${JSON.stringify(a)} (en=${JSON.stringify(e.slice(0, 40))})`);
        if (typeof e === 'string') qualityCheck(name, 'ar', String(i), e, a);
      });
    } else {
      const enKeys = Object.keys(en), arKeys = new Set(Object.keys(ar));
      for (const k of enKeys) {
        assert(arKeys.has(k), `${name}: ar missing key ${k} (en=${JSON.stringify(en[k]).slice(0, 40)})`);
        const a = ar[k], e = en[k];
        assert(typeof a === 'string' && a.trim(), `${name} ar.${k} empty`);
        if (typeof e === 'string' && /[A-Za-z]{3}/.test(e)) assert(ARABIC.test(a), `${name} ar.${k} has no Arabic script: ${JSON.stringify(a)} (en=${JSON.stringify(e.slice(0, 40))})`);
        if (typeof e === 'string') qualityCheck(name, 'ar', k, e, a);
      }
    }
  }
  // NS_STRINGS[9] must be plain literals (a load-time HotSwap.t() call made
  // the en/ar fallback depend on whatever locale was active at boot).
  const notesSrc = readWeb('notes_studio.js');
  assert(!notesSrc.includes('UniversalI18nHotSwap'), 'notes_studio.js still evaluates UniversalI18nHotSwap inside NS_STRINGS');
});

// ---------------------------------------------------------------------------
// 4. DICT (app.js legacy dictionaries): value quality + array parity.
// Reviewed cognates: fr navNotes/navSounds, de navTimer/domWork, it navTimer.
// ---------------------------------------------------------------------------
check('4) DICT: identical-to-English only for reviewed cognates; placeholder parity', () => {
  const app = readWeb('app.js');
  const DICT = evalLit(extractLiteral(app, app.indexOf('{', app.indexOf('const DICT = {'))));
  const REVIEWED = { fr: new Set(['navNotes', 'navSounds']), de: new Set(['navTimer', 'domWork']), it: new Set(['navTimer']) };
  const enDict = DICT.en;
  assert(enDict, 'DICT.en missing');
  for (const code of Object.keys(DICT)) {
    if (code === 'en') continue;
    const pack = DICT[code] || {};
    for (const [k, enV] of Object.entries(enDict)) {
      if (typeof enV !== 'string') continue;
      const v = pack[k];
      if (v === undefined) continue; // covered by ZEN rows for most gaps (audited separately)
      qualityCheck('DICT', code, k, enV, v);
      if (v === enV && /[A-Za-z]{3}/.test(enV))
        assert((REVIEWED[code] || new Set()).has(k), `DICT ${code} [${k}] identical to English beyond reviewed set: ${JSON.stringify(v.slice(0, 60))}`);
    }
    for (const arrKey of ['sampleTasks', 'sampleNotes']) {
      // Sparse by design: only en/es/ar carry starter arrays in DICT; other
      // DICT languages resolve starters from EXTRAS / the 720 catalog. When
      // a language DOES define the array, its length must match en exactly.
      if (Array.isArray(enDict[arrKey]) && pack[arrKey] !== undefined) {
        assert(Array.isArray(pack[arrKey]) && pack[arrKey].length === enDict[arrKey].length,
          `DICT ${code}.${arrKey} length mismatch vs en`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 5. ZEN_LOCALE_ROWS: positional parity + identicals vs DICT.en.
// Reviewed: catSport fr/de/it/nl/pl, waterWord nl, btnStopAll nl.
// ---------------------------------------------------------------------------
check('5) ZEN_LOCALE_ROWS: row lengths; identicals only for reviewed cognates', () => {
  const app = readWeb('app.js');
  const DICT = evalLit(extractLiteral(app, app.indexOf('{', app.indexOf('const DICT = {'))));
  const win = loadWindow('locale_rows.js');
  const keys = win.ZEN_LOCALE_FIELD_KEYS || [];
  const rows = win.ZEN_LOCALE_ROWS || {};
  assert(keys.length === 48, `ZEN_LOCALE_FIELD_KEYS has ${keys.length} keys, expected 48`);
  const REVIEWED = {
    fr: new Set(['catSport']), de: new Set(['catSport']), it: new Set(['catSport']),
    nl: new Set(['catSport', 'waterWord', 'btnStopAll']), pl: new Set(['catSport']),
  };
  for (const [code, row] of Object.entries(rows)) {
    assert(Array.isArray(row) && row.length === keys.length, `ZEN ${code} row length ${row && row.length} != ${keys.length}`);
    keys.forEach((k, i) => {
      const enV = DICT.en[k];
      if (typeof enV !== 'string') return;
      qualityCheck('ZEN', code, k, enV, row[i]);
      if (row[i] === enV && /[A-Za-z]{3}/.test(enV))
        assert((REVIEWED[code] || new Set()).has(k), `ZEN ${code} [${k}] identical to English beyond reviewed set: ${JSON.stringify(row[i].slice(0, 60))}`);
    });
  }
});

// ---------------------------------------------------------------------------
// 6. QUICK_TRANSLATIONS: row lengths + reviewed identicals + placeholders.
// ---------------------------------------------------------------------------
check('6) QUICK_TRANSLATIONS: row lengths; identicals only for reviewed cognates', () => {
  let src = readWeb('quick_training.js').split('const QUICK_CFG_KEY')[0];
  src += '\n;globalThis.__QT=QUICK_TRANSLATIONS;globalThis.__QK=QUICK_KEYS;';
  const ctx = { console };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() {} } }), body: { appendChild() {} } };
  ctx.localStorage = { getItem: () => null, setItem() {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'quick_training.js (audit slice)' });
  const QT = ctx.__QT, QK = ctx.__QK;
  assert(Array.isArray(QK) && QT && QT.en, 'QUICK tables failed to load');
  const REVIEWED = { nl: new Set(['rounds']), fil: new Set(['round']), ca: new Set(['presetTabata']) };
  for (const code of Object.keys(QT)) {
    const row = QT[code];
    assert(Array.isArray(row) && row.length === QK.length, `QUICK ${code} row length ${row && row.length} != ${QK.length}`);
    if (code === 'en') continue;
    QK.forEach((k, i) => {
      qualityCheck('QUICK', code, k, QT.en[i], row[i]);
      if (row[i] === QT.en[i] && /[A-Za-z]{3}/.test(QT.en[i]))
        assert((REVIEWED[code] || new Set()).has(k), `QUICK ${code} [${k}] identical to English beyond reviewed set: ${JSON.stringify(row[i].slice(0, 60))}`);
    });
  }
});

// ---------------------------------------------------------------------------
// 7. DF22Locale: value quality + reviewed identicals.
// ---------------------------------------------------------------------------
check('7) DF22Locale: placeholder parity; identicals only for reviewed cognates', () => {
  const win = loadWindow('locale_premium_v22.js');
  const d = win.DF22Locale;
  assert(d && d.translations && d.translations.en, 'DF22Locale tables failed to load');
  const REVIEWED = { fr: new Set(['pause', 'notes']), de: new Set(['pause']), nl: new Set(['focus']) };
  const enT = d.translations.en;
  for (const code of Object.keys(d.translations)) {
    if (code === 'en') continue;
    for (const k of Object.keys(enT)) {
      const v = (d.translations[code] || {})[k];
      qualityCheck('DF22', code, k, enT[k], v);
      if (v === enT[k] && /[A-Za-z]{3}/.test(enT[k]))
        assert((REVIEWED[code] || new Set()).has(k), `DF22 ${code} [${k}] identical to English beyond reviewed set: ${JSON.stringify(v.slice(0, 60))}`);
    }
  }
});

// ---------------------------------------------------------------------------
// 8. ZEN_LOCALE_EXTRAS: structural parity + cross-language duplicate scan.
// ---------------------------------------------------------------------------
check('8) ZEN_LOCALE_EXTRAS: section lengths uniform; no value duplicated across >=10 languages', () => {
  const win = loadWindow('locale_extras.js');
  const ex = win.ZEN_LOCALE_EXTRAS || {};
  const langs = Object.keys(ex);
  assert(langs.length === 17, `EXTRAS has ${langs.length} languages, expected 17`);
  const EXPECTED = { sounds: 13, tasks: 4, notes: 3 };
  for (const code of langs) {
    for (const sec of Object.keys(EXPECTED)) {
      const v = (ex[code] || {})[sec];
      assert(Array.isArray(v) && v.length === EXPECTED[sec], `EXTRAS ${code}.${sec} length ${v && v.length} != ${EXPECTED[sec]}`);
      v.forEach((item, i) => {
        (Array.isArray(item) ? item : [item]).forEach((val, j) => {
          assert(typeof val === 'string' && val.trim(), `EXTRAS ${code} ${sec}[${i}][${j}] empty/non-string`);
          assert(!HEBREW.test(val), `EXTRAS ${code} ${sec}[${i}][${j}] Hebrew script`);
          assert(!NONWEST.test(val), `EXTRAS ${code} ${sec}[${i}][${j}] non-Western digits`);
        });
      });
    }
  }
  for (const sec of Object.keys(EXPECTED)) {
    for (let i = 0; i < EXPECTED[sec]; i++) {
      const seen = new Map();
      for (const c of langs) {
        const key = JSON.stringify(ex[c][sec][i]);
        seen.set(key, (seen.get(key) || 0) + 1);
      }
      for (const [val, n] of seen)
        assert(n < 10, `EXTRAS ${sec}[${i}] value appears in ${n} languages (untranslated fallback?): ${val.slice(0, 70)}`);
    }
  }
});

// ---------------------------------------------------------------------------
// 9. RTL CSS guard. Physical alignment declarations must be: inside a
//    [dir=rtl] rule, OR symmetric (auto/0), OR clearance/safe-area
//    custom-property values (for physically pinned dock elements — the
//    Studios pill is style.right-pinned and the scratchpad style.left-pinned
//    in BOTH directions by design), OR a reviewed exact pair.
// ---------------------------------------------------------------------------
check('9) CSS physical alignment props: rtl-guarded, symmetric, clearance vars, or reviewed pairs only', () => {
  const html = readWeb('index.html');
  const sheets = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).map((css, i) => [`index.html<style#${i}>`, css]);
  const cssFiles = readdirSync(WEB, { recursive: true })
    .filter(f => String(f).endsWith('.css'))
    .map(f => [String(f).replaceAll('\\', '/'), readFileSync(join(WEB, String(f)), 'utf8')]);
  assert(cssFiles.length >= 8, `expected >=8 stylesheets under web/, found ${cssFiles.length}`);
  sheets.push(...cssFiles);
  const PHYSICAL = /^(margin|padding)-(left|right)$|^text-align$|^float$/;
  const REVIEWED_PAIRS = new Set(['margin-left:6px', 'margin-right:6px', 'padding-left:10px', 'padding-right:10px']);
  const pairCounts = { 'margin-left:6px': 0, 'margin-right:6px': 0, 'padding-left:10px': 0, 'padding-right:10px': 0 };
  let decls = 0;
  for (const [name, css] of sheets) {
    // split into rules: selector { body }
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = ruleRe.exec(css)) !== null) {
      const selector = m[1].trim();
      const isRtlRule = /\[dir\s*=\s*["']?rtl/.test(selector);
      for (const rawDecl of m[2].split(';')) {
        const colon = rawDecl.indexOf(':');
        if (colon < 0) continue;
        const prop = rawDecl.slice(0, colon).trim().toLowerCase();
        if (!PHYSICAL.test(prop)) continue;
        const value = rawDecl.slice(colon + 1).trim().replace(/\s*!important\s*$/, '').toLowerCase();
        decls++;
        if (prop === 'text-align' && value !== 'left' && value !== 'right') continue; // start/end/center/justify are direction-aware or neutral
        const pairKey = `${prop}:${value}`;
        if (REVIEWED_PAIRS.has(pairKey)) { pairCounts[pairKey]++; continue; }
        if (isRtlRule) continue;
        if (/^(auto|0\s*px|0)$/.test(value)) continue;                       // symmetric
        if (/^(var\(--|calc\(var\(--)/.test(value)) continue;                // clearance/safe-area vars
        throw new Error(`${name}: unreviewed physical declaration "${prop}: ${value}" in selector "${selector.slice(0, 80)}" — use logical properties or an [dir=rtl] mirror`);
      }
    }
  }
  assert(decls > 0, 'CSS guard matched zero physical declarations — scan is broken');
  assert(pairCounts['margin-left:6px'] === pairCounts['margin-right:6px'] && pairCounts['margin-left:6px'] >= 1,
    'ns-header-badge 6px margin pair must stay balanced (LTR + RTL mirror)');
  assert(pairCounts['padding-left:10px'] === pairCounts['padding-right:10px'] && pairCounts['padding-left:10px'] >= 1,
    'main-white-sheet 10px symmetric padding pair must stay balanced');
});

// ---------------------------------------------------------------------------
// 10. Inventory guard: every captured static UI text resolves to a catalog
//     key (number-aware) or is in the exact reviewed by-design set.
// ---------------------------------------------------------------------------
check('10) DOM inventory: no unreviewed static strings missing from source_en', () => {
  const inv = readJson('i18n/inventory_en.json');
  const src = readJson('i18n/source_en.json');
  const norm = (t) => {
    let i = 0;
    return String(t).replace(/ /g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/\{\d+\}|\d+(?:[.,:]\d+)*/g, () => '{' + (i++) + '}');
  };
  const srcNorm = new Set(Object.keys(src).map(norm));
  const texts = new Set();
  for (const e of inv) if (e && typeof e.text === 'string' && e.text.trim()) texts.add(e.text);
  // Reviewed by-design gaps: language-chip labels (LANG_CATALOG, not pack
  // keys), starter previews rendered inside content hosts (localized by the
  // starter pipeline), RSVP demo passage fragments (sample content), and
  // dynamic concept-pill labels (user content).
  const REVIEWED = new Set([
    "1. Warm-up 5m 2. 4 Sets Compound Exercises 3. Cool-down stretch.",
    "EN",
    "English",
    "Speed reading with Rapid Serial Visual Presentation (RSVP) _____ unnecessary eye saccades by anchoring every word at its Optical Recognition Point (ORP).",
    "eed",
    "eliminates",
    "✅ Complete Chapter 1 & Core Concepts",
    "⟦ (ORP). ⟧",
    "⟦ Optical Recognition Point ⟧",
    "⟦ Presentation (RSVP) eliminates ⟧",
    "⟦ Rapid Serial Visual ⟧",
    "⟦ Speed reading with ⟧",
    "⟦ by anchoring every ⟧",
    "⟦ unnecessary eye saccades ⟧",
    "⟦ word at its ⟧",
    "💻 Work",
    "📋 Finish Deep Work Project Milestone",
    "📋 HIIT Strength & Cardio Session (4 Sets)",
    "📋 Read 25 Pages of Reference Book",
    "📝 Active Recall: Key Formula & Law",
    "📝 Spaced Repetition System",
    "📝 Workout & Training Log",
    "🗂 Active Recall ↔ Note #n1",
    "🗂 Spaced Repetition ↔ Note #n1",
  ]);
  for (const t of REVIEWED) {
    assert(texts.has(t), `reviewed inventory entry no longer captured (stale allowlist): ${JSON.stringify(t.slice(0, 50))}`);
    assert(!srcNorm.has(norm(t)), `reviewed inventory entry is now a catalog key — remove from allowlist: ${JSON.stringify(t.slice(0, 50))}`);
  }
  for (const t of texts) {
    if (!/[A-Za-z]{2}/.test(t)) continue;
    if (srcNorm.has(norm(t)) || REVIEWED.has(t)) continue;
    throw new Error(`inventory text has no catalog key and is not reviewed: ${JSON.stringify(t.slice(0, 90))}`);
  }
});

// ---------------------------------------------------------------------------
// 11. Store metadata parity (79 Play locales × 3 files).
// ---------------------------------------------------------------------------
check('11) store_metadata: file parity; title/short localized; majors keep localized full text', () => {
  const base = join(ROOT, 'store_metadata');
  const dirs = readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
  assert(dirs.length === 79, `store_metadata has ${dirs.length} locales, expected 79`);
  const read = (loc, f) => {
    const p = join(base, loc, f);
    assert(existsSync(p), `store ${loc} missing ${f}`);
    const v = readFileSync(p, 'utf8').trim();
    assert(v, `store ${loc} ${f} is empty`);
    return v;
  };
  const enTitle = read('en-US', 'title.txt'), enShort = read('en-US', 'short_description.txt'), enFull = read('en-US', 'full_description.txt');
  const MAJORS = new Set(['ar', 'de-DE', 'es-419', 'es-ES', 'fr-FR', 'ja-JP', 'pt-BR', 'ru-RU', 'tr-TR']);
  for (const d of dirs) {
    if (MAJORS.has(d)) assert(read(d, 'full_description.txt') !== enFull, `store major ${d} full_description fell back to English`);
    if (d.startsWith('en')) continue;
    assert(read(d, 'title.txt') !== enTitle, `store ${d} title identical to en-US (unlocalized listing)`);
    assert(read(d, 'short_description.txt') !== enShort, `store ${d} short_description identical to en-US (unlocalized listing)`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
