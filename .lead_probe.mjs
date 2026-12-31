import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:2 })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
await page.evaluate(()=>document.getElementById('navTasks').click()); await page.waitForTimeout(300);
const tasks = await page.evaluate(()=>{
  const el = Array.from(document.querySelectorAll('#sec-tasks .df-btn')).find(b=>b.getBoundingClientRect().right>window.innerWidth+1);
  if(!el) return null;
  const p = el.parentElement;
  return {txt:el.textContent.trim().slice(0,20), parentCls:p.className, parentOvx:getComputedStyle(p).overflowX, parentW:p.clientWidth, parentScrollW:p.scrollWidth, parentDisplay:getComputedStyle(p).display, mask:getComputedStyle(p).maskImage};
});
await page.evaluate(()=>document.getElementById('navNotes').click()); await page.waitForTimeout(300);
const notes = await page.evaluate(()=>{
  const el = document.querySelector('#sec-notes .ns-template');
  if(!el) return null;
  const p = el.closest('.ns-templates') || el.parentElement;
  return {parentCls:p.className, parentOvx:getComputedStyle(p).overflowX, parentW:p.clientWidth, parentScrollW:p.scrollWidth, mask:getComputedStyle(p).maskImage, containerW:el.closest('.ns-studio, .ns-wrap, #sec-notes').offsetWidth};
});
console.log(JSON.stringify({tasks,notes},null,2));
await b.close();
