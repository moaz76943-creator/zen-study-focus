import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(() => { const el = document.getElementById('flashcardsEntry') || document.querySelector('#navFlashcards'); el && el.click(); });
await page.waitForTimeout(500);
const res = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('#sec-flashcards button, .fg-btn, [class*="fc"] button').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width===0||r.height===0) return;
    const cs = getComputedStyle(el);
    out.push({ cls: (el.className||'').toString().slice(0,40), id: el.id, txt: (el.textContent||'').trim().slice(0,40), color: cs.color, bg: cs.backgroundColor, fs: cs.fontSize, hasInlineColor: (el.getAttribute('style')||'').includes('color') });
  });
  return out;
});
console.log(JSON.stringify(res, null, 2));
await b.close();
