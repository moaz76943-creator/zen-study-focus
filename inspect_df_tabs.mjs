import { chromium } from 'playwright';
import path from 'node:path';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport:{width:412,height:915} })).newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1500);
const btn = await page.evaluate(()=>document.getElementById('navTasks').click());
await page.waitForTimeout(500);
const style = await page.evaluate(() => {
  const el = document.querySelector('.df-tabs');
  return window.getComputedStyle(el);
});
console.log('Styles:', Object.entries(style).filter(([k,v])=>['overflow','mask-image','overflow-scrolling','scroll-behavior','display'].includes(k)).map(([k,v])=>k+': '+v));
await b.close();
