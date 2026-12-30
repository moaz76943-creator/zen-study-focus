import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(800);
const res = await page.evaluate(() => {
  const sec = document.getElementById('sec-tasks');
  sec.classList.add('active');
  const out = [];
  sec.querySelectorAll('.df-btn').forEach(e => {
    const r = e.getBoundingClientRect();
    if (r.right > window.innerWidth + 4) {
      out.push({
        text: e.textContent.trim().slice(0,60),
        outer: e.outerHTML.slice(0,250),
        parent: e.parentElement?.className || e.parentElement?.tagName,
        parentW: e.parentElement?.getBoundingClientRect().width,
        parentOverflow: e.parentElement ? getComputedStyle(e.parentElement).overflowX : null,
        parentDisplay: e.parentElement ? getComputedStyle(e.parentElement).display : null,
        parentFlexWrap: e.parentElement ? getComputedStyle(e.parentElement).flexWrap : null,
      });
    }
  });
  sec.classList.remove('active');
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
