#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve('.');
const srcMeta = JSON.parse(readFileSync(join(repo, 'i18n/source_en.json'), 'utf8'));
const srcKeys = Object.keys(srcMeta); // keys are English source strings
const reg = JSON.parse(readFileSync(join(repo, 'i18n/languages.json'), 'utf8'));

let totalMissing = 0;
const missingByLang = {};
const phProblems = {};

for (const l of reg.languages) {
  if (l.code === 'en') continue;
  const packPath = join(repo, `i18n/packs/${l.code}.json`);
  if (!existsSync(packPath)) {
    missingByLang[l.code] = srcKeys.length;
    totalMissing += srcKeys.length;
    continue;
  }
  const pack = JSON.parse(readFileSync(packPath, 'utf8'));
  const t = pack.t || {};
  let missing = 0;
  for (const k of srcKeys) {
    if (typeof t[k] !== 'string' || !t[k].trim()) missing++;
  }
  missingByLang[l.code] = missing;
  if (missing > 0) totalMissing += missing;

  const problems = [];
  for (const k of srcKeys) {
    if (typeof t[k] !== 'string' || !t[k].trim()) continue;
    const srcPh = (String(k).match(/\{\d+\}/g) || []).sort().join(',');
    const trPh = (String(t[k]).match(/\{\d+\}/g) || []).sort().join(',');
    if (srcPh !== trPh) problems.push({ key: k, src: k, tr: t[k] });
  }
  if (problems.length > 0) phProblems[l.code] = problems;
}

console.log('=== COMPREHENSIVE I18N AUDIT ===');
console.log(`Source strings (keys): ${srcKeys.length}`);
console.log(`Languages checked: ${Object.keys(missingByLang).length}`);
console.log(`Total missing keys: ${totalMissing}`);
console.log(`Languages with placeholder problems: ${Object.keys(phProblems).length}`);

if (totalMissing > 0) {
  console.log('\nLanguages with missing keys:');
  for (const [lang, count] of Object.entries(missingByLang)) {
    if (count > 0) console.log(`  ${lang}: ${count}`);
  }
}

if (Object.keys(phProblems).length > 0) {
  console.log('\nLanguages with placeholder problems:');
  for (const [lang, probs] of Object.entries(phProblems)) {
    console.log(`  ${lang}: ${probs.length} keys with placeholder mismatch`);
    for (const p of probs.slice(0, 3)) {
      console.log(`    key=${JSON.stringify(p.key).slice(0, 40)}`);
      console.log(`      tr=${JSON.stringify(p.tr).slice(0, 60)}`);
    }
  }
}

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

let totalFallbacks = 0;
const fallbacksByLang = {};
for (const l of reg.languages) {
  if (l.code === 'en') continue;
  const pack = JSON.parse(readFileSync(join(repo, `i18n/packs/${l.code}.json`), 'utf8'));
  const t = pack.t || {};
  let count = 0;
  for (const k of srcKeys) {
    if (t[k] !== k || !/[A-Za-z]{3}/.test(k)) continue;
    if (COGNATE_ALLOWLIST.has(k) || COGNATE_PATTERNS.some((re) => re.test(k))) continue;
    count++;
  }
  if (count > 0) {
    fallbacksByLang[l.code] = count;
    totalFallbacks += count;
  }
}
console.log(`\nTotal untranslated fallbacks (excluding allowlist): ${totalFallbacks}`);
if (totalFallbacks > 0) {
  console.log('Languages with untranslated fallbacks:');
  for (const [lang, count] of Object.entries(fallbacksByLang)) {
    console.log(`  ${lang}: ${count}`);
  }
}

const dupLangs = reg.languages.filter((l) => l.enName.trim().toLowerCase() === l.nativeName.trim().toLowerCase());
console.log(`\nDuplicate-name languages: ${dupLangs.map((l) => l.code).join(', ')}`);

const rtlLangs = reg.languages.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
console.log(`\nRTL languages: ${rtlLangs.join(', ')}`);

const hebrewLangs = reg.languages.filter((l) => ['he', 'iw', 'yi', 'heb'].includes(l.code));
console.log(`\nExcluded languages present: ${hebrewLangs.map((l) => l.code).join(', ') || 'none'}`);

console.log('\n=== AUDIT COMPLETE ===');
process.exit(0);