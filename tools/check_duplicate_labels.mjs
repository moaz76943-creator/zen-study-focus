#!/usr/bin/env node
// Check pack values for duplicate labels (spaced separator)
// Works from any working directory — resolves i18n/ relative to this script.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const official = reg.languages.map(l => l.code);
const packDir = path.join(repo, 'i18n/packs');

const splitRe = /\s*[•·]\s*|\s+[-–—]\s+/;

let totalIssues = 0;
for (const code of official) {
  const packFile = path.join(packDir, code + '.json');
  if (!fs.existsSync(packFile)) continue;
  const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'));
  for (const [k, v] of Object.entries(pack.t || {})) {
    if (typeof v !== 'string' || !/[•·]|\s[-–—]\s/.test(v)) continue;
    const parts = v.split(splitRe).map(s => s.trim()).filter(Boolean);
    const allSame = parts.length > 1 && parts.every(p => p.toLowerCase() === parts[0].toLowerCase());
    if (allSame && /[A-Za-z]{3}/.test(parts[0])) {
      console.log(`Duplicate label in ${code} for key "${k}": "${v}"`);
      totalIssues++;
    }
  }
}
console.log(`Total duplicate label issues: ${totalIssues}`);
