// Debug: which buttons error, and why. (TEMP)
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
const errs = [];
p.on('pageerror', e => errs.push('PAGEERROR ' + String(e.message).slice(0, 200) + ' STACK ' + (e.stack ? e.stack.split('\n').slice(0,4).join(' | ').slice(0, 900) : '')));
p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 160)); });

await p.goto(base + '/index.html');
await p.waitForTimeout(2500);

const secs = await p.evaluate(() => [...document.querySelectorAll('.screen-section')].map(s => s.id));
for (const id of secs) {
  await p.evaluate((sid) => switchTab(sid, null), id);
  await p.waitForTimeout(250);
  const info = await p.evaluate((sid) => {
    const sec = document.getElementById(sid);
    const out = [];
    sec.querySelectorAll('button').forEach((btn, i) => {
      const before = (window.__clickErrs || []);
      let err = null;
      try { btn.click(); } catch (e) { err = String(e).slice(0, 200); }
      out.push({ i, txt: (btn.textContent || '').trim().slice(0, 30), err, id: btn.id || null, onclick: btn.getAttribute('onclick') || null });
    });
    return out;
  }, id);
  const bad = info.filter(x => x.err);
  if (bad.length) console.log('BADBTN', id, JSON.stringify(bad, null, 1));
}
console.log('ALL_ERRS', JSON.stringify(errs, null, 1));
await b.close();
server.close();
