'use strict';
/**
 * Variant resolution and excluded-locale invariants.
 * Locks down the behaviors that if they drift, break language switching
 * for Dari (prs), Javanese variant (jw), and ensures permanently excluded
 * locales never ship in any artifact.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');
const readRepo = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

const reg = JSON.parse(readRepo('i18n/languages.json'));
const official = reg.languages;
const variants = reg.variants || {};

test('variant codes resolve to official base languages', () => {
  // prs (Dari) -> fa (Persian)
  assert.ok(variants.prs === 'fa', 'prs variant must map to fa');
  assert.ok(official.some(l => l.code === 'fa'), 'fa must be an official language');

  // jw -> jv (Javanese)
  assert.ok(variants.jw === 'jv', 'jw variant must map to jv');
  assert.ok(official.some(l => l.code === 'jv'), 'jv must be an official language');

  // No other variants declared
  assert.deepEqual(Object.keys(variants).sort(), ['jw', 'prs'], 'only prs and jw variants should exist');
});

test('excluded locales are absent from official languages and all shipped artifacts', () => {
  const excluded = ['he', 'iw', 'syc', 'ber', 'zgh'];
  const codes = official.map(l => l.code);

  for (const ex of excluded) {
    assert.ok(!codes.includes(ex), `excluded locale ${ex} must not be in official languages`);
  }

  // No pack files for excluded locales
  const packsDir = path.join(repo, 'i18n/packs');
  const packFiles = fs.readdirSync(packsDir).filter(f => f.endsWith('.json'));
  for (const ex of excluded) {
    assert.ok(!packFiles.includes(ex + '.json'), `excluded locale ${ex} must not have a pack file`);
  }

  // Runtime bundles also must not include excluded locales
  const runtimeDir = path.join(repo, 'android/app/src/main/assets/web/locales/ui');
  if (fs.existsSync(runtimeDir)) {
    const runtimeFiles = fs.readdirSync(runtimeDir).filter(f => f.endsWith('.js'));
    for (const ex of excluded) {
      assert.ok(!runtimeFiles.includes(ex + '.js'), `excluded locale ${ex} must not have runtime bundle`);
    }
  }
});

test('pack files match official languages 1:1', () => {
  const packsDir = path.join(repo, 'i18n/packs');
  const packFiles = fs.readdirSync(packsDir).filter(f => f.endsWith('.json'));
  const codes = official.map(l => l.code).sort();
  const packCodes = packFiles.map(f => f.slice(0, -5)).sort();

  assert.deepEqual(packCodes, codes, 'pack files must correspond 1:1 to official languages');
});

test('every official language has a valid status value', () => {
  const validStatuses = [
    'source', 'human-reviewed', 'native-speaker-reviewed',
    'expert-reviewed', 'ai-pending-review', 'machine-unverified'
  ];
  const packsDir = path.join(repo, 'i18n/packs');

  for (const l of official) {
    const pack = JSON.parse(fs.readFileSync(path.join(packsDir, l.code + '.json'), 'utf8'));
    assert.ok(validStatuses.includes(pack.status), `${l.code}: invalid status "${pack.status}"`);
  }
});

test('registry dir matches script for RTL languages (Arab-script => rtl)', () => {
  const rtlScripts = ['Arab'];
  for (const l of official) {
    const expectedDir = rtlScripts.includes(l.script) ? 'rtl' : 'ltr';
    assert.equal(l.dir, expectedDir, `${l.code}: dir must be ${expectedDir} for script ${l.script}`);
  }
});

test('native names use the declared script', () => {
  const scriptRanges = {
    Arab: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/,
    Cyrl: /[\u0400-\u04FF]/,
    Deva: /[\u0900-\u097F]/,
    Grek: /[\u0370-\u03FF]/,
    Hebr: /[\u0590-\u05FF]/,
    Thai: /[\u0E00-\u0E7F]/,
    Geor: /[\u10A0-\u10FF]/,
    Armn: /[\u0530-\u058F]/,
    Beng: /[\u0980-\u09FF]/,
    Taml: /[\u0B80-\u0BFF]/,
    Telu: /[\u0C00-\u0C7F]/,
    Knda: /[\u0C80-\u0CFF]/,
    Mlym: /[\u0D00-\u0D7F]/,
    Gujr: /[\u0A80-\u0AFF]/,
    Guru: /[\u0A00-\u0A7F]/,
    Sinh: /[\u0D80-\u0DFF]/,
    Mymr: /[\u1000-\u109F]/,
    Khmr: /[\u1780-\u17FF]/,
    Laoo: /[\u0E80-\u0EFF]/,
    Ethi: /[\u1200-\u137F]/,
    Hans: /[\u4E00-\u9FFF]/,
    Hant: /[\u4E00-\u9FFF]/,
    Jpan: /[\u3040-\u30FF\u4E00-\u9FFF]/,
    Kore: /[\uAC00-\uD7AF\u1100-\u11FF]/,
  };

  for (const l of official) {
    const re = scriptRanges[l.script];
    if (re && l.script !== 'Latn') {
      assert.ok(re.test(l.nativeName), `${l.code}: nativeName "${l.nativeName}" does not match script ${l.script}`);
    }
  }
});
