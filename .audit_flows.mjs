import { chromium } from 'playwright';
import path from 'node:path';

async function test() {
  const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  await page.goto('file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(1200);

  const result = await page.evaluate(async () => {
    const out = { flows: {}, dead: [] };
    const tabs = ['navTimer', 'navTasks', 'navCalendar', 'navNotes', 'navSounds', 'navAnalytics'];

    // Test 1: Timer play button
    const playBtn = document.getElementById('mainPlayBtn');
    if (playBtn) {
      const before = document.getElementById('ringTimeTxt') ? document.getElementById('ringTimeTxt').textContent : '';
      playBtn.click();
      await new Promise(r => setTimeout(r, 300));
      const after = document.getElementById('ringTimeTxt') ? document.getElementById('ringTimeTxt').textContent : '';
      out.flows.timerPlay = { before, after };
    }

    // Test 2: Notes new note modal
    const newNoteBtn = document.getElementById('nsNewButton');
    if (newNoteBtn) {
      newNoteBtn.click();
      await new Promise(r => setTimeout(r, 300));
      const modal = document.querySelector('#noteModal') || document.querySelector('.modal-overlay.open');
      out.flows.noteModal = modal ? 'open' : 'missing';
      // close it
      const closeBtn = modal ? modal.querySelector('button') : null;
      if (closeBtn) closeBtn.click();
    }

    return out;
  });

  console.log(JSON.stringify(result, null, 2));
  console.log('ERRORS:', errors.slice(0, 10));
  await b.close();
}

test();
