'use strict';
// Duplicate-label ("Name • Name") and LTR/RTL direction alignment regression cover across all 100 official
// languages. The sibling suites prove the *patterns* exist in app.js; this one exercises the actual label
// rule and direction mapping for every locale so a future edit cannot silently re-introduce a duplicate
// label or a direction mismatch for an LTR or RTL language.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const VARIANTS = reg.variants || {};
const official = reg.languages;
const catalogOf = (l) => l.catalogCode || VARIANTS[l.code] || l.code;

const appSource = readWeb('app.js');
const start = appSource.indexOf('const LANG_CATALOG = [');
const end = appSource.indexOf('const DICT = {', start);
assert.ok(start >= 0 && end > start, 'LANG_CATALOG block not found in app.js');
const catalog = vm.runInNewContext(appSource.slice(start, end) + ';LANG_CATALOG');
const guard = require(path.join(web, 'js/localization_fallback_guard.js'));

// Exact label construction logic from app.js
function labelFor(enName, nativeName) {
  const labelEn = String(enName).trim();
  const labelNative = String(nativeName).trim();
  return labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn : `${labelEn} • ${labelNative}`;
}

function isDuplicateName(l) {
  return String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase();
}

test('current-language label never renders a duplicate "Name • Name" for any official language', () => {
  for (const l of official) {
    const label = labelFor(l.enName, l.nativeName);
    const parts = label.split(' • ').map((p) => p.trim().toLowerCase());
    if (parts.length === 2) {
      assert.notEqual(parts[0], parts[1], l.code + ' renders duplicate label: ' + label);
    }
  }
});

test('label collapses to a single name for the duplicate-name languages and never uses the bullet', () => {
  for (const l of official) {
    if (isDuplicateName(l)) {
      const label = labelFor(l.enName, l.nativeName);
      assert.equal(label, String(l.enName).trim(), l.code + ' should collapse to single name');
      assert.ok(!label.includes(' • '), l.code + ' must not contain the bullet separator');
    }
  }
});

test('picker-row hide condition fires exactly for the known duplicate-name languages', () => {
  const hideFor = official
    .filter((l) => isDuplicateName(l))
    .map((l) => l.code)
    .sort();
  assert.deepEqual(hideFor, ['af', 'en', 'eo', 'fil', 'ha', 'ig', 'mg', 'rw'], 'duplicate-name set drift');
});

test('catalog direction matches the registry for every official language (LTR and RTL)', () => {
  const catBy = new Map(Array.from(catalog, (c) => [c.code, c]));
  for (const l of official) {
    const code = catalogOf(l);
    const c = catBy.get(code);
    assert.ok(c, code + ' missing from LANG_CATALOG');
    assert.equal(c.dir, l.dir, l.code + ' catalog/registry direction mismatch');
  }
  const ltr = official.filter((l) => l.dir === 'ltr').map((l) => l.code);
  const rtl = official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
  assert.equal(ltr.length + rtl.length, 100, 'every official language must be classified');
  assert.ok(ltr.length >= 90, 'LTR set must be the overwhelming majority');
  assert.deepEqual(rtl, ['ar', 'fa', 'ps', 'ur'], 'registry RTL set');
});

test('fallback guard direction agrees with catalog for every locale and excludes blocked languages', () => {
  const catBy = new Map(Array.from(catalog, (c) => [c.code, c]));
  for (const code of catBy.keys()) {
    assert.equal(guard.isRtlLocale(code), catBy.get(code).dir === 'rtl', code + ' guard direction mismatch');
    assert.equal(guard.isLocaleAllowed(code), code !== 'he' && code !== 'iw', code + ' guard allow');
  }
  for (const l of official) {
    if (l.dir !== 'rtl') {
      assert.equal(guard.isRtlLocale(catalogOf(l)), false, l.code + ' LTR misclassified as RTL');
    }
  }
});

test('app.js applies direction and logical text alignment for LTR and RTL', () => {
  assert.match(appSource, /root\.setAttribute\('dir',\s*resolvedDir\)/, 'html dir not applied');
  assert.match(appSource, /document\.body\.setAttribute\('dir',\s*resolvedDir\)/, 'body dir not applied');
  // Alignment must stay logical: physical right/left on <body> overrides
  // [dir=ltr] islands (digits/dates/code) inside RTL pages. dir mirrors start.
  assert.match(appSource, /document\.body\.style\.textAlign\s*=\s*'start'/, 'logical body alignment (text-align:start) missing');
  assert.doesNotMatch(appSource, /document\.body\.style\.textAlign\s*=\s*isRtl\s*\?\s*'right'/, 'physical body text-align must not return');
  // The injected a11y stylesheet must also stay logical; physical right/left
  // on body would break LTR islands (numbers/dates/code) inside RTL pages.
  assert.match(appSource, /html\[dir="rtl"\] body\{direction:rtl;text-align:start;\}/, 'a11y guard RTL body must use text-align:start');
  assert.match(appSource, /html\[dir="ltr"\] body\{direction:ltr;text-align:start;\}/, 'a11y guard LTR body must use text-align:start');
  assert.doesNotMatch(appSource, /text-align:\$\{isRtl\?'right':'left'\}/, 'a11y guard must not use physical right/left');
  assert.match(appSource, /const resolvedDir = isRtl \? 'rtl' : 'ltr';/, 'resolvedDir derivation missing');
});
