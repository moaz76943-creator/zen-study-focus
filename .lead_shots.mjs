import { chromium } from 'playwright';
import path from 'node:path';

const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1500);

const shots = [
  ['timer', 'navTimer'],
  ['tasks', 'navTasks'],
  ['calendar', 'navCalendar'],
  ['notes', 'navNotes'],
  ['sounds', 'navSounds'],
  ['analytics', 'navAnalytics'],
];
for (const [name, nav] of shots) {
  await page.evaluate((nav) => document.getElementById(nav).click(), nav);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `.lead_shots/live-${name}.png`, fullPage: false });
}
// Flashcards entry
await page.evaluate(() => { const b = document.getElementById('flashcardsEntry'); if (b) b.click(); });
await page.waitForTimeout(500);
await page.screenshot({ path: '.lead_shots/live-flashcards.png', fullPage: false });

// Sounds with spatial expanded
await page.evaluate(() => document.getElementById('navSounds').click());
await page.waitForTimeout(300);
await page.evaluate(() => document.getElementById('btnLaunch3DSpatialStudio').click());
await page.waitForTimeout(700);
await page.screenshot({ path: '.lead_shots/live-sounds-expanded.png', fullPage: false });
console.log('done');
await b.close();
