const { chromium } = require('playwright');
const path = require('path');
const BASE = 'file://' + path.resolve(__dirname, '../android/app/src/main/assets/web/index.html');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.getElementById('navSounds').click());
  await page.waitForTimeout(300);
  const d = await page.evaluate(() => {
    const el = document.getElementById('natureSoundsHeader');
    const a = getComputedStyle(el, '::before');
    return {
      inline: el.getAttribute('style'),
      outer: el.outerHTML.slice(0, 400),
      computedBg: getComputedStyle(el).background,
      varVal: getComputedStyle(document.documentElement).getPropertyValue('--df22-surface-selected'),
      varVal2: getComputedStyle(el).getPropertyValue('--df22-surface-selected'),
      cls: el.className,
      matchesRules: (() => {
        const out = [];
        for (const sheet of document.styleSheets) {
          let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
          const walk = (list) => { for (const r of list) { if (r.cssRules) { walk(r.cssRules); continue; } if (!r.selectorText) continue; try { if (el.matches(r.selectorText)) out.push({ src: (sheet.href||'').split('/').pop(), sel: r.selectorText, bg: r.style.background || '', bgc: r.style.backgroundColor || '' }); } catch (e) {} } };
          walk(rules);
        }
        return out;
      })()
    };
  });
  console.log(JSON.stringify(d, null, 2));
  await browser.close();
})();
