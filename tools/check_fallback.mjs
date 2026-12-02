#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve('.');
const srcMeta = JSON.parse(readFileSync(join(repo, 'i18n/source_en.json'), 'utf8'));
const srcKeys = Object.keys(srcMeta);
const reg = JSON.parse(readFileSync(join(repo, 'i18n/languages.json'), 'utf8'));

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

for (const code of ['fr', 'de', 'nl', 'fil', 'es', 'ar', 'fa', 'ps', 'ur', 'ja', 'zh']) {
  const l = reg.languages.find((x) => x.code === code);
  const pack = JSON.parse(readFileSync(join(repo, `i18n/packs/${l.code}.json`), 'utf8'));
  const t = pack.t || {};
  let fallbacks = [];
  for (const k of srcKeys) {
    if (t[k] !== k || !/[A-Za-z]{3}/.test(k)) continue;
    if (COGNATE_ALLOWLIST.has(k) || COGNATE_PATTERNS.some((re) => re.test(k))) continue;
    fallbacks.push(k);
  }
  console.log(`${code}: ${fallbacks.length} untranslated fallbacks`);
  for (const k of fallbacks.slice(0, 5)) console.log(`  - ${k}`);
}
process.exit(0);
