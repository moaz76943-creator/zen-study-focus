import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
const res = await page.evaluate(() => {
  const out = {};
  const chips = Array.from(document.querySelectorAll('#sec-timer .delta-chip, #sec-timer [class*="delta"], #sec-timer .timer-delta'));
  out.chips = chips.slice(0,10).map(c => ({cls: c.className, txt: c.textContent.trim(), l: Math.round(c.getBoundingClientRect().left), t: Math.round(c.getBoundingClientRect().top), w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height) }));
  const status = document.querySelector('#sec-timer .focus-status, #sec-timer [class*="status"]');
  out.status = status ? { cls: status.className, txt: status.textContent.trim(), w: Math.round(status.getBoundingClientRect().width), sw: status.scrollWidth, fs: getComputedStyle(status).fontSize, color: getComputedStyle(status).color } : null;
  // find elements overflowing viewport within sec-timer
  const over = [];
  document.querySelectorAll('#sec-timer *').forEach(el => { const r = el.getBoundingClientRect(); if (r.width>0 && r.right > 413) over.push({tag: el.tagName, cls: (el.className||'').toString().slice(0,40), r: Math.round(r.right)}); });
  out.over = over.slice(0,20);
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
