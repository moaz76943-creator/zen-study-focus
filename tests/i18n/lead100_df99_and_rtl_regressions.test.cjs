'use strict';
// Lead 100-language audit regressions (v21):
//  1. DF99 studio packs (timer/goals/tasks/notes/analytics) must cover every
//     key for every supported language except en/ar (served by the studios'
//     own fallbacks). Before the gap-fill only 53/100 languages had packs and
//     the rest rendered English in the studios.
//  2. DF99Locale.t() falls back to the active 720-string UI catalog before
//     leaking English, and only for the active language.
//  3. RTL: app.js injected UI must use logical margin properties; the only
//     remaining physical properties are the symmetric safe-area padding pair
//     and the intentional RSVP pivot alignment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const official = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8')).languages.map(l => l.code);
assert.equal(official.length, 100);

// --- balanced-literal extraction of the studios' English label tables ---
function extractLiteral(src, idx) {
  const open = src[idx], close = open === '{' ? '}' : ']';
  let d = 0, s = null, e = false;
  for (let i = idx; i < src.length; i++) {
    const c = src[i];
    if (s) { if (e) e = false; else if (c === '\\') e = true; else if (c === s) s = null; continue; }
    if (c === '"' || c === "'" || c === '`') { s = c; continue; }
    if (c === open) d++;
    else if (c === close) { d--; if (!d) return src.slice(idx, i + 1); }
  }
  throw new Error('unbalanced literal');
}
const ev = (t) => vm.runInNewContext('(' + t + ')', { window: {} });
const oa = (src, m) => { const a = src.indexOf(m); assert.ok(a >= 0, m); return ev(extractLiteral(src, src.indexOf('{', a + 1))); };
const EN = {
  timer: Object.fromEntries(oa(readWeb('timer_settings.js'), 'TSET_I18N').en.map((v, i) => [String(i), v])),
  goals: oa(readWeb('goals_studio.js'), 'GOAL_UI').en,
  notes: Object.fromEntries(oa(readWeb('notes_studio.js'), 'NS_STRINGS').en.map((v, i) => [String(i), v])),
  tasks: oa(readWeb('tasks_studio.js'), 'const labels=').en,
  analyticsDomain: { work: 'Work', study: 'Study', read: 'Reading', sport: 'Workout' }
};
{
  const s = readWeb('analytics_studio.js');
  EN.analytics = ev(extractLiteral(s, s.indexOf('{', s.indexOf('const EN=Object.freeze('))));
}
const FAMILIES = ['timer', 'goals', 'tasks', 'notes', 'analytics', 'analyticsDomain'];

// Load DF99Locale + shipped packs in a fresh realm.
function loadDF99() {
  const sandbox = {};
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.console = console;
  vm.createContext(sandbox);
  vm.runInContext(readWeb('js/df99_multiscreen_i18n.js'), sandbox);
  vm.runInContext(readWeb('js/df99_reviewed_packs.js'), sandbox);
  // Runtime filler (tools/i18n/fill_df99_packs.cjs) loads after the reviewed
  // packs in index.html and registers merged dictionaries.
  vm.runInContext(readWeb('js/df99_filled_packs.js'), sandbox);
  return sandbox.DF99Locale;
}
const api = loadDF99();

// English-identical values that are correct as-is: universal unit/proper noun
// for every language, plus specific reviewed cognates/loanwords.
const IDENTICAL_OK_ANY = new Set(['goals.minute', 'tasks.board', 'analytics.minuteUnit']);
const IDENTICAL_OK = new Set([
  'fr:notes.18', 'nl:notes.18', 'da:notes.18', 'no:notes.18', 'fr:notes.19',
  'fr:tasks.desc', 'fr:tasks.due', 'fr:analytics.sessions', 'ca:analytics.sessions',
  'id:notes.28', 'ms:notes.28', 'id:tasks.edit', 'ms:tasks.edit', 'ms:goals.edit',
  'nl:timer.3', 'nl:tasks.proj', 'sv:analytics.period', 'sr:analytics.period',
  'bs:analytics.period', 'ro:notes.22', 'ro:notes.31', 'ro:tasks.calendar',
  'fil:tasks.check', 'af:tasks.medium', 'ca:tasks.urgent', 'mt:tasks.trash',
  'de:goals.start', 'pl:goals.start', 'nl:goals.start', 'ro:goals.start',
  'da:goals.start', 'no:goals.start', 'nl:tasks.filters', 'af:tasks.filters'
]);
// Keys whose pack value may legitimately be the identical universal string
// ('min', fil 'Focus · min'); absent-from-pack is also tolerated for them.
const ABSENT_OK = new Set(['goals.minute', 'analytics.minuteUnit', 'fil:timer.3']);

test('runtime filler preserves every canonical reviewed entry byte-for-byte', () => {
  const source = JSON.parse(fs.readFileSync(path.join(repo, 'assets/i18n/df99_reviewed_packs.json'), 'utf8'));
  for (const [code, fams] of Object.entries(source)) {
    for (const [fam, dict] of Object.entries(fams)) {
      for (const [key, value] of Object.entries(dict)) {
        assert.equal(api.t(code, fam, key, '__missing__'), value, code + '/' + fam + '.' + key);
      }
    }
  }
});

test('DF99 packs cover every family key for all 98 non-en/ar languages', () => {
  const union = {};
  for (const fam of FAMILIES) {
    union[fam] = new Set(Object.keys(EN[fam]));
  }

  const problems = [];
  for (const code of official) {
    if (code === 'en' || code === 'ar') continue;
    for (const fam of FAMILIES) {
      for (const key of union[fam]) {
        const english = EN[fam][key];
        const value = api.t(code, fam, key, english);
        if (value === english) {
          if (ABSENT_OK.has(code + ':' + fam + '.' + key) || ABSENT_OK.has(fam + '.' + key)) continue;
          if (IDENTICAL_OK_ANY.has(fam + '.' + key)) continue;
          if (IDENTICAL_OK.has(code + ':' + fam + '.' + key)) continue;
          problems.push(code + ':' + fam + '.' + key + ' renders English fallback');
        }
        if (!String(value).trim()) problems.push(code + ':' + fam + '.' + key + ' empty');
      }
    }
  }
  assert.deepEqual(problems, [], 'DF99 English-fallback gaps:\n' + problems.slice(0, 20).join('\n'));
});

test('DF99 coverage() reports full translation for every shipped language/family', () => {
  for (const fam of FAMILIES) {
    const cov = api.coverage(official.filter(c => c !== 'en' && c !== 'ar'), fam, Object.keys(EN[fam]));
    for (const row of cov) {
      // goals.minute / analytics.minuteUnit are the documented identical-'min'
      // absences; fil timer.3 falls back to the identical 'Focus · min'.
      const allowedMissing = (fam === 'goals' || fam === 'analytics' ? 1 : 0) +
        (row.code === 'fil' && fam === 'timer' ? 1 : 0);
      assert.ok(row.translated >= row.total - allowedMissing,
        fam + '/' + row.code + ': ' + row.translated + '/' + row.total);
    }
  }
});

test('DF99Locale.t() resolves through the active UI catalog before English', () => {
  const sandbox = {};
  sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.console = console;
  vm.createContext(sandbox);
  vm.runInContext(readWeb('js/df99_multiscreen_i18n.js'), sandbox);
  const locale = sandbox.DF99Locale;
  const table = { 'Tasks Studio': 'Aufgabenstudio', 'Focus · min': 'Fokus · min' };
  sandbox.DFUiCatalog = {
    active: () => 'de',
    lookupKey: (k) => (k in table ? table[k] : null),
    translate: (t) => (t in table ? table[t] : t)
  };
  // Active language: catalog hit wins over the English backup.
  assert.equal(locale.t('de', 'tasks', 'title', 'Tasks Studio'), 'Aufgabenstudio');
  // Catalog hits already carry the timer unit: no double "· min".
  assert.equal(locale.t('de', 'timer', '3', 'Focus · min'), 'Fokus · min');
  // Inactive language: an active-de catalog must not leak into fr.
  assert.equal(locale.t('fr', 'tasks', 'title', 'Tasks Studio'), 'Tasks Studio');
  // en/ar and blocked codes never consult the catalog.
  assert.equal(locale.t('en', 'tasks', 'title', 'Tasks Studio'), 'Tasks Studio');
  assert.equal(locale.t('ar', 'tasks', 'title', 'Tasks Studio'), 'Tasks Studio');
  assert.equal(locale.t('he', 'tasks', 'title', 'Tasks Studio'), 'Tasks Studio');
  assert.equal(locale.t('iw', 'tasks', 'title', 'Tasks Studio'), 'Tasks Studio');
  // Unknown catalog string: backup preserved.
  assert.equal(locale.t('de', 'tasks', 'nope', 'Whatever'), 'Whatever');
});

test('DF99Locale keeps excluded/blocked codes out of packs and lookups', () => {
  assert.equal(api.register('he', 'tasks', { title: 'x' }), false);
  assert.equal(api.register('iw', 'tasks', { title: 'x' }), false);
  assert.equal(api.register('en', 'tasks', { title: 'x' }), false);
  assert.equal(api.t('he', 'tasks', 'title', 'Tasks Studio'), 'Tasks Studio');
});

test('app.js injected UI uses logical margins (no physical margin-left/right)', () => {
  const app = readWeb('app.js');
  assert.equal((app.match(/margin-(left|right):/g) || []).length, 0,
    'physical margins remain in app.js injected UI');
  for (const logical of ['margin-inline-start:4px', 'margin-inline-end:auto',
    'margin-inline-end:2px', 'margin-inline-end:6px', 'margin-inline-start:6px',
    'margin-inline-start:auto', 'margin-inline-end:6px']) {
    assert.ok(app.includes(logical), 'missing ' + logical);
  }
  // The only physical paddings left are the symmetric safe-area pair.
  const paddings = [...app.matchAll(/padding-(left|right):[^;']*/g)].map(m => m[0]);
  assert.deepEqual(paddings, ['padding-left: var(--safe-left) !important', 'padding-right: var(--safe-right) !important']);
  // The RSVP pivot spans must use LOGICAL alignment: the 1fr/auto/1fr grid
  // row flips with its `direction` (rtl for Arabic-script words), so physical
  // right/left pushed the prefix/suffix to the OUTER cell edges and broke
  // the ORP anchor hug for RTL words. end/start hug the anchor in both
  // scripts and render identically to the old physical values under LTR.
  assert.equal((app.match(/text-align:left/g) || []).length, 0);
  assert.equal((app.match(/text-align:right/g) || []).length, 0);
  assert.ok(app.includes("preSpan.style.cssText = 'text-align:end;color:#334155;white-space:pre;'"));
  assert.ok(app.includes("sufSpan.style.cssText = 'text-align:start;color:#334155;white-space:pre;'"));
});

test('duplicate language label stays deduped in header and picker (all 100)', () => {
  const app = readWeb('app.js');
  assert.ok(app.includes("String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase()"));
  assert.ok(app.includes("labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn : `${labelEn} • ${labelNative}`"));
  const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
  for (const l of reg.languages) {
    const labelEn = String(l.enName).trim(), labelNative = String(l.nativeName).trim();
    const label = labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn : `${labelEn} • ${labelNative}`;
    assert.ok(!label.includes(' • ') || labelEn.toLowerCase() !== labelNative.toLowerCase(),
      l.code + ' would render duplicate label: ' + label);
  }
  // RTL set is exactly ar/fa/ur/ps in the registry.
  assert.deepEqual(reg.languages.filter(l => l.dir === 'rtl').map(l => l.code).sort(), ['ar', 'fa', 'ps', 'ur']);
});
