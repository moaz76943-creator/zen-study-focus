import { chromium } from 'playwright';
const url='file://'+process.cwd()+'/android/app/src/main/assets/web/index.html';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:390,height:844}});
await p.goto(url,{waitUntil:'load'}); await p.waitForTimeout(2000);
const out=await p.evaluate(()=>{
  const marks=[];
  switchTab('sec-sounds',document.getElementById('navSounds'));
  window.dfOpenSpatialAudioStudio();
  const btn=document.getElementById('btnLaunch3DSpatialStudio');
  const mount=document.getElementById('dfPillar5SpatialMount');
  marks.push('pre: btnInDoc='+btn.isConnected+' mountInDoc='+mount.isConnected+' sameBtn='+(btn===document.getElementById('btnLaunch3DSpatialStudio')));
  btn.click();
  marks.push('after click1: btnInDoc='+btn.isConnected+' mountInDoc='+(document.getElementById('dfPillar5SpatialMount')?.isConnected)+' sameBtn='+(btn===document.getElementById('btnLaunch3DSpatialStudio'))+' sameMount='+(mount===document.getElementById('dfPillar5SpatialMount'))+' collapsed='+window.__dfSpatialCollapsed);
  const btn2=document.getElementById('btnLaunch3DSpatialStudio');
  marks.push('btn2 onclick attr='+(btn2?.getAttribute('onclick')||'NONE')+' mount2='+(document.getElementById('dfPillar5SpatialMount')?'exists':'NULL'));
  btn2.click();
  marks.push('after click2 collapsed='+window.__dfSpatialCollapsed+' mount='+(document.getElementById('dfPillar5SpatialMount')?'exists children='+document.getElementById('dfPillar5SpatialMount').children.length:'NULL'));
  // direct call
  const r=window.dfOpenSpatialAudioStudio();
  marks.push('direct call -> collapsed='+window.__dfSpatialCollapsed+' ret='+JSON.stringify(r));
  return marks;
});
console.log(out.join('\n'));
await b.close();
