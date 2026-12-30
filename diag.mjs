import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1800);

// Check all sections for overflow elements
const result = await page.evaluate(() => {
  const out = {};
  const sections = ['sec-timer','sec-tasks','sec-calendar','sec-notes','sec-sounds','sec-analytics','sec-flashcards'];
  for (const sec of sections) {
    const s = document.getElementById(sec);
    if (!s) { out[sec] = {missing: true}; continue; }
    s.classList.add('active');
    const over = [];
    s.querySelectorAll('*').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 4 || r.left < -4)) {
        over.push({tag: e.tagName, id: e.id || '', cls: (e.className||'').toString().slice(0,30), l: Math.round(r.left), r: Math.round(r.right)});
      }
    });
    out[sec] = {over: over.slice(0, 8)};
    s.classList.remove('active');
  }
  return out;
});
console.log(JSON.stringify(result, null, 1).slice(0, 4000));

// Studio drawer check with correct id
const drawer = await page.evaluate(async () => {
  const pill = document.getElementById('zenStudioTriggerPill');
  if (!pill) return {hasPill:false};
  pill.click();
  await new Promise(r => setTimeout(r, 500));
  const ov = document.getElementById('zenStudioDrawerOverlay');
  if (!ov) return {hasPill:true, hasOverlay:false};
  return {hasPill:true, hasOverlay:true, display: getComputedStyle(ov).display, btnCount: ov.querySelectorAll('button').length};
});
console.log('DRAWER:', JSON.stringify(drawer));

// Check all 10 studio cards
const studioInfo = await page.evaluate(() => {
  const cards = Array.from(document.querySelectorAll('.studio-card'));
  return cards.map(c => ({id: c.getAttribute('data-studio'), label: c.getAttribute('aria-label')}));
});
console.log('STUDIO CARDS:', JSON.stringify(studioInfo));

console.log('ERRORS:', JSON.stringify(errors.slice(0,20), null, 1));
await b.close();
