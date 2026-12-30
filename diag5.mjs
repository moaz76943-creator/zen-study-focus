import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(800);
const res = await page.evaluate(() => {
  document.getElementById('navNotes').click();
  const btn = document.getElementById('flashcardsEntry');
  const cs = getComputedStyle(btn);
  const r = btn.getBoundingClientRect();
  return {
    cls: btn.className,
    bg: cs.backgroundColor,
    color: cs.color,
    border: cs.border,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    w: Math.round(r.width), h: Math.round(r.height),
    display: cs.display,
    inlineStyle: btn.getAttribute('style')
  };
});
console.log(JSON.stringify(res, null, 2));
await b.close();
