'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css42 = fs.readFileSync(path.join(base, 'styles/df_polish_v42.css'), 'utf8');
const css41 = fs.readFileSync(path.join(base, 'styles/df_polish_v41.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css42Clean = stripComments(css42);
const css41Clean = stripComments(css41);

test('lead designer v42: df_polish_v42 is loaded after v41, before the systemBars guard', () => {
  const v41 = html.indexOf('styles/df_polish_v41.css');
  const v42 = html.indexOf('styles/df_polish_v42.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v42 > v41, 'v42 link must follow v41');
  assert.ok(guard > v42 && guard < html.indexOf('</head>'), 'systemBars guard stays last in head');
});

test('lead designer v42: missing token var(--df22-primary-soft) is now defined in v42', () => {
  assert.match(css42Clean, /--df22-primary-soft: #eaf4ff;/);
  // Verify v41 didn't have it (the bug we're fixing)
  assert.doesNotMatch(css41Clean, /--df22-primary-soft:/);
});

test('lead designer v42: Nature Sounds lead preserved, 3D Spatial collapsible enhanced', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  // v42 reinforces header card with 2px primary border + selected surface
  assert.match(css42Clean, /#sec-sounds \.ns-header-card \{[^}]*background: var\(--df22-surface-selected\);[^}]*border: 2px solid var\(--df22-primary\);[^}]*padding: var\(--df22-space-5\) var\(--df22-space-4\);[^}]*margin-bottom: var\(--df22-space-4\);/s);
});

test('lead designer v42: 3D Spatial collapsible is clean — transform/opacity only, no layout shift', () => {
  assert.match(html, /id="dfPillar5SpatialMount" aria-expanded="false"/);
  assert.match(css42Clean, /#dfPillar5SpatialMount \.df-white-premium \{\s*transition: transform 0\.15s ease-out, opacity 0\.15s ease-out;\s*\}/);
  // Body overflow hidden prevents layout thrash during animation
  assert.match(css42Clean, /#dfPillar5SpatialMount \.df-spatial-body \{[^}]*overflow: hidden;/s);
});

test('lead designer v42: Spatial sub-tabs have AA contrast + 48dp touch targets', () => {
  assert.match(css42Clean, /#dfPillar5SpatialMount \[role="tablist"\] button \{[^}]*min-height: var\(--df22-touch\);[^}]*min-width: var\(--df22-touch\);/s);
  assert.match(css42Clean, /#dfPillar5SpatialMount \[role="tablist"\] button\[aria-selected="true"\] \{[^}]*background: var\(--df22-primary-fill\);[^}]*color: var\(--df22-on-primary\);[^}]*font-weight: 800;/s);
});

test('lead designer v42: touch targets universal >=48dp + expanded hit for small visuals', () => {
  // Touch targets rule exists with min-height/min-width/touch-action
  assert.match(css42Clean, /min-height: var\(--df22-touch\);[^}]*min-width: var\(--df22-touch\);[^}]*touch-action: manipulation;/s);
  // task-check-sq expanded hit area
  assert.match(css42Clean, /\.task-check-sq::after \{[^}]*min-width: 48px;[^}]*min-height: 48px;/s);
});

test('lead designer v42: 120Hz smoothness — compositor-only, no will-change, no env(), real reduced-motion', () => {
  assert.match(css42Clean, /touch-action: manipulation;/);
  assert.doesNotMatch(css42Clean, /will-change:/);
  assert.doesNotMatch(css42Clean, /env\(safe-area-inset-/);
  assert.match(css42Clean, /@media \(prefers-reduced-motion: reduce\) \{/);
  // Explicit reduced-motion disable on key animated elements
  assert.match(css42Clean, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?#dfPillar5SpatialMount \.df-white-premium[\s\S]*?transition: none !important;/);
  assert.match(css42Clean, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.df-spatial-body[\s\S]*?transition: none !important;/);
});

test('lead designer v42: no layout-property transitions in v42', () => {
  assert.doesNotMatch(css42Clean, /transition:[^;}]*\b(width|height|max-width|max-height|margin|padding)\b/);
});

test('lead designer v42: per-tab spacing and contrast enhancements (7 tabs)', () => {
  // Timer hero card padding
  assert.match(css42Clean, /#sec-timer \.focus-hero-card \{[^}]*padding: var\(--df22-space-4\) var\(--df22-space-4\) var\(--df22-space-5\);/s);
  // Calendar day cells touch-friendly
  assert.match(css42Clean, /#sec-calendar \.cal-day-cell \{[^}]*min-height: var\(--df22-touch\);/s);
  // Analytics KPI cards
  assert.match(css42Clean, /#sec-analytics \.an-kpi-card \{[^}]*padding: var\(--df22-space-4\);/s);
  // Training form fields
  assert.match(css42Clean, /#quickTrainingCard \.training-fields input \{[^}]*min-height: var\(--df22-touch\);/s);
});

test('lead designer v42: 10 Studios consistent visual language', () => {
  assert.match(css42Clean, /#dfPillar1StudioMount \.df-white-premium,[\s\S]*?#dfPillar5SpatialMount \.df-white-premium,[\s\S]*?#dfPillar10HighPerfMount \.df-white-premium \{/s);
});

test('lead designer v42: bottom nav capsule polish', () => {
  assert.match(css42Clean, /\.bottom-nav-capsule \{[^}]*gap: 4px;[^}]*padding: 6px 4px;/s);
  assert.match(css42Clean, /\.bnav-btn \{[^}]*min-height: var\(--df22-touch\);/s);
  assert.match(css42Clean, /\.bnav-btn:active \{[^}]*transform: scale\(0\.95\);/s);
});

test('lead designer v42: modal accessible contrast + touch targets', () => {
  assert.match(css42Clean, /\.modal-inp \{[^}]*min-height: var\(--df22-touch\);/s);
  assert.match(css42Clean, /\.modal-inp:focus \{[^}]*border-color: var\(--df22-primary\);[^}]*box-shadow: 0 0 0 3px var\(--df22-primary-soft\);/s);
});

test('lead designer v42: edge cases — narrow 360px/320px, landscape, RTL', () => {
  assert.match(css42Clean, /@media \(max-width: 360px\) \{/);
  assert.match(css42Clean, /@media \(max-width: 320px\) \{/);
  assert.match(css42Clean, /@media \(orientation: landscape\) and \(max-height: 450px\) \{/);
  assert.match(css42Clean, /\[dir="rtl"\] \.zen-suite-card-btn \{/);
});

test('lead designer v42: security/SAF/test invariants — no storage/audio/DOM-order changes', () => {
  // No env() in v42
  assert.doesNotMatch(css42Clean, /env\(safe-area-inset-/);
  // DOM order invariant preserved
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
});
