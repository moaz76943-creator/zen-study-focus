import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1200);
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(500);
const res = await page.evaluate(() => {
  const out = {};
  const n = document.querySelector('.stile-name');
  const p = document.querySelector('.stile-volume-pct');
  const t = document.querySelector('.sound-Rich-tile');
  const g = (el) => el ? { color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor, fs: getComputedStyle(el).fontSize, text: el.textContent.trim() } : null;
  out.name = g(n); out.pct = g(p); out.tile = g(t);
  // find sound tile parent bg
  if (n) {
    let e = n; const chain=[];
    while (e && e.id !== 'soundsGridBox') { chain.push({ tag: e.tagName, cls: e.className, bg: getComputedStyle(e).backgroundColor, color: getComputedStyle(e).color }); e = e.parentElement; }
    out.chain = chain;
  }
  out.tileCount = document.querySelectorAll('#soundsGridBox .sound-Rich-tile').length;
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
