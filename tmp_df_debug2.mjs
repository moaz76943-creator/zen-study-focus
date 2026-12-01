// Debug toggle
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import pw from 'playwright';
const { chromium } = pw;

const web = path.resolve('android/app/src/main/assets/web');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const server = http.createServer((req, res) => {
  const p = path.join(web, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(web) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(0, r));
const base = 'http://localhost:' + server.address().port;

const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
const p = await ctx.newPage();

await p.goto(base + '/index.html');
await p.waitForTimeout(2000);
await p.evaluate(() => switchTab('sec-sounds', null));
await p.waitForTimeout(500);

// Check initial state
let state = await p.evaluate(() => {
  const btn = document.getElementById('dfSpatialCollapseToggle');
  const body = document.getElementById('dfSpatialBody');
  return { 
    flag: window.__dfSpatialCollapsed,
    btnAriaExpanded: btn?.getAttribute('aria-expanded'),
    btnLabel: btn?.textContent?.trim(),
    bodyDisplay: body ? getComputedStyle(body).display : 'missing',
    bodyPointerEvents: body ? getComputedStyle(body).pointerEvents : 'missing',
    bodyTransform: body ? getComputedStyle(body).transform : 'missing',
    hostAriaExpanded: document.getElementById('dfPillar5SpatialMount')?.getAttribute('aria-expanded')
  };
});
console.log('INITIAL:', JSON.stringify(state, null, 1));

// Click 1
await p.evaluate(() => document.getElementById('dfSpatialCollapseToggle')?.click());
await p.waitForTimeout(100);
state = await p.evaluate(() => {
  const btn = document.getElementById('dfSpatialCollapseToggle');
  const body = document.getElementById('dfSpatialBody');
  return { 
    flag: window.__dfSpatialCollapsed,
    btnAriaExpanded: btn?.getAttribute('aria-expanded'),
    btnLabel: btn?.textContent?.trim(),
    bodyDisplay: body ? getComputedStyle(body).display : 'missing',
    bodyPointerEvents: body ? getComputedStyle(body).pointerEvents : 'missing',
  };
});
console.log('AFTER CLICK 1:', JSON.stringify(state, null, 1));

// Click 2
await p.evaluate(() => document.getElementById('dfSpatialCollapseToggle')?.click());
await p.waitForTimeout(100);
state = await p.evaluate(() => {
  const btn = document.getElementById('dfSpatialCollapseToggle');
  const body = document.getElementById('dfSpatialBody');
  return { 
    flag: window.__dfSpatialCollapsed,
    btnAriaExpanded: btn?.getAttribute('aria-expanded'),
    btnLabel: btn?.textContent?.trim(),
    bodyDisplay: body ? getComputedStyle(body).display : 'missing',
    bodyPointerEvents: body ? getComputedStyle(body).pointerEvents : 'missing',
  };
});
console.log('AFTER CLICK 2:', JSON.stringify(state, null, 1));

// Click 3
await p.evaluate(() => document.getElementById('dfSpatialCollapseToggle')?.click());
await p.waitForTimeout(100);
state = await p.evaluate(() => {
  const btn = document.getElementById('dfSpatialCollapseToggle');
  const body = document.getElementById('dfSpatialBody');
  return { 
    flag: window.__dfSpatialCollapsed,
    btnAriaExpanded: btn?.getAttribute('aria-expanded'),
    btnLabel: btn?.textContent?.trim(),
    bodyDisplay: body ? getComputedStyle(body).display : 'missing',
    bodyPointerEvents: body ? getComputedStyle(body).pointerEvents : 'missing',
  };
});
console.log('AFTER CLICK 3:', JSON.stringify(state, null, 1));

await b.close();
server.close();