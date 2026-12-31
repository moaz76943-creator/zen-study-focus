'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const repo = path.resolve(__dirname, '../..');
const packsDir = path.join(repo, 'i18n/packs');
const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const official = reg.languages.map((l) => l.code);
const scripts = new Map(reg.languages.map((l) => [l.code, l.script]));
const SHAPING_SCRIPTS = new Set(['Arab', 'Beng', 'Deva', 'Gujr', 'Guru', 'Knda', 'Mlym', 'Sinh', 'Taml', 'Telu', 'Thai', 'Mlym', 'Ethi']);

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/;
const ZEROWIDTH = /[\u200B-\u200D\uFEFF]/;

const files = fs.readdirSync(packsDir).filter((f) => f.endsWith('.json')).sort();
assert.equal(files.length, 100, 'expected 100 pack files');

for (const f of files) {
  const code = f.slice(0, -5);
  assert.ok(official.includes(code), `pack ${code} not in registry`);
  const pack = JSON.parse(fs.readFileSync(path.join(packsDir, f), 'utf8'));
  const shaping = SHAPING_SCRIPTS.has(scripts.get(code));
  for (const [k, v] of Object.entries(pack.t || {})) {
    assert.equal(typeof v, 'string', `${code}: ${k} non-string`);
    assert.ok(!CONTROL.test(v), `${code}: control char in ${JSON.stringify(k)}`);
    assert.ok(!BIDI.test(v), `${code}: bidi override char in ${JSON.stringify(k)}: ${JSON.stringify(v.slice(0, 40))}`);
    if (!shaping) {
      assert.ok(!ZEROWIDTH.test(v), `${code}: zero-width char in ${JSON.stringify(k)}: ${JSON.stringify(v.slice(0, 40))}`);
    }
    assert.equal(v, v.normalize('NFC'), `${code}: ${JSON.stringify(k)} not NFC-normalized`);
    assert.equal(v, Buffer.from(v, 'utf16le').toString('utf16le'), `${code}: ${JSON.stringify(k)} malformed UTF-16`);
  }
  assert.ok(typeof pack.status === 'string' && pack.status.trim(), `${code}: status required`);
  assert.ok(typeof pack.translator === 'string' && pack.translator.trim(), `${code}: translator credit required`);
}
console.log('ok - i18n pack Unicode hygiene across all 100 packs');