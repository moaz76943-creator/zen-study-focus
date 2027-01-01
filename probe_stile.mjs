import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 });
const page = await ctx.newPage();
await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const out = [];
  const el = document.querySelector('.sound-Rich-tile');
  if (!el) return { err: 'no tile' };
  const name = el.querySelector('.stile-name');
  const pct = el.querySelector('.stile-volume-pct');
  const probe = (e) => {
    if (!e) return null;
    const cs = getComputedStyle(e);
    let bgEl = e, bg = null;
    while (bgEl && bgEl !== document.documentElement) {
      const c = getComputedStyle(bgEl).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)') { bg = c; break; }
      bgEl = bgEl.parentElement;
    }
    return { cls: e.className, color: cs.color, bg, style: e.getAttribute('style'), fs: cs.fontSize, ff: cs.fontWeight };
  };
  return { tile: probe(el), name: probe(name), pct: probe(pct), inlineNameColor: name && name.getAttribute('style'), tileHtml: el.outerHTML.slice(0, 600) };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
