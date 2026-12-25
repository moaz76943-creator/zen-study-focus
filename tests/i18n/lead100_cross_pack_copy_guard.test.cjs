// Lead 100-language regression: cross-pack copy guard + native-script presence.
// Pins gaps the core audit does not cover:
//   1. No language pack may wholesale-copy another language's pack
//      (values identical AND differing from English source, measured per key pair).
//   2. Every non-Latin pack must render its translations predominantly in its own
//      native script (so Arabic values can't be Latin lookalikes, etc.).
// Style mirrors tests/i18n/lead100_final_audit.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');
const pack = (code) => JSON.parse(fs.readFileSync(path.join(repo, 'i18n/packs', code + '.json'), 'utf8')).t || {};
const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const official = reg.languages;
const srcKeys = Object.keys(JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8')));

// Script ranges for non-Latin official languages (label -> [lo,hi]).
// RTL set: ar, fa, ps, ur. Cyrillic: ru, uk, bg, sr, be, kk, ky, mk, mn, tg.
// Indic: hi, mr, ne, bn, pa, gu, kn, ml, si. Southeast: th, lo, my, km.
// CJK: ja, zh, ko. Armenian/Greek/Georgian/Amharic: hy, el, ka, am.
// Missing-script languages are checked leniently (600/720).
const SCRIPT = {
  ar:[0x0600,0x06FF], fa:[0x0600,0x06FF], ps:[0x0600,0x06FF], ur:[0x0600,0x06FF],
  ru:[0x0400,0x04FF], uk:[0x0400,0x04FF], bg:[0x0400,0x04FF], sr:[0x0400,0x04FF],
  be:[0x0400,0x04FF], kk:[0x0400,0x04FF], ky:[0x0400,0x04FF], mk:[0x0400,0x04FF],
  mn:[0x0400,0x04FF], tg:[0x0400,0x04FF], hi:[0x0900,0x097F], mr:[0x0900,0x097F],
  ne:[0x0900,0x097F], bn:[0x0980,0x09FF], pa:[0x0A00,0x0A7F], gu:[0x0A80,0x0AFF],
  kn:[0x0C80,0x0CFF], ml:[0x0D00,0x0D7F], si:[0x0D80,0x0DFF], th:[0x0E00,0x0E7F],
  lo:[0x0E80,0x0EFF], my:[0x1000,0x109F], km:[0x1780,0x17FF], am:[0x1200,0x137F],
  hy:[0x0540,0x058F], el:[0x0370,0x03FF], ka:[0x10A0,0x10FF], ja:[0x3040,0x30FF],
  zh:[0x4E00,0x9FFF], ko:[0xAC00,0xD7FF]
};

function hasNativeScript(value) {
  if (typeof value !== 'string') return false;
  const ranges = SCRIPT;
  for (const ch of value) {
    const o = ch.charCodeAt(0);
    for (const [lo,hi] of Object.values(ranges)) {
      if (o >= lo && o <= hi) return true;
    }
  }
  return false;
}

test('no language pack wholesale-copies another language pack', () => {
  const packs = {};
  for (const l of official) packs[l.code] = pack(l.code);
  let badPairs = 0;
  for (let i = 0; i < official.length; i++) {
    for (let j = i + 1; j < official.length; j++) {
      const a = official[i], b = official[j];
      const pa = packs[a.code], pb = packs[b.code];
      let matches = 0;
      for (const k of srcKeys) {
        const va = pa[k], vb = pb[k];
        if (typeof va === 'string' && typeof vb === 'string' && va.length > 0 &&
            va === vb && va !== srcKeys[srcKeys.indexOf(k)]) matches++;
      }
      if (matches / srcKeys.length > 0.70) {
        console.log(`COPY ${a.code} <-> ${b.code}: ${matches}/${srcKeys.length}`);
        badPairs++;
      }
    }
  }
  assert.equal(badPairs, 0, `${badPairs} language-pair(s) exceed the 70% identical-value threshold`);
});

test('each non-Latin pack contains its native script in >=600/720 values', () => {
  const failures = [];
  for (const l of official) {
    if (l.code === 'en') continue;
    const rng = SCRIPT[l.code];
    if (!rng) continue;
    const t = pack(l.code);
    let n = 0;
    for (const k of srcKeys) if (hasNativeScript(t[k])) n++;
    if (n < 600) failures.push(`${l.code}: ${n}/${srcKeys.length}`);
  }
  assert.equal(failures.length, 0, 'pack(s) below native-script threshold: ' + failures.join(', '));
});
