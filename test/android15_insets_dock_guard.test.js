// Android 15 (Edge-to-Edge) insets + floating-layer dock contract.
// Regression gate for the Xiaomi Android 15 / 3-button nav bar class of bugs:
//  - content must never render under the status bar / display cutout / nav bar;
//  - the native parent FrameLayout padding is the SINGLE owner of the insets;
//  - CSS env(safe-area-inset-*) / --df-* variables must never re-add bars;
//  - floating layers (capsule, FAB, Studios pill, scratch trigger) dock above
//    the capsule via the calibrator variables, never a hardcoded bottom offset;
//  - no floating dock layer may outrank the modal overlay z-index class.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const java = fs.readFileSync(
  path.join(root, 'android/app/src/main/java/com/zenstudy/focus/MainActivity.java'), 'utf8');
const html = fs.readFileSync(
  path.join(root, 'android/app/src/main/assets/web/index.html'), 'utf8');
const calibrator = fs.readFileSync(
  path.join(root, 'android/app/src/main/assets/web/modules/sovereign_insets_calibrator.js'), 'utf8');
const touchRestorer = fs.readFileSync(
  path.join(root, 'android/app/src/main/assets/web/touch_restorer.css'), 'utf8');
const appJs = fs.readFileSync(
  path.join(root, 'android/app/src/main/assets/web/app.js'), 'utf8');

// ---- Native (MainActivity.java) ----
assert.ok(java.includes('WindowCompat.setDecorFitsSystemWindows(getWindow(), false)'),
  'edge-to-edge: decor must not fit system windows');
assert.ok(java.includes('Type.statusBars()'),
  'statusBars() insets must be consumed');
assert.ok(java.includes('Type.displayCutout()'),
  'display cutout insets must be consumed');
assert.ok(java.includes('Type.navigationBars()'),
  'navigationBars() insets must be consumed (3-button nav bar)');
assert.ok(java.includes('Type.mandatorySystemGestures()'),
  'mandatorySystemGestures() insets must be consumed (gesture handle on Xiaomi)');
assert.ok(java.includes('Type.ime()'),
  'IME insets must be consumed (keyboard)');
// The insets listener must return CONSUMED to prevent insets from propagating
// to the WebView (which would cause safe-area-inset-* double padding and
// content overlap on Xiaomi Android 15). The parent FrameLayout padding is
// the single owner of insets.
assert.ok(java.includes('WindowInsetsCompat.CONSUMED'),
  'insets listener must return CONSUMED to prevent WebView from receiving insets');
assert.ok(!/setInsets\(WindowInsetsCompat\.Type\.systemBars\(\)/.test(java),
  'systemBars() combined mask must NOT be zeroed in Builder (causes double-counting on Xiaomi)');
// Padding goes to the parent inset FrameLayout, never to the WebView itself
// (WebView does not lay web content out inside its own padding).
assert.ok(java.includes('ViewCompat.setOnApplyWindowInsetsListener(insetFrame'),
  'insets listener must be installed on the parent insetFrame');
assert.ok(/v\.setPadding\(/.test(java), 'insetFrame must receive setPadding()');
assert.ok(!/webView\.setPadding\(/.test(java),
  'padding must NOT be applied to the WebView (clips content without moving fixed layers)');
assert.ok(java.includes('Math.max(navBottom, ime.bottom)'),
  'padding bottom must cover max(nav bar, IME)');
assert.ok(java.includes('isGestureNav ? 32 : 100'),
  'minimum nav-bar fallback (32dp gesture, 100dp 3-button for Xiaomi HyperOS) must be present');
// Xiaomi 3-button absolute floor: 200dp for total detection failure (reported 0dp only)
// AND 130dp for broken 3-button nav reporting (gesture handle present, no visible nav bar, reported < 80dp).
// The tighter broken-reporting floor (covers max typical 126dp + small margin) prevents
// native padding exceeding real nav bar height, which caused floating pill overlap
// and clipped bottom cards on Xiaomi Android 15.
// Large font: 180dp for broken reporting, 300dp for total failure.
assert.ok(java.includes('isXiaomiBroken3ButtonNavPreUnion'),
  'Xiaomi broken 3-button nav detection must check pre-union reportedNavBarDp (zero or < 80dp) with gesture handle');
assert.ok(java.includes('absoluteMinNavDp = 130') && java.includes('absoluteMinNavDp = 200'),
  'Xiaomi floors: 130dp for broken reporting, 200dp for total failure (large font: 180/300) to avoid viewport destruction');
assert.ok(java.includes('bothInsetTypesPositive'),
  'Xiaomi detection must check both navigationBars and mandatorySystemGestures positive');
assert.ok(java.includes('minStatusBarDp = 200'),
  'status bar minimum floor must be 200dp for large fonts/notches/dynamic island');
console.log('✔ MainActivity consumes status bar, cutout, 3-button nav bar, gesture handle and IME; parent padding owns the inset; CONSUMED returned to prevent WebView double-padding.');

// ---- CSS calibrator (single owner = native padding; variables pinned to 0) ----
for (const v of ['--df-safe-top', '--df-safe-bottom', '--df-safe-left', '--df-safe-right', '--df-webview-padding-bottom']) {
  assert.ok(
    calibrator.includes(`setProperty('${v}', '0px'`) || calibrator.includes(`setProperty("${v}", "0px"`),
    v + ' must be pinned to 0px by the calibrator (native padding is the single owner)');
}
assert.ok(calibrator.includes("--df-bottom-nav-clearance"),
  'calibrator must publish the bottom-nav clearance reserve');
// Calibrator must enforce 380px minimum clearance (HTML fallback) and updated Xiaomi floor detection
assert.ok(calibrator.includes('minSafeClearance = 380') || calibrator.includes('Math.max(baseClearance, inflowClearance, 380)'),
  'calibrator must enforce 380px minimum clearance floor');
// Xiaomi floor detection now uses CAPPED native padding (max 300dp) for positioning;
// total/partial failure floor detected via actualNavBottom === 0 or < 200 with nativePaddingBottom >= 125 (broken reporting) or >= 200 (total failure)
assert.ok(calibrator.includes('actualNavBottom === 0 && nativePaddingBottom >= 200') && calibrator.includes('actualNavBottom > 0 && actualNavBottom < 200 && nativePaddingBottom >= 125 && nativePaddingBottom > actualNavBottom + 50'),
  'calibrator Xiaomi floor detection must use CAPPED native padding for positioning (130dp broken reporting, 200dp total failure)');
console.log('✔ Calibrator pins safe-area variables to 0px and publishes the dock clearance reserve.');

// ---- index.html dock formulas ----
// .app-shell must never declare a containing-block creator — not the top-level rule, not the
// pillar7 !important rule, not the tall-aspect media query. Scan every occurrence.
{
  const shellBlocks = [];
  let idx = 0;
  while ((idx = html.indexOf('.app-shell', idx)) !== -1) {
    const close = html.indexOf('}', idx);
    shellBlocks.push(html.slice(idx, close));
    idx = close;
  }
  for (const block of shellBlocks) {
    // Only inspect actual rule bodies (selector-ish start, excludes prose/comments mentioning the class poorly).
    if (!/^\s*\.app-shell\s*[,{]/.test(block)) continue;
    for (const bad of ['transform:', 'filter:', 'backdrop-filter:', 'perspective:', 'will-change:']) {
      assert.ok(!block.includes(bad), '.app-shell rule must not declare ' + bad + ' — got: ' + block.slice(0, 120));
    }
  }
}
// Body must reserve clearance above the native inset edge using --df-inflow-bottom
// (which resolves to --df-bottom-nav-clearance since --df-webview-padding-bottom is 0px).
// The pillar7 rule (later, !important) and the weak rule up top must both stay on the same formula.
const bodyReserve = /padding-bottom:\s*var\(--df-inflow-bottom,\s*380px\)/g;
assert.ok((html.match(bodyReserve) || []).length >= 2,
  'body must reserve --df-inflow-bottom above the native inset edge (all body rules)');
console.log('✔ index.html body reserves clearance via calibrated variables.');

// Studios pill fallback updated to 76px (base capsuleHeight 56 + 20, no expansion for minimum clearance).
// FAB fallback updated to 132px (studiosPillBottom 76 + 56).
// Scratchpad trigger fallback at 104px (midway between Studios pill 76px and FAB 132px).
// These remain correct because the calibrator computes positions relative to the capsule height
// (not the clearance). The clearance (380px minimum) is for in-flow body padding only.
// Floating stack does NOT expand for minimum clearance per NEW LOGIC.
assert.ok(html.includes('--df-studios-pill-bottom: 76px'),
  'Studios pill fallback must be 76px (capsuleHeight + 20, no expansion)');
assert.ok(html.includes('--df-scratchpad-bottom: 104px'),
  'Scratchpad trigger fallback must be 104px (midway between Studios pill and FAB)');
assert.ok(html.includes('--df-fab-bottom: 132px'),
  'FAB fallback must be 132px (studiosPillBottom + Studios pill height + gap)');

// ---- touch_restorer.css: no fixed bar parked at bottom: 0 ----
const barBlock = touchRestorer.slice(touchRestorer.indexOf('.bottom-nav-bar {'));
assert.ok(barBlock.includes('bottom: var(--df-dock-bottom, 12px)'),
  '.bottom-nav-bar must dock above the 3-button nav bar via calibrator variables');
assert.ok(!/bottom:\s*0;/.test(barBlock), '.bottom-nav-bar must not use bottom: 0');
console.log('✔ touch_restorer.css .bottom-nav-bar docks above the nav bar.');

// ---- app.js dynamic layers: scratchpad trigger must dock via calibrator variables, below modals ----
const scratch = appJs.slice(appJs.indexOf("'df-float-scratch-btn'"), appJs.indexOf('const self = this;', appJs.indexOf("'df-float-scratch-btn'")));
assert.ok(scratch.includes("'fixed'"), 'scratchpad trigger must be position:fixed');
assert.ok(scratch.includes('var(--df-scratchpad-bottom'),
  'scratchpad trigger must dock via calibrated inset variables, never bottom: 24px');
assert.ok(!/bottom\s*=\s*'24px'/.test(scratch), 'scratchpad trigger must not hardcode bottom: 24px');
assert.ok(scratch.includes("zIndex = '150'"),
  'scratchpad trigger must sit at the 150 dock layer (below modal overlays, at/below the Studios pill)');
assert.ok(!scratch.includes("zIndex = '999'"),
  'scratchpad trigger must not outrank modals/drawer overlays');
console.log('✔ app.js floating scratchpad trigger docks above the capsule and below modals.');

// ---- Android 15 systemBars() union + failure-only floors (Xiaomi clipping fix) ----
assert.ok(java.includes('getInsets(WindowInsetsCompat.Type.systemBars())'),
  'MainActivity must read WindowInsetsCompat.Type.systemBars() (authoritative Android 15 inset source)');
assert.ok(java.includes('Math.max(systemBars.left, displayCutout.left)'),
  'landscape side nav bar / side cutout must be honoured on the left edge');
assert.ok(java.includes('Math.max(systemBars.right, displayCutout.right)'),
  'landscape side nav bar / side cutout must be honoured on the right edge');
assert.ok(java.includes('if (paddingTop == 0)'),
  'status-bar floor must apply ONLY on total detection failure (reported 0), never on top of a real report');
// Nav-bar floor applies on total detection failure (rawNavBottom == 0) OR
// Xiaomi broken 3-button nav reporting (gesture handle present, no visible nav bar, reported < 80dp).
// This prevents the floating pill overlap and clipped bottom cards on Xiaomi Android 15.
assert.ok(java.includes('isTotalOrBrokenFailure') || java.includes('isXiaomiBroken3ButtonNav'),
  'nav-bar floor must apply on total failure OR Xiaomi broken 3-button nav reporting (reported < 80dp with gesture handle)');
assert.ok(!java.includes('xiaomiMinNavDp'),
  'unconditional 200dp Xiaomi nav floor must not return (it crushed the viewport and clipped bottom cards)');
assert.ok(html.includes('id="android15-systembars-final-guard"'),
  'index.html must load the final systemBars dock guard last');
assert.ok(html.includes('max-width: min(320px, calc(50vw - 66px)) !important'),
  'Studios pill must never reach into the FAB or Scratchpad zone on narrow screens');
assert.ok(calibrator.includes('actualViewportHeight - 122'),
  'calibrator must hard-cap the floating stack inside short viewports');

console.log('--- Android 15 Insets & Dock Guard PASSED ---');