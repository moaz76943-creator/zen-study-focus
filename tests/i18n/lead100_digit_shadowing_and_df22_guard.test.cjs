'use strict';
/*
 * lead100_digit_shadowing_and_df22_guard.test.cjs
 *
 * Regression guards for three 100-language audit defects:
 *
 * 1. SHADOWED DIGIT VALIDATOR (app.js): window.dfValidateWesternNumeralsOnly was
 *    assigned twice — the comprehensive Unicode-Nd validator near the top of
 *    app.js, and a narrow Arabic/Persian-only stub ~27k lines later. Browsers
 *    execute top-to-bottom, so the stub won: dfNormalizeAllUnicodeDigits()
 *    (which delegates to the validator) returned `undefined` for every input,
 *    and detection silently narrowed to two digit systems. The existing
 *    major_fixes_behavioral test extracted only the FIRST definition, so the
 *    shadow stayed hidden. Here every assignment is evaluated in file order
 *    (last-wins, like the browser) and there must be exactly one.
 *
 * 2. MISSING DIGIT SYSTEMS (jv / su): toWest() (app.js WESTERN_DIGIT_ZERO_POINTS)
 *    and the UI catalog (WEST_ZEROS) covered 21 Nd blocks but not Javanese
 *    (U+A9D0) or Sundanese (U+1BB0) — both official catalog languages. Their
 *    native digits would pass through unconverted. The pack builder's digit
 *    ban was narrower still (14 blocks). All three now share the full
 *    23-zero set, and packs are verified clean under the widened ban.
 *
 * 3. DF22 APPLY CLOBBER (locale_premium_v22.js): apply() wrote the English row
 *    for every language outside the 20 premium tables (and for dialect codes
 *    like pt-BR, which integration_v22 passes via cfg.lang), overwriting text
 *    the catalog/DICT layers had localized. apply() must now no-op for
 *    unsupported bases and resolve dialects to their base table.
 *
 * Digit samples below are written as \u escapes: Javanese and Cham digits are
 * near-identical glyphs, and a pasted literal once silently tested the wrong
 * block (U+AA51 Cham instead of U+A9D0 Javanese).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const WEB = path.join(ROOT, 'android/app/src/main/assets/web');
const appJs = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const catalogJs = fs.readFileSync(path.join(WEB, 'i18n_ui_catalog.js'), 'utf8');

const JAVA_DIGITS = '\uA9D0\uA9D1\uA9D2\uA9D3\uA9D4\uA9D5\uA9D6\uA9D7\uA9D8\uA9D9';
const SUNDA_DIGITS = '\u1BB0\u1BB1\u1BB2\u1BB3\u1BB4\u1BB5\u1BB6\u1BB7\u1BB8\u1BB9';

// Balanced-brace extraction of an assignment starting at idx (string aware).
function extractAssignment(src, idx) {
  let depth = 0, inStr = null, esc = false, started = false;
  for (let i = idx; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') { depth++; started = true; }
    else if (ch === '}') { depth--; if (started && depth === 0) return src.slice(idx, i + 1) + ';'; }
  }
  throw new Error('unbalanced assignment at ' + idx);
}
function assignmentsOf(src, name) {
  const out = [];
  const re = new RegExp('window\\.' + name + '\\s*=', 'g');
  let m;
  while ((m = re.exec(src))) out.push(m.index);
  return out;
}

test('app.js assigns dfValidateWesternNumeralsOnly exactly once (no shadow stub)', () => {
  const defs = assignmentsOf(appJs, 'dfValidateWesternNumeralsOnly');
  assert.equal(defs.length, 1,
    `expected exactly 1 window.dfValidateWesternNumeralsOnly assignment, found ${defs.length} at lines ` +
    defs.map((i) => appJs.slice(0, i).split('\n').length).join(','));
});

test('runtime (last-wins) digit validator + normalizer cover all catalog digit systems', () => {
  const sandbox = { window: {}, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  // Evaluate every assignment in file order, exactly as the browser would.
  const chunks = [];
  for (const name of ['dfValidateWesternNumeralsOnly', 'dfNormalizeAllUnicodeDigits']) {
    for (const idx of assignmentsOf(appJs, name)) chunks.push({ idx, code: extractAssignment(appJs, idx) });
  }
  chunks.sort((a, b) => a.idx - b.idx);
  vm.runInContext(chunks.map((c) => c.code).join('\n'), sandbox);
  const validate = sandbox.dfValidateWesternNumeralsOnly;
  const normalize = sandbox.dfNormalizeAllUnicodeDigits;
  assert.equal(typeof validate, 'function');
  assert.equal(typeof normalize, 'function');
  assert.equal(validate('0123456789').hasNonWesternDigits, false);
  for (const [label, s] of [
    ['Arabic-Indic', '\u0661\u0662\u0663'], ['Persian', '\u06F1\u06F2\u06F3'],
    ['Devanagari', '\u0967\u0968\u0969'], ['Bengali', '\u09E7\u09E8\u09E9'],
    ['Gurmukhi', '\u0A67\u0A68\u0A69'], ['Gujarati', '\u0AE7\u0AE8\u0AE9'],
    ['Nko', '\u07C1\u07C2\u07C3'], ['Adlam', '\u{1E951}\u{1E952}'],
    ['Javanese', '\uA9D1\uA9D2\uA9D3'], ['Sundanese', '\u1BB1\u1BB2\u1BB3'],
    ['fullwidth', '\uFF11\uFF12\uFF13'],
  ]) {
    assert.equal(validate(s).hasNonWesternDigits, true, `${label} digits must be flagged`);
  }
  // The normalizer must return a string (the shadow stub made it return undefined).
  assert.equal(normalize('\u{1E951}\u{1E952}\u{1E953}-\u0661\u0662\u0663-\u07C1\u07C2\u07C3'), '123-123-123');
  assert.equal(normalize('\uA9D0\uA9D1\uA9D2 \u1BB0\u1BB1\u1BB2'), '012 012');
  assert.equal(normalize('0123'), '0123');
});

function evalToWest() {
  const start = appJs.indexOf('const ARABIC_ZERO_OFFSET');
  const end = appJs.indexOf('function toWest', start);
  assert.ok(start >= 0 && end > start, 'toWest block not found');
  const consts = appJs.slice(start, end);
  const fnCode = extractAssignment(appJs, appJs.indexOf('function toWest', start)).replace(/^function toWest/, 'function __toWest');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(consts + '\n' + fnCode + '\nthis.__toWest = __toWest;', sandbox);
  return sandbox.__toWest;
}

test('toWest converts Javanese and Sundanese digits (official jv/su)', () => {
  const toWest = evalToWest();
  assert.equal(toWest(JAVA_DIGITS), '0123456789');
  assert.equal(toWest(SUNDA_DIGITS), '0123456789');
  assert.equal(toWest('\u0661\u0662\u0663'), '123');
  assert.equal(toWest('\u06F1\u06F2\u06F3'), '123');
  assert.equal(toWest('0123'), '0123');
});

test('catalog WEST_ZEROS includes Javanese + Sundanese and matches app.js zero set', () => {
  const parseZeros = (src, from) => {
    const slice = src.slice(src.indexOf('[', src.indexOf(from)), src.indexOf(']', src.indexOf(from)));
    return slice.split(',').map((t) => t.trim()).filter(Boolean)
      .map((t) => (/^0x/i.test(t) ? parseInt(t, 16) : t === 'ARABIC_ZERO_OFFSET' ? 0x0660 : t === 'PERSIAN_ZERO_OFFSET' ? 0x06F0 : NaN));
  };
  const appZeros = parseZeros(appJs, 'const WESTERN_DIGIT_ZERO_POINTS');
  const catZeros = parseZeros(catalogJs, 'var WEST_ZEROS');
  assert.deepEqual([...catZeros].sort((a, b) => a - b), [...appZeros].sort((a, b) => a - b),
    'app.js and i18n_ui_catalog.js digit zero-points drifted');
  for (const z of [0xA9D0, 0x1BB0]) {
    assert.ok(appZeros.includes(z), `app.js toWest missing zero-point 0x${z.toString(16)}`);
    assert.ok(catZeros.includes(z), `catalog WEST_ZEROS missing zero-point 0x${z.toString(16)}`);
  }
});

test('build_packs validator rejects non-Western digits in every catalog digit system', () => {
  const { validate } = require(path.join(ROOT, 'tools/i18n/build_packs.cjs'));
  const mk = (v) => ({ status: 'ai-pending-review', t: { Analytics: v } });
  const digitErrors = (v) => validate('th', mk(v)).filter((e) => e.includes('non-Western digits'));
  assert.equal(digitErrors('Analytics 12').length, 0, 'Western digits must pass');
  for (const [label, v] of [
    ['Javanese', 'Analytics \uA9D1\uA9D2'], ['Sundanese', 'Analytics \u1BB1\u1BB2'],
    ['Gurmukhi', 'Analytics \u0A67\u0A68'], ['Oriya', 'Analytics \u0B67\u0B68'],
    ['Sinhala', 'Analytics \u0DE7\u0DE8'], ['Nko', 'Analytics \u07C1\u07C2'],
    ['Mongolian', 'Analytics \u1811\u1812'], ['fullwidth', 'Analytics \uFF11\uFF12'],
    ['Arabic-Indic', 'Analytics \u0661\u0662'], ['Devanagari', 'Analytics \u0967\u0968'],
  ]) {
    assert.ok(digitErrors(v).length > 0, `${label} digits must be rejected at build time`);
  }
});

test('ZenNumerals guard sanitizes every catalog digit system and never false-negatives', () => {
  const n = require(path.join(WEB, 'js/numeral_invariant_guard.js'));
  assert.equal(
    n.sanitizeToWesternDigits('\uA9D1\uA9D2 \u1BB1\u1BB2 \u0AE7\u0AE8 \u0A67\u0A68'),
    '12 12 12 12');
  for (const s of [JAVA_DIGITS, SUNDA_DIGITS, '\u0AE7\u0AE8\u0AE9', '\u0A67\u0A68\u0A69', '\u0B67\u0B68\u0B69', '\u1811\u1812\u1813', '\uFF11\uFF12\uFF13']) {
    assert.equal(n.containsOnlyWesternDigits(s), false, `should detect non-Western digits in ${JSON.stringify(s)}`);
  }
  assert.equal(n.containsOnlyWesternDigits('2026-10-26'), true);
  // System formatting paths stay Western.
  assert.ok(n.formatTimerDisplay(1500).includes('25:00'));
});

test('DF22Locale.apply no-ops for unsupported languages and resolves dialect bases', () => {
  const sandbox = { window: {}, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(WEB, 'locale_premium_v22.js'), 'utf8'), sandbox);
  const L = sandbox.window.DF22Locale;
  assert.ok(L && L.translations && L.translations.en);

  const mkEl = (key) => ({
    _attrs: { 'data-df22-i18n': key },
    textContent: 'ORIGINAL',
    getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; },
    setAttribute() {},
  });
  const mkRoot = (els) => ({
    querySelectorAll(sel) {
      const attr = sel.slice(1, -1);
      return els.filter((e) => attr in e._attrs);
    },
  });

  // Unsupported language (th is an official catalog language but has no DF22
  // table): must NOT write the English row over localized text.
  const thEl = mkEl('start');
  assert.equal(L.apply(mkRoot([thEl]), 'th'), 0);
  assert.equal(thEl.textContent, 'ORIGINAL');

  // Dialect code resolves to its base table (integration_v22 passes cfg.lang,
  // which may be pt-BR): Portuguese label applied, not English.
  const ptEl = mkEl('start');
  assert.equal(L.apply(mkRoot([ptEl]), 'pt-BR'), 1);
  assert.equal(ptEl.textContent, L.translations.pt.start);
  assert.notEqual(ptEl.textContent, L.translations.en.start);

  // Supported base still behaves exactly as before.
  const arEl = mkEl('start');
  assert.equal(L.apply(mkRoot([arEl]), 'ar'), 1);
  assert.equal(arEl.textContent, L.translations.ar.start);
});
