import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navNotes').click());
await page.waitForTimeout(500);
// click any notes sub-tab if present to reveal templates
const subs = await page.evaluate(() => {
  const out=[];
  document.querySelectorAll('#sec-notes button, #sec-notes a').forEach(el=>{
    if(el.offsetParent && el.offsetParent.offsetParent?.closest('#sec-notes')) out.push({txt:el.textContent.trim().slice(0,30), id:el.id});
  });
  return out;
});
console.log('notes subs:', JSON.stringify(subs));
await b.close();
