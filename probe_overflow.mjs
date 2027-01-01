import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const finder = (secId) => {
    const sec = document.getElementById(secId);
    const bad = [];
    sec.querySelectorAll('*').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.right > 416 || r.left < -4)) {
        bad.push({tag:e.tagName, id:e.id||'', cls:(e.className||'').toString().slice(0,30), l:Math.round(r.left), r:Math.round(r.right), txt:(e.textContent||'').trim().slice(0,24)});
      }
    });
    return bad;
  };
  return { timer: finder('sec-timer'), tasks: finder('sec-tasks'), sounds: finder('sec-sounds') };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
