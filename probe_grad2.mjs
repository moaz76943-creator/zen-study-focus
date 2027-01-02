import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navNotes').click());
await page.waitForTimeout(400);
const res = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('#sec-notes button').forEach(b=>{
    const cs = getComputedStyle(b);
    if(cs.backgroundImage !== 'none') {
      out.push({txt:(b.textContent||'').trim().slice(0,25), id:b.id, color:cs.color, bgImg:cs.backgroundImage.slice(0,100), fw:cs.fontWeight, fs:cs.fontSize});
    }
  });
  return out;
});
console.log(JSON.stringify(res,null,1));
await b.close();
