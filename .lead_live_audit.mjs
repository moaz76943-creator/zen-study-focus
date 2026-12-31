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

// 1. Tab switching and overflow scan for all 7 nav tabs
const tabs = ['navTimer','navTasks','navCalendar','navNotes','navSounds','navAnalytics','navTraining'];
const out = {};
for (const t of tabs) {
  await page.evaluate(id => { const el = document.getElementById(id); if (el) el.click(); }, t);
  await page.waitForTimeout(350);
  const info = await page.evaluate(() => {
    const active = Array.from(document.querySelectorAll('.screen-section.active')).filter(s => getComputedStyle(s).display !== 'none').pop();
    const over = [];
    document.querySelectorAll('*').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) {
        // skip intentionally scrollable shelves
        const cs = getComputedStyle(e);
        over.push({tag:e.tagName, id:(e.id||'').slice(0,24), cls:(e.className||'').toString().slice(0,30), l:Math.round(r.left), r:Math.round(r.right), ovx:cs.overflowX});
      }
    });
    return { active: active?active.id:null, over: over.slice(0,12), docW:document.documentElement.scrollWidth, win:window.innerWidth };
  });
  out[t] = info;
}

// 2. Check all buttons with onclick for missing global functions
const deadOnclick = await page.evaluate(() => {
  const missing = [];
  document.querySelectorAll('button[onclick], a[onclick]').forEach(b => {
    const m = (b.getAttribute('onclick')||'').match(/^\s*([A-Za-z_$][\w$]*)\s*\(/);
    if (m && typeof window[m[1]] !== 'function') {
      missing.push({fn:m[1], id:b.id||'', txt:(b.textContent||'').trim().slice(0,24)});
    }
  });
  return missing;
});

// 3. Studio launch smoke: every card must produce a visible surface or mount
const studios = ['sanctuary','theme','wrapped','pods','rescue','leaderboard','contracts','i18n','accessibility','performance'];
const studioResults = [];
for (const id of studios) {
  await page.evaluate(() => { const el = document.getElementById('zenStudioTriggerPill'); if (el) el.click(); });
  await page.waitForTimeout(250);
  const pre = await page.evaluate(() => {
    const ids = ['dfPillar9BotanicalHeatmapMount','dfPillar10HighPerfMount','dfPillar8StudyPodMount'];
    return Object.fromEntries(ids.map(i => { const e=document.getElementById(i); return [i, e?e.offsetHeight:0]; }));
  });
  await page.evaluate(id => {
    const card = document.querySelector('#zenStudioDrawerOverlay [data-studio="'+id+'"]');
    if (card) card.click();
  }, id);
  await page.waitForTimeout(450);
  const post = await page.evaluate(() => {
    const ids = ['dfPillar9BotanicalHeatmapMount','dfPillar10HighPerfMount','dfPillar8StudyPodMount'];
    const mounts = Object.fromEntries(ids.map(i => { const e=document.getElementById(i); return [i, e?e.offsetHeight:0]; }));
    const ov = document.getElementById('dfStudioLauncherModal');
    const ovOpen = ov && ov.classList.contains('open');
    const lang = document.getElementById('langModal');
    const langOpen = lang && getComputedStyle(lang).display !== 'none';
    return { mounts, ovOpen, langOpen };
  });
  const grew = Object.keys(post.mounts).some(k => post.mounts[k] > pre[k] + 10);
  studioResults.push({ id, surface: post.ovOpen || post.langOpen || grew, ovOpen: post.ovOpen, langOpen: post.langOpen, grew });
  await page.evaluate(() => {
    document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
    const lang=document.getElementById('langModal'); if(lang) lang.classList.remove('open');
    if (window.StudioLauncher && window.StudioLauncher.close) window.StudioLauncher.close();
    const ov=document.getElementById('zenStudioDrawerOverlay'); if(ov){ ov.style.display='none'; ov.style.opacity='0'; }
  });
  await page.waitForTimeout(150);
}

console.log(JSON.stringify({ out, deadOnclick, studioResults, errors: errors.slice(0,20) }, null, 2));
await b.close();
