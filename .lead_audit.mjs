import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
const warnings = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning') warnings.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1800);

const sections = ['sec-timer', 'sec-tasks', 'sec-calendar', 'sec-notes', 'sec-sounds', 'sec-analytics', 'sec-flashcards'];
const navMap = { 'sec-timer': 'navTimer', 'sec-tasks': 'navTasks', 'sec-calendar': 'navCalendar', 'sec-notes': 'navNotes', 'sec-sounds': 'navSounds', 'sec-analytics': 'navAnalytics' };

const report = {};
for (const sec of sections) {
  const info = await page.evaluate((sec) => {
    const navMap = { 'sec-timer': 'navTimer', 'sec-tasks': 'navTasks', 'sec-calendar': 'navCalendar', 'sec-notes': 'navNotes', 'sec-sounds': 'navSounds', 'sec-analytics': 'navAnalytics' };
    const btn = navMap[sec] ? document.getElementById(navMap[sec]) : null;
    if (btn) btn.click(); else if (sec === 'sec-flashcards') { const b2 = document.getElementById('flashcardsEntry'); if (b2) b2.click(); }
    return { hasBtn: !!btn };
  }, sec);
  await page.waitForTimeout(450);
  const dims = await page.evaluate(() => {
    const activeSec = Array.from(document.querySelectorAll('.screen-section.active')).find(s => getComputedStyle(s).display !== 'none');
    let out = [], over = false;
    if (activeSec) {
      over = activeSec.scrollWidth > activeSec.clientWidth + 2;
      activeSec.querySelectorAll('*').forEach(e => {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && (r.right > window.innerWidth + 4 || r.left < -4)) {
          out.push({ tag: e.tagName, id: e.id, cls: (e.className && e.className.toString().slice(0, 40)) || '', l: Math.round(r.left), r: Math.round(r.right) });
        }
      });
    }
    return { active: activeSec ? activeSec.id : null, over, out: out.slice(0, 10), docScrollW: document.documentElement.scrollWidth, winW: window.innerWidth };
  });
  report[sec] = { dims };
}

// Sounds tab specifics
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(500);
const sounds = await page.evaluate(() => {
  const sec = document.getElementById('sec-sounds');
  const kids = Array.from(sec.children).map(c => ({ id: c.id || c.className || c.tagName, order: getComputedStyle(c).order, h: c.offsetHeight, top: Math.round(c.getBoundingClientRect().top) }));
  const mount = document.getElementById('dfPillar5SpatialMount');
  const header = document.getElementById('natureSoundsHeader');
  const grid = document.getElementById('soundsGridBox');
  const launcher = document.getElementById('btnLaunch3DSpatialStudio');
  return {
    kids,
    mountAria: mount ? mount.getAttribute('aria-expanded') : null,
    mountH: mount ? mount.offsetHeight : null,
    headerTop: header ? Math.round(header.getBoundingClientRect().top) : null,
    gridTop: grid ? Math.round(grid.getBoundingClientRect().top) : null,
    gridCount: grid ? grid.children.length : null,
    launcherAria: launcher ? launcher.getAttribute('aria-expanded') : null,
    hasCollapseBtn: !!document.querySelector('#dfPillar5SpatialMount button[aria-expanded]'),
    spatialVisibleText: mount ? mount.textContent.slice(0, 80) : null,
  };
});

// Toggle 3D Spatial twice
const toggle1 = await page.evaluate(() => {
  const before = document.getElementById('dfPillar5SpatialMount').offsetHeight;
  const l = document.getElementById('btnLaunch3DSpatialStudio'); if (l) l.click();
  return { before };
});
await page.waitForTimeout(500);
const toggle2 = await page.evaluate(() => {
  const el = document.getElementById('dfPillar5SpatialMount');
  return { h: el.offsetHeight, aria: el.getAttribute('aria-expanded'), launcherAria: document.getElementById('btnLaunch3DSpatialStudio').getAttribute('aria-expanded') };
});
const toggleBack = await page.evaluate(() => {
  const l = document.getElementById('btnLaunch3DSpatialStudio'); if (l) l.click();
  return true;
});
await page.waitForTimeout(300);
const toggle3 = await page.evaluate(() => {
  const el = document.getElementById('dfPillar5SpatialMount');
  return { h: el.offsetHeight, aria: el.getAttribute('aria-expanded') };
});

// Studios drawer
const studio = await page.evaluate(() => {
  const pill = document.getElementById('zenStudioTriggerPill');
  if (!pill) return { hasPill: false };
  pill.click();
  return { hasPill: true };
});
await page.waitForTimeout(400);
const drawer = await page.evaluate(() => {
  const d = document.getElementById('zenStudioDrawer');
  if (!d) return { hasDrawer: false };
  const btnCount = d.querySelectorAll('button').length;
  const names = Array.from(d.querySelectorAll('.zen-tool-name, strong')).map(e => e.textContent.trim()).filter(Boolean);
  return { hasDrawer: true, display: getComputedStyle(d).display, btnCount, names: names.slice(0, 20), visible: d.getBoundingClientRect().height > 0 };
});

console.log(JSON.stringify({ report, sounds, toggle1, toggle2, toggle3, studio, drawer, errors: errors.slice(0, 15), warnCount: warnings.length }, null, 2));
await b.close();
