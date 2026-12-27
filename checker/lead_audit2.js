const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
const OUT = path.resolve(__dirname, '../.lead_shots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1000);

  const navs = [['navTimer','sec-timer'],['navTasks','sec-tasks'],['navCalendar','sec-calendar'],['navNotes','sec-notes'],['navSounds','sec-sounds'],['navAnalytics','sec-analytics']];
  const results = {};
  for (const [nav, sec] of navs) {
    await page.evaluate((n) => document.getElementById(n).click(), nav);
    await page.waitForTimeout(500);
    const a = await page.evaluate((sec) => {
      const el = document.getElementById(sec);
      const smallTargets = [];
      el.querySelectorAll('button, [role="button"], a, input, select, [onclick]').forEach(e => {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        if (getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).display === 'none') return;
        if (r.height < 40 || r.width < 40) smallTargets.push({ tag: e.tagName, id: e.id, cls: (e.className||'').toString().slice(0,30), w: Math.round(r.width), h: Math.round(r.height), txt: (e.textContent||'').trim().slice(0,20) });
      });
      // clipped text elements: scrollWidth > clientWidth + 2 with overflow hidden
      const clipped = [];
      el.querySelectorAll('*').forEach(e => {
        if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).overflowX !== 'visible') {
          clipped.push({ tag: e.tagName, id: e.id, cls: (e.className||'').toString().slice(0,30), sw: e.scrollWidth, cw: e.clientWidth, txt: (e.textContent||'').trim().slice(0,30) });
        }
      });
      return { small: smallTargets.slice(0, 15), clipped: clipped.slice(0, 10), count: smallTargets.length };
    }, sec);
    results[sec] = a;
    await page.screenshot({ path: path.join(OUT, sec + '.png'), fullPage: false });
  }
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
})();
