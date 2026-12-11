'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css35 = fs.readFileSync(path.join(base, 'styles/df_polish_v35.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const qt = fs.readFileSync(path.join(base, 'quick_training.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css35Clean = stripComments(css35);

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

test('lead designer v35: df_polish_v35 is loaded after v34, before the systemBars guard', () => {
  const v34 = html.indexOf('styles/df_polish_v34.css');
  const v35 = html.indexOf('styles/df_polish_v35.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v35 > v34, 'v35 link must follow v34');
  assert.ok(guard > v35 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer v35: Nature Sounds still leads the Sounds tab and 3D Spatial stays collapsible', () => {
  // Headline hierarchy invariants (flex order in the inline sheet): Nature
  // Sounds header/caption first, category pills next, collapsible 3D
  // Spatial card last with its aria-expanded toggle wired in app.js.
  assert.match(html, /#natureSoundsHeader \{ order: 0;/);
  assert.match(html, /#sec-sounds > \.segmented-pills-bar \{ order: 1;/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(app, /btnLaunch3DSpatialStudio[\s\S]{0,400}aria-expanded/);
  assert.match(app, /__dfSpatialCollapsed/);
});

test('lead designer v35: light-mode micro-text contrast re-claims meet AA (>= 4.5:1)', () => {
  // Each selector below carried a hardcoded gray that failed on white.
  const pairs = [
    [/body:not\(\.deep-lockdown\) \.header-sub-caption \{\s*color: #50617a;/, '#50617a', '#ffffff'],
    [/body:not\(\.deep-lockdown\) \.home-domains-heading small \{\s*color: #50617a;/, '#50617a', '#ffffff'],
    [/body:not\(\.deep-lockdown\) \.training-summary-text small \{\s*color: #50617a;/, '#50617a', '#ffffff'],
    [/body:not\(\.deep-lockdown\) \.training-exercises-head span \{\s*color: #50617a;/, '#50617a', '#ffffff'],
    [/body:not\(\.deep-lockdown\) #sec-analytics \.wave-chart-card \.an-kpi-trend \{\s*color: #0e765d;/, '#0e765d', '#ffffff'],
    [/body:not\(\.deep-lockdown\) \.small-kicker \{\s*color: #3d6ca6;/, '#3d6ca6', '#ffffff'],
    [/body:not\(\.deep-lockdown\) \.zen-tool-arrow \{\s*color: #64748b;/, '#64748b', '#ffffff'],
    [/\.focus-status \{\s*color: #0e765d;/, '#0e765d', '#ebfcf7'],
    [/\.tp-amber \{\s*color: #b45309;/, '#b45309', '#fef3c7'],
    [/\.tp-emerald \{\s*color: #047857;/, '#047857', '#d1fae5']
  ];
  for (const [re, fg, bg] of pairs) {
    assert.match(css35Clean, re, 'v35 must re-claim ' + fg + ' on ' + bg);
    assert.ok(contrast(fg, bg) >= 4.5, fg + ' on ' + bg + ' must be >= 4.5:1, got ' + contrast(fg, bg).toFixed(2));
  }
  // Why the fixes are light-scoped: the retired grays already pass on the
  // dark lockdown surface, so dark rendering must stay byte-identical.
  assert.ok(contrast('#73819a', '#0f172a') >= 4.5);
  assert.ok(contrast('#8391a8', '#0f172a') >= 4.5);
  assert.ok(contrast('#71839f', '#0f172a') >= 4.5);
});

test('lead designer v35: builder-emitted light-surface grays fixed at the source, dark one untouched', () => {
  // Spatial radar labels sit on radarWrap (#f8fafc); pods divider on
  // introCard (#f8fafc); botanical date on planter item (#f8fafc).
  assert.match(app, /rLabel\.setAttribute\('fill', '#64748b'\);/);
  assert.match(app, /divider\.style\.cssText = 'text-align:center;font-size:11px;color:#64748b;font-weight:700;margin:4px 0;';/);
  assert.match(app, /dateSpan\.style\.cssText = 'font-size:9px;color:#64748b;';/);
  assert.ok(contrast('#64748b', '#f8fafc') >= 4.5);
  // The ghost-card description lives on a dark gradient (#1e293b -> #0f172a)
  // where #94a3b8 already passes; darkening it there would REGRESS contrast.
  assert.match(app, /gDesc\.style\.cssText = 'font-size:11px;color:#94a3b8;line-height:1\.4;';/);
  assert.ok(contrast('#94a3b8', '#1e293b') >= 4.5);
});

test('lead designer v35: the last two unfloored studio sliders meet the 44px floor', () => {
  assert.match(css35Clean, /#dfPillar6SyllabusMount input\[type="range"\] \{\s*min-height: 44px;\s*\}/);
  assert.match(css35Clean, /#dfNatureVolumeSlider \{\s*min-height: 44px;\s*\}/);
  // Root cause stays unfloored at the builder: capSlider carries only
  // width/accent-color inline, so the stylesheet floor applies.
  assert.match(app, /capSlider\.style\.cssText = 'width:100%;accent-color:#2563eb;'/);
});

test('lead designer v35: 120Hz — no layout-property transitions on shell, bars, or progress fills', () => {
  assert.match(css35Clean, /\.app-shell \{\s*transition: none;\s*\}/);
  assert.match(css35Clean, /\.mbar-fill \{\s*transition: none;\s*will-change: auto;\s*transform: none;\s*\}/);
  assert.match(css35Clean, /\.training-progress-bar span,\s*\.today-progress-track span \{[^}]*width: 100%;[^}]*transform: scaleX\(0\);[^}]*transform-origin: inline-start;[^}]*transition: transform 0\.2s ease;/s);
  // Setters drive the compositor transform; no width writes remain.
  assert.match(qt, /getElementById\('qtProgressFill'\)\.style\.transform='scaleX\('/);
  assert.match(qt, /getElementById\('todayPlanFill'\)\.style\.transform = 'scaleX\('/);
  assert.doesNotMatch(qt, /getElementById\('qtProgressFill'\)\.style\.width/);
  assert.doesNotMatch(qt, /getElementById\('todayPlanFill'\)\.style\.width/);
  // The retired declarations really existed (the fix is not vacuous).
  assert.match(html, /\.mbar-fill \{[^}]*transition: height 0\.3s;/s);
  assert.match(html, /transition: max-width 0\.25s/);
  assert.match(html, /\.training-progress-bar span,\.today-progress-track span \{[^}]*transition:width \.2s;/s);
});
