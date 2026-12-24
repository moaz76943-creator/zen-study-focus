const { chromium } = require('playwright');

const BASE = 'file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + err.message));

  await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);

  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(200);

  // Edge case 1: aria-expanded stays in sync on repeated toggles
  const sync = await page.evaluate(async () => {
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    const mount = document.getElementById('dfPillar5SpatialMount');
    const results = [];
    for (let i = 0; i < 4; i++) {
      toggle.click();
      await new Promise(r => setTimeout(r, 150));
      results.push({
        toggleAria: toggle.getAttribute('aria-expanded'),
        mountAria: mount.getAttribute('aria-expanded'),
      });
    }
    return results;
  });
  console.log('=== ARIA SYNC (repeated toggles) ===');
  console.log(JSON.stringify(sync));

  // Edge case 2: RTL — page renders, nav buttons still clickable
  const rtl = await page.evaluate(() => {
    const oldDir = document.dir;
    document.documentElement.dir = 'rtl';
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    toggle.click();
    const after = {
      toggleAria: toggle.getAttribute('aria-expanded'),
      mountAria: document.getElementById('dfPillar5SpatialMount').getAttribute('aria-expanded'),
    };
    document.documentElement.dir = oldDir;
    return after;
  });
  console.log('=== RTL toggle ===');
  console.log(JSON.stringify(rtl));

  // Edge case 3: narrow viewport 320x856 (landscape low height)
  await page.setViewportSize({ width: 320, height: 856 });
  await page.waitForTimeout(200);
  const narrow = await page.evaluate(() => {
    const mount = document.getElementById('dfPillar5SpatialMount');
    const header = document.getElementById('natureSoundsHeader');
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    const sec = document.getElementById('sec-sounds');
    const kids = Array.from(sec.children)
      .filter(c => parseInt(getComputedStyle(c).order, 10) >= 0)
      .map(c => ({ id: c.id || c.className.split(' ')[0], order: getComputedStyle(c).order }));
    const cardPadding = mount.querySelector('.df-white-premium') ? getComputedStyle(mount.querySelector('.df-white-premium')).padding : null;
    return { kids, cardPadding, mountAria: mount.getAttribute('aria-expanded'), headerOrder: header ? getComputedStyle(header).order : null };
  });
  console.log('=== NARROW 320x856 ===');
  console.log(JSON.stringify(narrow));

  // Edge case 4: collapsed mount occupies slim space (computed height/offsetHeight)
  const slim = await page.evaluate(() => {
    const mount = document.getElementById('dfPillar5SpatialMount');
    const card = mount.querySelector('.df-white-premium');
    return {
      mountOffsetHeight: mount.offsetHeight,
      cardOffsetHeight: card ? card.offsetHeight : null,
      cardPadding: card ? getComputedStyle(card).padding : null,
      cardDisplay: card ? getComputedStyle(card).display : null,
    };
  });
  console.log('=== COLLAPSED SLIM CHECK ===');
  console.log(JSON.stringify(slim));

  console.log('\n=== CONSOLE ERRORS ===');
  if (consoleErrors.length) consoleErrors.slice(0, 30).forEach(e => console.log('  ' + e));
  else console.log('  ✓ None');

  await browser.close();
})();