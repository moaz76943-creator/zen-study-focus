'use strict';

// Store metadata consistency: every Play locale dir has the three required
// files, non-empty; non-en locales keep localized title/short; the major
// store locales also keep a localized full_description (no English fallback).

const { readdirSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const ROOT = join(__dirname, '..');
const BASE = join(ROOT, 'store_metadata');

const FILES = ['title.txt', 'short_description.txt', 'full_description.txt'];
const MAJORS = new Set([
  'ar', 'de-DE', 'es-419', 'es-ES', 'fr-FR', 'ja-JP', 'pt-BR',
  'ru-RU', 'tr-TR'
]);

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failures.push({ name, message: err.message });
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function read(loc, f) {
  const p = join(BASE, loc, f);
  assert(existsSync(p), `store ${loc} missing ${f}`);
  const v = readFileSync(p, 'utf8').trim();
  assert(v.length > 0, `store ${loc} ${f} is empty`);
  return v;
}

const dirs = readdirSync(BASE, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort();

check('store metadata has exactly 79 locales', () => {
  assert(dirs.length === 79, `expected 79 store locales, found ${dirs.length}`);
});

check('no Hebrew/legacy locale dirs in store metadata', () => {
  for (const d of dirs) {
    assert(!/^(he|iw|yi)(-|$)/.test(d), `forbidden locale dir: ${d}`);
  }
});

const enTitle = read('en-US', 'title.txt');
const enShort = read('en-US', 'short_description.txt');
const enFull = read('en-US', 'full_description.txt');

for (const d of dirs) {
  check(`store ${d}: required files present and non-empty`, () => {
    for (const f of FILES) read(d, f);
  });
  if (d === 'en-US') continue;
  check(`store ${d}: title/short localized (differ from en-US)`, () => {
    assert(read(d, 'title.txt') !== enTitle, `store ${d} title identical to en-US (unlocalized listing)`);
    assert(read(d, 'short_description.txt') !== enShort, `store ${d} short_description identical to en-US (unlocalized listing)`);
  });
  if (MAJORS.has(d)) {
    check(`store ${d} (major): full_description localized`, () => {
      assert(read(d, 'full_description.txt') !== enFull, `store ${d} full_description fell back to English`);
    });
  }
}

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(`FAIL ${f.name}: ${f.message}`);
process.exit(failures.length ? 1 : 0);
