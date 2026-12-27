const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const m = document.querySelector('.mixer-status-bar');
    const cs = getComputedStyle(m);
    const sp = document.getElementById('mixerStatusTxt');
    const spcs = getComputedStyle(sp);
    const act = m.querySelector('.mixer-status-actions');
    const acs = getComputedStyle(act);
    return {
      bar: { w: cs.width, maxW: cs.maxWidth, minW: cs.minWidth, flexWrap: cs.flexWrap, pad: cs.padding, gap: cs.gap, display: cs.display, align: cs.alignItems, boxSizing: cs.boxSizing },
      span: { w: spcs.width, maxW: spcs.maxWidth, flex: spcs.flex, writingMode: spcs.writingMode, fontSize: spcs.fontSize, lh: spcs.lineHeight, ws: spcs.whiteSpace, h: sp.offsetHeight },
      actions: { w: acs.width, flex: acs.flex, h: act.offsetHeight },
      rectBar: m.getBoundingClientRect().toJSON(),
      rectSpan: sp.getBoundingClientRect().toJSON(),
    };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();
