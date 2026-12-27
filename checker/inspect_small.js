const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(900);
  const a = await page.evaluate(() => {
    const cb = document.getElementById('qtSkipLast');
    const cs = cb ? getComputedStyle(cb) : null;
    const label = cb ? cb.closest('label') : null;
    return { cbExists: !!cb, cbRect: cb ? cb.getBoundingClientRect().toJSON() : null, labelRect: label ? label.getBoundingClientRect().toJSON() : null, labelTxt: label ? label.textContent.trim().slice(0,40) : null, cbParent: cb ? cb.parentElement.outerHTML.slice(0,300) : null };
  });
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(300);
  const b = await page.evaluate(() => {
    const inp = document.querySelector('#soundsGridBox input[type="range"]');
    if (!inp) return { none: true };
    const cs = getComputedStyle(inp);
    return { h: inp.getBoundingClientRect().height, w: inp.getBoundingClientRect().width, minH: cs.minHeight, minW: cs.minWidth, css: cs.cssText, parent: inp.parentElement.className };
  });
  console.log(JSON.stringify({qt: a, range: b}, null, 2));
  await browser.close();
})();
