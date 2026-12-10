'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../android/app/src/main/assets/web');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const css30 = fs.readFileSync(path.join(base, 'styles/df_polish_v30.css'), 'utf8');
const css29 = fs.readFileSync(path.join(base, 'styles/df_polish_v29.css'), 'utf8');
const css26 = fs.readFileSync(path.join(base, 'styles/df_polish_v26.css'), 'utf8');
const app = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

// Relative luminance + WCAG contrast ratio for a #rrggbb pair.
function contrastRatio(fg, bg) {
  const lum = hex => {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

test('v30 loads after v29 and the Android-15 systemBars guard stays last in <head>', () => {
  const v29 = html.indexOf('styles/df_polish_v29.css');
  const v30 = html.indexOf('styles/df_polish_v30.css');
  const guard = html.indexOf('id="android15-systembars-final-guard"');
  assert.ok(v30 > v29 && v29 > -1, 'v30 must load after v29');
  assert.ok(guard > v30 && guard < html.indexOf('</head>'), 'systemBars final guard must be the last style before </head>');
  assert.doesNotMatch(stripComments(css30), /env\(safe-area-inset-/);
});

test('System Health report is no longer rendered into a permanently hidden mount', () => {
  // The render function is the only caller path (boot mountHealthReport), so
  // it must mark the mount open; v29's reveal selector already lists it.
  const at = app.indexOf('function dfRenderSystemHealthReportDom');
  assert.ok(at > -1, 'dfRenderSystemHealthReportDom exists');
  assert.match(app.slice(at, at + 1200), /host\.classList\.add\('df-studio-open'\)/, 'render marks its mount open');
  assert.match(css29, /#dfSystemHealthMount/, 'v29 reveal rule covers the mount');
  assert.match(html, /id="dfSystemHealthMount"/, 'mount exists in sec-analytics');
});

test('Syllabus studio is reachable: launcher pill survives the df22 live-host rule', () => {
  // Opener contract from v29 stays: dfOpenSyllabusStudio marks Pillar 6 open.
  const at = app.indexOf('window.dfOpenSyllabusStudio');
  assert.ok(at > -1, 'dfOpenSyllabusStudio exists');
  assert.match(app.slice(at, at + 1600), /classList\.add\('df-studio-open'\)/, 'opener marks its mount open');
  // The only visible trigger (pills bar) is no longer df22-hidden; the three
  // filter pills the v22 tasks studio replaced stay hidden.
  assert.match(css30, /#sec-tasks\.df22-tasks-live > \.segmented-pills-bar \{\s*display: flex !important;/);
  assert.match(css30, /#sec-tasks\.df22-tasks-live > \.segmented-pills-bar > \.seg-pill:not\(#btnLaunchSyllabusStudio\) \{\s*display: none !important;/);
  assert.match(css30, /#btnLaunchSyllabusStudio \{\s*min-height: 44px;/);
  assert.match(html, /id="btnLaunchSyllabusStudio" onclick="dfOpenSyllabusStudio\(\)"/);
});

test('Pillar 8 no longer permanently occupies the Timer tab; opener reveals it', () => {
  assert.match(css30, /#dfPillar8StudyPodMount:not\(\.df-studio-open\) \{\s*display: none !important;/);
  const at = app.indexOf('window.dfOpenStudyPodStudio');
  assert.ok(at > -1, 'dfOpenStudyPodStudio exists');
  const body = app.slice(at, at + 1400);
  assert.match(body, /host\.classList\.add\('df-studio-open'\)/, 'opener marks the mount open');
  assert.match(body, /reduceMotion \? 'auto' : 'smooth'/, 'opener honors reduced motion like its siblings');
});

test('contrast: --text-light meets AA on white in light mode, dark value unchanged', () => {
  assert.match(css30, /:root \{\s*--text-light: #64748b;\s*\}/);
  assert.ok(contrastRatio('#64748b', '#ffffff') >= 4.5, '#64748b on white must pass AA normal text (4.5:1)');
  assert.ok(contrastRatio('#7183a4', '#ffffff') < 4.5, 'previous light-mode value indeed failed AA');
  // Dark mode already used #64748b before v30 (v26 body.dark) — no regression.
  assert.match(css26, /body\.dark[^{]*\{[^}]*--text-light: #64748b;/s);
});

test('Sounds tab: Nature Sounds lead; 3D Spatial cleanly collapsible (full chain)', () => {
  // Visual order chain in index.html flex rules.
  assert.match(html, /#sec-sounds > #natureSoundsHeader \{ order: 0; \}/);
  assert.match(html, /#sec-sounds > \.segmented-pills-bar \{ order: 1; \}/);
  assert.match(html, /#sec-sounds > #soundsGridBox \{ order: 2; \}/);
  assert.match(html, /#sec-sounds > \.mixer-status-bar \{ order: 3; \}/);
  assert.match(html, /#sec-sounds > #dfPillar5SpatialMount \{ order: 4; \}/);
  assert.match(html, /#sec-sounds > #df-tone-picker-card \{ order: 5; \}/);
  // DF09 invariant: tone picker stays before the grid in DOM source.
  assert.ok(html.indexOf('id="df-tone-picker-card"') < html.indexOf('id="soundsGridBox"'), 'DF09 DOM invariant preserved');
  // Collapsed by default: mount starts aria-expanded=false, JS defaults collapsed.
  assert.match(html, /id="dfPillar5SpatialMount" aria-expanded="false"/);
  assert.match(app, /window\.__dfSpatialCollapsed = true;/);
  assert.match(app, /bodyWrap\.style\.display = window\.__dfSpatialCollapsed \? 'none' : 'flex';/);
  assert.match(app, /bodyWrap\.inert = window\.__dfSpatialCollapsed;/);
  // Launcher is a truthful toggle wired to the same setter.
  assert.match(html, /id="btnLaunch3DSpatialStudio"[^>]*aria-expanded="false"[^>]*aria-controls="dfPillar5SpatialMount"/);
  assert.match(app, /window\.__dfSpatialSetCollapsed\(true\);/);
});

test('120Hz budget: v30 adds no blanket will-change and ships a reduced-motion block', () => {
  assert.doesNotMatch(stripComments(css30), /will-change/);
  assert.match(css30, /@media \(prefers-reduced-motion: reduce\) \{/);
});
