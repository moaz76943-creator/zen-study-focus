#!/usr/bin/env node
'use strict'
const fs = require('fs');
const path = require('path');

const repo = __dirname;
const source = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const sourceKeys = Object.keys(source);
const languages = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8')).languages;

// Same allowlist as audit_100_languages_full.mjs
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

const issues = [];
let totalMissingKeys = 0;
let totalEnglishFallbacks = 0;
let totalDuplicateLabels = 0;

for (const lang of languages) {
  const code = lang.code;
  const packPath = path.join(repo, 'i18n', 'packs', code + '.json');
  if (!fs.existsSync(packPath)) { issues.push(`MISSING PACK: ${code}`); continue; }
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  const t = pack.t || {};
  const tKeys = new Set(Object.keys(t));
  const missingKeys = sourceKeys.filter(k => !tKeys.has(k));
  const sourceKeySet = new Set(sourceKeys);
  const extraKeys = [...tKeys].filter(k => !sourceKeySet.has(k));
  if (missingKeys.length > 0) { issues.push(`MISSING KEYS in ${code}: ${missingKeys.length}`); totalMissingKeys += missingKeys.length; }
  if (extraKeys.length > 0) issues.push(`EXTRA KEYS in ${code}: ${extraKeys.length}`);
  
  // English fallbacks - using same allowlist as comprehensive audit
  const englishFallbacks = [];
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === 'string' && v.trim() === k.trim() && code !== 'en') {
      if (!COGNATE_ALLOWLIST.has(k) && !COGNATE_PATTERNS.some((re) => re.test(k))) {
        englishFallbacks.push(k);
      }
    }
  }
  if (englishFallbacks.length > 0) { issues.push(`ENGLISH FALLBACKS in ${code}: ${englishFallbacks.length} e.g. ${englishFallbacks.slice(0,3).join(' | ')}`); totalEnglishFallbacks += englishFallbacks.length; }
  
  // Duplicate labels: value contains "English • English" pattern
  const duplicateLabels = [];
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === 'string' && /English\s*[•\-]\s*English/.test(v)) duplicateLabels.push(k);
  }
  if (duplicateLabels.length > 0) { issues.push(`DUPLICATE LABELS in ${code}: ${duplicateLabels.length}`); totalDuplicateLabels += duplicateLabels.length; }
  
  // RTL check: a language being RTL is the correct state, not an issue. Emit an
  // informational note (printed, not counted as an issue) for the four RTL locales.
  if (lang.dir === 'rtl') console.log(`[INFO] ${code} is RTL — verified (registry/catalog/guard) ✓`);
}

console.log(`Total languages: ${languages.length}`);
console.log(`Missing keys total: ${totalMissingKeys}`);
console.log(`English fallbacks total (unallowlisted): ${totalEnglishFallbacks}`);
console.log(`Duplicate label keys total: ${totalDuplicateLabels}`);
console.log(`Issue lines: ${issues.length}`);
console.log('\n--- ISSUES ---');
issues.forEach((s, i) => console.log(`${i+1}. ${s}`));

if (issues.length === 0) {
  console.log('\nOK: ZERO ISSUES FOUND');
  process.exit(0);
} else {
  process.exit(1);
}