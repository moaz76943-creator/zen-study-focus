import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(400);
const res = await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('#soundsGridBox span')).find(s=>s.textContent.includes('Volume'));
  if (!el) return null;
  const paint=[];
  let e=el; while(e && e.id!=='soundsGridBox'){ const cs=getComputedStyle(e); paint.push({tag:e.tagName, cls:(e.className||'').toString().slice(0,40), color: cs.color, bgi: cs.backgroundImage.slice(0,60), bgc: cs.backgroundColor, fs: cs.fontSize}); e=e.parentElement; }
  return paint;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
