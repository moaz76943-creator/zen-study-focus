const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  const d = await page.evaluate(() => {
    const g = document.querySelector('.goal-name');
    if (!g) return { none: true };
    const r = g.getBoundingClientRect();
    let chain = [];
    let e = g;
    while (e && e.id !== 'sec-timer' && e.tagName !== 'BODY') {
      const cs = getComputedStyle(e);
      chain.push({ tag: e.tagName, cls: (e.className||'').toString().slice(0,40), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height), display: cs.display, flex: cs.flex, overflow: cs.overflow, ws: cs.whiteSpace, to: cs.textOverflow, fs: cs.fontSize });
      e = e.parentElement;
    }
    return { rect: r.toJSON(), chain };
  });
  console.log(JSON.stringify(d, null, 2));
  await browser.close();
})();
