'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css28 = fs.readFileSync(path.join(base, 'styles/df_polish_v28.css'), 'utf8');
const drawer = fs.readFileSync(path.join(base, 'modules/ui/studio_navigator_drawer.js'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('lead designer: df_polish_v28 is actually loaded, after v27, before the systemBars guard', () => {
  const v27 = html.indexOf('styles/df_polish_v27.css');
  const v28 = html.indexOf('styles/df_polish_v28.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v28 > v27, 'v28 link must follow v27');
  assert.ok(guard > v28 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer: Nature Sounds lead the Sounds tab; collapsed 3D Spatial is a slim row', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(css28, /#dfPillar5SpatialMount\[aria-expanded="false"\] \.df-white-premium \{[^}]*padding: 10px 14px !important;/s);
  assert.match(css28, /#sec-sounds \.segmented-pills-bar > \.seg-pill \{ min-height: 44px;/);
  assert.match(css28, /#soundsGridBox input\[type="range"\] \{ min-height: 44px;/);
  assert.doesNotMatch(stripComments(css28), /env\(safe-area-inset-/);
});

test('lead designer: 120Hz tap smoothness without permanent layer promotion', () => {
  assert.match(css28, /touch-action: manipulation;/);
  assert.doesNotMatch(stripComments(app.slice(app.indexOf("bodyWrap.style.cssText = 'display:flex;flex-direction:column;gap:14px;"), app.indexOf("bodyWrap.style.cssText = 'display:flex;flex-direction:column;gap:14px;") + 140)), /will-change/);
  assert.match(app, /navBar\.setAttribute\('role', 'tablist'\)/);
  assert.match(app, /b\.setAttribute\('aria-selected', String\(isSelected\)\)/);
});

test('lead designer: studio drawer is AA-contrast and manages focus in and out', () => {
  assert.match(drawer, /color: #b8bfca;/);
  assert.doesNotMatch(drawer, /color: #888;|color: #555;/);
  assert.match(drawer, /zenCloseDrawerBtn"\)[\s\S]{0,140}?\.focus\(\)/);
  assert.match(drawer, /returnFocus !== false && focusInside/);
  assert.match(drawer, /this\.closeDrawer\(false\)/);
});
