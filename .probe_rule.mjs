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
  const out=[];
  const walk = (rules, sheetHref) => {
    for (const r of rules) {
      if (r.cssRules) { walk(r.cssRules, sheetHref); continue; }
      if (!r.selectorText || !r.style) continue;
      if (!r.style.color) continue;
      try { if (el.matches(r.selectorText)) out.push({sheet: sheetHref.split('/').pop(), sel: r.selectorText.slice(0,120), color: r.style.color + (r.style.getPropertyPriority('color')?' !important':'')}); } catch(e){}
    }
  };
  for (const sh of document.styleSheets) { try { walk(sh.cssRules, sh.href || 'inline'); } catch(e){} }
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
