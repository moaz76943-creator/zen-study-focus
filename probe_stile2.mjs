import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 });
const page = await ctx.newPage();
await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const el = document.querySelector('.sound-Rich-tile');
  if (!el) return { err: 'no tile' };
  const tileCs = getComputedStyle(el);
  const name = el.querySelector('.stile-name');
  const pct = el.querySelector('.stile-volume-pct');
  const nameCs = name ? getComputedStyle(name) : null;
  const pctCs = pct ? getComputedStyle(pct) : null;
  // get matched rules
  const nameRules = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (rule.selectorText && rule.selectorText.includes('stile-name')) {
          nameRules.push(rule.selectorText + ' :: ' + (rule.style && rule.style.color) + ' :: ' + (rule.style && rule.style.getPropertyPriority('color')));
        }
      }
    } catch(e){}
  }
  return { tileBg: tileCs.backgroundColor, tileBgImg: tileCs.backgroundImage.slice(0,80), nameColor: nameCs ? nameCs.color : null, pctColor: pctCs ? pctCs.color : null, nameRules };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
