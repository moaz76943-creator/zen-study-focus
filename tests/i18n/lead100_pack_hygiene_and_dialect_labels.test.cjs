// Lead 100-language QA expansion: pack hygiene + language-label integrity.
//
// test/comprehensive_100_locale.test.js already locks pack completeness,
// placeholder parity, exact-English fallbacks (via the cognate fixture),
// bullet-duplicate labels, and RTL script coverage. This file adds the
// defect classes that audit did not cover, so regressions surface here
// instead of in the shipped UI:
//
//  1. Value whitespace hygiene — no pack value may gain leading/trailing
//     whitespace the English source key does not have (invisible padding
//     breaks alignment, search, and equality checks downstream).
//  2. Hyphen duplicate labels — "X - X" values (the comprehensive audit
//     only checks the bullet separator). Reduplicated words without spaces
//     (Filipino araw-araw, Hausa kwafi-kwafi) are grammatical and exempt.
//  3. Zero-width confinement — U+200C/U+200D are orthographically required
//     in a few scripts (Persian/Telugu/Kannada/Malayalam ZWNJ; Sinhala/
//     Devanagari ZWJ) and must never appear anywhere else; U+200B, U+FEFF
//     and U+00AD are banned outright. A leak elsewhere is invisible
//     corruption that string equality cannot see.
//  4. Cross-key contamination — a non-English value that exactly equals a
//     DIFFERENT key's English text. The six reviewed convergences below
//     are legitimate (abbreviations and same-form plurals); anything new
//     is a copy/paste translation error and must be reviewed.
//  5. Script/direction agreement — in this catalog the RTL set is exactly
//     the Arab-script set {ar, fa, ps, ur}; any drift fails review.
//  6. Language-label integrity — simulate the app's header-label dedupe
//     over all 100 catalog entries plus every DF_REGIONAL_DIALECT_MATRIX
//     dialect: output is never "X • X" and never empty. Matrix bases must
//     be backed by the catalog or by a harvested dictionary registration
//     in app.js, matrix dir/enName must agree with the catalog for backed
//     bases, and no excluded (Hebrew) locale may enter via the matrix.
//     Matrix native names are deliberately not asserted equal to the
//     catalog: the matrix carries short native forms (e.g. zh 中文 vs the
//     catalog's 中文 (简体)) so dialect labels stay readable.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const catalog = readJson('i18n/languages.json').languages;
const source = readJson('i18n/source_en.json');
const srcKeys = Object.keys(source);
const srcSet = new Set(srcKeys);
const packOf = new Map();
for (const l of catalog) packOf.set(l.code, readJson(`i18n/packs/${l.code}.json`).t);

function headerLabel(enName, nativeName) {
  const a = String(enName).trim();
  const b = String(nativeName).trim();
  return a.toLowerCase() === b.toLowerCase() ? a : `${a} • ${b}`;
}

// 1+2+3. Pack value hygiene across all 100 packs.
test('pack values carry no stray whitespace, hyphen-duplicate labels, or misplaced zero-width marks', () => {
  const ZWNJ_LANGS = new Set(['fa', 'ps', 'te', 'kn', 'ml']); // orthographic ZWNJ
  const ZWJ_LANGS = new Set(['si', 'ne']); // orthographic ZWJ
  const problems = [];
  for (const l of catalog) {
    const t = packOf.get(l.code);
    for (const k of srcKeys) {
      const v = t[k];
      assert.equal(typeof v, 'string', `${l.code} ${JSON.stringify(k)} must be a string`);
      if (v !== v.trim() && k === k.trim()) problems.push(`${l.code} ${JSON.stringify(k)}: value has stray outer whitespace`);
      const halves = v.split(/\s+-\s+/);
      if (halves.length === 2) {
        const [a, b] = halves.map((s) => s.trim().toLowerCase());
        if (a && a === b && /[A-Za-z]{3}/.test(a)) problems.push(`${l.code} ${JSON.stringify(k)}: hyphen-duplicate label ${JSON.stringify(v)}`);
      }
      if (/[\u200B\uFEFF\u00AD]/.test(v)) problems.push(`${l.code} ${JSON.stringify(k)}: banned invisible character (U+200B/U+FEFF/U+00AD)`);
      if (v.includes('\u200C') && !ZWNJ_LANGS.has(l.code)) problems.push(`${l.code} ${JSON.stringify(k)}: U+200C outside reviewed ZWNJ languages`);
      if (v.includes('\u200D') && !ZWJ_LANGS.has(l.code)) problems.push(`${l.code} ${JSON.stringify(k)}: U+200D outside reviewed ZWJ languages`);
    }
  }
  assert.deepEqual(problems, []);
});

// 4. Cross-key contamination with a reviewed convergence allowlist.
test('no pack value is a different key\'s English text outside reviewed convergences', () => {
  // key => the other key's English text it legitimately converges to.
  const REVIEWED = new Map([
    ['mins', 'min'], // "min" is the correct abbreviation in 39 languages
    ['Filters', 'Filter'], // de/id/sv: singular and plural share the form
    ['Duplicates', 'Duplicate'], // ro: same-form plural
    ['Favorites', 'Favorite'], // ro: same-form plural
    ['Thu', 'To'], // fi/fy: weekday abbreviation (torstai -> to)
    ['minutes', 'min'], // lt: abbreviation
  ]);
  const problems = [];
  for (const l of catalog) {
    if (l.code === 'en') continue;
    const t = packOf.get(l.code);
    for (const k of srcKeys) {
      const v = t[k];
      if (v !== k && srcSet.has(v) && REVIEWED.get(k) !== v) {
        problems.push(`${l.code} ${JSON.stringify(k)} equals English ${JSON.stringify(v)}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

// 5. Script/direction agreement in the catalog.
test('catalog RTL set is exactly the Arab-script set', () => {
  const rtl = catalog.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
  const arab = catalog.filter((l) => l.script === 'Arab').map((l) => l.code).sort();
  assert.deepEqual(rtl, ['ar', 'fa', 'ps', 'ur']);
  assert.deepEqual(arab, rtl);
});

// 6a. Header labels for the 100 catalog entries never duplicate or empty out.
test('catalog header labels never render "X • X" or empty', () => {
  for (const l of catalog) {
    const label = headerLabel(l.enName, l.nativeName);
    assert.ok(label.trim(), `${l.code}: empty header label`);
    const parts = label.split(' • ');
    assert.ok(
      !(parts.length === 2 && parts[0].toLowerCase() === parts[1].toLowerCase()),
      `${l.code}: duplicate header label ${JSON.stringify(label)}`
    );
  }
});

// 6b. Dialect matrix: backing, catalog agreement, exclusion, label simulation.
test('regional dialect labels never duplicate and every matrix base is backed', () => {
  const app = fs.readFileSync(path.join(ROOT, 'android/app/src/main/assets/web/app.js'), 'utf8');
  const start = app.indexOf('const DF_REGIONAL_DIALECT_MATRIX = [');
  const end = app.indexOf('\n];', start);
  assert.ok(start > 0 && end > start, 'DF_REGIONAL_DIALECT_MATRIX not found in app.js');
  const matrix = vm.runInNewContext(`(${app.slice(start + 'const DF_REGIONAL_DIALECT_MATRIX = '.length, end + 2)})`);
  assert.ok(Array.isArray(matrix) && matrix.length >= 50, `unexpected matrix size ${matrix && matrix.length}`);

  const byCode = new Map(catalog.map((l) => [l.code, l]));
  // Bases outside the 100-catalog must have a harvested dictionary so the
  // picker entry resolves to real translations, not silent English.
  const harvested = new Set(
    [...app.matchAll(/window\.df_i18n_locales\.([A-Za-z_]+)\s*=/g)].map((m) => m[1])
  );

  let dialectCount = 0;
  for (const [base, baseEn, baseNat, baseDir, regions] of matrix) {
    assert.ok(!/^(he|iw|yi)(-|_|$)/i.test(base), `excluded locale as matrix base: ${base}`);
    const cat = byCode.get(base);
    if (cat) {
      assert.equal(baseEn, cat.enName, `${base}: matrix enName disagrees with catalog`);
      assert.equal(baseDir, cat.dir, `${base}: matrix dir disagrees with catalog`);
    } else {
      assert.ok(harvested.has(base), `${base}: matrix base has neither catalog entry nor harvested dictionary`);
    }
    assert.ok(Array.isArray(regions) && regions.length > 0, `${base}: empty region list`);
    for (const [iso, countryEn, countryNat] of regions) {
      dialectCount++;
      const code = `${base}-${String(iso).toLowerCase()}`;
      assert.ok(!/^(he|iw|yi)(-|_|$)/i.test(code), `excluded dialect in matrix: ${code}`);
      const label = headerLabel(`${baseEn} (${countryEn})`, `${baseNat} (${countryNat})`);
      assert.ok(label.trim(), `${code}: empty dialect label`);
      const parts = label.split(' • ');
      assert.ok(
        !(parts.length === 2 && parts[0].toLowerCase() === parts[1].toLowerCase()),
        `${code}: duplicate dialect label ${JSON.stringify(label)}`
      );
      if (baseDir === 'rtl') {
        assert.match(countryNat, /[\u0600-\u06FF]/, `${code}: RTL dialect country name lacks Arabic script`);
      }
    }
  }
  assert.ok(dialectCount >= 200, `expected 200+ dialects, saw ${dialectCount}`);
});
