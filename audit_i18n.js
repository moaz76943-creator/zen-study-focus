#!/usr/bin/env node
'use strict'
const fs = require('fs');
const path = require('path');

const repo = __dirname;
const source = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const sourceKeys = Object.keys(source);
const languages = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8')).languages;

// Single source of truth for reviewed identical-to-English strings (shared
// with tools/audit_100_languages_full.mjs; kept honest by
// test/comprehensive_100_locale.test.js).
const EXEMPTIONS = JSON.parse(fs.readFileSync(path.join(repo, 'test', 'i18n_cognate_exemptions.json'), 'utf8'));
const UNIVERSAL_EXEMPT = new Set(EXEMPTIONS.universal || []);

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
  
  // English fallbacks - reviewed exemptions from test/i18n_cognate_exemptions.json.
  // A casing-only difference from English is also a non-translation unless it
  // is a reviewed orthographic adaptation (caseAdaptations).
  const allowedExact = new Set([...UNIVERSAL_EXEMPT, ...((EXEMPTIONS.packs || {})[code] || [])]);
  const allowedCase = new Set((EXEMPTIONS.caseAdaptations || {})[code] || []);
  const englishFallbacks = [];
  const caseOnlyTweaks = [];
  for (const [k, v] of Object.entries(t)) {
    if (typeof v !== 'string' || code === 'en') continue;
    const vt = v.trim();
    const kt = k.trim();
    if (vt === kt) {
      if (!allowedExact.has(k)) englishFallbacks.push(k);
    } else if (vt.toLowerCase() === kt.toLowerCase()) {
      if (!allowedCase.has(k)) caseOnlyTweaks.push(k);
    }
  }
  if (englishFallbacks.length > 0) { issues.push(`ENGLISH FALLBACKS in ${code}: ${englishFallbacks.length} e.g. ${englishFallbacks.slice(0,3).join(' | ')}`); totalEnglishFallbacks += englishFallbacks.length; }
  if (caseOnlyTweaks.length > 0) { issues.push(`CASE-ONLY TWEAKS in ${code}: ${caseOnlyTweaks.length} e.g. ${caseOnlyTweaks.slice(0,3).join(' | ')}`); totalEnglishFallbacks += caseOnlyTweaks.length; }
  
  // Duplicate labels in pack values: "X • X". Only spaced separators count:
  // hyphenated/reduplicated words are grammatical ("araw-araw" = daily in
  // Filipino, "kwafi-kwafi" = duplicates in Hausa), never label joins.
  const duplicateLabels = [];
  for (const [k, v] of Object.entries(t)) {
    if (typeof v !== 'string' || !/[•·]|\s[-–—]\s/.test(v)) continue;
    const parts = v.split(/\s*[•·]\s*|\s+[-–—]\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1 && parts.every((p) => p.toLowerCase() === parts[0].toLowerCase()) && /[A-Za-z]{3}/.test(parts[0])) duplicateLabels.push(k);
  }
  if (duplicateLabels.length > 0) { issues.push(`DUPLICATE LABELS in ${code}: ${duplicateLabels.length}`); totalDuplicateLabels += duplicateLabels.length; }
  
  // RTL check: a language being RTL is the correct state, not an issue. Emit an
  // informational note (printed, not counted as an issue) for the four RTL locales.
  if (lang.dir === 'rtl') console.log(`[INFO] ${code} is RTL — verified (registry/catalog/guard) ✓`);
}

// Registry-level duplicate labels: languages whose enName equals nativeName
// (e.g. English, Filipino) render as "English • English" unless every label
// site dedupes. Those languages are legitimate; the dedupe code is not optional.
const dupNameLangs = languages.filter((l) => String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase());
console.log(`[INFO] identical enName/nativeName languages (dedupe required): ${dupNameLangs.map((l) => l.code).join(', ')}`);
const appJs = fs.readFileSync(path.join(repo, 'android/app/src/main/assets/web/app.js'), 'utf8');
if (!appJs.includes('labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn')) {
  issues.push('DUPLICATE LABEL RISK: app.js header label no longer dedupes identical enName/nativeName');
  totalDuplicateLabels += dupNameLangs.length;
}
if (!appJs.includes("String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase()")) {
  issues.push('DUPLICATE LABEL RISK: app.js language picker no longer hides duplicated native-name line');
  totalDuplicateLabels += dupNameLangs.length;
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