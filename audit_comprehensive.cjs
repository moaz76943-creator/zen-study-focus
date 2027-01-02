#!/usr/bin/env node
'use strict';
// Comprehensive 100-language audit - check every category
const fs = require('fs');
const path = require('path');
const repo = __dirname;

const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const src = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const sourceKeys = Object.keys(src);
const enPack = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/packs/en.json'), 'utf8'));

const issues = [];
const exemptions = JSON.parse(fs.readFileSync(path.join(repo, 'test/i18n_cognate_exemptions.json'), 'utf8'));
const UNIVERSAL = new Set(exemptions.universal);

// 1. Check each pack: missing keys, extra keys, untranslated fallbacks (beyond exemptions)
for (const lang of reg.languages) {
  const code = lang.code;
  if (code === 'en') continue;
  const packPath = path.join(repo, 'i18n/packs', code + '.json');
  if (!fs.existsSync(packPath)) { issues.push(`${code}: missing pack file`); continue; }
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  const t = pack.t || {};
  
  // Missing keys
  const missing = sourceKeys.filter(k => !(k in t));
  if (missing.length) issues.push(`${code}: ${missing.length} missing keys: ${missing.slice(0,5).join(', ')}`);
  
  // Extra keys
  const extra = Object.keys(t).filter(k => !(k in src));
  if (extra.length) issues.push(`${code}: ${extra.length} extra keys: ${extra.slice(0,5).join(', ')}`);
  
  // Untranslated fallbacks
  const allowed = new Set([...UNIVERSAL, ...(exemptions.packs && exemptions.packs[code] || [])]);
  for (const [k, v] of Object.entries(t)) {
    if (v === enPack.t[k]) {
      if (!allowed.has(k)) {
        issues.push(`${code}: untranslated fallback for key "${k}"`);
      }
    }
  }
}

// 2. Duplicate labels: "X • X", "X - X", "X · X", "X — X"
for (const lang of reg.languages) {
  const code = lang.code;
  const packPath = path.join(repo, 'i18n/packs', code + '.json');
  if (!fs.existsSync(packPath)) continue;
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  for (const [k, v] of Object.entries(pack.t || {})) {
    // Check for patterns like "X • X"
    const parts = v.split('•').map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      // check if all parts are the same (case-insensitive)
      const first = parts[0].toLowerCase();
      if (parts.every(p => p.toLowerCase() === first)) {
        issues.push(`${code}: duplicate label "X • X" in key "${k}" value "${v}"`);
      }
    }
    // Check for "X - X"
    const dashParts = v.split(/\s+[-–—]\s+/).map(s => s.trim()).filter(Boolean);
    if (dashParts.length > 1) {
      const first = dashParts[0].toLowerCase();
      if (dashParts.every(p => p.toLowerCase() === first)) {
        issues.push(`${code}: duplicate label "X - X" in key "${k}" value "${v}"`);
      }
    }
  }
}

// 3. Check enName vs nativeName duplicates in language list
for (const lang of reg.languages) {
  if (String(lang.enName).trim().toLowerCase() === String(lang.nativeName).trim().toLowerCase()) {
    // This is a known duplicate-name language (legitimate)
  }
}

// 4. RTL alignment: check CSS for hardcoded direction issues
const web = path.join(repo, 'android/app/src/main/assets/web');
const cssFiles = [];
function walkDir(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walkDir(p);
    else if (f.endsWith('.css')) cssFiles.push(p);
  }
}
walkDir(web);
for (const f of cssFiles) {
  const css = fs.readFileSync(f, 'utf8');
  // Check for hardcoded physical direction rules in RTL context
  const m = css.match(/dir="rtl"\s*\{(?:[^}]*direction\s*:\s*rtl[^}]*)?\}/g);
  if (m) {
    for (const block of m) {
      if (/(^|;)\s*text-align\s*:\s*(right|left)/.test(block)) {
        issues.push(`${f}: RTL block has hardcoded text-align: ${block}`);
      }
    }
  }
}

// 5. Check RTL packs contain Arabic-script (except universal tokens)
const RTL_CODES = ['ar', 'fa', 'ps', 'ur'];
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﹰ-﻿]/;
for (const code of RTL_CODES) {
  const pack = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/packs', code + '.json'), 'utf8'));
  for (const [k, v] of Object.entries(pack.t || {})) {
    if (UNIVERSAL.has(k)) continue;
    if (!ARABIC.test(v)) {
      issues.push(`${code}: key "${k}" has no Arabic-script text`);
    }
  }
}

console.log('=== Comprehensive 100-language Audit ===');
console.log(`Total languages: ${reg.languages.length}`);
if (issues.length === 0) {
  console.log('ZERO ISSUES');
} else {
  console.log(`${issues.length} issues:`);
  for (const issue of issues) console.log('  - ' + issue);
}
