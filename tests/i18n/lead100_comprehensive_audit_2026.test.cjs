'use strict';
// Lead 100-Language Localization & QA Audit (2026-12-14)
// Comprehensive verification across all 100 supported languages (RTL + LTR):
//   1. Missing keys: every pack has all 720 source keys, no extras.
//   2. Untranslated fallbacks: no English leaks beyond reviewed cognate exemptions.
//   3. Duplicate labels: "English • English" pattern never renders for the 8
//      languages where enName === nativeName (en, fil, af, ha, ig, rw, mg, eo).
//   4. RTL alignment: direction agrees across registry/catalog/guard; logical
//      text-align:start applied; html/body dir attributes set correctly.
//   5. Placeholder integrity: {0},{1}... tokens match source in every translation.
//   6. Script hygiene: no Hebrew script, no non-Western digits in shipped packs.
//   7. Runtime freshness: generated locale JS matches JSON packs exactly.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const official = reg.languages;
const catalogOf = (l) => l.catalogCode || (reg.variants || {})[l.code] || l.code;
const src = JSON.parse(readRepo('i18n/source_en.json'));
const srcKeys = Object.keys(src);
const ph = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');
// Lowercase letters/digits/marks only: hyphenation/compounding camouflage
// ('Spaced-Repetition-System') normalizes identically to the English source.
const normalizedForm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\p{M}_]/gu, '');

const HEBREW = /[\u0590-\u05FF]/;
const NON_WESTERN_DIGITS = /[٠-٩۰-۹०-९૦-૯௦-௯౦-౯೦-೯൦-൯๐-๙໐-໙၀-၉០-៩༠-༩]/;

const appSource = readWeb('app.js');
const start = appSource.indexOf('const LANG_CATALOG = [');
const end = appSource.indexOf('const DICT = {', start);
assert.ok(start >= 0 && end > start, 'LANG_CATALOG block not found');
const catalog = vm.runInNewContext(appSource.slice(start, end) + ';LANG_CATALOG');
const guard = require(path.join(web, 'js/localization_fallback_guard.js'));

// Reviewed exemptions: identical-to-English strings that are legitimate cognates/loanwords.
const EXEMPTIONS = JSON.parse(readRepo('test/i18n_cognate_exemptions.json'));
const UNIVERSAL_EXEMPT = new Set(EXEMPTIONS.universal || []);

function loadRuntimePack(code) {
  const sandbox = { window: {} };
  vm.runInNewContext(readWeb('locales/ui/' + code + '.js'), sandbox);
  return sandbox.window.DF_UI_PACKS[code];
}
const keysFile = readWeb('locales/ui/_keys.js');
const KEYS_HASH = keysFile.match(/"hash":"([0-9a-f]+)"/)[1];

test('registry: exactly 100 languages, 4 RTL (ar/fa/ps/ur), 96 LTR, no excluded codes', () => {
  assert.equal(official.length, 100, 'registry must hold 100 languages');
  assert.equal(new Set(official.map((l) => l.code)).size, 100, 'duplicate codes');
  const rtl = official.filter((l) => l.dir === 'rtl').map((l) => l.code).sort();
  const ltr = official.filter((l) => l.dir === 'ltr').map((l) => l.code);
  assert.deepEqual(rtl, ['ar', 'fa', 'ps', 'ur'], 'RTL set must be ar/fa/ps/ur');
  assert.equal(ltr.length, 96, 'LTR count must be 96');
  assert.equal(rtl.length + ltr.length, 100, 'all languages classified');
  for (const code of ['he', 'iw', 'yi', 'heb']) {
    assert.ok(!official.some((l) => l.code === code), `excluded ${code} must not be in registry`);
  }
  for (const l of official) {
    assert.ok(l.enName && l.nativeName && l.script, `${l.code} missing name/script`);
    assert.ok(Array.isArray(l.plural) && l.plural.includes('other'), `${l.code} plural must include 'other'`);
  }
});

test('pack completeness: all 100 packs present with 720 keys, zero missing, zero extra', () => {
  assert.equal(srcKeys.length, 720, 'source catalog must have 720 keys');
  const packFiles = fs.readdirSync(path.join(repo, 'i18n/packs')).filter((f) => f.endsWith('.json'));
  assert.equal(packFiles.length, 100, 'must have 100 pack files');
  
  for (const l of official) {
    const packPath = path.join(repo, 'i18n/packs', l.code + '.json');
    assert.ok(fs.existsSync(packPath), `${l.code} pack missing`);
    const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
    const t = pack.t || {};
    const tKeys = new Set(Object.keys(t));
    
    // Missing keys check
    const missing = srcKeys.filter((k) => !tKeys.has(k));
    assert.equal(missing.length, 0, `${l.code} missing ${missing.length} keys: ${missing.slice(0, 3).join(', ')}`);
    
    // Extra keys check
    const extra = [...tKeys].filter((k) => !srcKeys.includes(k));
    assert.equal(extra.length, 0, `${l.code} has ${extra.length} extra keys: ${extra.slice(0, 3).join(', ')}`);
    
    // Empty values check
    const empty = srcKeys.filter((k) => typeof t[k] !== 'string' || !t[k].trim());
    assert.equal(empty.length, 0, `${l.code} has ${empty.length} empty values`);
  }
});

test('placeholder integrity: {0}/{1} tokens match source in every translation', () => {
  for (const l of official) {
    if (l.code === 'en') continue;
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    for (const k of srcKeys) {
      if (typeof t[k] === 'string') {
        assert.equal(ph(t[k]), ph(k), `${l.code} placeholder mismatch for "${k.slice(0, 50)}"`);
      }
    }
  }
});

test('untranslated fallbacks: zero English leaks beyond reviewed exemptions', () => {
  let totalFallbacks = 0;
  let totalCaseOnly = 0;
  let totalNormalized = 0;
  
  for (const l of official) {
    if (l.code === 'en') continue;
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    const allowedExact = new Set([...UNIVERSAL_EXEMPT, ...((EXEMPTIONS.packs || {})[l.code] || [])]);
    const allowedCase = new Set((EXEMPTIONS.caseAdaptations || {})[l.code] || []);
    const normFixture = EXEMPTIONS.normalizedAdaptations || {};
    const allowedNorm = new Set([...(normFixture.universal || []), ...((normFixture.packs || {})[l.code] || [])]);
    
    for (const k of srcKeys) {
      const v = t[k];
      if (typeof v !== 'string' || !/[A-Za-z]{3}/.test(k)) continue;
      
      if (v === k) {
        if (!allowedExact.has(k)) {
          totalFallbacks++;
          assert.fail(`${l.code} untranslated fallback: "${k.slice(0, 60)}"`);
        }
      } else if (v.toLowerCase() === k.toLowerCase()) {
        if (!allowedCase.has(k)) {
          totalCaseOnly++;
          assert.fail(`${l.code} case-only tweak: "${k.slice(0, 60)}"`);
        }
      } else if (normalizedForm(v) === normalizedForm(k)) {
        if (!allowedNorm.has(k)) {
          totalNormalized++;
          assert.fail(`${l.code} punctuation/spacing-only tweak of English: "${k.slice(0, 60)}"`);
        }
      }
    }
  }
  
  assert.equal(totalFallbacks, 0, `found ${totalFallbacks} untranslated fallbacks`);
  assert.equal(totalCaseOnly, 0, `found ${totalCaseOnly} case-only tweaks`);
  assert.equal(totalNormalized, 0, `found ${totalNormalized} punctuation/spacing-only tweaks`);
});

test('duplicate labels: "Name • Name" never renders for enName===nativeName languages', () => {
  // Languages where enName equals nativeName (case-insensitive)
  const dupLangs = official.filter((l) =>
    String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase()
  );
  
  // Verify the expected set
  assert.deepEqual(
    dupLangs.map((l) => l.code).sort(),
    ['af', 'en', 'eo', 'fil', 'ha', 'ig', 'mg', 'rw'],
    'duplicate-name language set drifted'
  );
  
  // Simulate the label construction from app.js line 3671
  function labelFor(enName, nativeName) {
    const labelEn = String(enName).trim();
    const labelNative = String(nativeName).trim();
    return labelEn.toLowerCase() === labelNative.toLowerCase()
      ? labelEn
      : `${labelEn} • ${labelNative}`;
  }
  
  for (const l of dupLangs) {
    const label = labelFor(l.enName, l.nativeName);
    // Must collapse to single name, never contain bullet
    assert.equal(label, String(l.enName).trim(), `${l.code} label must collapse`);
    assert.ok(!label.includes(' • '), `${l.code} label must not contain bullet: "${label}"`);
    assert.ok(!label.includes('•'), `${l.code} label must not contain bullet char`);
  }
  
  // Verify app.js contains the dedupe logic
  assert.ok(
    appSource.includes('labelEn.toLowerCase() === labelNative.toLowerCase() ? labelEn'),
    'app.js must contain header label dedupe'
  );
  assert.ok(
    appSource.includes('String(l.enName).trim().toLowerCase() === String(l.nativeName).trim().toLowerCase()'),
    'app.js must contain picker-row dedupe'
  );
});

test('duplicate labels in pack values: no "X • X" patterns in translations', () => {
  for (const l of official) {
    if (l.code === 'en') continue;
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    
    for (const [k, v] of Object.entries(t)) {
      if (typeof v !== 'string') continue;
      // Check for duplicate label pattern: "word • word" or "word - word" with identical parts
      if (/[•·]|\s[-–—]\s/.test(v)) {
        const parts = v.split(/\s*[•·]\s*|\s+[-–—]\s+/).map((s) => s.trim()).filter(Boolean);
        if (parts.length > 1 && parts.every((p) => p.toLowerCase() === parts[0].toLowerCase())) {
          // Ignore short words (<3 chars) which may be legitimate reduplication
          if (/[A-Za-z]{3}/.test(parts[0])) {
            assert.fail(`${l.code} duplicate label in translation: "${v.slice(0, 60)}" for key "${k.slice(0, 40)}"`);
          }
        }
      }
    }
  }
});

test('RTL direction agreement: registry, catalog, and guard all classify identically', () => {
  const catBy = new Map(Array.from(catalog, (c) => [c.code, c]));
  
  for (const l of official) {
    const code = catalogOf(l);
    const c = catBy.get(code);
    assert.ok(c, `${l.code} (catalog: ${code}) missing from LANG_CATALOG`);
    assert.equal(c.dir, l.dir, `${l.code} catalog dir ${c.dir} != registry ${l.dir}`);
    assert.equal(
      guard.isRtlLocale(code),
      c.dir === 'rtl',
      `${code} guard isRtlLocale disagrees with catalog`
    );
  }
  
  const catRTL = Array.from(catalog, (c) => c.code)
    .filter((code) => catBy.get(code).dir === 'rtl')
    .sort();
  assert.deepEqual(catRTL, ['ar', 'fa', 'ps', 'ur'], 'catalog RTL set drifted');
  
  const guardRTL = Array.from(guard.RTL_LOCALES).sort();
  assert.deepEqual(guardRTL, ['ar', 'fa', 'ps', 'ur'], 'guard RTL set drifted');
});

test('RTL alignment: app.js applies logical text-align and dir attributes correctly', () => {
  // HTML dir attribute
  assert.match(appSource, /root\.setAttribute\('dir',\s*resolvedDir\)/, 'html dir not applied');
  // Body dir attribute
  assert.match(appSource, /document\.body\.setAttribute\('dir',\s*resolvedDir\)/, 'body dir not applied');
  
  // Logical alignment (text-align: start) - NOT physical right/left
  assert.match(
    appSource,
    /document\.body\.style\.textAlign\s*=\s*['"]start['"]/,
    'logical body alignment (text-align:start) missing'
  );
  
  // Physical alignment must NOT be used (breaks LTR islands in RTL pages)
  assert.doesNotMatch(
    appSource,
    /document\.body\.style\.textAlign\s*=\s*isRtl\s*\?\s*['"]right['"]/,
    'physical body text-align returned (must stay logical start)'
  );
});

test('script hygiene: no Hebrew script or non-Western digits in any pack', () => {
  for (const l of official) {
    const pack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json'));
    const t = pack.t || {};
    for (const [k, v] of Object.entries(t)) {
      if (typeof v !== 'string') continue;
      assert.ok(!HEBREW.test(v), `${l.code} Hebrew script leak in "${k.slice(0, 40)}"`);
      assert.ok(!NON_WESTERN_DIGITS.test(v), `${l.code} non-Western digit in "${k.slice(0, 40)}"`);
    }
  }
  
  // Check shipped sources
  const shipped = [
    'app.js',
    'quick_training.js',
    'i18n_ui_catalog.js',
    'js/global_i18n_registry.js',
    'js/df99_reviewed_packs.js',
    'js/localization_fallback_guard.js',
    'locales/ui/_keys.js'
  ];
  for (const f of shipped) {
    assert.ok(!HEBREW.test(readWeb(f)), `Hebrew script in shipped source ${f}`);
  }
  
  // Check no forbidden pack files
  const packFiles = fs.readdirSync(path.join(repo, 'i18n/packs'));
  for (const f of packFiles) {
    assert.ok(!/^(he|iw|yi)\./.test(f), `forbidden pack file ${f}`);
  }
});

test('runtime pack freshness: generated JS matches JSON packs byte-for-byte', () => {
  for (const l of official) {
    if (l.code === 'en') continue;
    const rt = loadRuntimePack(l.code);
    assert.ok(rt, `${l.code} runtime pack missing`);
    assert.equal(rt.keysHash, KEYS_HASH, `${l.code} keysHash stale`);
    assert.equal(rt.v.length, srcKeys.length, `${l.code} runtime value count mismatch`);
    
    const dropped = rt.v.filter((v) => typeof v !== 'string' || !v).length;
    assert.equal(dropped, 0, `${l.code} has ${dropped} dropped runtime translations`);
    
    const jsonPack = JSON.parse(readRepo('i18n/packs/' + l.code + '.json')).t || {};
    for (let i = 0; i < srcKeys.length; i++) {
      assert.equal(
        rt.v[i],
        jsonPack[srcKeys[i]],
        `${l.code} runtime drifts from JSON at "${srcKeys[i].slice(0, 40)}"`
      );
    }
  }
});

test('quick-training coverage: all 100 languages have complete 36-key rows', () => {
  const qtSrc = readWeb('quick_training.js');
  const seg = qtSrc.slice(qtSrc.indexOf('const QUICK_KEYS'), qtSrc.indexOf('let quickTraining'));
  const ctx = {};
  vm.runInNewContext(seg + ';this.QT=QUICK_TRANSLATIONS;this.QK=QUICK_KEYS;', ctx);
  
  assert.equal(Object.keys(ctx.QT).length, 100, 'quick-training must cover 100 languages');
  assert.equal(ctx.QK.length, 36, 'quick-training must have 36 keys');
  
  for (const l of official) {
    const row = ctx.QT[l.code];
    assert.ok(Array.isArray(row), `${l.code} missing from QUICK_TRANSLATIONS`);
    assert.equal(row.length, ctx.QK.length, `${l.code} quick-training row length mismatch`);
    const empty = row.filter((v) => typeof v !== 'string' || !v.trim()).length;
    assert.equal(empty, 0, `${l.code} has ${empty} empty quick-training values`);
  }
});

test('early RTL boot: i18n_early_dir.js loads in <head> before first stylesheet', () => {
  const html = readWeb('index.html');
  const bootAt = html.indexOf('src="js/i18n_early_dir.js"');
  const headEnd = html.indexOf('</head>');
  const cssAt = html.indexOf('rel="stylesheet"');
  
  assert.ok(bootAt >= 0, 'i18n_early_dir.js not found in index.html');
  assert.ok(bootAt < headEnd, 'i18n_early_dir.js must load inside <head>');
  if (cssAt > -1) {
    assert.ok(bootAt < cssAt, 'i18n_early_dir.js must load before first stylesheet (pre-paint direction)');
  }
});

test('final dock guard: android15-systembars-final-guard loads after df_polish_v27.css', () => {
  const html = readWeb('index.html');
  const guardAt = html.indexOf('id="android15-systembars-final-guard"');
  const polishAt = html.indexOf('styles/df_polish_v27.css');
  
  assert.ok(guardAt >= 0, 'android15-systembars-final-guard style missing');
  assert.ok(guardAt > polishAt, 'dock guard must load after df_polish_v27.css');
});
