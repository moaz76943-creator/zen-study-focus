const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  const d = await page.evaluate(() => {
    const row = document.querySelector('.goal-row');
    const kids = Array.from(row.children).map(c => ({ cls: c.className, w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height), txt: (c.textContent||'').slice(0,40) }));
    const detail = row.querySelector('.goal-details');
    const cs = getComputedStyle(detail);
    return { rowW: Math.round(row.getBoundingClientRect().width), kids, detail: { w: Math.round(detail.getBoundingClientRect().width), ws: cs.whiteSpace, fs: cs.fontSize, overflow: cs.overflow, textOverflow: cs.textOverflow } };
  });
  console.log(JSON.stringify(d, null, 2));
  await browser.close();
})();
