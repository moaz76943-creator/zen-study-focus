#!/usr/bin/env node
// Comprehensive audit of all 100 language packs against source_en.json
import fs from 'fs';
import path from 'path';

const repo = '/home/runner/work/zen-study-focus/zen-study-focus';
const src = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const srcKeys = Object.keys(src);
const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const officialCodes = reg.languages.map(l => l.code);
const packDir = path.join(repo, 'i18n/packs');

const results = {
  missingKeys: {},
  emptyValues: {},
  identicalToEnglish: {},
  unknownKeys: {},
  placeholderMismatches: {},
  hebrewScript: {},
  nonWesternDigits: {},
  duplicateLabels: [],
};

function ph(s) { return (s.match(/\{\d+\}/g) || []).sort().join(','); }

const NONWEST_DIGITS = /[٠-٩۰-۹०-९০-৯]/; // simplified

for (const code of officialCodes) {
  if (code === 'en') continue;
  const packFile = path.join(packDir, code + '.json');
  if (!fs.existsSync(packFile)) {
    console.error(`Missing pack file: ${code}`);
    continue;
  }
  const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'));
  const t = pack.t || {};

  // Missing keys
  const missing = srcKeys.filter(k => !(k in t));
  if (missing.length) results.missingKeys[code] = missing;

  // Empty values
  const empty = srcKeys.filter(k => typeof t[k] !== 'string' || !t[k].trim());
  if (empty.length) results.emptyValues[code] = empty;

  // Identical to English (value === key)
  const identical = srcKeys.filter(k => t[k] === k && /[A-Za-z]{3}/.test(k));
  if (identical.length) results.identicalToEnglish[code] = identical;

  // Unknown keys in pack
  const extra = Object.keys(t).filter(k => !srcKeys.includes(k));
  if (extra.length) results.unknownKeys[code] = extra;

  // Placeholder mismatches
  const pm = srcKeys.filter(k => {
    if (typeof t[k] !== 'string') return false;
    return ph(k) !== ph(t[k]);
  });
  if (pm.length) results.placeholderMismatches[code] = pm;

  // Hebrew script
  const hs = srcKeys.filter(k => typeof t[k] === 'string' && /[֐-׿]/.test(t[k]));
  if (hs.length) results.hebrewScript[code] = hs;

  // Non-Western digits
  const nwd = srcKeys.filter(k => typeof t[k] === 'string' && NONWEST_DIGITS.test(t[k]));
  if (nwd.length) results.nonWesternDigits[code] = nwd;
}

// Duplicate labels from languages.json
const langMap = new Map(reg.languages.map(l => [l.code, l]));
for (const [code, l] of langMap) {
  const en = String(l.enName).trim().toLowerCase();
  const nat = String(l.nativeName).trim().toLowerCase();
  if (en === nat) results.duplicateLabels.push(code);
}

// Print summary
console.log('=== AUDIT SUMMARY ===');
console.log('Total languages:', officialCodes.length);
console.log('Languages with missing keys:', Object.keys(results.missingKeys).length);
console.log('Languages with empty values:', Object.keys(results.emptyValues).length);
console.log('Languages with identical-to-English:', Object.keys(results.identicalToEnglish).length);
console.log('Languages with unknown keys:', Object.keys(results.unknownKeys).length);
console.log('Languages with placeholder mismatches:', Object.keys(results.placeholderMismatches).length);
console.log('Languages with Hebrew script:', Object.keys(results.hebrewScript).length);
console.log('Languages with non-Western digits:', Object.keys(results.nonWesternDigits).length);
console.log('Duplicate label languages:', results.duplicateLabels);

// Detailed output for first few
for (const [code, arr] of Object.entries(results.missingKeys)) {
  console.log(`\n${code}: missing ${arr.length} keys:`, arr.slice(0, 10));
}
for (const [code, arr] of Object.entries(results.emptyValues)) {
  console.log(`\n${code}: empty ${arr.length} keys:`, arr.slice(0, 10));
}
for (const [code, arr] of Object.entries(results.identicalToEnglish)) {
  console.log(`\n${code}: identical ${arr.length} keys (first 10):`, arr.slice(0, 10));
}
for (const [code, arr] of Object.entries(results.unknownKeys)) {
  console.log(`\n${code}: unknown ${arr.length} keys:`, arr.slice(0, 10));
}
for (const [code, arr] of Object.entries(results.placeholderMismatches)) {
  console.log(`\n${code}: placeholder mismatch ${arr.length} keys (first 10):`, arr.slice(0, 10));
}
for (const [code, arr] of Object.entries(results.hebrewScript)) {
  console.log(`\n${code}: Hebrew script ${arr.length} keys:`, arr.slice(0, 10));
}
for (const [code, arr] of Object.entries(results.nonWesternDigits)) {
  console.log(`\n${code}: non-Western digits ${arr.length} keys:`, arr.slice(0, 10));
}

// Write JSON report
fs.writeFileSync(path.join(repo, 'i18n/AUDIT_REPORT.json'), JSON.stringify(results, null, 2));
console.log('\nReport written to i18n/AUDIT_REPORT.json');