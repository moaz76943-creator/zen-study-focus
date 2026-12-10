'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css33 = fs.readFileSync(path.join(base, 'styles/df_polish_v33.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('lead designer v33: df_polish_v33 is loaded after v32, before the systemBars guard', () => {
  const v32 = html.indexOf('styles/df_polish_v32.css');
  const v33 = html.indexOf('styles/df_polish_v33.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v33 > v32, 'v33 link must follow v32');
  // The guard's <style id=...> is the first occurrence; it must remain the
  // last stylesheet in <head> (after v33) and before </head>.
  assert.ok(guard > v33 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer v33: sounds pills get the edge-fade affordance and never shrink', () => {
  assert.match(css33, /#sec-sounds \.segmented-pills-bar \{[^}]*mask-image: linear-gradient\(to right,/s);
  assert.match(css33, /\[dir="rtl"\] #sec-sounds \.segmented-pills-bar \{[^}]*mask-image: linear-gradient\(to left,/s);
  assert.match(css33, /#sec-sounds \.segmented-pills-bar > \.seg-pill \{[^}]*flex: none;/s);
});

test('lead designer v33: studio range sliders and analytics date inputs meet the 44px floor', () => {
  assert.match(css33, /#dfPillar5SpatialMount input\[type="range"\][^{]*\{[^}]*min-height: 44px;/s);
  assert.match(css33, /#dfPillar9BotanicalHeatmapMount input\[type="range"\][^{]*\{[^}]*min-height: 44px;/s);
  assert.match(css33, /#sec-analytics input\[type="date"\] \{[^}]*min-height: 44px;/s);
  // Root cause: the Analytics filter builder emitted inline 42px, which
  // no stylesheet floor can override — it now emits the 44px floor.
  const analyticsStudio = fs.readFileSync(path.join(base, 'analytics_studio.js'), 'utf8');
  assert.match(analyticsStudio, /el\.style\.cssText='min-height:44px;background:#fff;color:#14213d/);
});

test('lead designer v33: sound tile switch off-state is legible without overriding the playing state', () => {
  assert.match(css33, /#soundsGridBox \.sound-Rich-tile \.stile-switch \{[^}]*background: rgba\(15, 23, 42, 0\.55\);/s);
  // Playing state (higher specificity, cyan track) must still exist in the base sheet.
  assert.match(html + css33, /\.sound-Rich-tile\.playing \.stile-switch \{ background: #00d2ff;/);
});

test('lead designer v33: calendar agenda meta text no longer uses the failing --text-muted on light cards', () => {
  assert.match(app, /catSpan\.style\.cssText = 'color:#475569; font-size:0\.7rem;';/);
  assert.match(app, /bodyDiv\.style\.cssText = 'color:#475569; font-size:0\.74rem;/);
});

test('lead designer v33: no safe-area env() re-add (final guard owns insets)', () => {
  assert.doesNotMatch(stripComments(css33), /env\(safe-area-inset-/);
});

test('lead designer v33: Nature Sounds still lead; Spatial stays collapsed-by-default mount', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(html, /id="dfPillar5SpatialMount" aria-expanded="false"/);
});
