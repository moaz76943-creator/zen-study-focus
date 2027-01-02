import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById('navTasks').click());
await page.waitForTimeout(400);
const res = await page.evaluate(() => {
  const sec = document.getElementById('sec-tasks');
  const out = [];
  sec.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width>0 && r.right > 412.5) out.push({ tag: el.tagName, cls: (el.className||'').toString().slice(0,50), id: el.id, l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), txt: (el.textContent||'').trim().slice(0,40), parent: el.parentElement ? el.parentElement.className.toString().slice(0,30) : '' });
  });
  return out.slice(0,30);
});
console.log(JSON.stringify(res, null, 2));
await b.close();
