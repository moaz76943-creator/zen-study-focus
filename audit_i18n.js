#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');

const repo = __dirname;
const source = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const sourceKeys = new Set(Object.keys(source));
const languages = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8')).languages;

const issues = [];
let totalEnglishFallbacks = 0;
let totalMissingKeys = 0;

for (const lang of languages) {
  const code = lang.code;
  const packPath = path.join(repo, 'i18n', 'packs', code + '.json');
  if (!fs.existsSync(packPath)) { issues.push(`MISSING PACK: ${code}`); continue; }
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  const t = pack.t || {};
  const tKeys = new Set(Object.keys(t));
  const missingKeys = [...sourceKeys].filter(k => !tKeys.has(k));
  const extraKeys = [...tKeys].filter(k => !sourceKeys.has(k));
  if (missingKeys.length > 0) { issues.push(`MISSING KEYS in ${code}: ${missingKeys.length}`); totalMissingKeys += missingKeys.length; }
  if (extraKeys.length > 0) issues.push(`EXTRA KEYS in ${code}: ${extraKeys.length}`);
  const englishFallbacks = [];
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === 'string' && v.trim() === k.trim()) englishFallbacks.push(k);
  }
  if (englishFallbacks.length > 0) { issues.push(`ENGLISH FALLBACKS in ${code}: ${englishFallbacks.length} e.g. ${englishFallbacks.slice(0,3).join(' | ')}`); totalEnglishFallbacks += englishFallbacks.length; }
  // Duplicate labels
  const duplicateLabels = [];
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === 'string' && /English\s*[•\-]\s*English/.test(v)) duplicateLabels.push(k);
  }
  if (duplicateLabels.length > 0) issues.push(`DUPLICATE LABELS in ${code}: ${duplicateLabels.length}`);
  if (lang.dir === 'rtl') issues.push(`[RTL] ${code} is RTL - manual alignment check`);
}

console.log(`Total languages: ${languages.length}`);
console.log(`Missing keys total: ${totalMissingKeys}`);
console.log(`English fallbacks total: ${totalEnglishFallbacks}`);
console.log(`Issue lines: ${issues.length}`);
console.log('\n--- ISSUES ---');
issues.forEach((s, i) => console.log(`${i+1}. ${s}`));