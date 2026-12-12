import { chromium } from 'playwright';
const url='file://'+process.cwd()+'/android/app/src/main/assets/web/index.html';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:390,height:844}});
p.on('pageerror',e=>console.log('ERR',e.message.slice(0,200)));
await p.goto(url,{waitUntil:'load'}); await p.waitForTimeout(2000);
const out=await p.evaluate(()=>{
  const log=[];
  // patch after first render: trigger render first via open, then wrap setter but keep orig reference updated by re-render? wrap setter property setter?
  switchTab('sec-sounds',document.getElementById('navSounds'));
  window.dfOpenSpatialAudioStudio(); // render + expand
  const origSetter=window.__dfSpatialSetCollapsed;
  window.__dfSpatialSetCollapsed=(c)=>{log.push('set('+c+')'); const r=origSetter(c); log.push(' -> collapsed='+window.__dfSpatialCollapsed); return r;};
  const btn=document.getElementById('btnLaunch3DSpatialStudio');
  for(let i=1;i<=4;i++){ btn.click(); log.push('after click'+i+' collapsed='+window.__dfSpatialCollapsed); }
  return log;
});
console.log(out.join('\n'));
await b.close();
