'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css37 = fs.readFileSync(path.join(base, 'styles/df_polish_v37.css'), 'utf8');
const css39 = fs.readFileSync(path.join(base, 'styles/df_polish_v39.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const qt = fs.readFileSync(path.join(base, 'quick_training.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css39Clean = stripComments(css39);

function luminance(hex) {
  const h = hex.replace('#', '');
  const parts = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = parts.map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(fg, bg) {
  let a = luminance(fg), b = luminance(bg);
  if (a < b) { const t = a; a = b; b = t; }
  return (a + 0.05) / (b + 0.05);
}

test('lead designer v39: df_polish_v39 is loaded after v38, before the systemBars guard', () => {
  const v38 = html.indexOf('styles/df_polish_v38.css');
  const v39 = html.indexOf('styles/df_polish_v39.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v39 > v38 && v38 > -1, 'v39 link must follow v38');
  assert.ok(guard > v39 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer v39: Notes studios P2/P3/P4/P7 no longer permanently occupy the Notes tab', () => {
  // Boot renders populated the four sec-notes mounts permanently; the
  // v30 P8 pattern now hides them until their opener marks them open.
  for (const id of ['dfPillar2SpeedReaderMount', 'dfPillar3StemMount', 'dfPillar4WhiteboardMount', 'dfPillar7FeynmanMount']) {
    assert.match(css39Clean, new RegExp('#' + id + ':not\\(\\.df-studio-open\\)'), id + ' hidden until opened');
  }
  assert.match(css39Clean, /display: none !important;/);
  assert.match(css39Clean, /#sec-notes \.df-studio-open \{[^}]*scroll-margin-top: 16px;/s);
  // Pillar 1 (Cornell Tri-Zone) has no opener — it is primary Notes
  // content and must NOT be hidden (hiding would strand the studio).
  assert.doesNotMatch(css39Clean, /#dfPillar1StudioMount:not/);
  // Each opener marks its mount open before its reduceMotion scroll.
  for (const fn of ['dfOpenSpeedReaderFromTimer', 'dfOpenStemStudioFromTimer', 'dfOpenWhiteboardStudioFromTimer', 'dfOpenFeynmanRecallStudio']) {
    const at = app.indexOf('window.' + fn);
    assert.ok(at > -1, fn + ' exists');
    assert.match(app.slice(at, at + 1600), /classList\.add\('df-studio-open'\)/, fn + ' marks its mount open');
    assert.match(app.slice(at, at + 1600), /reduceMotion \? 'auto' : 'smooth'/, fn + ' honors reduced motion');
  }
});

test('lead designer v39: 120Hz — v37 width-transition regression repaired at the cascade tail', () => {
  // The retired declaration really exists in v37 (the fix is not vacuous)…
  assert.match(css37, /\.training-progress-bar span,\s*\.today-progress-track span \{[^}]*transition: width 0\.3s/s);
  // …and v39 re-claims the compositor-only contract after it.
  assert.match(css39Clean, /\.training-progress-bar span,\s*\.today-progress-track span \{[^}]*width: 100% !important;[^}]*transform-origin: inline-start !important;[^}]*transition: transform 0\.2s ease !important;/s);
  // Setters drive the compositor transform; no width writes remain (v35 contract).
  assert.match(qt, /getElementById\('qtProgressFill'\)\.style\.transform='scaleX\('/);
  assert.match(qt, /getElementById\('todayPlanFill'\)\.style\.transform = 'scaleX\('/);
  assert.doesNotMatch(qt, /getElementById\('qtProgressFill'\)\.style\.width/);
  assert.doesNotMatch(qt, /getElementById\('todayPlanFill'\)\.style\.width/);
  assert.doesNotMatch(css39Clean, /transition:[^;}]*\b(width|height|max-width|max-height)\b/);
});

test('lead designer v39: 120Hz discipline — no will-change, no safe-area re-add, reduced-motion guard', () => {
  assert.doesNotMatch(css39Clean, /will-change/);
  assert.doesNotMatch(css39Clean, /env\(safe-area-inset-/);
  assert.match(css39Clean, /@media \(prefers-reduced-motion: reduce\) \{/);
});

test('lead designer v39: flashcard delete glyph meets AA on its light card; dark-surface gray untouched', () => {
  // The delete button renders on a light flashcard (white ring, #f1f5f9
  // divider): slate-400 failed AA there, re-claimed at the builder.
  assert.match(app, /delCardBtn\.style\.cssText = 'background:transparent;border:none;color:#64748b;font-size:11px;cursor:pointer;margin-inline-end:auto;';/);
  assert.ok(contrast('#64748b', '#ffffff') >= 4.5, '#64748b on white must pass AA, got ' + contrast('#64748b', '#ffffff').toFixed(2));
  assert.ok(contrast('#94a3b8', '#ffffff') < 4.5, 'previous slate-400 indeed failed AA on white');
  // The ghost-card description lives on a dark gradient where #94a3b8
  // already passes; darkening it would REGRESS contrast (v35 contract).
  assert.match(app, /gDesc\.style\.cssText = 'font-size:11px;color:#94a3b8;line-height:1\.4;';/);
  assert.ok(contrast('#94a3b8', '#1e293b') >= 4.5);
});

test('lead designer v39: Nature Sounds still lead the Sounds tab; 3D Spatial stays cleanly collapsible', () => {
  // Visual order chain in index.html flex rules (v27→v38 contract).
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > \.segmented-pills-bar \{ order: 1; \}/);
  assert.match(html, /#sec-sounds > #soundsGridBox \{ order: 2; \}/);
  assert.match(html, /#sec-sounds > \.mixer-status-bar \{ order: 3; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(html, /#sec-sounds > #df-tone-picker-card \{ order: 5; \}/);
  // DF09 invariant: tone picker stays before the grid in DOM source.
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
  // Collapsed by default: mount starts aria-expanded=false, JS defaults collapsed.
  assert.match(html, /id="dfPillar5SpatialMount" aria-expanded="false"/);
  assert.match(app, /window\.__dfSpatialCollapsed = true;/);
  assert.match(app, /bodyWrap\.style\.display = window\.__dfSpatialCollapsed \? 'none' : 'flex';/);
  assert.match(app, /bodyWrap\.inert = window\.__dfSpatialCollapsed;/);
  // Launcher is a truthful toggle wired to the same setter.
  assert.match(html, /id="btnLaunch3DSpatialStudio"[^>]*aria-expanded="false"[^>]*aria-controls="dfPillar5SpatialMount"/);
  assert.match(app, /window\.__dfSpatialSetCollapsed\(true\);/);
  assert.match(app, /launcherBtn\.setAttribute\('aria-expanded', String\(!window\.__dfSpatialCollapsed\)\);/);
  // Spatial sub-tab buttons animate only paint/compositor properties.
  assert.doesNotMatch(app, /border-radius:10px;border:none;font-size:11px;cursor:pointer;transition:all/);
  assert.match(app, /transition:background-color \.15s,color \.15s,box-shadow \.15s;/);
});
