import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(800);

const result = await page.evaluate(() => {
  const out = {};
  const sec = document.getElementById('sec-tasks');
  sec.classList.add('active');
  out.btns = [];
  sec.querySelectorAll('.df-btn').forEach((e, i) => {
    const r = e.getBoundingClientRect();
    out.btns.push({tag: e.tagName, id: e.id||'', cls: (e.className||'').slice(0,30), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height)});
  });
  sec.querySelectorAll('button').forEach((e, i) => {
    if (!e.classList.contains('df-btn')) {
      const r = e.getBoundingClientRect();
      out.otherBtns = out.otherBtns || [];
      out.otherBtns.push({tag: e.tagName, cls: (e.className||'').slice(0,30), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), text: e.textContent?.slice(0,30)||''});
    }
  });
  sec.classList.remove('active');
  return out;
});
console.log('SEC-TASKS JSON:', JSON.stringify(result, null, 2));

const secSounds = await page.evaluate(() => {
  const s = document.getElementById('sec-sounds');
  s.classList.add('active');
  const kids = Array.from(s.children).map(c => ({id: c.id||c.className||c.tagName, order: getComputedStyle(c).order, h: c.offsetHeight, top: Math.round(c.getBoundingClientRect().top)}));
  s.classList.remove('active');
  return {kids, viewportW: window.innerWidth};
});
console.log('SEC-SOUNDS:', JSON.stringify(secSounds, null, 1).slice(0, 500));

await b.close();
