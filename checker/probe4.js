const { chromium } = require('playwright');
const BASE = 'file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  page.on('console', (msg) => console.log('PAGE:', msg.text()));
  page.on('pageerror', (err) => console.log('PAGEERROR: ' + err.message));
  await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);
  // Instrument
  await page.evaluate(() => {
    const origOpen = window.dfOpenSpatialAudioStudio;
    window.__trace = [];
    window.dfOpenSpatialAudioStudio = function () {
      const sec = document.getElementById('sec-sounds');
      window.__trace.push({ ev: 'open-enter', collapsed: window.__dfSpatialCollapsed, alreadyHere: !!(sec && sec.classList.contains('active')), mountChildren: document.getElementById('dfPillar5SpatialMount').children.length });
      const r = origOpen.apply(this, arguments);
      window.__trace.push({ ev: 'open-exit', collapsed: window.__dfSpatialCollapsed, result: JSON.stringify(r) });
      return r;
    };
    const origSet = window.__dfSpatialSetCollapsed;
    window.__dfSpatialSetCollapsed = function (c) {
      window.__trace.push({ ev: 'set-enter', arg: c, collapsedBefore: window.__dfSpatialCollapsed });
      const r = origSet.apply(this, arguments);
      window.__trace.push({ ev: 'set-exit', collapsedAfter: window.__dfSpatialCollapsed });
      return r;
    };
  });
  await page.evaluate(() => {
    const t = document.getElementById('btnLaunch3DSpatialStudio');
    t.click();
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('btnLaunch3DSpatialStudio').click());
  await page.waitForTimeout(300);
  const trace = await page.evaluate(() => window.__trace);
  console.log(JSON.stringify(trace, null, 1));
  await browser.close();
})();
