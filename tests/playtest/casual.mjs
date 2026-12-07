import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { homedir } from 'node:os';
const dir = resolve('.');
const out = resolve('out/playtest/casual'); mkdirSync(out, { recursive: true });
function findPlaywright() {
  for (const r of [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))]) {
    const p = join(r, 'node_modules', 'playwright-core');
    if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core');
  }
  throw new Error('no playwright-core');
}
const { chromium } = findPlaywright();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const gpuChrome = existsSync(join(dir, '..', 'tools', 'gpu-chrome.mjs')) ? join(dir, '..', 'tools', 'gpu-chrome.mjs') : join(homedir(), 'games/tools/gpu-chrome.mjs');
const { launchChrome } = await import(gpuChrome);
const { browser, gpu, close } = await launchChrome(chromium); console.log('gpu', gpu);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => { const s = document.getElementById('starhermit-status'); return document.documentElement.dataset.starhermit === 'error' || (s && s.hidden); }, null, { timeout: 60000 }).catch(() => {});
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 180000 }).catch(() => {});
console.log('state', await page.evaluate(() => document.documentElement.dataset.starhermit));
await page.waitForTimeout(8000);
let n = 0;
const shot = async (tag = '') => { await page.screenshot({ timeout: 120000, path: join(out, String(n++).padStart(2, '0') + '.png') }); console.log('shot', n - 1, tag); };
const key = async (k, hold = 90) => { await page.keyboard.down(k); await page.waitForTimeout(hold); await page.keyboard.up(k); };
console.log(await page.evaluate(() => JSON.stringify({c: [...document.querySelectorAll('canvas')].map(c => [c.width, c.height]), st: document.getElementById('starhermit-status')?.hidden, body: document.body.innerText.slice(0,200)})));
console.log('DOM', await page.evaluate(() => { const c=document.querySelector('canvas'); const cs=getComputedStyle(c); let px=null; try{const t=document.createElement('canvas');t.width=8;t.height=8;const x=t.getContext('2d');x.drawImage(c,0,0,8,8);px=[...x.getImageData(0,0,8,8).data.slice(0,16)];}catch(e){px=String(e)} return JSON.stringify({disp:cs.display,vis:cs.visibility,op:cs.opacity,bg:getComputedStyle(document.body).backgroundColor,html:document.body.innerHTML.slice(0,1500),px}); }));
await shot('title');
await page.mouse.click(720, 450); await page.waitForTimeout(1000);
await key('Enter'); await page.waitForTimeout(2000); await shot('after enter');
await key('Enter'); await page.waitForTimeout(3000); await shot('after enter 2');
await key('Enter'); await page.waitForTimeout(4000); await shot('after enter 3');
// play: flap rhythmically; vary rate; shot every few flaps
for (let round = 0; round < 3; round++) {
  const period = [420, 380, 460][round];
  for (let i = 0; i < 60; i++) {
    await key('Space', 60); await page.waitForTimeout(period);
    if (i % 6 === 0) await shot(`round ${round} flap ${i}`);
  }
  await page.waitForTimeout(3000); await shot('end of round ' + round);
  await key('Enter'); await page.waitForTimeout(2500); await shot('post-enter');
  await key('Enter'); await page.waitForTimeout(3500);
}
// lose on purpose: idle
await page.waitForTimeout(15000); await shot('idle');
console.log('errors', JSON.stringify(problems));
await close(); server.close();
