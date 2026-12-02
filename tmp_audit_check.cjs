'use strict';
const fs = require('fs');
const path = require('path');
const repo = process.cwd();

const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const official = reg.languages;
const src = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const srcKeys = Object.keys(src);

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
const BAD_DIGITS = /[٠-٩۰-۹०-९૦-૯௦-௯౦-౯೦-೯൦-൯๐-๙໐-໙၀-၉០-៩༠-༩]/;
const HEBREW = /[\u0590-\u05FF]/;

let untranslatedCount = 0;
const offendersByLang = {};
for (const lang of official) {
  const code = lang.code;
  if (code === 'en') continue;
  const pack = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/packs', code + '.json'), 'utf8'));
  const t = pack.t || {};
  const langOffenders = [];
  for (const k of srcKeys) {
    if (t[k] !== k || !/[A-Za-z]{3}/.test(k)) continue;
    if (COGNATE_ALLOWLIST.has(k) || COGNATE_PATTERNS.some((re) => re.test(k))) continue;
    if (BAD_DIGITS.test(t[k])) langOffenders.push({ k, reason: 'BAD_DIGITS' });
    if (HEBREW.test(t[k])) langOffenders.push({ k, reason: 'HEBREW' });
    langOffenders.push({ k, reason: 'UNTRANSLATED' });
  }
  if (langOffenders.length > 0) {
    offendersByLang[code] = langOffenders;
    untranslatedCount += langOffenders.length;
  }
}

console.log('UNTRANSLATED/EN-FALLBACKS BEYOND ALLOWLIST (per language):');
for (const [code, offenders] of Object.entries(offendersByLang)) {
  const untrans = offenders.filter(o => o.reason === 'UNTRANSLATED');
  const badDigits = offenders.filter(o => o.reason === 'BAD_DIGITS');
  const hebrew = offenders.filter(o => o.reason === 'HEBREW');
  if (untrans.length) console.log(`${code} untranslated: ${untrans.map(o => o.k).join(' | ')}`);
  if (badDigits.length) console.log(`${code} BAD_DIGITS: ${badDigits.map(o => o.k).join(' | ')}`);
  if (hebrew.length) console.log(`${code} HEBREW: ${hebrew.map(o => o.k).join(' | ')}`);
}
console.log('TOTAL OFFENDERS:', untranslatedCount);
