'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const css27 = fs.readFileSync(path.join(base, 'styles/df_polish_v27.css'), 'utf8');

test('Nature Sounds lead the Sounds tab and v27 loads after v26', () => {
  assert.ok(html.indexOf('styles/df_polish_v26.css') < html.indexOf('styles/df_polish_v27.css'));
  // Visual order rules (index inline CSS) keep header/pills/grid first.
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #soundsGridBox \{ order: 2; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(html, /#sec-sounds > #df-tone-picker-card \{ order: 5; \}/);
  // DF09 invariant: tone picker stays before the grid in DOM source.
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'));
});

test('photo-tile text is white on the photos, knob moves by transform (RTL-safe)', () => {
  assert.match(css27, /#soundsGridBox \.sound-Rich-tile \.stile-name \{[^}]*color: #ffffff !important;/s);
  assert.match(css27, /transform: translateX\(20px\)/);
  assert.match(css27, /\[dir="rtl"\] #soundsGridBox \.sound-Rich-tile\.playing \.stile-knob \{ transform: translateX\(-20px\); \}/);
  assert.doesNotMatch(css27, /\.stile-knob \{[^}]*transition:[^}]*\bleft\b/);
});

test('collapsed 3D Spatial leaves layout and tab order; expanded has no nested scroll trap', () => {
  assert.match(css27, /#dfPillar5SpatialMount\[aria-expanded="false"\] \.df-spatial-body \{ display: none !important; \}/);
  assert.match(css27, /#dfPillar5SpatialMount \.df-white-premium \{[^}]*max-height: none !important;/s);
  assert.match(app, /bodyWrap\.style\.display = window\.__dfSpatialCollapsed \? 'none' : 'flex';/);
  assert.match(app, /bodyWrap\.inert = window\.__dfSpatialCollapsed;/);
});

test('3D Spatial launcher is a truthful toggle synced from the panel setter', () => {
  assert.match(html, /id="btnLaunch3DSpatialStudio"[^>]*aria-expanded="false"[^>]*aria-controls="dfPillar5SpatialMount"/);
  assert.match(app, /alreadyHere && !window\.__dfSpatialCollapsed/);
  assert.match(app, /window\.__dfSpatialSetCollapsed\(true\);/);
  assert.match(app, /launcherBtn\.setAttribute\('aria-expanded', String\(!window\.__dfSpatialCollapsed\)\);/);
  assert.match(css27, /#btnLaunch3DSpatialStudio\[aria-expanded="true"\]::after/);
});

test('whole tile toggles playback, controls excluded, empty filter is not a blank grid', () => {
  assert.match(app, /tile\.addEventListener\('click', event => \{\s*if \(event\.target\.closest\('button, input, a, select, textarea'\)\) return;/s);
  assert.match(app, /className = 'sounds-empty-state'/);
  assert.match(css27, /\.sounds-empty-state \{/);
});

test('tab switching guards unknown sections, syncs aria-current, honors reduced motion', () => {
  assert.match(app, /const targetSection = secId \? document\.getElementById\(secId\) : null;\s*if \(!targetSection\) return false;/);
  assert.match(app, /b\.setAttribute\('aria-current', 'page'\)/);
  assert.match(app, /reduceMotion \? 'auto' : 'smooth'/);
  assert.match(html, /id="navTimer" aria-current="page"/);
  assert.match(css27, /@media \(prefers-reduced-motion: reduce\) \{/);
});

test('120Hz layer budget: no blanket will-change on chrome controls', () => {
  assert.match(css27, /\.seg-pill, \.bnav-btn, \.task-mini-sel, \.zen-compact-suite-btn,[^}]*will-change: auto;/s);
  assert.match(css27, /:active \{ will-change: transform, opacity; \}/);
});

test('fixed Studios pill is never inflated by the in-flow dock reserve', () => {
  const thumbZone = fs.readFileSync(path.join(base, 'modules/ui/thumb_zone_ergonomics_optimizer.js'), 'utf8');
  assert.doesNotMatch(thumbZone, /\.bottom-controls, #zenStudioTriggerPill, \.timer-presets/);
  assert.match(thumbZone, /\.bottom-controls, \.timer-presets \{/);
  assert.match(css27, /#zenStudioTriggerPill \{\s*padding-bottom: 12px !important;\s*height: auto;\s*max-height: 64px;/);
});
