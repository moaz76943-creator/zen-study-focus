import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
const tabs = ['navTasks','navCalendar','navNotes','navTimer','navTraining','navSounds','navAnalytics'];
for (const tabId of tabs) {
  await page.evaluate(id=>document.getElementById(id).click(), tabId);
  await page.waitForTimeout(350);
  const out = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const res = [];
    document.querySelectorAll('section.active *').forEach(el=>{
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.right > vw + 1 || r.left < -1) {
        res.push({tag:el.tagName, id:el.id, cls:(el.className||'').toString().slice(0,60), l:Math.round(r.left), r:Math.round(r.right), w:Math.round(r.width), txt:(el.textContent||'').trim().slice(0,40)});
      }
    });
    // dedupe by tag+cls+coords
    const seen = new Set(); const uniq=[];
    for (const x of res){ const k=x.tag+x.cls+x.l+x.r; if(!seen.has(k)){seen.add(k); uniq.push(x);} }
    return uniq.slice(0,25);
  });
  console.log('###', tabId, JSON.stringify(out));
}
await b.close();
