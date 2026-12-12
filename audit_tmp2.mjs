import { chromium } from 'playwright';
const url = 'file://' + process.cwd() + '/android/app/src/main/assets/web/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args:['--no-sandbox'] });
const page = await browser.newPage({ viewport:{width:390,height:844} });
const errs=[];
page.on('pageerror', e=>errs.push(e.message.slice(0,250)));
await page.goto(url, {waitUntil:'load'}); await page.waitForTimeout(2000);

// Click each visible button in each tab sequentially, snapshot DOM hash + active tab + scroll
const sig = () => page.evaluate(()=>{
  const act=document.querySelector('.screen-section.active');
  return [act?act.id:'', document.body.innerHTML.length, document.querySelectorAll('.active').length,
    location.hash, (window.__dfSpatialCollapsed!==undefined?String(window.__dfSpatialCollapsed):'-')].join('|');
});
const tabs=['sec-timer','sec-tasks','sec-calendar','sec-notes','sec-sounds','sec-analytics','sec-flashcards'];
const dead=[];
for(const t of tabs){
  await page.evaluate((id)=>switchTab(id,null),t); await page.waitForTimeout(350);
  const count = await page.evaluate((id)=>document.getElementById(id).querySelectorAll('button').length,t);
  for(let i=0;i<count;i++){
    const before=await sig(); const errBefore=errs.length;
    const meta=await page.evaluate((args)=>{
      const sec=document.getElementById(args.t); const btns=[...sec.querySelectorAll('button')];
      // re-query visible ones stable index among all buttons; skip hidden
      const b=btns[args.i]; if(!b) return null;
      const r=b.getBoundingClientRect(); const cs=getComputedStyle(b);
      const vis = r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden'&&!b.disabled;
      return {id:b.id||'', txt:(b.innerText||b.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,50), onclick:(b.getAttribute('onclick')||'').slice(0,60), vis};
    },{t,i});
    if(!meta||!meta.vis) continue;
    // click via JS (scroll into view first)
    await page.evaluate((args)=>{const b=document.getElementById(args.t).querySelectorAll('button')[args.i]; b.scrollIntoView({block:'center'}); b.click();},{t,i});
    await page.waitForTimeout(220);
    const after=await sig();
    const newErr=errs.slice(errBefore);
    // restore: if click navigated away, go back to tab
    const nowActive=await page.evaluate(()=>document.querySelector('.screen-section.active')?.id);
    if(nowActive!==t){ await page.evaluate((id)=>switchTab(id,null),t); await page.waitForTimeout(200); }
    if(before===after && !newErr.length) dead.push({tab:t,...meta});
    if(newErr.length) console.log('ERR on click',t,meta,newErr);
  }
}
console.log('DEAD (no DOM-state change):', JSON.stringify(dead,null,1));
console.log('total pageerrors:', errs.length, errs.slice(0,10));

// Spatial studio flow specifically
await page.evaluate(()=>switchTab('sec-sounds',document.getElementById('navSounds')));
await page.waitForTimeout(300);
const spat = await page.evaluate(()=>{
  const out={};
  out.launcherExpanded=document.getElementById('btnLaunch3DSpatialStudio')?.getAttribute('aria-expanded');
  out.mountChildren=document.getElementById('dfPillar5SpatialMount')?.children.length;
  out.collapsedFlag=window.__dfSpatialCollapsed;
  // tap launcher 1 (expand)
  document.getElementById('btnLaunch3DSpatialStudio').click();
  out.after1={exp:document.getElementById('btnLaunch3DSpatialStudio')?.getAttribute('aria-expanded'), collapsed:window.__dfSpatialCollapsed, bodyDisplay:document.getElementById('dfSpatialBody')?.style.display, mountH:document.getElementById('dfPillar5SpatialMount')?.getBoundingClientRect().height};
  // tap again (collapse)
  document.getElementById('btnLaunch3DSpatialStudio').click();
  out.after2={exp:document.getElementById('btnLaunch3DSpatialStudio')?.getAttribute('aria-expanded'), collapsed:window.__dfSpatialCollapsed, bodyDisplay:document.getElementById('dfSpatialBody')?.style.display};
  // suite entry from timer tab
  switchTab('sec-timer',null);
  window.dfLaunchSuiteTool('spatial');
  return out;
});
await page.waitForTimeout(400);
spat.afterSuite={active:await page.evaluate(()=>document.querySelector('.screen-section.active')?.id), collapsed:await page.evaluate(()=>window.__dfSpatialCollapsed), exp:await page.evaluate(()=>document.getElementById('btnLaunch3DSpatialStudio')?.getAttribute('aria-expanded'))};
console.log('SPATIAL FLOW:', JSON.stringify(spat,null,1));
console.log('errors tail:', errs.slice(-5));
await browser.close();
