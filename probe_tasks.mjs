import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navTasks').click());
await page.waitForTimeout(500);
const out = await page.evaluate(() => {
  const active = document.getElementById('sec-tasks');
  const res=[];
  active.querySelectorAll('*').forEach(e=>{
    const r=e.getBoundingClientRect();
    if(r.width>0 && (r.right>window.innerWidth+4 || r.left<-4)) {
      const par=e.parentElement;
      res.push({tag:e.tagName,id:e.id,cls:(e.className||'').toString().slice(0,40),l:Math.round(r.left),r:Math.round(r.right),txt:(e.textContent||'').trim().slice(0,30), parentCls: par? par.className : ''});
    }
  });
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close();
