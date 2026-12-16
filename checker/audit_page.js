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
  await page.waitForTimeout(2000);

  // 1. Check tabs (7 sections)
  const tabs = await page.evaluate(() => {
    const secs = ['sec-timer', 'sec-tasks', 'sec-calendar', 'sec-notes', 'sec-sounds', 'sec-analytics', 'sec-flashcards'];
    return secs.map(id => {
      const el = document.getElementById(id);
      if (!el) return { id, missing: true };
      return { id, exists: true, active: el.classList.contains('active') };
    });
  });
  console.log('=== TABS ===');
  tabs.forEach(t => console.log(JSON.stringify(t)));

  // 2. Switch to Sounds tab and check DOM order of children
  await page.evaluate(() => {
    const nav = document.getElementById('navSounds');
    nav.click();
  });
  await page.waitForTimeout(500);

  const soundsOrder = await page.evaluate(() => {
    const sec = document.getElementById('sec-sounds');
    if (!sec || !sec.classList.contains('active')) return 'sec-sounds not active';
    const kids = Array.from(sec.children).map(c => c.id || c.className.split(' ')[0]);
    return kids;
  });
  console.log('\n=== SOUNDS TAB DOM ORDER ===');
  console.log(JSON.stringify(soundsOrder));

  // 3. Check computed order of children (CSS order property)
  const soundsVisualOrder = await page.evaluate(() => {
    const sec = document.getElementById('sec-sounds');
    if (!sec || !sec.classList.contains('active')) return 'sec-sounds not active';
    if (getComputedStyle(sec).display !== 'flex') return 'sec-sounds display=' + getComputedStyle(sec).display;
    const kids = Array.from(sec.children).filter(c => {
      const o = parseInt(getComputedStyle(c).order, 10);
      return !isNaN(o);
    });
    // Get visual order via order property
    return kids.map(c => {
      const id = c.id || c.className.split(' ')[0];
      const order = getComputedStyle(c).order;
      return { id, order: order === '0' ? 'auto' : order };
    });
  });
  console.log('\n=== SOUNDS VISUAL ORDER (CSS order) ===');
  console.log(JSON.stringify(soundsVisualOrder));

  // 4. Check 3D Spatial mount state
  const spatialState = await page.evaluate(() => {
    const mount = document.getElementById('dfPillar5SpatialMount');
    if (!mount) return { missing: true };
    const card = mount.querySelector('.df-white-premium');
    return {
      mountExists: !!mount,
      ariaExpanded: mount.getAttribute('aria-expanded'),
      cardExists: !!card,
      cardPadding: card ? getComputedStyle(card).padding : null
    };
  });
  console.log('\n=== 3D SPATIAL MOUNT STATE ===');
  console.log(JSON.stringify(spatialState));

  // 5. Count dead buttons: click each button in the HTML and check for errors
  const deadButtonCheck = await page.evaluate(() => {
    const results = [];
    const buttons = Array.from(document.querySelectorAll('button, [role="button"], .zen-suite-card-btn, .seg-pill'));
    for (const btn of buttons) {
      const html = btn.outerHTML.slice(0, 150);
      // Only check onclick handlers
      const onclickMatch = /onclick="([^"]+)"/.exec(html);
      if (!onclickMatch) continue;
      // Try to evaluate if function exists
      const expr = onclickMatch[1];
      // Extract function name if simple
      const fnMatch = /^([a-zA-Z_$][\w$]*)\(/.exec(expr);
      if (!fnMatch) continue;
      const fnName = fnMatch[1];
      if (typeof window[fnName] === 'undefined') {
        results.push({ button: btn.id || btn.textContent.trim().slice(0, 40), fn: fnName });
      }
    }
    return results;
  });
  console.log('\n=== DEAD BUTTONS (undefined functions) ===');
  if (deadButtonCheck.length > 0) {
    console.log(JSON.stringify(deadButtonCheck, null, 2));
  } else {
    console.log('✓ None found');
  }

  // 6. Check console errors
  console.log('\n=== CONSOLE ERRORS ===');
  if (consoleErrors.length > 0) {
    consoleErrors.slice(0, 20).forEach(e => console.log('  ' + e));
  } else {
    console.log('✓ None');
  }
  console.log('=== CONSOLE WARNINGS ===');
  if (consoleWarnings.length > 0) {
    consoleWarnings.slice(0, 20).forEach(e => console.log('  ' + e));
  } else {
    console.log('✓ None');

  }

  await browser.close();
})();
