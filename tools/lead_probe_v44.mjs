// Lead designer live probe: 412px mobile + 1280px desktop, all 7 tabs.
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });

async function probe(width, height, tag) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: width < 600 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1800);
  fs.mkdirSync('tests/screenshots', { recursive: true });

  const out = {};
  const navIds = { 'sec-timer': 'navTimer', 'sec-tasks': 'navTasks', 'sec-calendar': 'navCalendar', 'sec-notes': 'navNotes', 'sec-sounds': 'navSounds', 'sec-analytics': 'navAnalytics' };
  const sections = Object.keys(navIds);
  for (const sec of sections) {
    await page.evaluate(id => document.getElementById(id).click(), navIds[sec]);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const sec = document.querySelector('.screen-section.active');
      const out = [];
      if (sec) {
        sec.querySelectorAll('*').forEach(e => {
          const r = e.getBoundingClientRect();
          if (r.width > 0 && (r.right > window.innerWidth + 4 || r.left < -4)) {
            // ignore elements inside an overflow-x scroll container
            let p = e.parentElement, scrollable = false;
            while (p && p !== document.body) {
              const st = getComputedStyle(p);
              if ((st.overflowX === 'auto' || st.overflowX === 'scroll' || st.overflowX === 'hidden') && p.scrollWidth > p.clientWidth + 2) { scrollable = true; break; }
              p = p.parentElement;
            }
            if (!scrollable) out.push({ tag: e.tagName, id: e.id, cls: (e.className || '').toString().slice(0, 40), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) });
          }
        });
      }
      return {
        active: sec ? sec.id : null,
        docScrollW: document.documentElement.scrollWidth,
        winW: window.innerWidth,
        out: out.slice(0, 12),
        docH: document.documentElement.scrollHeight
      };
    });
    out[sec] = info;
    await page.screenshot({ path: `tests/screenshots/v44_${tag}_${sec}.png` });
  }

  // Sounds hierarchy
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(400);
  const sounds = await page.evaluate(() => {
    const sec = document.getElementById('sec-sounds');
    return {
      kids: Array.from(sec.children).map(c => ({ id: c.id || c.className, order: getComputedStyle(c).order, top: Math.round(c.getBoundingClientRect().top), h: c.offsetHeight })),
      mount: document.getElementById('dfPillar5SpatialMount').getAttribute('aria-expanded'),
      mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight
    };
  });
  await page.screenshot({ path: `tests/screenshots/v44_${tag}_sounds.png` });

  // Studios pill geometry
  const pill = await page.evaluate(() => {
    const p = document.getElementById('zenStudioTriggerPill');
    if (!p) return null;
    const r = p.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left) };
  });

  await ctx.close();
  return { tag, out, sounds, pill, errors: errors.slice(0, 8) };
}

for (const [w, h, tag] of [[412, 915, 'm'], [1280, 1000, 'd'], [320, 640, 's']]) {
  const r = await probe(w, h, tag);
  console.log('==== ', tag, w + 'x' + h, '====');
  console.log(JSON.stringify(r, null, 1));
}
await browser.close();
