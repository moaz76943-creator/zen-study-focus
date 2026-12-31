import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(1800);

const navIds = { 'sec-timer': 'navTimer', 'sec-tasks': 'navTasks', 'sec-calendar': 'navCalendar', 'sec-notes': 'navNotes', 'sec-sounds': 'navSounds', 'sec-analytics': 'navAnalytics' };

for (const [sec, nav] of Object.entries(navIds)) {
  await page.evaluate(id => document.getElementById(id).click(), nav);
  await page.waitForTimeout(400);
  const report = await page.evaluate(() => {
    const isVisible = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < window.innerHeight * 6;
    };
    const parseRgb = (str) => { const m = (str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/); if (!m) return null; return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 }; };
    const relLum = ({ r, g, b }) => { const ch = [r, g, b].map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }); return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]; };
    const getEffectiveBg = (el) => { let cur = el; while (cur && cur !== document.documentElement) { const bg = parseRgb(window.getComputedStyle(cur).backgroundColor); if (bg && bg.a > 0.2) return bg; cur = cur.parentElement; } return { r: 255, g: 255, b: 255, a: 1 }; };
    const out = [];
    document.querySelectorAll('button, a, .pill, .chip, .seg-pill, h1, h2, h3, p, small, span, label').forEach(el => {
      if (!isVisible(el)) return;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length < 2) return;
      if (el.children.length > 0) return; // leaf only
      const cs = window.getComputedStyle(el);
      const fg = parseRgb(cs.color); const bg = getEffectiveBg(el);
      if (fg && bg) {
        const l1 = relLum(fg), l2 = relLum(bg);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const size = parseFloat(cs.fontSize);
        const bold = parseInt(cs.fontWeight) >= 700;
        const need = (size >= 24 || (size >= 18.66 && bold)) ? 3 : 4.5;
        if (ratio < need) out.push({ t: el.tagName, cls: (el.className || '').toString().slice(0, 30), txt: txt.slice(0, 30), ratio: +ratio.toFixed(2), size, fg: `${fg.r},${fg.g},${fg.b}`, bg: `${bg.r},${bg.g},${bg.b}` });
      }
    });
    return out;
  });
  console.log('=== ' + sec + ' low-contrast: ' + report.length);
  for (const r of report.slice(0, 20)) console.log('  ', JSON.stringify(r));
}
await browser.close();
