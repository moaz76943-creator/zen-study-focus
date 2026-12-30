import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(800);
const res = await page.evaluate(() => {
  const out = [];
  for (const s of Array.from(document.styleSheets)) {
    if (s.href && s.href.includes('flashcards.css')) {
      let rules = [];
      try { rules = Array.from(s.cssRules).slice(0, 10).map(r => r.cssText.slice(0, 120)); } catch(e) { rules = ['ERR: '+e.message]; }
      out.push({href: s.href.split('/').slice(-3).join('/'), count: (()=>{try{return s.cssRules.length}catch(e){return 'ERR'}})(), rules});
    }
  }
  return out;
});
console.log(JSON.stringify(res, null, 2).slice(0, 5000));
await b.close();
