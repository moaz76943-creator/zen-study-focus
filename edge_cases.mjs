import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1500);

// Edge case 1: Clicking spatial launcher from Timer tab (not on Sounds)
await page.evaluate(() => document.getElementById('navTimer').click());
await page.waitForTimeout(300);
await page.evaluate(() => document.getElementById('btnLaunch3DSpatialStudio').click());
await page.waitForTimeout(500);
let r1 = await page.evaluate(() => ({
  activeTab: document.querySelector('.screen-section.active')?.id,
  collapsed: window.__dfSpatialCollapsed,
  mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight
}));
console.log('Edge 1 (launcher from Timer tab):', JSON.stringify(r1));

// Edge case 2: Collapse toggle inside spatial mount (not the launcher)
await page.evaluate(() => document.getElementById('dfSpatialCollapseToggle')?.click());
await page.waitForTimeout(300);
let r2 = await page.evaluate(() => ({
  collapsed: window.__dfSpatialCollapsed,
  mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight,
  launcherAria: document.getElementById('btnLaunch3DSpatialStudio').getAttribute('aria-expanded'),
  toggleAria: document.getElementById('dfSpatialCollapseToggle')?.getAttribute('aria-expanded')
}));
console.log('Edge 2 (collapse toggle inside mount):', JSON.stringify(r2));

// Edge case 3: Expand again via toggle
await page.evaluate(() => document.getElementById('dfSpatialCollapseToggle')?.click());
await page.waitForTimeout(300);
let r3 = await page.evaluate(() => ({
  collapsed: window.__dfSpatialCollapsed,
  mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight,
  toggleAria: document.getElementById('dfSpatialCollapseToggle')?.getAttribute('aria-expanded')
}));
console.log('Edge 3 (expand via toggle):', JSON.stringify(r3));

// Edge case 4: Filter pills after expanding/collapsing
await page.evaluate(() => {
  const pills = document.querySelectorAll('#sec-sounds .segmented-pills-bar .seg-pill');
  pills[1]?.click(); // water
});
await page.waitForTimeout(300);
let r4 = await page.evaluate(() => ({
  gridCount: document.getElementById('soundsGridBox')?.children.length,
  spatialVisible: getComputedStyle(document.getElementById('dfSpatialBody')).display
}));
console.log('Edge 4 (filter while expanded):', JSON.stringify(r4));

// Edge case 5: Check all 7 tab buttons exist and switch properly
const tabIds = ['sec-timer', 'sec-tasks', 'sec-calendar', 'sec-notes', 'sec-sounds', 'sec-analytics'];
for (const tid of tabIds) {
  const navId = 'nav' + tid.split('-')[1].charAt(0).toUpperCase() + tid.split('-')[1].slice(1);
  await page.evaluate(({tid, navId}) => {
    const btn = document.getElementById(navId);
    if (btn) btn.click();
  }, {tid, navId});
  await page.waitForTimeout(150);
  const active = await page.evaluate(() => document.querySelector('.screen-section.active')?.id);
  console.log(`Tab switch to ${tid}: active=${active}`);
}

await b.close();
