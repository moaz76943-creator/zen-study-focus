// Fill gaps in the DF99 studio packs for every supported language.
//
// The reviewed DF99 packs historically covered only 53 of the 100 supported
// languages, so timer/goals/tasks/notes/analytics studios rendered English
// for the other 47. This generator resolves a value for every
// (language, family, key) the studios render (their full English label
// tables), in order:
//   1. the existing reviewed value from the canonical source
//      assets/i18n/df99_reviewed_packs.json (never overwritten)
//   2. the shipped 720-string catalog (i18n/packs/<code>.json) via the
//      family's English source string, plus a small semantic-equivalents map
//   3. QUICK_TRANSLATIONS / DF22Locale semantic equivalents (all-100 / core-20)
//   4. authored translations in tools/i18n/df99_authored.json (ai-pending-review,
//      same provenance as i18n/packs/*)
// Output is a runtime-only filler, js/df99_filled_packs.js, loaded after
// js/df99_reviewed_packs.js in index.html. The canonical reviewed source and
// its generated runtime are deliberately untouched: they are gated by the
// contribution/REVIEW_REQUIRED pipeline and the 147-key canonical schema
// tests, which a bulk fill would violate. The filler carries merged family
// dictionaries (reviewed values included), so DF99Locale.register replacing
// each family pack is lossless for reviewed entries.
// Run from the repo root:  node tools/i18n/fill_df99_packs.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const WEB = path.join(ROOT, 'android/app/src/main/assets/web');
const PACKS_FILE = path.join(WEB, 'js/df99_reviewed_packs.js');
const SOURCE_FILE = path.join(ROOT, 'assets/i18n/df99_reviewed_packs.json');
const FILLER_FILE = path.join(WEB, 'js/df99_filled_packs.js');
const FAMILIES = ['analytics', 'analyticsDomain', 'goals', 'notes', 'tasks', 'timer'];

// --- balanced-brace extraction of an object/array literal from source text ---
function extractLiteral(src, startIdx) {
  const open = src[startIdx];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = null;
  let esc = false;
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
function evalLiteral(text) { return vm.runInNewContext('(' + text + ')', { window: {} }); }
function objectAfter(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error('marker not found: ' + marker);
  const brace = src.indexOf('{', at + marker.length);
  return evalLiteral(extractLiteral(src, brace));
}

// --- English sources per family, taken from the studio modules themselves ---
function englishSources() {
  const timerSrc = fs.readFileSync(path.join(WEB, 'timer_settings.js'), 'utf8');
  const timer = objectAfter(timerSrc, 'TSET_I18N').en;
  const goalsSrc = fs.readFileSync(path.join(WEB, 'goals_studio.js'), 'utf8');
  const goals = objectAfter(goalsSrc, 'GOAL_UI').en;
  const notesSrc = fs.readFileSync(path.join(WEB, 'notes_studio.js'), 'utf8');
  const notes = objectAfter(notesSrc, 'NS_STRINGS').en;
  const tasksSrc = fs.readFileSync(path.join(WEB, 'tasks_studio.js'), 'utf8');
  const tasks = objectAfter(tasksSrc, 'const labels=').en;
  const anaSrc = fs.readFileSync(path.join(WEB, 'analytics_studio.js'), 'utf8');
  const enAt = anaSrc.indexOf('const EN=Object.freeze(');
  if (enAt < 0) throw new Error('analytics EN not found');
  const analytics = evalLiteral(extractLiteral(anaSrc, anaSrc.indexOf('{', enAt)));
  return {
    timer: Object.fromEntries(timer.map((v, i) => [String(i), v])),
    goals,
    notes: Object.fromEntries(notes.map((v, i) => [String(i), v])),
    tasks,
    analytics,
    analyticsDomain: { work: 'Work', study: 'Study', read: 'Reading', sport: 'Workout' }
  };
}

// --- QUICK (all 100 codes) and DF22Locale (core 20) semantic sources ---
function quickTranslations() {
  let src = fs.readFileSync(path.join(WEB, 'quick_training.js'), 'utf8');
  src = src.split('const QUICK_CFG_KEY')[0];
  src += '\n;globalThis.__QT=QUICK_TRANSLATIONS;globalThis.__QK=QUICK_KEYS;';
  const ctx = { console };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() {} } }), body: { appendChild() {} } };
  ctx.localStorage = { getItem: () => null, setItem() {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { translations: ctx.__QT, keys: ctx.__QK };
}
function df22Translations() {
  const ctx = { console };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WEB, 'locale_premium_v22.js'), 'utf8'), ctx);
  return ctx.window.DF22Locale.translations;
}

// --- load the canonical reviewed packs from the source JSON ---
const keyOrder = (a, b) => {
  const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
  if (na && nb) return Number(a) - Number(b);
  return na ? -1 : nb ? 1 : a.localeCompare(b);
};
function captureCurrentPacks() {
  return JSON.parse(fs.readFileSync(SOURCE_FILE, 'utf8'));
}
// Shipped UI strings use Western digits only (same invariant as
// tools/df99_bulk_import.cjs and the 100-language audit).
const BAD_DIGITS = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u0AE6-\u0AEF\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\u0E50-\u0E59\u0ED0-\u0ED9\u1040-\u1049\u17E0-\u17E9\u0F20-\u0F29]/;

// Catalog English -> translation equivalents for keys whose studio English is
// absent from (or differs from) the 720-string catalog.
const SEMANTIC_CATALOG = {
  'tasks.done': ['Completed'],
  'tasks.completed': ['Completed'],
  'tasks.focus': ['Start Focus'],
  'tasks.sport': ['Workout'],
  'tasks.all': ['• List'],
  'notes.23': ['{0} words'],
  'goals.edit': ['Edit'],
  'analyticsDomain.sport': ['Workout']
};
const AUTHORED_KEYS = {
  'timer.9': 't9', 'timer.10': 't10',
  'goals.hint': 'gh', 'goals.save': 'gs', 'goals.invalid': 'gi',
  'goals.weekTarget': 'gwt', 'goals.weekInvalid': 'gwi', 'goals.edit': 'ge',
  'tasks.today': 'tt', 'tasks.board': 'tb', 'tasks.matrix': 'tm', 'tasks.task': 'tti',
  'tasks.time': 'ti', 'tasks.cat': 'tc', 'tasks.priority': 'tp', 'tasks.estimate': 'te',
  'tasks.repeat': 'tr', 'tasks.group': 'tg', 'tasks.notes': 'tn', 'tasks.proj': 'tpj',
  'tasks.none': 'tno', 'tasks.resume': 'tre', 'tasks.addCheck': 'tac', 'tasks.sub': 'tsu',
  'tasks.todo': 'tto', 'tasks.low': 'tlo', 'tasks.high': 'thi', 'tasks.urgent': 'tug',
  'tasks.allCategories': 'tac2', 'tasks.estimated': 'tes', 'tasks.actual': 'tac3',
  'tasks.do': 'tdo2', 'tasks.schedule': 'tsc', 'tasks.delegate': 'tde',
  'tasks.eliminate': 'tel', 'tasks.invalid': 'tin', 'tasks.notConnected': 'tnc',
  'tasks.edit': 'te2', 'tasks.medium': 'tme',
  'timer.11': 't11', 'timer.12': 't12',
  'goals.close': 'gcl', 'goals.saveFailed': 'gsf', 'goals.start': 'gstart',
  'tasks.filters': 'tfil',
  'tasks.dueOptional': 'tduop', 'tasks.weekdays': 'twd', 'tasks.invalidNoteIds': 'tinid',
  'tasks.sortDefault': 'tsdef', 'tasks.sortDue': 'tsdue', 'tasks.sortPriority': 'tp',
  'tasks.allStatuses': 'talls', 'tasks.titleRequired': 'ttreq', 'tasks.invalidDate': 'tidate',
  'tasks.invalidEstimate': 'tiest', 'tasks.invalidProject': 'tiproj', 'tasks.allProjects': 'tallp',
  'tasks.reschedule': 'tres', 'tasks.topPin': 'ttpin', 'tasks.topUnpin': 'ttunp',
  'tasks.topLimit': 'ttlim', 'tasks.moreResults': 'tmres',
  'analytics.invalidRange': 'ainv', 'analytics.last7': 'al7', 'analytics.last30': 'al30',
  'analytics.currentWeek': 'al7', 'analytics.priorWeek': 'apw',
  'analytics.minuteUnit': 'amin', 'goals.minute': 'amin', 'timer.3': 't3',
  'notes.10': 'n10', 'notes.11': 'n11', 'notes.13': 'n13', 'notes.14': 'n14',
  'notes.16': 'n16', 'notes.24': 'n24', 'notes.26': 'n26', 'notes.27': 'n27',
  'notes.28': 'n28', 'notes.34': 'n34'
};

function main() {
  const languages = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/languages.json'), 'utf8')).languages.map(l => l.code);
  const catalog = {};
  for (const code of languages) {
    catalog[code] = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/packs', code + '.json'), 'utf8')).t;
  }
  const authored = JSON.parse(fs.readFileSync(path.join(__dirname, 'df99_authored.json'), 'utf8'));
  const en = englishSources();
  const quick = quickTranslations();
  const df22 = df22Translations();
  const current = captureCurrentPacks();

  // Key union: every key the studios actually render (their full English
  // label tables), plus any key already present in shipped packs.
  const union = {};
  for (const fam of FAMILIES) {
    union[fam] = new Set(Object.keys(en[fam] || {}));
    for (const code of Object.keys(current)) {
      const dict = current[code][fam];
      if (!dict) continue;
      for (const k of Object.keys(dict)) union[fam].add(k);
    }
  }
  const quickVal = (code, key) => {
    const i = quick.keys.indexOf(key);
    return quick.translations[code] && i >= 0 ? quick.translations[code][i] : null;
  };
  const quickEn = (key) => { const i = quick.keys.indexOf(key); return quick.translations.en[i]; };

  function resolve(code, fam, key) {
    const existing = current[code] && current[code][fam] && current[code][fam][key];
    if (existing) return existing;
    const english = en[fam] && en[fam][key];
    const id = fam + '.' + key;
    // notes.23 ("words") is rendered by nsUpdateCount as "<count> <label>"
    // with NO substitution, so any "{0}" token in a candidate value would
    // print raw in the UI. Strip the token wherever the language's word
    // order placed it (leading only was handled before; trailing/mid leaked).
    const stripCountToken = (v) => (typeof v === 'string'
      ? v.replace(/\s*\{0\}\s*/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—·]+|[\s\-–—·]+$/g, '').trim()
      : v);
    // 2. catalog exact, then semantic equivalents
    if (english !== undefined) {
      const v = catalog[code][english];
      if (v !== undefined && v !== english) return id === 'notes.23' ? stripCountToken(v) : v;
    }
    const sem = SEMANTIC_CATALOG[id];
    if (sem) {
      let v = catalog[code][sem[0]];
      if (v !== undefined) {
        if (id === 'tasks.all') v = v.replace(/^•\s*/, '');
        if (id === 'notes.23') v = stripCountToken(v);
        if (id === 'goals.edit') v = '⚙ ' + v;
        if (v !== english) return v;
      }
    }
    // 3. QUICK / DF22 semantics
    if (fam === 'goals' && key === 'done') { const v = quickVal(code, 'done'); if (v && v !== quickEn('done')) return v; }
    if (fam === 'tasks' && key === 'doing') { const v = quickVal(code, 'running'); if (v && v !== quickEn('running')) return v; }
    if (fam === 'analyticsDomain' && key === 'work') { const v = quickVal(code, 'work'); if (v && v !== quickEn('work')) return v; }
    const prem = df22[code];
    if (prem) {
      if (fam === 'timer') {
        const m = { '3': ['focus', ' · min'], '4': ['shortBreak', ' · min'], '5': ['longBreak', ' · min'], '8': ['save', ''] }[key];
        if (m && prem[m[0]]) return prem[m[0]] + m[1];
      }
      if (fam === 'tasks') {
        const m = { add: 'newTask', save: 'save', cancel: 'cancel' }[key];
        if (m && prem[m]) return prem[m];
      }
      if (fam === 'notes' && key === '15' && prem.newNote) return prem.newNote;
    }
    // 4. authored
    const short = AUTHORED_KEYS[id];
    if (short && authored[code] && authored[code][short]) {
      const av = authored[code][short];
      return id === 'notes.23' ? stripCountToken(av) : av;
    }
    return null;
  }

  const packs = {};
  const gaps = [];
  for (const code of languages) {
    if (code === 'en' || code === 'ar') continue; // en/ar are served by the studios' own fallbacks; DF99Locale refuses en packs
    packs[code] = {};
    for (const fam of FAMILIES) {
      packs[code][fam] = {};
      const keys = [...union[fam]].sort((a, b) => {
        const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
        if (na && nb) return Number(a) - Number(b);
        return na ? -1 : nb ? 1 : a.localeCompare(b);
      });
      for (const key of keys) {
        const v = resolve(code, fam, key);
        if (v && !BAD_DIGITS.test(v)) packs[code][fam][key] = v;
        else gaps.push(code + ':' + fam + '.' + key);
      }
    }
  }

  // Write the runtime-only filler. Family dictionaries are merged complete
  // dictionaries (reviewed values first), because DF99Locale.register
  // replaces a family pack wholesale; loading this file after
  // df99_reviewed_packs.js is therefore lossless for reviewed entries.
  const sortedPacks = {};
  for (const code of Object.keys(packs).sort()) {
    sortedPacks[code] = {};
    for (const fam of FAMILIES) {
      if (!Object.keys(packs[code][fam]).length) continue;
      const sorted = {};
      for (const k of Object.keys(packs[code][fam]).sort(keyOrder)) sorted[k] = packs[code][fam][k];
      sortedPacks[code][fam] = sorted;
    }
  }
  const wrapperHead = '/* Generated by tools/i18n/fill_df99_packs.cjs from the canonical reviewed\n' +
    '   source (assets/i18n/df99_reviewed_packs.json), the shipped 720-string catalog,\n' +
    '   QUICK/DF22 equivalents and tools/i18n/df99_authored.json (ai-pending-review,\n' +
    '   same provenance as i18n/packs/* — not native-reviewed). Load AFTER\n' +
    '   js/df99_reviewed_packs.js; dictionaries are merged complete packs so\n' +
    '   reviewed entries are preserved byte-for-byte. */\n' +
    '(function(root){"use strict";const packs=';
  const wrapperTail = ';const api=root.DF99Locale;' +
    'if(!api)throw new Error("Full app locale bridge missing");' +
    'for(const [lang,sections] of Object.entries(packs)){for(const [family,dict] of Object.entries(sections)){' +
    'if(!api.register(lang,family,dict))throw new Error("Rejected locale pack: "+lang+"/"+family);}}})(typeof window!=="undefined"?window:globalThis);\n';
  fs.writeFileSync(FILLER_FILE, wrapperHead + JSON.stringify(sortedPacks) + wrapperTail);
  console.log('languages:', Object.keys(packs).length);
  for (const fam of FAMILIES) console.log(fam, 'keys:', union[fam].size);
  console.log('unresolved gaps (' + gaps.length + '):');
  for (const g of gaps) console.log('  ' + g);
}

main();
