'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css34 = fs.readFileSync(path.join(base, 'styles/df_polish_v34.css'), 'utf8');
const css38 = fs.readFileSync(path.join(base, 'styles/df_polish_v38.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('lead designer v38: sheet is loaded after v37, before the systemBars guard', () => {
  const v37 = html.indexOf('styles/df_polish_v37.css');
  const v38 = html.indexOf('styles/df_polish_v38.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v37 > 0 && v38 > v37, 'v38 link must follow v37');
  assert.ok(guard > v38 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer v38: Spatial title wraps instead of truncating (v34 sheet untouched)', () => {
  // Earlier sheet keeps its rule (monotonic chain: never edit old sheets)…
  assert.match(css34, /#dfPillar5SpatialMount \.df-white-premium > div:first-child h2 \{[^}]*text-overflow: ellipsis;/s);
  // …and v38 overrides it so the studio name is never hidden mid-word.
  assert.match(css38, /#dfPillar5SpatialMount \.df-white-premium > div:first-child h2 \{[^}]*white-space: normal !important;/s);
  assert.match(css38, /text-overflow: clip !important;/);
});

test('lead designer v38: phone pill bars get snap + edge fade, RTL-aware', () => {
  assert.match(css38, /scroll-snap-type: x proximity;/);
  assert.match(css38, /scroll-snap-align: start;/);
  assert.match(css38, /-webkit-mask-image: linear-gradient\(to right, #000 calc\(100% - 28px\), transparent\);/);
  assert.match(css38, /\[dir="rtl"\] #sec-sounds \.segmented-pills-bar \{/);
  assert.match(css38, /linear-gradient\(to left, #000 calc\(100% - 28px\), transparent\)/);
});

test('lead designer v38: mixer status falls back to Ready when nothing plays', () => {
  // Still names what is playing, after the locale bridge (v29 contract)…
  assert.match(app, /mixerStatus\.textContent = '🎵 ' \+ playingNames\.join\(' · '\);/);
  const bridge = app.indexOf('bindSoundStudio({');
  const update = app.indexOf("getElementById('mixerStatusTxt')");
  assert.ok(update > bridge, 'status update must run after bindSoundStudio');
  // …and now resets to the localized ready string instead of going stale.
  assert.match(app, /\} else \{\s*\/\/ Nothing is playing[\s\S]{0,220}?mixerStatus\.textContent = d\.mixerReady \|\| '🎵 Pure Nature Studio Ready';/);
});

test('lead designer v38: 120Hz discipline — no will-change, reduced-motion guard', () => {
  assert.doesNotMatch(stripComments(css38), /will-change/);
  assert.match(css38, /@media \(prefers-reduced-motion: reduce\) \{/);
  assert.match(css38, /#soundsGridBox \.sound-Rich-tile \{[^}]*transition: none !important;/s);
});

test('lead designer v38: mixer bar wraps, sounds grid goes 3-up on wide screens', () => {
  assert.match(css38, /\.mixer-status-bar \{[^}]*flex-wrap: wrap;/s);
  assert.match(css38, /#mixerStatusTxt \{[^}]*font-size: 0\.8rem;/s);
  assert.match(css38, /@media \(min-width: 700px\) \{[^}]*#soundsGridBox \{[^}]*grid-template-columns: repeat\(3, 1fr\);/s);
});
