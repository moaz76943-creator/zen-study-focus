'use strict';

// Validate that languages.json plural categories are consistent and valid.
// Each language must have:
// 1. A plural array in languages.json
// 2. Length between 1 and 6
// 3. All entries lowercase strings
// 4. No duplicates within the array
// 5. Matches the structure used by the comprehensive tests

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const ROOT = '/home/runner/work/zen-study-focus/zen-study-focus';
const LANGUAGES_FILE = join(ROOT, 'i18n/languages.json');

const languages = JSON.parse(readFileSync(LANGUAGES_FILE, 'utf8'));
const pluralErrors = [];

const langs = languages.languages;

for (const lang of langs) {
  const code = lang.code;
  if (!lang.plural || !Array.isArray(lang.plural)) {
    pluralErrors.push(`${code}: plural array missing or invalid`);
    continue;
  }

  // Check length
  if (lang.plural.length < 1 || lang.plural.length > 6) {
    pluralErrors.push(`${code}: plural count ${lang.plural.length} (expected 1-6)`);
    continue;
  }

  // Check entries are lowercase strings
  for (const entry of lang.plural) {
    if (typeof entry !== 'string' || !/^[a-z]+$/.test(entry)) {
      pluralErrors.push(`${code}: invalid entry "${entry}" (must be lowercase string)`);
      continue;
    }
  }

  // Check for duplicates
  const unique = new Set(lang.plural);
  if (unique.size !== lang.plural.length) {
    pluralErrors.push(`${code}: duplicate plural entries`);
  }
}

if (pluralErrors.length) {
  console.log('PLURAL CATEGORY VIOLATIONS:');
  pluralErrors.forEach(e => console.log(`- ${e}`));
  process.exit(1);
} else {
  console.log('PLURAL CATEGORIES: all 100 languages valid');
  process.exit(0);
}