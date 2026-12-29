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

// Check grid counts for each category
const counts = await page.evaluate(() => {
  const box = document.getElementById('soundsGridBox');
  const results = { all: box ? box.children.length : -1 };
  // click each pill
  const pills = document.querySelectorAll('#sec-sounds .segmented-pills-bar .seg-pill');
  const out = {};
  for (const p of pills) {
    const cat = p.getAttribute('onclick').match(/'([^']+)'/)[1];
    p.click();
    const n = box ? box.children.length : -1;
    out[cat] = n;
  }
  return { ...results, perCat: out };
});
console.log('GRID COUNTS:', JSON.stringify(counts));

// Check visual order of children in sec-sounds (using offsetTop)
const order = await page.evaluate(() => {
  const sec = document.getElementById('sec-sounds');
  const kids = Array.from(sec.children).map(c => {
    const r = c.getBoundingClientRect();
    return { id: c.id || c.className || c.tagName, top: Math.round(r.top), order: getComputedStyle(c).order, height: Math.round(r.height) };
  });
  return kids;
});
console.log('VISUAL ORDER:', JSON.stringify(order, null, 1));

await b.close();
