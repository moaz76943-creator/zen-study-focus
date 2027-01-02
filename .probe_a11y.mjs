import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);

const tabs = ['navTimer','navTasks','navCalendar','navNotes','navSounds','navAnalytics'];
const all = [];
for (const t of tabs) {
  await page.evaluate((t) => document.getElementById(t).click(), t);
  await page.waitForTimeout(350);
  const r = await page.evaluate(() => {
    const sec = Array.from(document.querySelectorAll('.screen-section.active')).filter(s=>getComputedStyle(s).display!=='none').pop();
    if (!sec) return [];
    const out = [];
    sec.querySelectorAll('button, [role="button"], a').forEach(el => {
      const cs = getComputedStyle(el);
      if (cs.display==='none'||cs.visibility==='hidden') return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const name = (el.getAttribute('aria-label')||el.textContent||'').trim();
      if (!name || name.length < 2) out.push({ id: el.id, cls: (el.className||'').toString().slice(0,40), html: el.outerHTML.slice(0,120) });
    });
    return out;
  });
  all.push(...r.map(x => ({tab: t, ...x})));
}
console.log(JSON.stringify(all.slice(0,50), null, 2));
await b.close();
