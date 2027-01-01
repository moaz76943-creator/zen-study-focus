import { chromium } from 'playwright';
import path from 'node:path';

async function test3D() {
  const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(1000);  // shorter wait
  const spatial = await page.evaluate(async () => {
    const el = document.getElementById('dfPillar5SpatialMount');
    const btn = document.getElementById('btnLaunch3DSpatialStudio');
    const ariaBefore = el.getAttribute('aria-expanded');
    const hBefore = el.offsetHeight;
    btn.click();
    await new Promise(r => setTimeout(r, 200));
    const hCollapsed = el.offsetHeight;
    const ariaCollapsed = el.getAttribute('aria-expanded');
    btn.click();
    await new Promise(r => setTimeout(r, 200));
    const hExpanded = el.offsetHeight;
    const ariaExpanded = el.getAttribute('aria-expanded');
    return { hBefore, hCollapsed, hExpanded, ariaBefore, ariaCollapsed, ariaExpanded };
  });
  console.log('3D Spatial:', JSON.stringify(test3D()));
  await b.close();
}

test3D();