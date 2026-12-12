import { chromium } from 'playwright';
const url='file://'+process.cwd()+'/android/app/src/main/assets/web/index.html';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:390,height:844}});
await p.goto(url,{waitUntil:'load'}); await p.waitForTimeout(2000);
const out=await p.evaluate(()=>{
  switchTab('sec-sounds',document.getElementById('navSounds'));
  // ensure rendered + expanded once
  window.dfOpenSpatialAudioStudio();
  const log=[];
  const orig=window.__dfSpatialSetCollapsed;
  window.__dfSpatialSetCollapsed=(c)=>{log.push('setCollapsed('+c+')'); return orig(c);};
  const origOpen=window.dfOpenSpatialAudioStudio;
  window.dfOpenSpatialAudioStudio=function(){log.push('open called, collapsed='+window.__dfSpatialCollapsed+', setter='+typeof window.__dfSpatialSetCollapsed); return origOpen();};
  document.getElementById('btnLaunch3DSpatialStudio').click();
  return {log, collapsed:window.__dfSpatialCollapsed, fnSrc: window.dfOpenSpatialAudioStudio.toString().slice(0,400)};
});
console.log(JSON.stringify(out,null,1));
await b.close();
