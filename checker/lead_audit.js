const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(1200);

  const tabs = ['navTasks', 'navCalendar', 'navNotes', 'navTimer', 'navSounds', 'navAnalytics'];
  const report = {};

  // 7 tabs - include flashcards
  const sections = ['sec-timer', 'sec-tasks', 'sec-calendar', 'sec-notes', 'sec-sounds', 'sec-analytics', 'sec-flashcards'];

  for (const sec of sections) {
    const info = await page.evaluate((sec) => {
      const el = document.getElementById(sec);
      if (!el) return { found: false };
      // click corresponding nav
      const navMap = {
        'sec-timer': 'navTimer', 'sec-tasks': 'navTasks', 'sec-calendar': 'navCalendar',
        'sec-notes': 'navNotes', 'sec-sounds': 'navSounds', 'sec-analytics': 'navAnalytics'
      };
      const btn = navMap[sec] ? document.getElementById(navMap[sec]) : null;
      if (btn) btn.click();
      return { found: true, hasBtn: !!btn };
    }, sec);
    await page.waitForTimeout(400);
    const dims = await page.evaluate(() => {
      const secs = Array.from(document.querySelectorAll('.screen-section.active'));
      const activeSec = secs.find(s => getComputedStyle(s).display !== 'none');
      let overflowing = [];
      if (activeSec) {
        const sw = activeSec.scrollWidth, cw = activeSec.clientWidth;
        overflowing.push({ active: activeSec.id, scrollW: sw, clientW: cw, over: sw > cw + 2 });
        // find elements sticking out horizontally
        const out = [];
        activeSec.querySelectorAll('*').forEach(e => {
          const r = e.getBoundingClientRect();
          if (r.width > 0 && (r.right > window.innerWidth + 4 || r.left < -4)) {
            out.push({ tag: e.tagName, id: e.id, cls: (e.className && e.className.toString().slice(0,40)) || '', l: Math.round(r.left), r: Math.round(r.right) });
          }
        });
        overflowing[0].out = out.slice(0, 12);
      }
      return { activeSecExists: !!activeSec, docScrollW: document.documentElement.scrollWidth, winW: window.innerWidth };
    });
    report[sec] = { info, dims };
  }

  // Sounds tab order check
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(500);
  const soundsInfo = await page.evaluate(() => {
    const sec = document.getElementById('sec-sounds');
    const kids = Array.from(sec.children).map(c => ({ id: c.id || c.className, order: getComputedStyle(c).order, h: c.offsetHeight }));
    const mount = document.getElementById('dfPillar5SpatialMount');
    const header = document.getElementById('natureSoundsHeader');
    const grid = document.getElementById('soundsGridBox');
    return {
      kids,
      mountAria: mount.getAttribute('aria-expanded'),
      mountH: mount.offsetHeight,
      headerTop: header.getBoundingClientRect().top,
      gridTop: grid.getBoundingClientRect().top,
      headerH: header.offsetHeight,
      gridH: grid.offsetHeight,
      gridCount: grid.children.length,
    };
  });

  // Studios drawer
  const studioInfo = await page.evaluate(() => {
    const pill = document.getElementById('zenStudioTriggerPill');
    if (!pill) return { hasPill: false };
    pill.click();
    return { hasPill: true, pillH: pill.offsetHeight, pillTop: pill.getBoundingClientRect().top };
  });
  await page.waitForTimeout(500);
  const drawer = await page.evaluate(() => {
    const d = document.getElementById('zenStudioDrawer');
    if (!d) return { hasDrawer: false };
    const btns = d.querySelectorAll('button[data-studio], .zen-studio-item, .zen-tool-name, button');
    const names = Array.from(d.querySelectorAll('strong, .zen-tool-name')).map(e => e.textContent.trim());
    return { hasDrawer: true, visible: getComputedStyle(d).display, count: d.querySelectorAll('button').length, names: names.slice(0, 20) };
  });

  // quick training flow
  await page.evaluate(() => document.getElementById('navTraining').click());
  await page.waitForTimeout(500);
  const qt = await page.evaluate(() => {
    const active = Array.from(document.querySelectorAll('.screen-section')).find(s => s.classList.contains('active'));
    const details = document.getElementById('quickTrainingDetails');
    return { activeId: active ? active.id : null, hasDetails: !!details, detailsOpen: details ? details.open : null };
  });

  console.log(JSON.stringify({ reports: report, sounds: soundsInfo, studio: studioInfo, drawer, qt, errors }, null, 2));
  await browser.close();
})();
