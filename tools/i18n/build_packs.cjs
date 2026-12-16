'use strict';
// i18n/packs/<code>.json (reviewable source of truth) -> android/.../locales/ui/<code>.js (runtime, lazy-loaded).
// Refuses to build a pack that fails structural validation (placeholders, empty, Hebrew, non-Western digits, unknown keys).
const fs = require('fs'), path = require('path');
const repo = path.resolve(__dirname, '../..');
const src = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/source_en.json'), 'utf8'));
const reg = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/languages.json'), 'utf8'));
const official = new Set(reg.languages.map((l) => l.code));
const outDir = path.join(repo, 'android/app/src/main/assets/web/locales/ui');
const STATUSES = ['source', 'human-reviewed', 'native-speaker-reviewed', 'expert-reviewed', 'ai-pending-review', 'machine-unverified'];
const ph = (s) => (s.match(/\{\d+\}/g) || []).sort().join(',');
// Every Nd digit system used by the 100 official languages (same zero-points as
// app.js toWest() / i18n_ui_catalog.js WEST_ZEROS). A pack value carrying any of
// these is rejected at build time instead of slipping into the runtime bundle.
const DIGIT_ZEROS = [0x0660, 0x06F0, 0x07C0, 0x0966, 0x09E6, 0x0A66, 0x0AE6, 0x0B66, 0x0BE6, 0x0C66, 0x0CE6, 0x0D66, 0x0DE6, 0x0E50, 0x0ED0, 0x0F20, 0x1040, 0x1090, 0x17E0, 0x1810, 0xFF10, 0xA9D0, 0x1BB0];
const NONWEST_DIGITS = new RegExp('[' + DIGIT_ZEROS.map((z) => '\\u' + z.toString(16).padStart(4, '0') + '-\\u' + (z + 9).toString(16).padStart(4, '0')).join('') + ']');
function validate(code, pack) {
  const errs = [];
  if (!official.has(code) && code !== 'en') errs.push('not an official non-English language');
  if (/^(he|iw|yi)$/.test(code)) errs.push('forbidden language');
  if (!STATUSES.includes(pack.status)) errs.push('bad status ' + pack.status);
  for (const [k, v] of Object.entries(pack.t || {})) {
    if (!(k in src)) { errs.push('unknown key: ' + k.slice(0, 60)); continue; }
    if (typeof v !== 'string' || !v.trim()) errs.push('empty: ' + k.slice(0, 60));
    else {
      if (ph(k) !== ph(v)) errs.push('placeholder mismatch: ' + k.slice(0, 60));
      if (/[֐-׿]/.test(v)) errs.push('Hebrew script: ' + k.slice(0, 60));
      if (NONWEST_DIGITS.test(v)) errs.push('non-Western digits: ' + k.slice(0, 60));
    }
  }
  return errs;
}
const keys = Object.keys(src);
const keysHash = require('crypto').createHash('sha256').update(JSON.stringify(keys)).digest('hex').slice(0, 12);
let bad = 0; const built = [];
if (require.main === module) fs.writeFileSync(path.join(outDir, '_keys.js'), '/* generated: English source keys for the UI catalog (tools/i18n/build_packs.cjs) */\nwindow.DF_UI_KEYS = ' + JSON.stringify({ hash: keysHash, k: keys }) + ';\n');
const files = fs.existsSync(path.join(repo, 'i18n/packs')) ? fs.readdirSync(path.join(repo, 'i18n/packs')).filter((f) => f.endsWith('.json')) : [];
for (const f of files) {
  const code = f.replace(/\.json$/, ''); const pack = JSON.parse(fs.readFileSync(path.join(repo, 'i18n/packs', f), 'utf8'));
  const errs = validate(code, pack);
  if (errs.length) { bad++; console.error(code, errs.slice(0, 10)); continue; }
  // Compact runtime form: values aligned to the shared key list in _keys.js (saves the English text in every pack).
  const v = keys.map((k) => (typeof pack.t[k] === 'string' ? pack.t[k] : null));
  const body = '/* generated from i18n/packs/' + f + ' by tools/i18n/build_packs.cjs — edit the JSON, not this file */\n(window.DF_UI_PACKS = window.DF_UI_PACKS || {})[' + JSON.stringify(code) + '] = ' + JSON.stringify({ status: pack.status, keysHash: keysHash, v: v }) + ';\n';
  if (require.main === module) fs.writeFileSync(path.join(outDir, code + '.js'), body); built.push(code);
}
if (require.main === module) { console.log('built', built.length, 'packs', bad ? '; INVALID: ' + bad : ''); process.exit(bad ? 1 : 0); }
module.exports = { validate, keysHash };
