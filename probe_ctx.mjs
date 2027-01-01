import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const ids = ['sportSetCounterTxt','readPagesCounterTxt','peakPerfBadge'];
  const out = {};
  for (const id of ids) {
    const e = document.getElementById(id);
    if (!e) { out[id] = null; continue; }
    const cs = getComputedStyle(e);
    let bgEl = e, bg = null, bgSrc = null;
    while (bgEl) {
      const c = getComputedStyle(bgEl).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)') { bg = c; bgSrc = bgEl.tagName + '#' + (bgEl.id || bgEl.className); break; }
      bgEl = bgEl.parentElement;
    }
    // nearest visible ancestor?
    let p = e.parentElement, vis = [];
    while (p && p !== document.body) { vis.push(p.tagName + '#' + (p.id||'') + '.' + (typeof p.className==='string'?p.className.split(' ')[0]:'') + ' display=' + getComputedStyle(p).display); p = p.parentElement; }
    out[id] = { color: cs.color, bg, bgSrc, chain: vis.slice(0,4), ownDisplay: cs.display };
  }
  return out;
});
console.log(JSON.stringify(info, null, 1));
await b.close();
