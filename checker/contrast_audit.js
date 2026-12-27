const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');

function parseColor(s) {
  const m = s.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/);
  if (!m) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
function lum(c) {
  const f = v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
  return 0.2126*f(c.r) + 0.7152*f(c.g) + 0.0722*f(c.b);
}
function contrast(a, b) {
  const l1 = lum(a), l2 = lum(b);
  const hi = Math.max(l1,l2), lo = Math.min(l1,l2);
  return (hi+0.05)/(lo+0.05);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1000);

  const navs = [['navTimer','sec-timer'],['navTasks','sec-tasks'],['navCalendar','sec-calendar'],['navNotes','sec-notes'],['navSounds','sec-sounds'],['navAnalytics','sec-analytics']];
  const findings = [];
  for (const [nav] of navs) {
    await page.evaluate((n) => document.getElementById(n).click(), nav);
    await page.waitForTimeout(350);
    const samples = await page.evaluate(() => {
      function effBg(el) {
        let e = el;
        while (e && e !== document.documentElement) {
          const cs = getComputedStyle(e);
          const bg = cs.backgroundColor;
          const m = bg.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/);
          if (m) {
            const a = m[4] === undefined ? 1 : +m[4];
            if (a > 0.5) return { bg, img: cs.backgroundImage };
          }
          e = e.parentElement;
        }
        return { bg: 'rgb(255,255,255)', img: 'none' };
      }
      const out = [];
      const active = document.querySelector('.screen-section.active');
      if (!active) return out;
      const walker = document.createTreeWalker(active, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const txt = n.textContent.trim();
        if (txt.length < 2) continue;
        const el = n.parentElement;
        if (!el) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.5) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const bg = effBg(el);
        out.push({ txt: txt.slice(0, 24), color: cs.color, bg: bg.bg, bgImg: bg.img.slice(0, 30), size: cs.fontSize, weight: cs.fontWeight, cls: (el.className||'').toString().slice(0,30), id: el.id, tag: el.tagName });
      }
      return out;
    });
    const seen = new Set();
    for (const s of samples) {
      const fg = parseColor(s.color); const bg = parseColor(s.bg);
      if (!fg || !bg) continue;
      const ratio = contrast(fg, bg);
      const key = s.cls + '|' + s.color + '|' + s.bg;
      if (ratio < 4.5 && !seen.has(key)) {
        seen.add(key);
        findings.push({ tab: nav, ratio: +ratio.toFixed(2), txt: s.txt, color: s.color, bg: s.bg, hasImg: s.bgImg !== 'none', cls: s.cls, id: s.id, tag: s.tag, size: s.size, weight: s.weight });
      }
    }
  }
  // sort by ratio
  findings.sort((a,b) => a.ratio - b.ratio);
  console.log(JSON.stringify(findings.slice(0, 40), null, 2));
  console.log('total low-contrast:', findings.length);
  await browser.close();
})();
