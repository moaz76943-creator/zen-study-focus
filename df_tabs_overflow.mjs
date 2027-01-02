import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navTasks').click());
await page.waitForTimeout(500);
// get df-tabs style
const tabs = await page.evaluate(() => {
  const el = document.querySelector('.df-tabs');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return {width: cs.width, overflowX: cs.overflowX, overflowY: cs.overflowY, display: cs.display, flexDir: cs.flexDirection};
});
console.log('tabs:', JSON.stringify(tabs));
// get buttons width
const btns = await page.evaluate(() => {
  const el = document.querySelector('.df-section');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return {width: cs.width, overflowX: cs.overflowX};
});
console.log('df-section:', JSON.stringify(btns));
// get all buttons inside tasks
const btns2 = await page.evaluate(() => {
  const res=[];
  document.querySelectorAll('#sec-tasks .df-tabs button').forEach(e=>{
    const r=e.getBoundingClientRect();
    res.push({id:e.id||'', cls:e.className?.slice(0,30)||'', l:Math.round(r.left), r:Math.round(r.right), w:Math.round(r.width), txt:(e.textContent||'').trim().slice(0,20)});
  });
  return res;
});
console.log('buttons:', JSON.stringify(btns2));
await b.close();
