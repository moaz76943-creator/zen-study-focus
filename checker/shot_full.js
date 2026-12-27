const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.resolve(__dirname, '../.lead_shots/timer_full.png'), fullPage: true });
  // sounds full
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.resolve(__dirname, '../.lead_shots/sounds_full.png'), fullPage: true });
  await browser.close();
})();
