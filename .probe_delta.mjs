import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById('navTimer').click());
await page.waitForTimeout(400);
const res = await page.evaluate(() => {
  const row = document.querySelector('#sec-timer .time-delta-row');
  const cs = getComputedStyle(row);
  const chip = row.querySelector('.delta-chip');
  const ccs = getComputedStyle(chip);
  return { bodyClass: document.body.className, wrap: cs.flexWrap, display: cs.display, gap: cs.gap, chipFlex: ccs.flex, chipMinH: ccs.minHeight, chipFs: ccs.fontSize, rowW: row.getBoundingClientRect().width, chipW: chip.getBoundingClientRect().width };
});
console.log(JSON.stringify(res, null, 2));
await b.close();
