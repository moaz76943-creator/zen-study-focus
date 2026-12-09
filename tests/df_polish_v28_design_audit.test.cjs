'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css28 = fs.readFileSync(path.join(base, 'styles/df_polish_v28.css'), 'utf8');
const drawer = fs.readFileSync(path.join(base, 'modules/ui/studio_navigator_drawer.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('v28 loads after v27 and the Android-15 systemBars guard is last in <head>', () => {
  const v27 = html.indexOf('styles/df_polish_v27.css');
  const v28 = html.indexOf('styles/df_polish_v28.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  const headEnd = html.indexOf('</head>');
  assert.ok(v27 > -1 && v28 > v27, 'v28 must load after v27');
  assert.ok(guard > v28 && guard < headEnd, 'systemBars final guard must be the last style before </head>');
  assert.match(html, /max-width: min\(320px, calc\(100vw - 90px\)\) !important/);
  assert.doesNotMatch(stripComments(html.slice(guard, headEnd)), /env\(safe-area-inset-/);
});

test('bottom-nav labels are in-flow text for every tab (no 1px sr-only hiding)', () => {
  assert.match(css28, /\.bnav-btn > :is\(span\[data-i18n\], #navTrainingText\) \{\s*position: static !important;/s);
  assert.match(css28, /inline-size: auto !important;/);
  assert.match(css28, /-webkit-line-clamp: 2;/);
  // The focus-within re-hide from white_2100.css must be explicitly undone.
  assert.match(css28, /\.bnav-btn\.active > :is\(span\[data-i18n\], #navTrainingText\) \{[^}]*inline-size: auto !important;/s);
});

test('studio drawer rows are real buttons; close and pill carry honest ARIA', () => {
  assert.match(drawer, /<button type="button" class="studio-card interactive-action" data-studio="/);
  assert.match(drawer, /aria-label="Close studios panel"/);
  assert.match(drawer, /pill\.setAttribute\("aria-expanded", "true"\)/);
  assert.match(drawer, /pill\.setAttribute\("aria-expanded", "false"\)/);
  assert.doesNotMatch(drawer, /<div class="studio-card/);
});

test('Escape closes the studio drawer; launching a studio never stacks modals', () => {
  assert.match(drawer, /StudioNavigatorDrawer\.closeDrawer\(\)/);
  assert.match(drawer, /Never stack surfaces:[\s\S]*?close\(\);\s*launcher\(\);/);
});

test('120Hz + touch floors: no blanket will-change, 44px floors, reduced motion', () => {
  assert.match(css28, /contain: layout paint;/);
  assert.match(css28, /\.seg-pill:active[^{]*\{[^}]*will-change: transform, opacity;/s);
  assert.match(css28, /input:not\(\[type="range"\]\)[^{]*\{[^}]*min-height: 44px;/s);
  assert.match(css28, /@media \(prefers-reduced-motion: reduce\) \{/);
  assert.doesNotMatch(stripComments(css28), /env\(safe-area-inset-/);
});

test('Nature Sounds stay first and 3D Spatial stays below the grid (visual order)', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #soundsGridBox \{ order: 2; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
});
