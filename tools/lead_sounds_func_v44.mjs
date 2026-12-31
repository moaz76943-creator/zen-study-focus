import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(400);

console.log('document.hidden =', await page.evaluate(() => document.hidden));

// Click a sound tile play button
const before = await page.evaluate(() => document.querySelectorAll('#soundsGridBox .sound-Rich-tile').length);
const r = await page.evaluate(() => {
  const tile = document.querySelector('#soundsGridBox .sound-Rich-tile');
  const btn = tile && tile.querySelector('.stile-play-btn');
  if (btn) btn.click();
  return { tileClass: tile ? tile.className : null };
});
await page.waitForTimeout(400);
const after = await page.evaluate(() => {
  const t = document.querySelector('#soundsGridBox .sound-Rich-tile');
  return { cls: t.className, aria: t.querySelector('.stile-play-btn').getAttribute('aria-pressed'), txt: t.querySelector('.stile-play-btn').textContent };
});
console.log('tiles', before, r, after);
await page.waitForTimeout(300);
const status = await page.evaluate(() => document.getElementById('mixerStatusTxt').textContent);
console.log('mixer status:', status);

// stop all
await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#sec-sounds button')).find(x => /stop/i.test(x.textContent)); if (b) b.click(); });
await page.waitForTimeout(200);
console.log('after stop:', await page.evaluate(() => document.getElementById('mixerStatusTxt').textContent));

// category filter
await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#sec-sounds .seg-pill')).find(x => (x.getAttribute('onclick')||'').includes('water')); b && b.click(); });
await page.waitForTimeout(300);
console.log('water tiles:', await page.evaluate(() => document.querySelectorAll('#soundsGridBox .sound-Rich-tile').length));
await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#sec-sounds .seg-pill')).find(x => (x.getAttribute('onclick')||'').includes('all')); b && b.click(); });
await page.waitForTimeout(200);
console.log('all tiles:', await page.evaluate(() => document.querySelectorAll('#soundsGridBox .sound-Rich-tile').length));

// 3D Spatial launcher toggle
const t1 = await page.evaluate(() => { document.getElementById('btnLaunch3DSpatialStudio').click(); return { h: document.getElementById('dfPillar5SpatialMount').offsetHeight }; });
await page.waitForTimeout(500);
const t2 = await page.evaluate(() => ({ h: document.getElementById('dfPillar5SpatialMount').offsetHeight, aria: document.getElementById('dfPillar5SpatialMount').getAttribute('aria-expanded'), la: document.getElementById('btnLaunch3DSpatialStudio').getAttribute('aria-expanded') }));
const t3 = await page.evaluate(() => { document.getElementById('btnLaunch3DSpatialStudio').click(); return true; });
await page.waitForTimeout(400);
const t4 = await page.evaluate(() => ({ h: document.getElementById('dfPillar5SpatialMount').offsetHeight, aria: document.getElementById('dfPillar5SpatialMount').getAttribute('aria-expanded'), la: document.getElementById('btnLaunch3DSpatialStudio').getAttribute('aria-expanded') }));
console.log('spatial toggle:', JSON.stringify({ t1, t2, t3, t4 }));
console.log('errors:', errors.slice(0, 10));
await browser.close();
