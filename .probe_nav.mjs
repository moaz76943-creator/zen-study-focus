import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(400);
await page.evaluate(() => document.getElementById('btnLaunch3DSpatialStudio').click());
await page.waitForTimeout(600);
const res = await page.evaluate(() => {
  const mount = document.getElementById('dfPillar5SpatialMount');
  const navBar = mount.querySelector('[role="tablist"]');
  const cs = getComputedStyle(navBar);
  return { display: cs.display, flexWrap: cs.flexWrap, flexDirection: cs.flexDirection, overflowX: cs.overflowX, width: cs.width, maxWidth: cs.maxWidth, gap: cs.gap, minWidth: cs.minWidth, boxSizing: cs.boxSizing, inline: navBar.getAttribute('style') };
});
console.log(JSON.stringify(res, null, 2));
await b.close();
