import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
const errors = [];
page.on('pageerror', e => errors.push('PAGEERR: ' + e.message));
page.on('console', m => { if (m.type()==='error') errors.push('CONSOLE: ' + m.text()); });
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(2000);

// scan onclick attributes for undefined handlers
const undefinedHandlers = await page.evaluate(() => {
  const out = [];
  const els = document.querySelectorAll('[onclick], [onchange], [oninput], [onkeydown]');
  els.forEach(el => {
    const handler = el.getAttribute('onclick') || el.getAttribute('onchange') || el.getAttribute('oninput') || el.getAttribute('onkeydown') || '';
    const m = handler.match(/^\s*([A-Za-z_$][\w$.]*)\s*\(/);
    if (m) {
      const fn = m[1].split('.')[0];
      try { if (typeof window[fn] === 'undefined' && typeof eval(fn) !== 'function') out.push({tag: el.tagName, id: el.id, cls: (el.className||'').toString().slice(0,30), fn, txt: (el.textContent||'').trim().slice(0,30)}); } catch(e) {}
    }
  });
  return out.slice(0, 100);
});

// find buttons with no handler and no icon-only label (potential "dead")
const deadCandidates = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('button').forEach(b => {
    const hasOnclick = b.hasAttribute('onclick');
    const txt = (b.textContent||'').trim();
    const hasListener = b.onclick || hasOnclick;
    if (!hasOnclick && !b.id && !b.getAttribute('data-fc-open') && !b.getAttribute('type') === 'submit') {
      // check if it has an event binding via attributes we know
      out.push({ id: b.id, cls: (b.className||'').toString().slice(0,40), txt: txt.slice(0,40) });
    }
  });
  return out.slice(0, 60);
});

console.log(JSON.stringify({ undefinedHandlers, deadCandidates, errorCount: errors.length, errors: errors.slice(0,20) }, null, 2));
await b.close();
