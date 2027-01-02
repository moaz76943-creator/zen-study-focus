import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1200);
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(400);
await page.evaluate(() => window.dfOpenSpatialAudioStudio());
await page.waitForTimeout(700);
const info = await page.evaluate(() => {
  const nav = document.querySelector('#dfPillar5SpatialMount [role=tablist]');
  const cs = nav ? getComputedStyle(nav) : null;
  const btn = nav ? nav.querySelector('button') : null;
  const bcs = btn ? getComputedStyle(btn) : null;
  return {
    nav: cs ? { display: cs.display, wrap: cs.flexWrap, w: cs.width, overflowX: cs.overflowX, maxW: cs.maxWidth, minWidth: cs.minWidth } : null,
    btn: bcs ? { flex: bcs.flex, whiteSpace: bcs.whiteSpace, minW: bcs.minWidth, maxW: bcs.maxWidth, w: bcs.width } : null,
    parent: nav ? getComputedStyle(nav.parentElement).cssText.slice(0,0) || { display: getComputedStyle(nav.parentElement).display, w: getComputedStyle(nav.parentElement).width, wrap: getComputedStyle(nav.parentElement).flexWrap } : null
  };
});
console.log(JSON.stringify(info, null, 2));
await b.close();
