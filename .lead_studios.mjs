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
await page.waitForTimeout(1500);

const ids = ['sanctuary', 'theme', 'wrapped', 'pods', 'rescue', 'leaderboard', 'contracts', 'i18n', 'accessibility', 'performance'];
const results = [];

for (const id of ids) {
  const res = await page.evaluate((id) => {
    const pill = document.getElementById('zenStudioTriggerPill');
    if (pill) pill.click();
    const overlay = document.getElementById('zenStudioDrawerOverlay');
    const card = overlay && overlay.querySelector('[data-studio="' + id + '"]');
    if (!card) return { id, cardFound: false };
    card.click();
    return { id, cardFound: true };
  }, id);
  await page.waitForTimeout(450);
  const after = await page.evaluate(() => {
    const modalOpen = document.querySelector('.modal-overlay.open, #dfStudioLauncherModal.open');
    const launcher = document.getElementById('dfStudioLauncherModal');
    const launcherOpen = launcher && launcher.classList.contains('open');
    const anyOverlay = Array.from(document.querySelectorAll('.modal-overlay')).filter(m => getComputedStyle(m).display !== 'none' && getComputedStyle(m).opacity !== '0' && m.getBoundingClientRect().height > 0).map(m => m.id || m.className);
    const langModal = document.getElementById('langModal');
    const langOpen = langModal && getComputedStyle(langModal).display !== 'none';
    const mounts = ['dfPillar9BotanicalHeatmapMount','dfPillar10HighPerfMount','dfPillar8PodMount'].map(mid => { const el = document.getElementById(mid); return { mid, h: el ? el.offsetHeight : -1 }; });
    return { launcherOpen, anyOverlay: anyOverlay.slice(0,6), langOpen, mounts, title: (document.getElementById('dfStudioLauncherTitle')||{}).textContent || null };
  });
  results.push({ ...res, ...after });

  // close any open modal / drawer
  await page.evaluate(() => {
    document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
    const ov = document.getElementById('zenStudioDrawerOverlay'); if (ov) { ov.style.display = 'none'; ov.style.opacity = '0'; }
    const closeBtn = document.getElementById('dfStudioLauncherClose'); if (closeBtn) closeBtn.click();
    if (window.StudioLauncher && window.StudioLauncher.close) window.StudioLauncher.close();
  });
  await page.waitForTimeout(200);
}

console.log(JSON.stringify({ results, errors: errors.slice(0, 20) }, null, 2));
await b.close();
