import { chromium } from 'playwright';
const url='file://'+process.cwd()+'/android/app/src/main/assets/web/index.html';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:390,height:844}});
p.on('pageerror',e=>console.log('ERR',e.message.slice(0,200)));
await p.goto(url,{waitUntil:'load'}); await p.waitForTimeout(2000);
const seq=await p.evaluate(()=>{
  const out=[];
  const snap=(l)=>out.push({l, collapsed:window.__dfSpatialCollapsed, exp:document.getElementById('btnLaunch3DSpatialStudio')?.getAttribute('aria-expanded'), active:document.querySelector('.screen-section.active')?.id, body:document.getElementById('dfSpatialBody')?.style.display});
  switchTab('sec-sounds',document.getElementById('navSounds')); snap('tab');
  for(let i=1;i<=4;i++){ document.getElementById('btnLaunch3DSpatialStudio').click(); snap('click'+i); }
  return out;
});
console.log(JSON.stringify(seq,null,1));
// isolated clicks with playwright real click + wait
await p.waitForTimeout(600);
console.log('after waits', await p.evaluate(()=>({c:window.__dfSpatialCollapsed, exp:document.getElementById('btnLaunch3DSpatialStudio')?.getAttribute('aria-expanded')})));
await b.close();
