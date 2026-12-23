const { chromium } = require('playwright');
const BASE = 'file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);
  const log = await page.evaluate(async () => {
    const entries = [];
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    const mount = document.getElementById('dfPillar5SpatialMount');
    const secSounds = document.getElementById('sec-sounds');
    const alreadyHere = secSounds && secSounds.classList.contains('active');
    entries.push({ step: 'initial', collapsed: window.__dfSpatialCollapsed, mountAria: mount.getAttribute('aria-expanded'), alreadyHere });
    for (let i = 1; i <= 4; i++) {
      toggle.click();
      await new Promise(r => setTimeout(r, 200));
      entries.push({ step: 'click'+i, collapsed: window.__dfSpatialCollapsed, mountAria: mount.getAttribute('aria-expanded'), toggleAria: toggle.getAttribute('aria-expanded') });
    }
    return entries;
  });
  console.log(JSON.stringify(log, null, 1));
  console.log(JSON.stringify(consoleErrors));
  await browser.close();
})();
