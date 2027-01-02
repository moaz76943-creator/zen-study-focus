import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navSounds').click());
await page.waitForTimeout(400);
const out = await page.evaluate(() => {
  const res = [];
  document.querySelectorAll('#sec-sounds *').forEach(el=>{
    const t = (el.textContent||'').trim();
    if (!t.includes('Volume') && !t.includes('مستوى')) return;
    if (el.children.length > 2) return;
    const cs = getComputedStyle(el);
    res.push({tag:el.tagName, cls:(el.className||'').toString(), txt:t.slice(0,30), color:cs.color, bg:cs.backgroundColor, parent:el.parentElement ? el.parentElement.className : ''});
  });
  return res;
});
console.log(JSON.stringify(out, null, 2));
await b.close();
