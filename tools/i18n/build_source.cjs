'use strict';
// Builds i18n/source_en.json: the English source catalog (gettext-style: the normalized English text is the stable key).
// Inputs: runtime inventory (i18n-out/inventory_en.json), toast literals in app.js, flashcards UI English strings.
// Numbers become indexed placeholders {0},{1}; user/sample content containers are excluded.
const fs = require('fs'), path = require('path');
const web = path.resolve(__dirname, '../../android/app/src/main/assets/web');
const EXCLUDE_WHERE = new Set(['notesStackBox', 'calendarDayAgendaBox', 'dfSpanChunksHost', 'dfVisualGuideLinesHost', 'dfCompCheckHost', 'dfRsvpWordStage', 'dfSvgFormulaStage', 'dfBidirConceptPills', 'langListScrollBox', 'currentLangIso', 'currentLangLabel', 'hdrMainTitle', 'tasksListBox', 'dfStemContentPane']);
const KEEP_IN_STEM = /Insert|Preset|Create|Preview/;
function norm(t) { let i = 0; return t.replace(/\s+/g, ' ').trim().replace(/\d+(?:[.,:]\d+)*/g, () => '{' + (i++) + '}'); }
const letters = (t) => (t.replace(/\{\d+\}/g, '').match(/\p{L}/gu) || []).length;
const cat = new Map();
function add(text, ctx, kind) {
  const k = norm(text); if (letters(k) < 2) return; if (/[\u0590-\u08FF]/.test(k)) return; // source must be English if (/^Deep Focus$/.test(k)) return;
  if (!cat.has(k)) cat.set(k, { contexts: new Set(), kinds: new Set() });
  cat.get(k).contexts.add(ctx); cat.get(k).kinds.add(kind);
}
const inv = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../i18n/inventory_en.json'), 'utf8'));
for (const x of inv) {
  if (EXCLUDE_WHERE.has(x.where) && !(x.where === 'dfStemContentPane' && KEEP_IN_STEM.test(x.text))) continue;
  add(x.text, x.screens.join(',') + (x.where ? '#' + x.where : ''), x.kind);
}
const app = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
for (const m of app.matchAll(/showToast\((['"`])((?:(?!\1)[^\\$]|\\.)*)\1\)/g)) add(m[2].replace(/\\'/g, "'"), 'toast', 'toast');
const ui = fs.readFileSync(path.join(web, 'modules/flashcards/flashcards_ui.js'), 'utf8');
const en = ui.match(/\n    en: \{([\s\S]*?)\n    \},/)[1];
for (const m of en.matchAll(/([A-Za-z_][A-Za-z0-9_]*): '((?:[^'\\]|\\.)*)'/g)) if (m[2]) add(m[2].replace(/\\'/g, "'"), 'flashcards:' + m[1], 'flashcards');
// Analytics Studio builds labels in JS (select options, composite lines, aria). Include its English table so the
// shared catalog covers what the reviewed DF99 analytics dictionaries leave in English.
const an = fs.readFileSync(path.join(web, 'analytics_studio.js'), 'utf8');
const anEn = an.match(/const EN=Object\.freeze\(\{([\s\S]*?)\}\);/)[1];
for (const m of anEn.matchAll(/([A-Za-z_][A-Za-z0-9_]*):'((?:[^'\\]|\\.)*)'/g)) if (m[2]) add(m[2].replace(/\\'/g, "'"), 'analytics:' + m[1], 'analytics');
for (const d of ['Study', 'Reading', 'Work', 'Sport']) add(d, 'analytics:domain', 'analytics');
// Catalog consumers whose literals never reach the runtime inventory: dfCatalogKeyText() keys,
// the starter-record sources, the RSVP default passage + quiz distractors, and the notes
// editor's English table. Missing any of these silently de-translates those surfaces.
for (const m of app.matchAll(/dfCatalogKeyText\('((?:[^'\\]|\\.)*)'/g)) {
  // These literals are already normalized catalog keys ({0} placeholders intact): add verbatim, no renorm.
  const k = m[1].replace(/\\'/g, "'"); if (letters(k) >= 2 && !/[\u0590-\u08FF]/.test(k)) {
    if (!cat.has(k)) cat.set(k, { contexts: new Set(), kinds: new Set() });
    cat.get(k).contexts.add('catalogKey'); cat.get(k).kinds.add('catalogKey');
  }
}
for (const name of ['DF_STARTER_TASK_SRC', 'DF_STARTER_NOTE_SRC']) {
  const block = app.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];'));
  if (block) for (const m of block[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) add(m[1].replace(/\\'/g, "'"), name, 'catalogKey');
}
const passage = app.match(/const DEFAULT_STUDY_PASSAGE = \[([\s\S]*?)\]\.join/);
if (passage) for (const m of passage[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) add(m[1].replace(/\\'/g, "'"), 'DEFAULT_STUDY_PASSAGE', 'catalogKey');
const dist = app.match(/const distractors = \[([^\]]*)\]/);
if (dist) for (const m of dist[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) add(m[1], 'rsvpDistractor', 'catalogKey');
const notesUi = fs.readFileSync(path.join(web, 'notes_editor_ui.js'), 'utf8');
const notesEn = notesUi.match(/en:\{([\s\S]*?)\},\s*\n    ar:/);
if (notesEn) for (const m of notesEn[1].matchAll(/([A-Za-z_][A-Za-z0-9_]*):'((?:[^'\\]|\\.)*)'/g)) if (m[2]) add(m[2].replace(/\\'/g, "'"), 'notesEditor:' + m[1], 'notesEditor');
// Visible index.html strings not bound through data-i18n* (the shared catalog is their only
// translation path): text nodes of unbound elements + placeholder/aria-label/title attributes.
const EXCLUDE_IDS = new Set(['currentLangIso', 'currentLangLabel', 'hdrMainTitle', 'sportSetCounterTxt', 'readPagesCounterTxt', 'calMonthYearTitle']);
const unescapeHtml = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const htmlDoc = fs.readFileSync(path.join(web, 'index.html'), 'utf8')
  .replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<title>[\s\S]*?<\/title>/g, '');
for (const m of htmlDoc.matchAll(/<([a-zA-Z0-9]+)([^>]*)>([^<]+)</g)) {
  if (/\bdata-i18n="/.test(m[2])) continue; const id = (m[2].match(/id="([^"]+)"/) || [])[1];
  if (EXCLUDE_IDS.has(id)) continue; add(unescapeHtml(m[3]), 'indexHtml#' + (id || m[1]), 'text');
}
for (const m of htmlDoc.matchAll(/<([a-zA-Z0-9]+)([^>]*)>/g)) {
  const id = (m[2].match(/id="([^"]+)"/) || [])[1];
  if (EXCLUDE_IDS.has(id)) continue;
  // Per-attribute binding: an aria-label is catalog-translated unless data-i18n-aria binds that attribute.
  for (const [a, bind] of [['placeholder', 'data-i18n-placeholder'], ['aria-label', 'data-i18n-aria'], ['title', 'data-i18n-title']]) {
    if (m[2].includes(bind)) continue;
    const v = m[2].match(new RegExp(a + '="([^"]+)"'));
    if (v) add(unescapeHtml(v[1]), 'indexHtml#' + (id || m[1]) + ':' + a, a);
  }
}
// The normalized English text is the stable key: a rebuild must never drop a published key
// (that would orphan its translations in every pack and misalign the runtime key hash).
const sourcePath = path.resolve(__dirname, '../../i18n/source_en.json');
if (fs.existsSync(sourcePath)) {
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(sourcePath, 'utf8')))) {
    if (!cat.has(k)) cat.set(k, { contexts: new Set([v.ctx || 'published']), kinds: new Set([v.kind || 'published']) });
    // Published ctx/kind wins: extractors re-discovering a key (e.g. starter records) must
    // not rewrite its provenance — downstream audits select key sets by ctx (closeout-2026-11-15).
    else {
      cat.get(k).contexts = new Set(String(v.ctx || 'published').split(' | '));
      cat.get(k).kinds = new Set(String(v.kind || 'published').split(','));
    }
  }
}
const out = {}; [...cat.keys()].sort().forEach((k) => { const v = cat.get(k); out[k] = { ctx: [...v.contexts].slice(0, 4).join(' | '), kind: [...v.kinds].join(',') }; });
fs.writeFileSync(path.resolve(__dirname, '../../i18n/source_en.json'), JSON.stringify(out, null, 1) + '\n');
console.log('source strings:', Object.keys(out).length, 'chars:', Object.keys(out).join('').length);
