import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ERR:', m.text()); });
const failed = [];
page.on('requestfailed', r => failed.push(r.url() + ' ' + (r.failure()?.errorText||'')));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(800);
const res = await page.evaluate(() => {
  const sheets = Array.from(document.styleSheets).map(s => ({href: s.href ? s.href.split('/').slice(-1)[0] : 'inline', rules: (()=>{try{return s.cssRules.length}catch(e){return 'ERR'}})()}));
  let hasFcRule = false;
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch(e) { continue; }
    for (const r of rules) {
      if (r.selectorText && r.selectorText.includes('fc-btn')) hasFcRule = true;
    }
  }
  const link = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(l => l.getAttribute('href'));
  return {sheetCount: sheets.length, hasFcRule, links: link.filter(h => h.includes('flash')), sheetsTail: sheets.slice(-8)};
});
console.log('hasFcRule:', res.hasFcRule, 'sheetCount:', res.sheetCount);
console.log('links:', JSON.stringify(res.links));
console.log('failed:', JSON.stringify(failed.slice(0,10)));
console.log('tail sheets:', JSON.stringify(res.sheetsTail));
await b.close();
