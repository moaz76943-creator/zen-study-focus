import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
const BASE = 'file://' + path.resolve('android/app/src/main/assets/web/index.html');
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport:{width:412,height:915}, deviceScaleFactor:1 });
const page = await ctx.newPage();
await page.goto(BASE,{waitUntil:'load'}); await page.waitForTimeout(1800);
fs.mkdirSync('shots', {recursive:true});
const shots = [['navTimer','timer'],['navTasks','tasks'],['navCalendar','calendar'],['navNotes','notes'],['navSounds','sounds'],['navAnalytics','analytics']];
for (const [id,name] of shots) {
  await page.evaluate(i=>document.getElementById(i).click(), id);
  await page.waitForTimeout(500);
  await page.screenshot({path:`shots/tab_${name}.png`});
}
// flashcards via notes entry
await page.evaluate(()=>document.getElementById('navNotes').click());
await page.waitForTimeout(400);
await page.evaluate(()=>{ const e=document.getElementById('flashcardsEntry'); if(e) e.click(); });
await page.waitForTimeout(500);
await page.screenshot({path:'shots/tab_flashcards.png'});
// studio drawer
await page.evaluate(()=>{ const p=document.getElementById('zenStudioTriggerPill'); if(p) p.click(); });
await page.waitForTimeout(600);
await page.screenshot({path:'shots/studio_drawer.png'});
await b.close();
console.log('done');
