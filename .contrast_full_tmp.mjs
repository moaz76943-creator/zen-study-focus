import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);

const scan = await page.evaluate(() => {
  function rgb(s){ const m=(s||'').match(/rgba?\(([^)]+)\)/); if(!m) return null; const p=m[1].split(',').map(x=>parseFloat(x)); return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}; }
  function lum(c){ const f=x=>{x/=255; return x<=0.03928? x/12.92: Math.pow((x+0.055)/1.055,2.4);}; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); }
  function ratio(a,b){ const l1=lum(a),l2=lum(b); const hi=Math.max(l1,l2),lo=Math.min(l1,l2); return (hi+0.05)/(lo+0.05); }
  function bgOf(el){ let e=el; while(e && e!==document.documentElement){ const c=rgb(getComputedStyle(e).backgroundColor); if(c && c.a>0.5) return c; e=e.parentElement;} return {r:255,g:255,b:255,a:1}; }
  // toggle through tabs quickly to gather
  const tabs=['navTimer','navTasks','navCalendar','navNotes','navSounds','navAnalytics'];
  const res=[];
  for(const t of tabs){
    const btn=document.getElementById(t); if(btn) btn.click();
    const sec=Array.from(document.querySelectorAll('.screen-section.active')).filter(s=>getComputedStyle(s).display!=='none').pop();
    if(!sec) continue;
    sec.querySelectorAll('*').forEach(el=>{
      const txt=Array.from(el.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(' ').trim();
      if(!txt || txt.length<2) return;
      const cs=getComputedStyle(el);
      if(cs.display==='none'||cs.visibility==='hidden'||parseFloat(cs.opacity)<0.3) return;
      const fg=rgb(cs.color); const bg=bgOf(el); if(!fg) return;
      const r=ratio(fg,bg);
      const fs=parseFloat(cs.fontSize); const bold=parseInt(cs.fontWeight)>=600;
      const large=fs>=24 || (fs>=18.66&&bold);
      const th=large?3:4.5;
      if(r<th) res.push({tab:t, txt:txt.slice(0,32), ratio:Math.round(r*100)/100, fs:Math.round(fs), cls:(el.className||'').toString().slice(0,24), id:el.id||''});
    });
  }
  return res.slice(0,200);
});
console.log(JSON.stringify(scan,null,1));
await b.close();
