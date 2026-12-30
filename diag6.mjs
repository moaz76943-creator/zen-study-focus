import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(800);
const res = await page.evaluate(() => {
  document.getElementById('navNotes').click();
  const btn = document.getElementById('flashcardsEntry');
  const matched = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch (e) { continue; }
    for (const rule of rules) {
      if (!rule.selectorText) continue;
      try {
        if (btn.matches(rule.selectorText)) {
          const s = rule.style;
          const bg = s.backgroundColor || s.background || '';
          const c = s.color || '';
          if (bg || c) {
            matched.push({href: sheet.href ? sheet.href.split('/').pop() : 'inline', sel: rule.selectorText.slice(0,120), bg, color: c, important: s.getPropertyPriority('background-color') || s.getPropertyPriority('background') || s.getPropertyPriority('color')});
          }
        }
      } catch (e) {}
    }
  }
  return matched;
});
console.log(JSON.stringify(res, null, 2).slice(0, 4000));
await b.close();
