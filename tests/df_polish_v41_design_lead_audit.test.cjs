'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css41 = fs.readFileSync(path.join(base, 'styles/df_polish_v41.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css41Clean = stripComments(css41);

test('lead designer v41: df_polish_v41 is loaded after v40, before the systemBars guard', () => {
  const v40 = html.indexOf('styles/df_polish_v40.css');
  const v41 = html.indexOf('styles/df_polish_v41.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v41 > v40, 'v41 link must follow v40');
  assert.ok(guard > v41 && guard < html.indexOf('</head>'), 'systemBars guard stays last in head');
});

test('lead designer v41: Nature Sounds lead the Sounds tab with elevated header', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(css41Clean, /#sec-sounds \.ns-header-card \{[^}]*background: var\(--df22-surface-selected\);[^}]*border: 2px solid var\(--df22-primary\);[^}]*padding: var\(--df22-space-5\) var\(--df22-space-4\);[^}]*margin-bottom: var\(--df22-space-4\);/s);
});

test('lead designer v41: 3D Spatial collapsible is clean and smooth', () => {
  assert.match(html, /id="dfPillar5SpatialMount" aria-expanded="false"/);
  assert.match(css41Clean, /#dfPillar5SpatialMount \.df-white-premium \{\s*transition: transform 0\.15s ease-out, opacity 0\.15s ease-out;\s*\}/);
  assert.match(css41Clean, /#dfPillar5SpatialMount\[aria-expanded="false"\] \.df-white-premium \{[^}]*padding: var\(--df22-space-5\) var\(--df22-space-4\);[^}]*margin: 4px 0 !important;/s);
  assert.match(css41Clean, /#dfPillar5SpatialMount\[aria-expanded="true"\] \.df-white-premium \{[^}]*padding: var\(--df22-space-5\) var\(--df22-space-4\);[^}]*margin: 4px 0 !important;/s);
  assert.match(css41Clean, /#dfPillar5SpatialMount \.df-spatial-body \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: var\(--df22-space-4\);/s);
});

test('lead designer v41: touch targets meet the 44px/48dp floor', () => {
  assert.match(css41Clean, /button, \.btn, \.nav-btn, \.action-btn, \.tab-btn, \.seg-pill, \.task-mini-sel \{[^}]*min-height: var\(--df22-touch\);[^}]*min-width: var\(--df22-touch\);/s);
  assert.match(css41Clean, /\.seg-pill, \.task-mini-sel, input\[type="range"\], \.df22-button \{[^}]*min-height: var\(--df22-touch\);/s);
});

test('lead designer v41: 120Hz smoothness with zero-latency taps and real reduced-motion block', () => {
  assert.match(css41Clean, /touch-action: manipulation;/);
  assert.doesNotMatch(css41Clean, /will-change:/);
  assert.doesNotMatch(css41Clean, /env\(safe-area-inset-/);
  assert.match(css41Clean, /@media \(prefers-reduced-motion: reduce\) \{/);
  assert.match(css41Clean, /#sec-notes \.df-studio-open button,\s*#sec-analytics \.df-studio-open button,\s*#sec-timer \.df-studio-open button,\s*#sec-tasks \.df-studio-open button,\s*#dfPillar5SpatialMount button \{\s*transition-property: transform, opacity, background-color, color,\s*border-color, box-shadow;/);
});

test('lead designer v41: reduced motion disables studio button transitions', () => {
  assert.match(css41Clean, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?#dfPillar5SpatialMount button \{\s*transition: none !important;\s*\}/);
});

test('lead designer v41: no layout-property transitions or width/height transitions in v41', () => {
  assert.doesNotMatch(css41Clean, /transition:[^;}]*\b(width|height|max-width|max-height)\b/);
});

test('lead designer v41: Nature Sounds remains lead with proper DOM order', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
});
