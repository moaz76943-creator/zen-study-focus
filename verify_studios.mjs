import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
const result = await page.evaluate(() => {
  const pill = document.getElementById('zenStudioTriggerPill');
  if (!pill) return { hasPill: false };
  pill.click();
  return { clicked: true };
});
await page.waitForTimeout(500);
const drawer = await page.evaluate(() => {
  const overlay = document.getElementById('zenStudioDrawerOverlay');
  const sheet = document.getElementById('zenStudioDrawerSheet');
  const cards = sheet ? sheet.querySelectorAll('.studio-card').length : 0;
  const isOpen = overlay && getComputedStyle(overlay).display === 'block';
  return { hasDrawer: isOpen, cards, overlay: overlay ? overlay.id : null, sheet: sheet ? sheet.id : null };
});
console.log(JSON.stringify(drawer));
await b.close();
