import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navTasks').click());
await page.waitForTimeout(400);
const res = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('#sec-tasks button').forEach(b=>{
    const cs = getComputedStyle(b);
    if(cs.backgroundImage !== 'none' || (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)')) {
      out.push({txt:(b.textContent||'').trim().slice(0,25), color:cs.color, bg:cs.backgroundColor, bgImg:cs.backgroundImage.slice(0,80), fw:cs.fontWeight});
    }
  });
  return out;
});
console.log(JSON.stringify(res,null,1));
await b.close();
