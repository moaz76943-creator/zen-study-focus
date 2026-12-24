const { chromium } = require('playwright');

const BASE = 'file:///home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web/index.html';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  const consoleErrors = [];
  const consoleWarnings = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
    if (msg.type() === 'warning') consoleWarnings.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + err.message));

  await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);

  const results = {};

  // 1. Click through all 7 tabs, verify section active + aria-current on correct nav
  const tabs = [
    { id: 'sec-timer', nav: 'navTimer' },
    { id: 'sec-tasks', nav: 'navTasks' },
    { id: 'sec-calendar', nav: 'navCalendar' },
    { id: 'sec-notes', nav: 'navNotes' },
    { id: 'sec-sounds', nav: 'navSounds' },
    { id: 'sec-analytics', nav: 'navAnalytics' },
    { id: 'sec-flashcards', nav: 'flashcardsEntry' },
  ];
  for (const t of tabs) {
    // Click the correct button
    let navId = t.nav;
    if (t.id === 'sec-flashcards') {
      // Flashcards entry button
      await page.evaluate(() => {
        const btn = document.getElementById('flashcardsEntry');
        if (btn) btn.click();
      });
    } else {
      await page.evaluate((navId) => document.getElementById(navId).click(), t.nav);
    }
    await page.waitForTimeout(150);
    const state = await page.evaluate(({ id, nav }) => {
      const sec = document.getElementById(id);
      const btn = document.getElementById(nav);
      if (!sec || !btn) return null;
      const allSecs = Array.from(document.querySelectorAll('.screen-section'));
      return {
        secId: id,
        secActive: !!sec.classList.contains('active'),
        btnActive: !!btn.classList.contains('active'),
        ariaCurrent: btn.getAttribute('aria-current'),
        nActiveSecs: allSecs.filter(s => s.classList.contains('active')).length,
      };
    }, { id: t.id, nav: navId });
    results[t.id] = state;
  }

  // 2. Sounds tab: visual order via computed style + collapse toggle state
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(200);
  const soundsDetail = await page.evaluate(() => {
    const sec = document.getElementById('sec-sounds');
    const kids = Array.from(sec.children)
      .filter(c => parseInt(getComputedStyle(c).order, 10) >= 0)
      .map(c => ({ id: c.id || c.className.split(' ')[0], order: getComputedStyle(c).order }));
    const mount = document.getElementById('dfPillar5SpatialMount');
    const header = document.getElementById('natureSoundsHeader');
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    return {
      kids,
      mountAria: mount ? mount.getAttribute('aria-expanded') : null,
      headerOrder: header ? getComputedStyle(header).order : null,
      toggleAria: toggle ? toggle.getAttribute('aria-expanded') : null,
    };
  });
  results.soundsDetail = soundsDetail;

  // 3. Toggle 3D Spatial expand/collapse both directions
  const toggleSpatial = await page.evaluate(async () => {
    const toggle = document.getElementById('btnLaunch3DSpatialStudio');
    const mount = document.getElementById('dfPillar5SpatialMount');
    if (!toggle || !mount) return 'missing';
    const before = mount.getAttribute('aria-expanded');
    toggle.click();
    await new Promise(r => setTimeout(r, 300));
    const after = mount.getAttribute('aria-expanded');
    const card = mount.querySelector('.df-white-premium');
    const padded = card ? getComputedStyle(card).padding : null;
    toggle.click();
    await new Promise(r => setTimeout(r, 300));
    const after2 = mount.getAttribute('aria-expanded');
    return { before, after, padded, after2, cardExists: !!card };
  });
  results.spatialToggle = toggleSpatial;

  // 4. Dead buttons: all inline onclick targets resolvable
  const deadButtons = await page.evaluate(() => {
    const results = [];
    const buttons = Array.from(document.querySelectorAll('button, [role=\"button\"]'));
    for (const btn of buttons) {
      const onclickMatch = /onclick=\"([^\"]+)\"/.exec(btn.outerHTML.slice(0, 300));
      if (!onclickMatch) continue;
      const expr = onclickMatch[1];
      const fnMatch = /^([a-zA-Z_$][\w$]*)\(/.exec(expr);
      if (!fnMatch) continue;
      const fnName = fnMatch[1];
      if (typeof window[fnName] === 'undefined') {
        results.push({ button: btn.id || btn.textContent.trim().slice(0, 40), fn: fnName });
      }
    }
    return results;
  });
  results.deadButtons = deadButtons;

  // 5. Launch all Studio launcher buttons in Sounds/Timer areas and check errors per click
  // First open studio modal
  await page.evaluate(() => {
    const modal = document.getElementById('dfZenStudySuiteModal');
    const trigger = document.getElementById('btnZenStudySuite');
    if (modal && trigger) trigger.click();
  });
  await page.waitForTimeout(500); // allow modal to open

  const studioBtns = [
    'btnLaunchStemStudio', 'btnLaunchWhiteboardStudio', 'btnLaunchSpatialAudioStudio',
    'btnToggleScratchpadOverlay', 'btnLaunchFeynmanStudio', 'btnLaunchBotanicalGardenTimer',
    'btnLaunchSpeedReaderSuite', 'btnLaunchSyllabusSuite', 'btnLaunchStudyPodSuite', 'btnLaunchHighPerfSuite'
  ];
  const studioResults = {};
  for (const id of studioBtns) {
    const r = await page.evaluate((btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn) return 'missing';
      try {
        btn.click();
      } catch (e) {
        return 'click-threw: ' + String(e);
      }
      return 'clicked';
    }, id);
    studioResults[id] = r;
    await page.waitForTimeout(100);
  }
  results.studioBtns = studioResults;

    // 6. Flashcards entry check
  const flashcardsCheck = await page.evaluate(() => {
    const btn = document.getElementById('flashcardsEntry');
    if (btn) {
      const clickResult = btn.click();
      // Check if flashcards section is active
      const sec = document.getElementById('sec-flashcards');
      return {
        flashcardsEntryClicked: !!btn,
        flashcardsSectionActive: sec && sec.classList.contains('active'),
      };
    } else {
      return { flashcardsEntryClicked: false, flashcardsSectionActive: false };
    }
  });
  results.flashcardsCheck = flashcardsCheck;

  console.log('=== TABS (switchTab smoke) ===');
  tabs.forEach(t => console.log(JSON.stringify(results[t.id])));
  console.log('\n=== SOUNDS DETAIL ===');
  console.log(JSON.stringify(soundsDetail));
  console.log('\n=== SPATIAL TOGGLE ===');
  console.log(JSON.stringify(toggleSpatial));
  console.log('\n=== DEAD BUTTONS ===');
  console.log(JSON.stringify(deadButtons));
  console.log('\n=== STUDIO BTNS ===');
  console.log(JSON.stringify(studioResults));
  console.log('\n=== FLASHCARDS CHECK ===');
  console.log(JSON.stringify(flashcardsCheck));
  console.log('\n=== CONSOLE ERRORS ===');
  if (consoleErrors.length) consoleErrors.slice(0, 30).forEach(e => console.log('  ' + e));
  else console.log('  ✓ None');
  console.log('\n=== CONSOLE WARNINGS ===');
  if (consoleWarnings.length) consoleWarnings.slice(0, 30).forEach(e => console.log('  ' + e));
  else console.log('  ✓ None');

  await browser.close();
})();