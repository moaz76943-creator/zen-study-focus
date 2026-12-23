const { chromium } = require('playwright');
const BASE = 'file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  page.on('pageerror', (err) => console.log('PAGEERROR: ' + err.message));
  await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const nav = document.getElementById('navSounds');
    if (nav) nav.click();
  });
  await page.waitForTimeout(300);
  const out = await page.evaluate(async () => {
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    const mount = document.getElementById('dfPillar5SpatialMount');
    const log = [];
    log.push({ initial: { collapsed: window.__dfSpatialCollapsed, mountAria: mount && mount.getAttribute('aria-expanded') } });
    for (let i = 0; i < 4; i++) {
      toggle.click();
      await new Promise(r => setTimeout(r, 200));
      log.push({
        click: i + 1,
        collapsed: window.__dfSpatialCollapsed,
        mountAria: mount.getAttribute('aria-expanded'),
        toggleAria: toggle.getAttribute('aria-expanded'),
        alreadyHere: document.getElementById('sec-sounds').classList.contains('active'),
      });
    }
    return log;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
