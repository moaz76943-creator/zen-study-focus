import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(() => document.getElementById('navNotes').click());
await page.waitForTimeout(500);
const res = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('#flashcardsEntry, .fc-btn, #sec-notes button').forEach(el => {
    const r = el.getBoundingClientRect(); if (r.width===0) return;
    const cs = getComputedStyle(el);
    out.push({ id: el.id, cls: (el.className||'').toString().slice(0,40), txt: (el.textContent||'').trim().slice(0,30), color: cs.color, bg: cs.backgroundColor, bd: cs.border, fs: cs.fontSize, l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  });
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
