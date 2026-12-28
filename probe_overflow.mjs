import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('/home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1800);

const sections = ['sec-timer','sec-tasks','sec-calendar','sec-notes','sec-sounds','sec-analytics','sec-flashcards'];
const navMap = { 'sec-timer':'navTimer','sec-tasks':'navTasks','sec-calendar':'navCalendar','sec-notes':'navNotes','sec-sounds':'navSounds','sec-analytics':'navAnalytics','sec-flashcards':'flashcardsEntry' };

for (const sec of sections) {
  await page.evaluate((navId) => {
    const b = document.getElementById(navId);
    if (b) b.click();
  }, navMap[sec]);
  await page.waitForTimeout(500);
  const out = await page.evaluate((secId) => {
    const secEl = document.getElementById(secId);
    const activeSec = secEl.classList.contains('active') ? secEl : Array.from(document.querySelectorAll('.screen-section.active')).find(s => getComputedStyle(s).display !== 'none');
    if (!activeSec) return { active: null, overflow: [] };
    const overflow = [];
    activeSec.querySelectorAll('*').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 4 || r.left < -4)) {
        const style = getComputedStyle(e);
        overflow.push({
          tag: e.tagName,
          id: e.id || '',
          cls: (e.className && e.className.toString().slice(0, 60)) || '',
          text: (e.textContent || '').trim().slice(0, 30),
          l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width),
          wmin: style.minWidth, wmax: style.maxWidth, flex: style.flex, flexShrink: style.flexShrink, display: style.display,
          parentCls: (e.parentElement && e.parentElement.className) ? e.parentElement.className.toString().slice(0,60) : ''
        });
      }
    });
    return { active: activeSec.id, docScrollW: document.documentElement.scrollWidth, winW: window.innerWidth, overflow: overflow.slice(0, 20) };
  }, sec);
  console.log('SECTION', sec, JSON.stringify(out));
}

// Sounds detail
await page.evaluate(() => { document.getElementById('navSounds').click(); });
await page.waitForTimeout(300);
const soundsDetail = await page.evaluate(() => {
  const s = document.getElementById('sec-sounds');
  const kids = Array.from(s.children).map(c => ({ id: c.id || '', cls: (c.className||'').slice(0,60), order: getComputedStyle(c).order, h: c.offsetHeight, top: Math.round(c.getBoundingClientRect().top) }));
  const grid = document.getElementById('soundsGridBox');
  const header = document.getElementById('natureSoundsHeader');
  const mount = document.getElementById('dfPillar5SpatialMount');
  const launcher = document.getElementById('btnLaunch3DSpatialStudio');
  return { kids, gridCount: grid ? grid.children.length : null, mountAria: mount ? mount.getAttribute('aria-expanded') : null, launcher: !!launcher, headerExists: !!header };
});
console.log('SOUNDS', JSON.stringify(soundsDetail));

// Zen suite modal
const zenDetail = await page.evaluate(() => {
  const pill = document.getElementById('zenStudioTriggerPill');
  if (pill) pill.click();
  return { pill: !!pill, modal: !!document.getElementById('dfZenStudySuiteModal'), cards: Array.from(document.querySelectorAll('#dfZenStudySuiteModal .zen-suite-card-btn')).map(b => ({ id: b.id || '', key: b.getAttribute('data-suite-tool') || '' })) };
});
await page.waitForTimeout(300);
console.log('ZEN', JSON.stringify(zenDetail));
console.log('ERRORS', JSON.stringify(errors.slice(0, 20)));
await b.close();
