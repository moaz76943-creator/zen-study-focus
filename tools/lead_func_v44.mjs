// Live functional audit: 7 tabs basic controls, 10 studios launch, sounds interactions.
import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1800);

// ---- Studios drawer
await page.evaluate(() => { const p = document.getElementById('zenStudioTriggerPill'); if (p) p.click(); });
await page.waitForTimeout(400);
const cards = await page.evaluate(() => Array.from(document.querySelectorAll('#zenStudioDrawerSheet .studio-card, #zenStudioDrawerSheet button')).map((c, i) => ({ i, txt: (c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40), tag: c.tagName, id: c.id || '', cls: (c.className||'').toString().slice(0,30) })));
console.log('drawer buttons:', JSON.stringify(cards, null, 0));

// Try clicking each drawer card and capture what happens
const results = [];
for (let i = 0; i < Math.min(cards.length, 16); i++) {
  await page.evaluate(() => { if (!document.getElementById('zenStudioDrawerOverlay') || getComputedStyle(document.getElementById('zenStudioDrawerOverlay')).display === 'none') { const p = document.getElementById('zenStudioTriggerPill'); if (p) p.click(); } });
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => ({ overlays: Array.from(document.querySelectorAll('.modal-overlay.open, .modal-overlay[style*="flex"]')).length, bodyText: document.body.innerText.length }));
  const clicked = await page.evaluate((idx) => {
    const list = document.querySelectorAll('#zenStudioDrawerSheet .studio-card');
    if (list[idx]) { list[idx].click(); return true; }
    return false;
  }, i);
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    overlays: Array.from(document.querySelectorAll('.modal-overlay')).filter(o => getComputedStyle(o).display !== 'none').map(o => o.id || o.className).slice(0,5),
    drawerOpen: (() => { const d = document.getElementById('zenStudioDrawerOverlay'); return d ? getComputedStyle(d).display : null; })(),
    toast: Array.from(document.querySelectorAll('[role="status"], .toast, #dfToastHost')).map(t => (t.textContent||'').slice(0,60)).slice(0,3),
    activeTab: (document.querySelector('.screen-section.active')||{}).id,
  }));
  results.push({ i, text: (cards[i]||{}).txt, clicked, after });
  // close any modal
  await page.keyboard.press('Escape').catch(()=>{});
  await page.waitForTimeout(100);
}
console.log('studio results:', JSON.stringify(results, null, 1));
console.log('errors:', errors.slice(0, 20));
await browser.close();
