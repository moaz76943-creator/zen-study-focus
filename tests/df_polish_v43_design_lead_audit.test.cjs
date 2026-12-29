'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css43 = fs.readFileSync(path.join(base, 'styles/df_polish_v43.css'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('v43 loads after v42 and the Android-15 systemBars guard stays last in <head>', () => {
  const v42 = html.indexOf('styles/df_polish_v42.css');
  const v43 = html.indexOf('styles/df_polish_v43.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v43 > v42 && v42 > -1, 'v43 must load after v42');
  assert.ok(guard > v43 && guard < html.indexOf('</head>'), 'systemBars final guard must be the last style before </head>');
  assert.doesNotMatch(stripComments(css43), /env\(safe-area-inset-/);
});

test('note editor template chips: nowrap restored over the task-811 wrap fix', () => {
  // TASK #811 forces white-space: normal !important on every button which made
  // the .ns-tiny-template chips wrap mid-word ("Stru cture"); v43 re-claims
  // nowrap at the same importance level for the chip row only.
  assert.match(css43, /#nsEditorTemplates \.ns-tiny-template \{[\s\S]*?white-space: nowrap !important;/);
  assert.match(css43, /#nsEditorTemplates \.ns-tiny-template \{[\s\S]*?min-height: 44px !important;/);
  assert.match(css43, /#nsEditorTemplates \.ns-tiny-template \{[\s\S]*?flex: 0 0 auto;/);
  assert.match(css43, /#nsEditorTemplates \.ns-tiny-template strong \{[\s\S]*?white-space: nowrap !important;/);
});

test('horizontal shelves: edge-fade affordance plus non-shrinking items', () => {
  assert.match(css43, /\.df-tabs \{\s*mask-image: linear-gradient\(to right, #000 0, #000 calc\(100% - 18px\), transparent 100%\);/);
  assert.match(css43, /\[dir="rtl"\] \.df-tabs \{\s*mask-image: linear-gradient\(to left/);
  assert.match(css43, /\.ns-templates \{\s*mask-image: linear-gradient\(to right, #000 0, #000 calc\(100% - 20px\), transparent 100%\);/);
  assert.match(css43, /\[dir="rtl"\] \.ns-templates \{\s*mask-image: linear-gradient\(to left/);
  assert.match(css43, /\.df-tabs > \*,\s*\.ns-templates > \* \{[\s\S]*?flex: 0 0 auto;/);
});

test('analytics hierarchy: recorded analytics lead, System Health diagnostics follow', () => {
  const host = html.indexOf('id="df22AnalyticsHost"');
  const mount = html.indexOf('id="dfSystemHealthMount"');
  assert.ok(host > -1 && mount > host, 'dfSystemHealthMount must come after df22AnalyticsHost');
  assert.match(css43, /#sec-analytics #dfSystemHealthMount \{[\s\S]*?margin-top:/);
});

test('120Hz budget: no blanket will-change, compositor-only transitions, reduced-motion honored', () => {
  const bare = stripComments(css43);
  assert.doesNotMatch(bare, /will-change\s*:/);
  const transitions = bare.match(/transition:[^;]+;/g) || [];
  for (const t of transitions) {
    const decls = t.replace(/^transition:/, '').split(',').map(x => x.trim()).filter(Boolean);
    for (const d0 of decls) {
      const d = d0.replace(/;$/, '');
      assert.ok(d === 'none' || /^(transform|opacity|color|box-shadow)( 0\.\d+s ease-out)?$/.test(d), 'compositor-only transition: ' + d0);
    }
  }
  assert.match(css43, /@media \(prefers-reduced-motion: reduce\)/);
});
