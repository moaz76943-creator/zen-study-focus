#!/usr/bin/env node
/**
 * Comprehensive 100-language localization & QA audit.
 * Checks:
 *   1. Missing keys (runtime pack vs source keys)
 *   2. Untranslated English fallbacks (value === English source key, plus
 *      case-only and punctuation/spacing-only camouflage of it)
 *   3. Duplicate "Name • Name" labels (enName === nativeName)
 *   4. RTL alignment bugs (dir mismatch between registry/catalog/guard)
 *   5. Hebrew script leaks in shipped sources
 *   6. Placeholder consistency ({0}, {1}...)
 *   7. Non-Western digit leaks
 *   8. Runtime pack freshness (keysHash matches source)
 */
import * as fs from 'node:fs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const repo = resolve('.');
const web = 'android/app/src/main/assets/web';
const readRepo = (p) => readFileSync(join(repo, p), 'utf8');
const readWeb = (p) => readFileSync(join(web, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const VARIANTS = reg.variants || {};
const official = reg.languages;
const catalogOf = (l) => l.catalogCode || (reg.variants || {})[l.code] || l.code;
const src = JSON.parse(readRepo('i18n/source_en.json'));
const srcKeys = Object.keys(src);
const ph = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');
// Letters/digits/marks only, lowercased: catches hyphenation/compounding
// camouflage ('Spaced-Repetition-System' == 'Spaced Repetition System').
const normalizedForm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\p{M}_]/gu, '');

const isNonWesternDigit = (s) => {
  for (const ch of s) {
    if (/\p{Nd}/u.test(ch) && ch.charCodeAt(0) > 127) return true;
  }
  return false;
};
const BAD_DIGITS = /[0-9]/;
const HEBREW = /[\u0590-\u05FF]/;
const EXCLUDED = ['he', 'iw', 'yi', 'heb'];

const appSource = readWeb('app.js');
const start = appSource.indexOf('const LANG_CATALOG = [');
const end = appSource.indexOf('const DICT = {', start);
const catalog = vm.runInNewContext(appSource.slice(start, end) + ';LANG_CATALOG');

function loadRuntimePack(code) {
  const sandbox = { window: {} };
  vm.runInNewContext(readWeb('locales/ui/' + code + '.js'), sandbox);
  return sandbox.window.DF_UI_PACKS[code];
}
const keysFile = readWeb('locales/ui/_keys.js');
const KEYS_HASH = keysFile.match(/"hash":"([0-9a-f]+)"/)[1];

const guard = require(resolve(repo, web, 'js/localization_fallback_guard.js'));

let issues = 0;
const issue = (msg) => { issues++; console.log('  X ' + msg); };

console.log('=== 100-LANGUAGE LOCALIZATION AUDIT ===\n');

console.log('1. Registry sanity');
if (official.length !== 100) issue(`registry has ${official.length} languages, expected 100`);
if (new Set(official.map((l) => l.code)).size !== 100) issue('duplicate locale codes in registry');
const rtlOfficial = official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
if (JSON.stringify(rtlOfficial) !== JSON.stringify(['ar', 'fa', 'ps', 'ur'])) {
  issue(`RTL set drifted: ${rtlOfficial}`);
}
for (const code of EXCLUDED) {
  if (official.some((l) => l.code === code)) issue(`excluded language ${code} present in registry`);
}
// Registry, app catalog and fallback guard must agree on locale ORDER too:
// the picker renders in catalog order, so a registry entry in a different
// position is silent metadata drift (the jv entry sat 3 places early).
const regOrder = official.map((l) => catalogOf(l));
const catOrder = catalog.map((c) => c.code);
if (JSON.stringify(regOrder) !== JSON.stringify(catOrder)) issue('registry order != LANG_CATALOG order');
if (JSON.stringify(regOrder) !== JSON.stringify(Array.from(guard.SUPPORTED_LOCALES))) {
  issue('registry order != guard SUPPORTED_LOCALES order');
}
{
  const uiCat = readWeb('i18n_ui_catalog.js');
  const m = uiCat.match(/DF_OFFICIAL_LANGS = (\[[^\]]*\])/);
  if (!m) issue('DF_OFFICIAL_LANGS not found in i18n_ui_catalog.js');
  else if (JSON.stringify(JSON.parse(m[1])) !== JSON.stringify(regOrder)) issue('registry order != DF_OFFICIAL_LANGS order');
}
console.log(`   registry: ${official.length} locales, RTL: ${rtlOfficial.join(',')}`);

console.log('\n2. Pack file coverage');
const packsDir = join(repo, 'i18n/packs');
const packFiles = fs.readdirSync(packsDir).filter((f) => f.endsWith('.json'));
if (packFiles.length !== 100) issue(`expected 100 pack files, found ${packFiles.length}`);
for (const l of official) {
  const p = join(packsDir, l.code + '.json');
  if (!fs.existsSync(p)) issue(`missing pack: ${l.code}.json`);
}
console.log(`   packs: ${packFiles.length} files`);

console.log('\n3. Pack completeness');
for (const l of official) {
  if (l.code === 'en') continue;
  const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
  const t = pack.t || {};
  if (!pack.status) issue(`${l.code}: missing status`);
  const missing = srcKeys.filter((k) => !(typeof t[k] === 'string' && t[k].trim()));
  if (missing.length) issue(`${l.code}: ${missing.length} missing keys`);
  for (const k of srcKeys) {
    if (typeof t[k] !== 'string') continue;
    if (ph(t[k]) !== ph(k)) issue(`${l.code}: placeholder mismatch ${k.slice(0, 30)}`);
    if (isNonWesternDigit(t[k])) issue(`${l.code}: non-Western digit in ${k.slice(0, 30)}`);
    if (HEBREW.test(t[k])) issue(`${l.code}: Hebrew script in ${k.slice(0, 30)}`);
  }
}
console.log('   checked all packs for completeness');

console.log('\n4. Untranslated English fallbacks (excluding allowlist)');
// Single source of truth for reviewed identical-to-English strings:
// test/i18n_cognate_exemptions.json (kept honest by comprehensive_100_locale.test.js).
const EXEMPTIONS = JSON.parse(readRepo('test/i18n_cognate_exemptions.json'));
const UNIVERSAL_EXEMPT = new Set(EXEMPTIONS.universal || []);
let fallbackCount = 0;
let caseOnlyCount = 0;
let normalizedCount = 0;
for (const l of official) {
  if (l.code === 'en') continue;
  const t = JSON.parse(readRepo('i18n/packs/' + l.code + '.json')).t || {};
  const allowedExact = new Set([...UNIVERSAL_EXEMPT, ...((EXEMPTIONS.packs || {})[l.code] || [])]);
  const allowedCase = new Set((EXEMPTIONS.caseAdaptations || {})[l.code] || []);
  const normFixture = EXEMPTIONS.normalizedAdaptations || {};
  const allowedNorm = new Set([...(normFixture.universal || []), ...((normFixture.packs || {})[l.code] || [])]);
  for (const k of srcKeys) {
    const v = t[k];
    if (typeof v !== 'string' || !/[A-Za-z]{3}/.test(k)) continue;
    if (v === k) {
      if (allowedExact.has(k)) continue;
      fallbackCount++;
      if (fallbackCount <= 5) issue(`${l.code}: untranslated "${k.slice(0, 40)}"`);
    } else if (v.toLowerCase() === k.toLowerCase()) {
      // A casing tweak of English is not a translation; only reviewed
      // orthographic adaptations (fixture caseAdaptations) may pass.
      if (allowedCase.has(k)) continue;
      caseOnlyCount++;
      if (caseOnlyCount <= 5) issue(`${l.code}: case-only tweak of English "${k.slice(0, 40)}"`);
    } else if (normalizedForm(v) === normalizedForm(k)) {
      // Punctuation/spacing-only tweaks (hyphenation, compounding, dropped
      // spaces) are disguised fallbacks unless reviewed in the fixture.
      if (allowedNorm.has(k)) continue;
      normalizedCount++;
      if (normalizedCount <= 5) issue(`${l.code}: punctuation/spacing-only tweak of English "${k.slice(0, 40)}"`);
    }
  }
}
if (fallbackCount > 5) console.log(`   ... and ${fallbackCount - 5} more untranslated fallbacks`);
console.log(`   total untranslated fallbacks: ${fallbackCount}`);
console.log(`   total case-only tweaks of English: ${caseOnlyCount}`);
console.log(`   total punctuation/spacing-only tweaks of English: ${normalizedCount}`);

console.log('\n5. Duplicate labels');
const dupLangs = official.filter((l) => l.enName.trim().toLowerCase() === l.nativeName.trim().toLowerCase());
console.log(`   duplicate-name languages: ${dupLangs.map((l) => l.code).join(', ')}`);
for (const code of dupLangs.map((l) => l.code)) {
  if (!catalog.some((c) => c.code === code)) issue(`duplicate-name language ${code} missing from LANG_CATALOG`);
}

console.log('\n6. RTL direction agreement');
const catBy = new Map(Array.from(catalog, (c) => [c.code, c]));
for (const l of official) {
  const c = catBy.get(catalogOf(l));
  if (!c) { issue(`${l.code} missing from LANG_CATALOG`); continue; }
  if (c.dir !== l.dir) issue(`${l.code}: catalog dir ${c.dir} != registry ${l.dir}`);
}
const catRTL = Array.from(catalog, (c) => c.code).filter((code) => catBy.get(code).dir === 'rtl').sort();
if (JSON.stringify(catRTL) !== JSON.stringify(['ar', 'fa', 'ps', 'ur'])) {
  issue(`catalog RTL set drifted: ${catRTL}`);
}
const guardRTL = Array.from(guard.RTL_LOCALES).sort();
if (JSON.stringify(guardRTL) !== JSON.stringify(['ar', 'fa', 'ps', 'ur'])) {
  issue(`guard RTL set drifted: ${guardRTL}`);
}
for (const code of catBy.keys()) {
  if (guard.isRtlLocale(code) !== (catBy.get(code).dir === 'rtl')) {
    issue(`${code}: guard isRtlLocale disagrees with catalog`);
  }
}
console.log(`   RTL agreement: registry=${rtlOfficial.length}, catalog=${catRTL.length}, guard=${guardRTL.length}`);

console.log('\n7. Runtime pack freshness');
for (const l of official) {
  if (l.code === 'en') continue;
  const rt = loadRuntimePack(l.code);
  if (!rt) { issue(`${l.code}: runtime pack missing`); continue; }
  if (rt.keysHash !== KEYS_HASH) issue(`${l.code}: runtime keysHash stale (${rt.keysHash} != ${KEYS_HASH})`);
  if (rt.v.length !== srcKeys.length) issue(`${l.code}: runtime value count ${rt.v.length} != ${srcKeys.length}`);
  const dropped = rt.v.filter((v) => typeof v !== 'string' || !v).length;
  if (dropped) issue(`${l.code}: ${dropped} dropped runtime translations`);
  const jsonPack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json')).t || {};
  const mismatched = [];
  for (let i = 0; i < srcKeys.length; i++) {
    if (rt.v[i] !== jsonPack[srcKeys[i]]) mismatched.push(srcKeys[i].slice(0, 30));
  }
  if (mismatched.length) issue(`${l.code}: runtime drifts from JSON: ${mismatched.slice(0, 3).join(', ')}`);
}
console.log('   checked all runtime packs');

console.log('\n8. Hebrew script in shipped sources');
const shipped = ['app.js', 'quick_training.js', 'i18n_ui_catalog.js', 'js/global_i18n_registry.js',
  'js/df99_reviewed_packs.js', 'js/df99_filled_packs.js', 'js/df99_multiscreen_i18n.js',
  'js/localization_fallback_guard.js', 'locales/ui/_keys.js'];
for (const f of shipped) {
  if (HEBREW.test(readWeb(f))) issue(`Hebrew script in ${f}`);
}
for (const f of fs.readdirSync(packsDir)) {
  if (/^(he|iw|yi)\./.test(f)) issue(`forbidden pack file ${f}`);
  if (HEBREW.test(readRepo('i18n/packs/' + f))) issue(`Hebrew script in i18n/packs/${f}`);
}
console.log('   checked all shipped sources');

console.log('\n9. App RTL code');
if (!/root\.setAttribute\('dir',\s*resolvedDir\)/.test(appSource)) issue('html dir not applied');
if (!/document\.body\.setAttribute\('dir',\s*resolvedDir\)/.test(appSource)) issue('body dir not applied');
if (!/document\.body\.style\.textAlign\s*=\s*(?:'start'|"start")/.test(appSource)) issue('logical body alignment (text-align:start) missing');
if (/document\.body\.style\.textAlign\s*=\s*isRtl\s*\?\s*'right'/.test(appSource)) issue('physical body text-align returned (must stay logical start)');
if (!/labelEn\.toLowerCase\(\) === labelNative\.toLowerCase\(\)/.test(appSource)) issue('button label dedupe missing');
if (!/String\(l\.enName\)\.trim\(\)\.toLowerCase\(\) === String\(l\.nativeName\)\.trim\(\)\.toLowerCase\(\)/.test(appSource)) issue('picker row dedupe missing');
console.log('   checked app.js RTL/dedupe code');

console.log('\n10. Quick-training coverage (all 100 languages, no silent English fallback)');
{
  const qtSrc = readWeb('quick_training.js');
  const seg = qtSrc.slice(qtSrc.indexOf('const QUICK_KEYS'), qtSrc.indexOf('let quickTraining'));
  const ctx = {};
  vm.runInNewContext(seg + ';this.QT=QUICK_TRANSLATIONS;this.QK=QUICK_KEYS;', ctx);
  const qtEn = ctx.QT.en || [];
  const qtExempt = EXEMPTIONS.quickTraining || {};
  for (const l of official) {
    const row = ctx.QT[l.code];
    if (!Array.isArray(row)) { issue(`${l.code}: missing from QUICK_TRANSLATIONS`); continue; }
    if (row.length !== ctx.QK.length) issue(`${l.code}: quick-training row length ${row.length} != ${ctx.QK.length}`);
    const empty = row.filter((v) => typeof v !== 'string' || !v.trim()).length;
    if (empty) issue(`${l.code}: ${empty} empty quick-training values`);
    if (l.code === 'en') continue;
    const allowed = new Set(qtExempt[l.code] || []);
    for (let i = 0; i < row.length; i++) {
      const v = row[i];
      if (typeof v !== 'string' || typeof qtEn[i] !== 'string') continue;
      // Exact or casing-only equality with the English quick-training string
      // is an untranslated fallback unless reviewed in the fixture
      // (quickTraining cognates/loanwords, e.g. nl 'Sets', ca 'Intervals 20/10').
      if (v === qtEn[i] || v.trim().toLowerCase() === qtEn[i].trim().toLowerCase()) {
        if (allowed.has(qtEn[i])) continue;
        issue(`${l.code}: quick-training untranslated fallback "${ctx.QK[i]}"`);
      }
    }
  }
  console.log(`   quick-training: ${Object.keys(ctx.QT).length} languages x ${ctx.QK.length} keys`);
}

console.log('\n11. Final dock guard in index.html (loaded last)');
{
  const html = readWeb('index.html');
  const guardAt = html.indexOf('id="android15-systembars-final-guard"');
  if (guardAt < 0) issue('android15-systembars-final-guard style missing from index.html');
  else if (guardAt < html.indexOf('styles/df_polish_v27.css')) issue('dock guard must load after df_polish_v27.css');
  console.log('   checked index.html dock guard');
}

console.log('\n12. Early RTL direction boot hint in index.html <head>');
{
  const html = readWeb('index.html');
  const bootAt = html.indexOf('src="js/i18n_early_dir.js"');
  const cssAt = html.indexOf('rel="stylesheet"');
  if (bootAt < 0 || bootAt > html.indexOf('</head>')) issue('js/i18n_early_dir.js must load inside <head>');
  else if (cssAt > -1 && bootAt > cssAt) issue('js/i18n_early_dir.js must load before the first stylesheet (pre-paint direction)');
  console.log('   checked early direction boot hint');
}

console.log('\n=== AUDIT COMPLETE ===');
console.log(issues === 0 ? 'OK: ZERO ISSUES FOUND' : `FAIL: ${issues} ISSUE(S) FOUND`);
process.exit(issues === 0 ? 0 : 1);
