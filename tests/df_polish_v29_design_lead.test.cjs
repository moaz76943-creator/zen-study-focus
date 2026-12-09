'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css29 = fs.readFileSync(path.join(base, 'styles/df_polish_v29.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('v29 loads after v28 and the Android-15 systemBars guard stays last in <head>', () => {
  const v28 = html.indexOf('styles/df_polish_v28.css');
  const v29 = html.indexOf('styles/df_polish_v29.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v29 > v28 && v28 > -1, 'v29 must load after v28');
  assert.ok(guard > v29 && guard < html.indexOf('</head>'), 'systemBars final guard must be the last style before </head>');
  assert.doesNotMatch(stripComments(css29), /env\(safe-area-inset-/);
});

test('dead studios repaired: openers mark df22-hidden mounts open, CSS reveals only marked mounts', () => {
  // The df22 live-host rule hides direct children of sec-tasks/sec-analytics;
  // Pillar 9/10 (Analytics) and Pillar 6 (Tasks) openers rendered invisibly.
  for (const fn of ['dfOpenBotanicalZenGardenStudio', 'dfOpenHighPerformanceStudio', 'dfOpenSyllabusStudio']) {
    const at = app.indexOf('window.' + fn);
    assert.ok(at > -1, fn + ' exists');
    assert.match(app.slice(at, at + 1600), /classList\.add\('df-studio-open'\)/, fn + ' marks its mount open');
    assert.match(app.slice(at, at + 1600), /reduceMotion \? 'auto' : 'smooth'/, fn + ' honors reduced motion');
  }
  assert.match(css29, /#dfPillar9BotanicalHeatmapMount[\s\S]*?\)\.df-studio-open/);
  assert.match(css29, /#dfPillar10HighPerfMount/);
  assert.match(css29, /#dfPillar6SyllabusMount/);
  // Unmarked mounts stay hidden (no permanent panels on Analytics/Tasks).
  assert.doesNotMatch(stripComments(css29), /df22-analytics-live > :is\([^)]*\)\s*\{[^}]*display: block/);
});

test('contrast: solid-blue active Training label and drawer close are white', () => {
  assert.match(css29, /#navTraining\.active > :is\(span\[data-i18n\], #navTrainingText\),\s*#navTraining\[aria-current="page"\] > :is\(span\[data-i18n\], #navTrainingText\) \{\s*color: #ffffff !important;/);
  assert.match(css29, /#zenCloseDrawerBtn \{\s*color: #ffffff !important;/);
});

test('nav labels scale to fit long words; Nature still leads Sounds, Spatial below grid', () => {
  assert.match(css29, /font-size: clamp\(7px, 2vw, 8\.5px\) !important;/);
  // white_2100 bumps the ACTIVE label to a rem clamp (~9.8px) at higher
  // specificity; v29 must re-claim the active state too or the active tab
  // (the one the user is reading) is the one that breaks mid-word.
  assert.match(css29, /\.bnav-btn:is\(\.active, \[aria-current="page"\]\) > :is\(span\[data-i18n\], #navTrainingText\) \{\s*font-size: clamp\(7px, 2vw, 8\.5px\) !important;/);
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #soundsGridBox \{ order: 2; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
});

test('Training nav: aria-current="page" stays with the visible Timer section', () => {
  const at = app.indexOf('function openQuickTrainingFromNav');
  const body = app.slice(at, at + 900);
  assert.match(body, /timerBtn\.setAttribute\('aria-current', 'page'\)/);
  assert.match(body, /btn\.removeAttribute\('aria-current'\)/);
});

test('mixer status names what is actually playing (not a stale Ready)', () => {
  assert.match(app, /const mixerStatus = document\.getElementById\('mixerStatusTxt'\);/);
  assert.match(app, /mixerStatus\.textContent = '🎵 ' \+ playingNames\.join\(' · '\);/);
  // The update runs after the locale bridge that rewrites the header.
  const bridge = app.indexOf('bindSoundStudio({');
  const update = app.indexOf("getElementById('mixerStatusTxt')");
  assert.ok(update > bridge, 'status update must run after bindSoundStudio');
});

test('no favicon 404: an inline SVG icon is declared', () => {
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,/);
});
