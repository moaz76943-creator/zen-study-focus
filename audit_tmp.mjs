import { chromium } from 'playwright';
const url = 'file://' + process.cwd() + '/android/app/src/main/assets/web/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args:['--no-sandbox'] });
const page = await browser.newPage({ viewport:{width:390,height:844} });
const errs=[];
page.on('pageerror', e=>errs.push('PAGEERROR: '+e.message.slice(0,300)));
page.on('console', m=>{ if(m.type()==='error') errs.push('CONSOLE: '+m.text().slice(0,300)); });
await page.goto(url, {waitUntil:'load'});
await page.waitForTimeout(2500);
console.log('title', await page.title());
console.log('errors at boot:', JSON.stringify(errs.slice(0,20),null,1));

// Audit each tab: overflow, small targets, dead clicks
const tabs = ['sec-timer','sec-tasks','sec-calendar','sec-notes','sec-sounds','sec-analytics','sec-flashcards'];
for (const t of tabs) {
  await page.evaluate((id)=>{ const n=document.querySelector(`[data-tab-target="${id}"],[onclick*="switchTab('${id}'"]`)||document.getElementById('navSounds'); if(typeof switchTab==='function') switchTab(id, n); }, t);
  // sounds tab nav id fallback: use nav buttons generically
  await page.waitForTimeout(500);
  const info = await page.evaluate((id)=>{
    const sec=document.getElementById(id); if(!sec) return {missing:id};
    const active = sec.classList.contains('active');
    const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const small = [...sec.querySelectorAll('button,a,input,select,[role="tab"]')].filter(el=>{
      const r=el.getBoundingClientRect(); const s=getComputedStyle(el);
      return r.width>0 && r.height>0 && (r.height<36||r.width<24) && s.display!=='none' && s.visibility!=='hidden';
    }).map(el=>({tag:el.tagName,id:el.id||'',cls:(el.className||'').toString().slice(0,40),txt:(el.innerText||el.getAttribute('aria-label')||'').trim().slice(0,40),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)})).slice(0,25);
    // flex visual order of sec-sounds children
    let order=null;
    if(id==='sec-sounds'){ order=[...sec.children].map(c=>({id:c.id||'',cls:(c.className||'').toString().slice(0,30),order:getComputedStyle(c).order, top:Math.round(c.getBoundingClientRect().top)})); }
    return {active, overflowX, smallCount:small.length, small, order};
  }, t);
  console.log('\nTAB',t, JSON.stringify(info,null,1).slice(0,3500));
}
console.log('\nERRORS so far:', JSON.stringify(errs.slice(0,30),null,1));
await browser.close();
