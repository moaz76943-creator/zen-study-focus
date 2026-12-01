'use strict';
// RTL CSS coverage regression test.
// Verifies that the main shipped stylesheets contain [dir="rtl"] overrides so RTL
// languages render correctly even if JS direction is applied. Complements the JS-level
// direction check in tests/i18n/duplicate_label_and_direction.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');
const web = path.join(repo, 'android/app/src/main/assets/web');
const readWeb = (p) => fs.readFileSync(path.join(web, p), 'utf8');

const RTL_REQUIRED_CSS = [
  'white_2100.css',           // main theme
  'ui_components_v22.css',    // component library
  'css/focus_lab.css',        // lab/experimental
];

const RTL_OPTIONAL_CSS = [
  'completion_alert_picker.css',
  'css/mobile_responsive_guard.css',
  'design_tokens_v22.css',
  'nature_library_v2.css',
  'style.css',
  'touch_restorer.css',
];

const RTL_SEL = /\[dir\s*=\s*["']rtl["']/;

test('main stylesheets contain [dir="rtl"] direction/alignment overrides', () => {
  for (const f of RTL_REQUIRED_CSS) {
    const css = readWeb(f);
    assert.ok(RTL_SEL.test(css), f + ' missing [dir="rtl"] selector');
    const blocks = css.split('\n').filter((l) => /\[dir\s*=\s*["']rtl["']/.test(l));
    assert.ok(blocks.length > 0, f + ' no RTL selector line');
    const withContent = blocks.filter((l) => /\{|\}/.test(l) && !/^\s*\*/.test(l) && !/^\s*$/.test(l));
    assert.ok(withContent.length > 0, f + ' RTL blocks present but none with content');
  }
});

test('optional stylesheets may lack RTL rules (no regression if they later add them)', () => {
  for (const f of RTL_OPTIONAL_CSS) {
    const css = readWeb(f);
    const hasRtl = RTL_SEL.test(css);
    console.log(`  ${f}: ${hasRtl ? 'has RTL rules' : 'no RTL rules (expected)'}`);
  }
});

test('no RTL block uses unquoted selector or empty block', () => {
  for (const f of RTL_REQUIRED_CSS) {
    const css = readWeb(f);
    assert.ok(!/\[dir=rtl\]/.test(css), f + ' uses unquoted [dir=rtl] — must be [dir="rtl"]');
    assert.ok(!/\[\s*dir\s*=\s*["']rtl["']\s*\]\s*\{[\s\r\n]*}/.test(css), f + ' has empty RTL block');
  }
});
