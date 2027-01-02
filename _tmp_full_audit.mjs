import { chromium } from 'playwright';
import path from 'node:path';

async function main() {
  const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
  const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1800);

  // 1. Tabs: click each nav, check active section
  const tabs = ['navTasks','navCalendar','navNotes','navTimer','navTraining','navSounds','navAnalytics'];
  const tabResults = [];
  for (const t of tabs) {
    await page.evaluate((id) => { const b = document.getElementById(id); if (b) b.click(); }, t);
    await page.waitForTimeout(250);
    const active = await page.evaluate(() => {
      const actives = Array.from(document.querySelectorAll('.screen-section.active')).map(s => s.id);
      return actives;
    });
    tabResults.push({ tab: t, active: active[0] || null });
  }

  // 2. Sounds tab visual order
  await page.evaluate(() => { const b = document.getElementById('navSounds'); if (b) b.click(); });
  await page.waitForTimeout(500);
  const soundsOrder = await page.evaluate(() => {
    const sec = document.getElementById('sec-sounds');
    if (!sec) return null;
    return Array.from(sec.children).map(c => {
      const r = c.getBoundingClientRect();
      return { id: c.id || (c.className||'').toString().slice(0,30), top: Math.round(r.top), order: getComputedStyle(c).order };
    });
  });

  // 3. 3D Spatial collapse/expand via launcher
  const spatial = await page.evaluate(() => {
    const el = document.getElementById('dfPillar5SpatialMount');
    return el ? el.getAttribute('aria-expanded') : null;
  });

  // 4. Studios: open drawer and click each card, report what happens
  await page.evaluate(() => { const p = document.getElementById('zenStudioTriggerPill'); if (p) p.click(); });
  await page.waitForTimeout(500);
  const studios = await page.evaluate(async () => {
    const out = [];
    const sheet = document.getElementById('zenStudioDrawerSheet');
    if (!sheet) return out;
    const cards = sheet.querySelectorAll('.studio-card');
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const label = (card.textContent || '').trim().slice(0, 35);
      // record state before
      const before = {
        modals: document.querySelectorAll('.modal-overlay.open').length,
        activeTab: (document.querySelector('.screen-section.active') || {}).id || null
      };
      const btn = card.querySelector('button, [role="button"]') || card;
      try { btn.click(); } catch (e) {}
      await new Promise(r => setTimeout(r, 700));
      const after = {
        modals: document.querySelectorAll('.modal-overlay.open').length,
        activeTab: (document.querySelector('.screen-section.active') || {}).id || null,
        newModal: (function(){ const ov = document.getElementById('dfStudioLauncherModal'); return ov ? ov.classList.contains('open') : null; })()
      };
      // close any open modal
      const ov = document.getElementById('dfStudioLauncherModal');
      if (ov) { ov.classList.remove('open'); ov.querySelector('.task-mini-sel')?.click?.(); }
      // close generic modals
      document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
      await new Promise(r => setTimeout(r, 150));
      out.push({ i, label, before, after });
    }
    return out;
  });

  console.log(JSON.stringify({ tabResults, soundsOrder, spatial, studios, errors }, null, 1));
  await b.close();
}
main().catch(e => { console.error(e); process.exit(1); });
