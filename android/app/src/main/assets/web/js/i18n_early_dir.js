/* DEEP FOCUS — Early locale direction boot hint.
 *
 * Runs in <head> before first paint so a persisted RTL language (ar/fa/ur/ps)
 * never flashes an LTR layout. This is a cosmetic, read-only hint only:
 * app.js applies the authoritative signed config via applyLanguage() later.
 * No storage writes, no signature verification (that stays in app.js).
 */
(function () {
  'use strict';
  var RTL_CODES = { ar: true, fa: true, ur: true, ps: true };
  var EXCLUDED_CODES = { he: true, iw: true, yi: true };
  var CFG_KEYS = ['zen_fortress_cfg_v21', 'zen_fortress_cfg_v21_mirror'];

  function readSavedLang() {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    for (var i = 0; i < CFG_KEYS.length; i++) {
      try {
        var raw = localStorage.getItem(CFG_KEYS[i]);
        if (!raw) continue;
        var packet = JSON.parse(raw);
        var cfg = null;
        if (packet && typeof packet.payload === 'string') cfg = JSON.parse(packet.payload);
        else if (packet && typeof packet === 'object') cfg = packet;
        if (cfg && typeof cfg.lang === 'string' && cfg.lang.trim()) return cfg.lang;
      } catch (e) { /* corrupt hint must never block boot; try the mirror */ }
    }
    return null;
  }

  function normalizeCode(lang) {
    if (typeof lang !== 'string') return null;
    var code = lang.trim().toLowerCase().split('-')[0].split('_')[0];
    if (!/^[a-z]{2,3}$/.test(code)) return null;
    if (EXCLUDED_CODES[code]) return null;
    return code;
  }

  try {
    var code = normalizeCode(readSavedLang());
    if (!code || typeof document === 'undefined' || !document.documentElement) return;
    var dir = RTL_CODES[code] ? 'rtl' : 'ltr';
    document.documentElement.setAttribute('lang', code);
    document.documentElement.setAttribute('dir', dir);
    if (typeof window !== 'undefined') window.dfEarlyLocaleHint = { lang: code, dir: dir };
  } catch (e) { /* boot hint is best-effort; app.js remains authoritative */ }
})();
