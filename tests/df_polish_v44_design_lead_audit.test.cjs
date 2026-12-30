'use strict';
/*
 * Lead Product Designer / Feature Architect pass (v44).
 *
 * Live-audit findings repaired in this pass:
 *  1. Studios → "Local Study Pods" switched to the Timer tab while
 *     #dfPillar8StudyPodMount lives in sec-notes (index.html), so the card
 *     read as a dead button. The opener now navigates to the section that
 *     actually hosts the mount, and the fallback host is created there too.
 *  2. Notes studios (Pillars 2/3/4/7/8) were not mutually exclusive: opening
 *     Pods stacked it on top of an already-open sibling. Pillar 8 now joins the
 *     v40 alternation set in every direction.
 *  3. Contrast: remaining inline emerald #059669 text/badges/buttons measured
 *     3.58–3.77:1 on white / #ecfdf5 (AA fail for small text). Deepened to
 *     #047857 (5.21:1) — the same token v35 adopted for the CSS selectors.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');

function lum(hex) {
  const n = hex.replace('#', '');
  const c = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

test('v44: "Local Study Pods" opens on the section that hosts its mount (Notes), not Timer', () => {
  const at = app.indexOf('window.dfOpenStudyPodStudio');
  assert.ok(at > -1, 'dfOpenStudyPodStudio must exist');
  const body = app.slice(at, at + 2200);
  assert.match(body, /switchTab\('sec-notes'/, 'opener must navigate to sec-notes');
  assert.doesNotMatch(body, /switchTab\('sec-timer'/, 'opener must not land on the Timer tab');

  // The mount lives inside sec-notes in the markup.
  const notesAt = html.indexOf('id="sec-notes"');
  const mountAt = html.indexOf('id="dfPillar8StudyPodMount"');
  const soundsAt = html.indexOf('id="sec-sounds"');
  assert.ok(notesAt > -1 && mountAt > notesAt && mountAt < soundsAt,
    'dfPillar8StudyPodMount must be inside the Notes section');

  // The fallback host in the renderer is created in the same section.
  assert.match(app.slice(at, at + 2600), /getElementById\('sec-notes'\)/,
    'fallback host creation targets sec-notes');
});

test('v44: Notes studios are mutually exclusive — Pillar 8 joins the v40 alternation set', () => {
  const start = app.indexOf('window.dfOpenStudyPodStudio');
  const body = app.slice(start, start + 1800);
  assert.match(body, /'dfPillar2SpeedReaderMount'[\s\S]*?'dfPillar3StemMount'[\s\S]*?'dfPillar4WhiteboardMount'[\s\S]*?'dfPillar7FeynmanMount'/,
    'opening Pods closes the sibling notes pillars');

  // Sibling openers now close Pillar 8 as well.
  const siblingLists = app.match(/\[\s*'dfPillar2SpeedReaderMount'[^\]]*\]|\[\s*'dfPillar3StemMount'[^\]]*\]|\[\s*'dfPillar4WhiteboardMount'[^\]]*\]/g) || [];
  const withPod = siblingLists.filter(l => l.includes("'dfPillar8StudyPodMount'"));
  assert.ok(withPod.length >= 3, 'sibling alternation lists include dfPillar8StudyPodMount');
});

test('v44 contrast: inline emerald uses AA-safe #047857 instead of #059669', () => {
  assert.doesNotMatch(app, /color:\s*#059669/i, 'no inline #059669 text color remains');
  assert.doesNotMatch(app, /background:\s*#059669/i, 'no inline #059669 button fill remains');
  assert.ok(app.includes('#047857'), '#047857 token present');

  assert.ok(contrast('#047857', '#ffffff') >= 4.5, '#047857 on white passes AA normal text');
  assert.ok(contrast('#047857', '#ecfdf5') >= 4.5, '#047857 on emerald-50 passes AA');
  assert.ok(contrast('#ffffff', '#047857') >= 4.5, 'white on #047857 passes AA');
  assert.ok(contrast('#059669', '#ffffff') < 4.5, 'previous #059669 token really failed AA');
  assert.ok(contrast('#059669', '#ecfdf5') < 4.5, 'previous badge token really failed AA');
});
