import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1500);

// Go to sounds tab
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(500);

// Check initial collapsed state
let state1 = await page.evaluate(() => ({
  collapsed: window.__dfSpatialCollapsed,
  mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight
}));
console.log('Initial:', JSON.stringify(state1));

// Click launcher button to expand
await page.click('#btnLaunch3DSpatialStudio');
await page.waitForTimeout(700);

let state2 = await page.evaluate(() => ({
  collapsed: window.__dfSpatialCollapsed,
  mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight,
  launcherAria: document.getElementById('btnLaunch3DSpatialStudio').getAttribute('aria-expanded')
}));
console.log('After click:', JSON.stringify(state2));

// Click again to collapse
await page.click('#btnLaunch3DSpatialStudio');
await page.waitForTimeout(300);

let state3 = await page.evaluate(() => ({
  collapsed: window.__dfSpatialCollapsed,
  mountH: document.getElementById('dfPillar5SpatialMount').offsetHeight
}));
console.log('After second click:', JSON.stringify(state3));

await b.close();
