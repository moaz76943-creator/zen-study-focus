// Measure sub-44px interactive controls + contrast problems on each tab at 412px.
import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1800);

const navIds = { 'sec-timer': 'navTimer', 'sec-tasks': 'navTasks', 'sec-calendar': 'navCalendar', 'sec-notes': 'navNotes', 'sec-sounds': 'navSounds', 'sec-analytics': 'navAnalytics' };

const small = {};
for (const [sec, nav] of Object.entries(navIds)) {
  await page.evaluate(id => document.getElementById(id).click(), nav);
  await page.waitForTimeout(350);
  const out = await page.evaluate(() => {
    const res = [];
    const sec = document.querySelector('.screen-section.active');
    if (!sec) return res;
    const els = sec.querySelectorAll('button, a, input, select, textarea, [role="button"], summary');
    for (const e of els) {
      const st = getComputedStyle(e);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 44 || r.width < 24) {
        res.push({ tag: e.tagName, id: e.id, cls: (e.className || '').toString().slice(0, 36), txt: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24), w: Math.round(r.width), h: Math.round(r.height) });
      }
    }
    return res;
  });
  small[sec] = out;
  console.log('=== ' + sec + ' small targets: ' + out.length);
  for (const o of out.slice(0, 25)) console.log('  ', JSON.stringify(o));
}
await browser.close();
