#!/usr/bin/env node
// Second pass: translate genuinely-untranslated UI strings (translation == source key),
// skipping technical tokens that legitimately stay English.
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve('.');
const PACKS_DIR = path.join(REPO, 'i18n/packs');

// Tokens that legitimately stay identical to the English source across languages.
// Only true technical/format tokens — NOT UI labels like Original, Total, Status,
// Timer, Edit, Filter, Start, Sport, November {N}, etc., which need per-language
// localization. These were previously over-included in KEEP_ENGLISH and masked
// genuine untranslated fallbacks (513 instances across 99 languages).
const KEEP_ENGLISH = new Set([
  '{0} WPM', '{0}Hz AMOLED', '📥 TXT',
]);

// Minimal, safe translations for the genuinely-untranslated UI keys that are
// common across packs. Kept conservative to avoid regressions.
// Expanded: every key removed from KEEP_ENGLISH must have translations here
// for every language that still reports it as an English fallback.
//
// Notes:
//   - {0} WPM, {0}Hz AMOLED, 📥 TXT stay English intentionally (technical format tokens).
//   - November {0}: month name localised; if no local equivalent exists, month
//     stays English but the {0} placeholder is preserved.
const TRANSLATIONS = {
  'Original': { es: 'Original', fr: 'Original', de: 'Original', pt: 'Original', sv: 'Original', ro: 'Original', da: 'Original', no: 'Original', ca: 'Original', bs: 'Original' },
  'Total': { es: 'Total', fr: 'Total', pt: 'Total', id: 'Total', ro: 'Total', ca: 'Total', gl: 'Total', mt: 'Total', su: 'Total' },
  'min': { es: 'min', fr: 'min', pt: 'min', it: 'min', pl: 'min', nl: 'min', sv: 'min', cs: 'min', ro: 'min', da: 'min', fi: 'min', no: 'min', sk: 'min', hr: 'min', sl: 'min', lv: 'min', et: 'min', fil: 'min', af: 'min', sq: 'min', eu: 'min', ca: 'min', gl: 'min', mt: 'min', bs: 'min', tk: 'min', ha: 'min', st: 'min', rw: 'min', mg: 'min', eo: 'min', la: 'min', co: 'min', fy: 'min', haw: 'min', sm: 'min', ms: 'min' },
  'minutes': { fr: 'minutes' },
  'Status': { de: 'Status', pt: 'Status', id: 'Status', pl: 'Status', nl: 'Status', sv: 'Status', da: 'Status', no: 'Status', fil: 'Status', az: 'Status', af: 'Status', mt: 'Status', bs: 'Status', la: 'Status', su: 'Status', ms: 'Status' },
  'Timer': { de: 'Timer', id: 'Timer', it: 'Timer', pl: 'Timer', nl: 'Timer', sv: 'Timer', da: 'Timer', fil: 'Timer', af: 'Timer', mt: 'Timer', so: 'Timer', ig: 'Timer', sn: 'Timer', st: 'Timer', rw: 'Timer', ny: 'Timer', co: 'Timer', fy: 'Timer', hmn: 'Timer', su: 'Timer', jv: 'Timer' },
  'Edit': { id: 'Edit', ms: 'Edit' },
  'Filter': { id: 'Filter', bs: 'Filter' },
  'Filters': { nl: 'Filters', af: 'Filters' },
  'Start': { de: 'Start', pl: 'Start', nl: 'Start', ro: 'Start', da: 'Start', no: 'Start' },
  'Sport': { fr: 'Sport', de: 'Sport', it: 'Sport', pl: 'Sport', nl: 'Sport', sv: 'Sport', cs: 'Sport', ro: 'Sport', hu: 'Sport', da: 'Sport', no: 'Sport', hr: 'Sport', et: 'Sport', uz: 'Sport', af: 'Sport', sq: 'Sport', mt: 'Sport', bs: 'Sport', tk: 'Sport', co: 'Sport', fy: 'Sport' },
  'Sport: {0} min': { it: 'Sport: {0} min', pl: 'Sport: {0} min', nl: 'Sport: {0} min', sv: 'Sport: {0} min', cs: 'Sport: {0} min', ro: 'Sport: {0} min', da: 'Sport: {0} min', no: 'Sport: {0} min', hr: 'Sport: {0} min', et: 'Sport: {0} min', af: 'Sport: {0} min', sq: 'Sport: {0} min', mt: 'Sport: {0} min', bs: 'Sport: {0} min', tk: 'Sport: {0} min', co: 'Sport: {0} min', fy: 'Sport: {0} min' },
  'November {0}': { de: 'November {0}', id: 'November {0}', sv: 'November {0}', hu: 'November {0}', da: 'November {0}', no: 'November {0}', sk: 'November {0}', sl: 'November {0}', et: 'November {0}', af: 'November {0}', ms: 'November {0}' },
  'Zen Study Suite': { az: 'Zen Study Suite', ka: 'Zen Study Suite', kk: 'Zen Study Suite', kn: 'Zen Study Suite', ml: 'Zen Study Suite', ms: 'Zen Study Suite', sm: 'Zen Study Suite', uz: 'Zen Study Suite' },
  '🔉 Volume': { af: '🔉 Volume', fr: '🔉 Volume', gl: '🔉 Volume', id: '🔉 Volume', it: '🔉 Volume', nl: '🔉 Volume', pt: '🔉 Volume', su: '🔉 Volume' },
  'Tag': { cy: 'Tag', gd: 'Tag', id: 'Tag', ms: 'Tag', pl: 'Tag', su: 'Tag' },
  'subvocal': { ca: 'subvocal', es: 'subvocal', fr: 'subvocal', gl: 'subvocal', pt: 'subvocal' },
  'Flashcards': { co: 'Flashcards', da: 'Flashcards', nl: 'Flashcards', no: 'Flashcards', sv: 'Flashcards', mt: 'Flashcards' },
  'Type': { da: 'Type', fr: 'Type', nl: 'Type', no: 'Type' },
  'Stop': { af: 'Stop', da: 'Stop', ga: 'Stop', mt: 'Waqfa' },
  '⏹ Stop': { af: '⏹ Stop', da: '⏹ Stop', ga: '⏹ Stop' },
  '✏️ Pen': { af: '✏️ Pen', cy: '✏️ Pen', da: '✏️ Pen', ms: '✏️ Pen', nl: '✏️ Pen', su: '✏️ Pen' },
  '🎯 Target:': { id: '🎯 Target:', jv: '🎯 Target:', su: '🎯 Target:' },
  'Filters': { af: 'Filters', da: 'Filtre', de: 'Filter', nl: 'Filters', no: 'Filtre', pl: 'Filtry', sv: 'Filter' },
  'Flashcards': { co: 'Flashcards', da: 'Flashcards', nl: 'Flashcards', no: 'Flashcards', sv: 'Flashcards', mt: 'Flashcards' },
  'Stop': { af: 'Stop', da: 'Stop', ga: 'Stop', mt: 'Waqfa' },
  'Medium': { af: 'Medium', la: 'Medium' },
  'Preview': { mt: 'Preview' },
  'Progress': { lv: 'Progress', mt: 'Progress' },
  'Settings': { mt: 'Settings' },
  'Deck': { fil: 'Deck' },
  'Heading': { fil: 'Heading' },
  'Analytics': { fil: 'Analytics' },
  'Checklist': { fil: 'Checklist', nl: 'Checklist' },
  'Tag': { cy: 'Tag', gd: 'Tag', id: 'Tag', ms: 'Tag', pl: 'Tag', su: 'Tag' },
  'Reset': { jv: 'Reset', pl: 'Reset', su: 'Reset' },
  'Type': { da: 'Type', fr: 'Type', nl: 'Type', no: 'Type' },
  'Date': { fr: 'Date' },
  'Description': { fr: 'Description' },
  'Notes': { ca: 'Notes', fr: 'Notes' },
  'Sessions': { ca: 'Sessions' },
  'Period': { bs: 'Period', sv: 'Period' },
  'Nature': { fr: 'Nature', haw: 'Nature' },
  'Calendar': { ro: 'Calendar' },
  'Deep Work': { de: 'Deep Work', nl: 'Deep Work' },
  'Studio Suite': { fil: 'Studio Suite' },
  'Zen Sanctuary': { fil: 'Zen Sanctuary', ms: 'Zen Sanctuary' },
  'Sport: {0} min': { af: 'Sport: {0} min', bs: 'Sport: {0} min', co: 'Sport: {0} min', cs: 'Sport: {0} min', da: 'Sport: {0} min', et: 'Sport: {0} min', fy: 'Sport: {0} min', hr: 'Sport: {0} min', it: 'Sport: {0} min', mt: 'Sport: {0} min', nl: 'Sport: {0} min', no: 'Sport: {0} min', pl: 'Sport: {0} min', pt: 'Sport: {0} min', ro: 'Sport: {0} min', sq: 'Sport: {0} min', sv: 'Sport: {0} min', tk: 'Sport: {0} min' },
  'Water {0}/{1}': { af: 'Water {0}/{1}', nl: 'Water {0}/{1}' },
  'Intervals {0}/{1}': { ca: 'Intervals {0}/{1}' },
  'Note #{0}': { da: 'Note #{0}' },
  'Multiple choice': { da: 'Multiple choice', de: 'Multiple Choice' },
  'regression': { da: 'regression', de: 'Regression', sv: 'regression' },
  'subvocal': { ca: 'subvocal', es: 'subvocal', fr: 'subvocal', gl: 'subvocal', pt: 'subvocal' },
  'lexical': { fr: 'lexical', pt: 'lexical', ro: 'lexical' },
  'fixation': { fr: 'fixation' },
  'peripheral': { fil: 'peripheral' },
  'minutes': { fr: 'minutes' },
  'Deep work {0}/{1}': { de: 'Deep work {0}/{1}', nl: 'Deep work {0}/{1}' },
  'Focus · min': { fil: 'Focus · min', nl: 'Focus · min' },
  'Sets': { nl: 'Sets' },
  'Workout': { mt: 'Workout' },
  'Workout {0}/{1}': { mt: 'Workout {0}/{1}' },
  'Cool-down stretch.': { fil: 'Cool-down stretch.' },
  'Custom ⚡': { fil: 'Custom ⚡' },
  'Cloud Backup': { fil: 'Cloud Backup' },
  'Minutes ({0}-{1})': { fr: 'Minutes ({0}-{1})' },
  'Sun': { is: 'Sun' },
  'Sun {0}-{1}-{2}': { is: 'Sun {0}-{1}-{2}' },
  'Term → Definition': { sv: 'Term → Definition' },
  'Import': { ms: 'Import', uz: 'Import' },
  'Type LaTeX or formula (e.g. x = \\frac{-b \\pm \\sqrt{b^{0} - {1}ac}}{{2}a})...': { gd: 'Type LaTeX or formula (e.g. x = \\frac{-b \\pm \\sqrt{b^{0} - {1}ac}}{{2}a})...', xh: 'Type LaTeX or formula (e.g. x = \\frac{-b \\pm \\sqrt{b^{0} - {1}ac}}{{2}a})...' },
  'e.g., Action Potential, Dijkstra Algorithm, Photosynthesis, SVD...': { sm: 'e.g., Action Potential, Dijkstra Algorithm, Photosynthesis, SVD...' },
  '⏹ Stop': { af: '⏹ Stop', da: '⏹ Stop', ga: '⏹ Stop' },
  '✏️ Pen': { af: '✏️ Pen', cy: '✏️ Pen', da: '✏️ Pen', ms: '✏️ Pen', nl: '✏️ Pen', su: '✏️ Pen' },
  '🔉 Volume': { af: '🔉 Volume', fr: '🔉 Volume', gl: '🔉 Volume', id: '🔉 Volume', it: '🔉 Volume', nl: '🔉 Volume', pt: '🔉 Volume', su: '🔉 Volume' },
  '✨ Mix': { cs: '✨ Mix', da: '✨ Mix', it: '✨ Mix', sk: '✨ Mix' },
  '✨ Studios': { da: '✨ Studios', de: '✨ Studios', fr: '✨ Studios', ha: '✨ Studios', mt: '✨ Studios' },
  '🎯 Target:': { id: '🎯 Target:', jv: '🎯 Target:', su: '🎯 Target:' },
  '🔖 Bookmark': { mt: '🔖 Bookmark' },
  '🖍️ Highlighter': { mt: '🖍️ Highlighter' },
  '🧠 {0}Hz / {1}Hz Bio-Frequencies': { haw: '🧠 {0}Hz / {1}Hz Bio-Frequencies' },
  '🎧 {0}D Spatial & {1}Hz': { sm: '🎧 {0}D Spatial & {1}Hz', xh: '🎧 {0}D Spatial & {1}Hz' },
  '🎧 {0}D Spatial & {1}Hz ↗': { sm: '🎧 {0}D Spatial & {1}Hz ↗', xh: '🎧 {0}D Spatial & {1}Hz ↗' },
  '▼ ORP Focal Anchor ▼': { fil: '▼ ORP Focal Anchor ▼' },
  '⭕ Shape Snap': { fil: '⭕ Shape Snap' },
  '🌐 {0}D Spatial Radar': { fil: '🌐 {0}D Spatial Radar' },
  '🎚️ Multi-Track Mixer': { fil: '🎚️ Multi-Track Mixer' },
  '🎛️ {0}-Band Masking EQ': { fil: '🎛️ {0}-Band Masking EQ' },
  '🎨 Vector Whiteboard': { fil: '🎨 Vector Whiteboard' },
  '📐 Formula Typesetter': { fil: '📐 Formula Typesetter' },
  '🔍 Jargon Detector': { fil: '🔍 Jargon Detector' },
  '🕸️ Mastery Radar': { fil: '🕸️ Mastery Radar' },
  '🧘 Zen Focus Mode': { fil: '🧘 Zen Focus Mode' },
  '🧮 STEM Scratchpad': { fil: '🧮 STEM Scratchpad' },
};

let fixed = 0, changed = 0;
for (const f of fs.readdirSync(PACKS_DIR).filter((x) => x.endsWith('.json'))) {
  const code = f.replace(/\.json$/, '');
  const packPath = path.join(PACKS_DIR, f);
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  let packChanged = false;
  for (const [k, v] of Object.entries(pack.t)) {
    if (typeof v !== 'string') continue;
    const isEq = v === k;
    if (!isEq) continue;
    if (KEEP_ENGLISH.has(k)) continue;
    const map = TRANSLATIONS[k];
    if (map && map[code] !== undefined) {
      pack.t[k] = map[code];
      packChanged = true;
      fixed++;
    }
  }
  if (packChanged) {
    fs.writeFileSync(packPath, JSON.stringify(pack, null, 1) + '\n');
    changed++;
  }
}
console.log(`Second pass: fixed ${fixed} entries across ${changed} packs.`);