import { chromium } from 'playwright';
const url='file://'+process.cwd()+'/android/app/src/main/assets/web/index.html';
const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:390,height:844}});
p.on('pageerror',e=>console.log('PAGEERR',e.message.slice(0,300)));
await p.goto(url,{waitUntil:'load'}); await p.waitForTimeout(2000);
const out=await p.evaluate(()=>{
  const marks=[];
  switchTab('sec-sounds',document.getElementById('navSounds'));
  window.dfOpenSpatialAudioStudio();
  const btn=document.getElementById('btnLaunch3DSpatialStudio');
  const probe=(l)=>{
    let anc=[],el=btn;
    while(el){ if(el.hasAttribute&&el.hasAttribute('inert')) anc.push(el.id||el.className||el.tagName); el=el.parentElement; }
    marks.push(l+': disabled='+btn.disabled+' inertProp='+btn.inert+' inertAncestors=['+anc.join(',')+'] closestInert='+(btn.closest('[inert]')?.id||btn.closest('[inert]')?.className||'none')+' connected='+btn.isConnected+' visibility='+getComputedStyle(btn).visibility+' pointerEvents='+getComputedStyle(btn).pointerEvents);
  };
  probe('before');
  btn.click(); probe('after click1 collapsed='+window.__dfSpatialCollapsed);
  marks.push('btn parent chain: '+(()=>{let a=[],e=btn;while(e){a.push((e.id||e.className||e.tagName).toString().slice(0,40));e=e.parentElement;}return a.join(' < ')})());
  // manual dispatch
  let heard=0; btn.addEventListener('click',()=>heard++);
  btn.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
  marks.push('manual dispatch heard='+heard+' collapsed='+window.__dfSpatialCollapsed);
  return marks;
});
console.log(out.join('\n'));
await b.close();
