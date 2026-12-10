'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css32 = fs.readFileSync(path.join(base, 'styles/df_polish_v32.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('lead designer v32: df_polish_v32 is loaded after v31, before the systemBars guard', () => {
  const v31 = html.indexOf('styles/df_polish_v31.css');
  const v32 = html.indexOf('styles/df_polish_v32.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v32 > v31, 'v32 link must follow v31');
  assert.ok(guard > v32 && guard < html.indexOf('</head>'), 'systemBars guard stays last in <head>');
});

test('lead designer v32: 44px slider floors use cascade-winning selectors', () => {
  // Same selector as v27's 36px rule (specificity 1-2-0): v28's
  // #soundsGridBox input[type="range"] (1-1-1) silently lost to it.
  assert.match(css32, /#soundsGridBox \.sound-Rich-tile \.stile-vol \{[^}]*min-height: 44px;/s);
  assert.match(css32, /#dfRsvpWpmSlider \{[^}]*min-height: 44px;/s);
});

test('lead designer v32: no safe-area env() re-add (final guard owns insets)', () => {
  assert.doesNotMatch(stripComments(css32), /env\(safe-area-inset-/);
});

test('lead designer v32: Nature Sounds still lead; Spatial fallback appends in visual order', () => {
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(app, /secSounds\.appendChild\(host\);/);
  assert.doesNotMatch(app, /secSounds\.insertBefore\(host, secSounds\.firstChild\)/);
});

test('lead designer v32: no bare-smooth scrollIntoView remains in app.js', () => {
  // Every smooth scroll must be gated by a reduceMotion computation nearby.
  const lines = app.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/scrollIntoView\(\{[^}]*behavior:\s*'smooth'/.test(lines[i])) {
      const window_ = lines.slice(Math.max(0, i - 4), i).join('\n');
      assert.match(window_, /prefers-reduced-motion: reduce/, `unguarded smooth scroll at app.js:${i + 1}`);
    }
  }
});
