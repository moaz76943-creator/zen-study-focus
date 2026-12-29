import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1500);

// Go to tasks tab
await page.evaluate(() => document.getElementById('navTasks').click());
await page.waitForTimeout(500);

const overflow = await page.evaluate(() => {
  const sec = document.getElementById('sec-tasks');
  const out = [];
  if (sec) {
    sec.querySelectorAll('*').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 4 || r.left < -4)) {
        out.push({ tag: e.tagName, id: e.id, cls: (e.className && e.className.toString().slice(0, 50)) || '', l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), txt: e.textContent ? e.textContent.slice(0, 30) : '' });
      }
    });
  }
  return out;
});
console.log('OVERFLOWING ELEMENTS:', JSON.stringify(overflow));

// Also check active status
const activeClass = await page.evaluate(() => {
  const sec = document.getElementById('sec-tasks');
  return sec ? sec.className : 'no sec';
});
console.log('sec-tasks classes:', activeClass);

await b.close();
