import { chromium } from 'playwright';
import path from 'node:path';

async function test() {
  const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.getElementById('navNotes').click());
  await page.waitForTimeout(400);

  const info = await page.evaluate(() => {
    function rgb(s) { const m = (s || '').match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
    function lum(c) { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); }
    function ratio(a, b) { const l1 = lum(a), l2 = lum(b); const hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); }
    function bgOf(el) { let e = el; while (e && e !== document.documentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; e = e.parentElement; } return { r: 255, g: 255, b: 255, a: 1 }; }
    const out = [];
    document.querySelectorAll('#sec-notes button').forEach(el => {
      const fg = rgb(getComputedStyle(el).color);
      const bg = bgOf(el);
      if (!fg) return;
      const rr = ratio(fg, bg);
      const txt = el.textContent.trim().slice(0, 30) || '(icon)';
      out.push({ id: el.id || el.textContent.trim().slice(0, 20), cls: (el.className || '').toString().slice(0, 30), txt, ratio: Math.round(rr * 100) / 100, color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor, outer: el.parentElement.className || el.parentElement.id || el.parentElement.tagName });
    });
    return out;
  });

  console.log(JSON.stringify(info, null, 1));
  await b.close();
}

test();
