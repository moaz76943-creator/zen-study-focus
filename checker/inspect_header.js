const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => {
    function cs(sel) { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e); return { color: s.color, bg: s.backgroundColor, bgImg: s.backgroundImage.slice(0,80), fs: s.fontSize, fw: s.fontWeight, border: s.border }; }
    return {
      header: cs('#natureSoundsHeader'),
      title: cs('#natureSoundsHeader .ns-header-title'),
      subtitle: cs('#natureSoundsHeader .ns-header-subtitle'),
      badge: cs('#natureSoundsHeader .ns-header-badge'),
      pill: cs('#sec-sounds .segmented-pills-bar .seg-pill'),
      mixer: cs('.mixer-status-bar'),
      mixerTxt: cs('#mixerStatusTxt'),
      launchBtn: cs('#btnLaunch3DSpatialStudio'),
    };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();
