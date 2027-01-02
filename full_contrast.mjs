import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
const tabs = ['navTimer','navTasks','navCalendar','navNotes','navSounds','navAnalytics'];
const fails = [];
for (const tabId of tabs) {
  await page.evaluate(id=>document.getElementById(id).click(), tabId);
  await page.waitForTimeout(400);
  const res = await page.evaluate(() => {
    const out = [];
    const walk = (el) => {
      for (const node of el.childNodes) {
        if (node.nodeType === 3) {
          const t = (node.textContent||'').trim();
          if (!t) continue;
          const parent = node.parentElement;
          if (!parent) continue;
          const cs = getComputedStyle(parent);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = parent.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          let bg = 'rgba(0,0,0,0)';
          let p = parent;
          while (p && p !== document.documentElement) {
            const bcs = getComputedStyle(p);
            if (bcs.backgroundColor && bcs.backgroundColor !== 'rgba(0,0,0,0)') { bg = bcs.backgroundColor; break; }
            if (bcs.backgroundImage && bcs.backgroundImage !== 'none') { bg = 'image'; break; }
            p = p.parentElement;
          }
          if (bg === 'image') continue; // photos handled separately
          const toRGB = (s) => { const m = s.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/); return m ? [+m[1],+m[2],+m[3]] : [255,255,255]; };
          const lum = (c) => { const [r,g,b2] = c.map(v=>{v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*r+0.7152*g+0.0722*b2; };
          const fg = toRGB(cs.color), bgc = toRGB(bg);
          const L1 = lum(fg), L2 = lum(bgc);
          const ratio = (Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
          const fs = parseFloat(cs.fontSize);
          const bold = parseInt(cs.fontWeight) >= 700;
          const need = (fs >= 24 || (fs >= 18.66 && bold)) ? 3 : 4.5;
          if (ratio < need - 0.05) {
            out.push({txt: t.slice(0,40), color: cs.color, bg, fs, ratio: Math.round(ratio*100)/100, need, cls: (parent.className||'').toString().slice(0,40)});
          }
        } else if (node.nodeType === 1) {
          walk(node);
        }
      }
    };
    walk(document.querySelector('section.active') || document.body);
    return out.slice(0, 40);
  });
  for (const f of res) fails.push({tab: tabId, ...f});
}
console.log(JSON.stringify(fails, null, 1));
await b.close();
