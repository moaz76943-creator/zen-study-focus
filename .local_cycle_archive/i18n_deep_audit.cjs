#!/usr/bin/env node
'use strict';
const fs = require('fs');
const src = JSON.parse(fs.readFileSync('i18n/source_en.json', 'utf8'));
const langs = JSON.parse(fs.readFileSync('i18n/languages.json', 'utf8')).languages;
const allow = new Set([
  'Analytics','Calendar','Checklist','Cool-down stretch.','Custom ⚡','Date','Deck','Deep Work','Deep work {0}/{1}','Description','Edit','Filter','Filters','Flashcards','Focus · min','Heading','Import','Intervals {0}/{1}','Medium','Minutes ({0}-{1})','Multiple choice','Nature','Note #{0}','Notes','November {0}','Original','Period','Preview','Progress','Reset','Sessions','Sets','Settings','Sport','Sport: {0} min','Start','Status','Stop','Studio Suite','Sun','Sun {0}-{1}-{2}','Tag','Term → Definition','Timer','Total','Type','Water {0}/{1}','Workout','Workout {0}/{1}','Zen Sanctuary','Zen Study Suite','e.g., Action Potential, Dijkstra Algorithm, Photosynthesis, SVD...','fixation','lexical','min','minutes','peripheral','regression','subvocal','{0} WPM','{0}Hz AMOLED','⏹ Stop','✏️ Pen','✨ Mix','✨ Studios','🎧 {0}D Spatial & {1}Hz','🎧 {0}D Spatial & {1}Hz ↗','🎯 Target:','📥 TXT','🔉 Volume','🔖 Bookmark','🖍️ Highlighter','🧠 {0}Hz / {1}Hz Bio-Frequencies'
]);
const pats = [/^Type LaTeX or formula \(e\.g\./];
let total = 0;
for (const l of langs) {
  if (l.code === 'en') continue;
  const t = JSON.parse(fs.readFileSync('i18n/packs/' + l.code + '.json', 'utf8')).t || {};
  const un = [];
  for (const k of Object.keys(src)) {
    if (typeof t[k] === 'string' && t[k] === k && !allow.has(k) && !pats.some(r => r.test(k))) un.push(k);
  }
  if (un.length) { total += un.length; console.log(l.code + ': ' + un.length + ' e.g. ' + JSON.stringify(un.slice(0, 5))); }
}
console.log('TOTAL untranslated (raw, excluding allowlist/patterns):', total);