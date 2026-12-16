'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css40 = fs.readFileSync(path.join(base, 'styles/df_polish_v40.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css40Clean = stripComments(css40);

test('lead designer v40: df_polish_v40 is loaded after v39, before the systemBars guard', () => {
  const v39 = html.indexOf('styles/df_polish_v39.css');
  const v40 = html.indexOf('styles/df_polish_v40.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v40 > v39 && v39 > -1, 'v40 link must follow v39');
  assert.ok(guard > v40 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer v40: one studio at a time per tab — openers close same-tab siblings', () => {
  // Notes: each of P2/P3/P4/P7 closes the other three before opening.
  const notes = {
    dfOpenSpeedReaderFromTimer: ['dfPillar3StemMount', 'dfPillar4WhiteboardMount', 'dfPillar7FeynmanMount'],
    dfOpenStemStudioFromTimer: ['dfPillar2SpeedReaderMount', 'dfPillar4WhiteboardMount', 'dfPillar7FeynmanMount'],
    dfOpenWhiteboardStudioFromTimer: ['dfPillar2SpeedReaderMount', 'dfPillar3StemMount', 'dfPillar7FeynmanMount'],
    dfOpenFeynmanRecallStudio: ['dfPillar2SpeedReaderMount', 'dfPillar3StemMount', 'dfPillar4WhiteboardMount'],
  };
  for (const [fn, siblings] of Object.entries(notes)) {
    const at = app.indexOf('window.' + fn);
    assert.ok(at > -1, fn + ' exists');
    const slice = app.slice(at, at + 1600);
    for (const id of siblings) {
      assert.ok(slice.includes("'" + id + "'"), fn + ' removes ' + id);
    }
    assert.match(slice, /classList\.remove\('df-studio-open'\)/, fn + ' removes the open class');
    // v39 contract preserved: opener still marks its own mount open and
    // honors reduced-motion scrolling.
    assert.match(slice, /classList\.add\('df-studio-open'\)/, fn + ' marks its mount open');
    assert.match(slice, /reduceMotion \? 'auto' : 'smooth'/, fn + ' honors reduced motion');
  }
  // Analytics: Botanical and High-Performance alternate.
  const p9 = app.indexOf('window.dfOpenBotanicalZenGardenStudio');
  const p10 = app.indexOf('window.dfOpenHighPerformanceStudio');
  assert.ok(p9 > -1 && p10 > -1, 'P9/P10 openers exist');
  assert.ok(app.slice(p9, p9 + 1600).includes("'dfPillar10HighPerfMount'"), 'P9 opener closes P10');
  assert.ok(app.slice(p10, p10 + 1600).includes("'dfPillar9BotanicalHeatmapMount'"), 'P10 opener closes P9');
  assert.match(app.slice(p9, p9 + 1600), /classList\.add\('df-studio-open'\)/);
  assert.match(app.slice(p10, p10 + 1600), /classList\.add\('df-studio-open'\)/);
  // Primary content is never gated by sibling exclusion: Pillar 1 (Cornell,
  // no opener) and System Health (render-is-the-open, v30) stay untouched.
  assert.doesNotMatch(css40Clean, /#dfPillar1StudioMount:not/);
  assert.doesNotMatch(stripComments(app.slice(app.indexOf('function dfRenderSystemHealthReportDom'), app.indexOf('function dfRenderSystemHealthReportDom') + 1200)), /classList\.remove\('df-studio-open'\)/);
});

test('lead designer v40: Timer ring task pill meets the 44px tap floor', () => {
  assert.match(css40Clean, /#sec-timer \.ring-task-pill \{[^}]*min-height: 44px !important;/s);
  assert.match(html, /id="timerLinkedTask"[^>]*onclick="switchTab\('sec-tasks'/);
});

test('lead designer v40: 120Hz — dynamic studio buttons reclaimed to paint/compositor transitions', () => {
  // The renderers really do stamp layout-animating inline transitions…
  assert.ok((app.match(/transition:all/g) || []).length >= 10, 'inline transition:all sites exist in app.js');
  // …and v40 re-claims the property list inside opened studio mounts.
  assert.match(css40Clean, /#sec-notes \.df-studio-open button,[^}]*transition-property: transform, opacity, background-color, color,\s*border-color, box-shadow !important;/s);
  assert.match(css40Clean, /#dfPillar5SpatialMount button \{/);
  assert.doesNotMatch(css40Clean, /will-change/);
  assert.doesNotMatch(css40Clean, /transition:[^;}]*\b(width|height|max-width|max-height)\b/);
  assert.doesNotMatch(css40Clean, /env\(safe-area-inset-/);
  assert.match(css40Clean, /@media \(prefers-reduced-motion: reduce\) \{/);
});

test('lead designer v40: Sounds — Nature Sounds still lead; mixer status wraps without clipping buttons', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
  assert.match(html, /id="dfPillar5SpatialMount" aria-expanded="false"/);
  assert.match(css40Clean, /#sec-sounds \.mixer-status-bar > #mixerStatusTxt \{[^}]*min-width: 0;[^}]*overflow-wrap: break-word;/s);
});
