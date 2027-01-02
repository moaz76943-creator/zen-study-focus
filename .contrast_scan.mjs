import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);

const tabs = ['navTimer','navTasks','navCalendar','navNotes','navSounds','navAnalytics'];
const all=[];
for (const t of tabs) {
  await page.evaluate((t)=>document.getElementById(t).click(), t);
  await page.waitForTimeout(400);
  const rows = await page.evaluate(() => {
    const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(Number); return {r:p[0],g:p[1],b:p[2],a:p[3]===undefined?1:p[3]}; };
    const lum = ({r,g,b}) => { const f = v => { v/=255; return v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }; return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
    function bgOf(el){ let e=el; while(e && e !== document.documentElement){ const cs=getComputedStyle(e); const c=parse(cs.backgroundColor); if(c && c.a>0.5) return c; if(cs.backgroundImage && cs.backgroundImage!=='none' && /gradient|url/.test(cs.backgroundImage)) return {r:null}; e=e.parentElement; } return {r:255,g:255,b:255,a:1}; }
    const sec = document.querySelector('.screen-section.active') || document.querySelector('section.active');
    const out=[];
    document.querySelectorAll('#sec-'+ (window.__cur||'') ).length;
    const act = Array.from(document.querySelectorAll('section[id^="sec-"]')).find(s=>getComputedStyle(s).display!=='none') || document.body;
    act.querySelectorAll('*').forEach(el=>{
      const hasText = Array.from(el.childNodes).some(n=>n.nodeType===3 && n.textContent.trim().length>=3);
      if(!hasText) return;
      const cs=getComputedStyle(el);
      if(cs.display==='none'||cs.visibility==='hidden'||parseFloat(cs.opacity)<0.3) return;
      const r=el.getBoundingClientRect(); if(r.width===0||r.height===0) return;
      const fg=parse(cs.color); const bg=bgOf(el);
      if(!fg||bg.r===null) return;
      const l1=lum(fg), l2=lum(bg);
      const ratio=(Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
      const fs=parseFloat(cs.fontSize); const bold=parseInt(cs.fontWeight)>=600;
      const large = fs>=24 || (fs>=18.66 && bold);
      const need = large?3:4.5;
      if(ratio<need) out.push({tag:el.tagName, cls:(el.className||'').toString().slice(0,32), txt:el.textContent.trim().slice(0,28), color:cs.color, bg:`rgb(${bg.r},${bg.g},${bg.b})`, fs:+fs.toFixed(1), ratio:+ratio.toFixed(2), need});
    });
    return out;
  });
  all.push(...rows.map(r=>({tab:t.slice(3), ...r})));
}
// dedupe
const seen=new Set(); const uniq=all.filter(x=>{const k=x.tab+'|'+x.cls+'|'+x.txt+'|'+x.color; if(seen.has(k))return false; seen.add(k); return true;});
console.log(JSON.stringify(uniq, null, 2));
console.log('total fail:', uniq.length);
await b.close();
