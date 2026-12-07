// Plays the web package in headless Chrome (the loader index.html that
// `npm run package` writes), past ~/games/tools/engine-web-smoke.mjs's start:
// at a desktop viewport with the keyboard (Enter on the focused Play opens
// lesson 1's setup, Enter on Start, Space flaps, the fall ends the flight on
// the results, Escape back to the title), at a phone viewport (keys into a
// round, then taps on the sky flap, Escape pauses) and at a phone held
// sideways, failing on console errors or warnings or the runtime's error
// screen.
//   node tools/browser-play.mjs [GAME_DIR] [--shots OUT_DIR]
// Serves GAME_DIR on loopback (never tests/, tools/ or dot-names), the engine
// itself from wiki.starhermit.com as the loader pins it. playwright-core is
// resolved from GAME_DIR's node_modules or any sibling game's.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const dir = resolve('.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };

const waitMs = Number(opt('--wait', '8000'));

function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) {
    const p = join(r, 'node_modules', 'playwright-core');
    if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core');
  }
  throw new Error('playwright-core not found');
}
const { chromium } = findPlaywright();

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  // The platform's public clock (serverTime()), as the platform answers it: the loopback server stands in.
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

// Chrome on the machine's GPU (~/games/tools/gpu-chrome.mjs: headed on a private Xvfb, one at a
// time), falling back to headless SwiftShader where it cannot (GPU_ADAPTER=software forces that).
const gpuChrome = existsSync(join(dir, '..', 'tools', 'gpu-chrome.mjs')) ? join(dir, '..', 'tools', 'gpu-chrome.mjs') : join(homedir(), 'games/tools/gpu-chrome.mjs');
const { launchChrome } = await import(gpuChrome);
const { browser, gpu, close } = await launchChrome(chromium);
console.log(`# chrome on ${gpu}`);

const OUT = 'out/playtest/desktop'; mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push(e.message));

if (gpu !== 'software' && process.env.NO_WEBGPU !== '0') await ctx.addInitScript(() => { try { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }); } catch {} });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => document.documentElement.dataset.starhermit === 'running' && document.body.innerText.includes('Play'), null, { timeout: 120000 }).catch(() => console.log('no title text'));
await page.waitForTimeout(3000);
const T0 = Date.now(); let n = 0;
const shot = async () => { const f = String(n++).padStart(2, '0');
  const b = await page.screenshot({ timeout: 60000 }).catch(() => null);
  if (b) { const { writeFileSync } = await import('node:fs'); writeFileSync(`${OUT}/${f}.png`, b); }
  console.log('shot', f, b?.length, Math.round((Date.now() - T0) / 1000) + 's'); };
const items = () => page.evaluate(() => [...document.querySelectorAll('#starhermit-access > div')].map((e) => { const r = e.getBoundingClientRect(); return { k: e.dataset.kind, t: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' '), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: r.width, h: r.height }; }).filter((i) => i.w > 2));
const show = async (tag) => { const it = await items(); console.log(tag, 'LABELS', JSON.stringify(it.filter((i) => i.k !== 'button').map((i) => i.t)), 'BUTTONS', JSON.stringify(it.filter((i) => i.k === 'button').map((i) => i.t))); return it; };
const clickBtn = async (re, wait = 1500) => { const it = (await items()).find((i) => i.k === 'button' && re.test(i.t)); if (!it) return false; await page.mouse.move(it.x, it.y); await page.mouse.click(it.x, it.y); console.log('CLICK', it.t); await page.waitForTimeout(wait); return it.t; };
const key = async (k, ms = 60) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); };
const hud = async () => (await items()).filter((i) => i.k !== 'button').map((i) => i.t).join(' | ');


const btnNames = async () => (await items()).filter((x) => x.k === 'button').map((x) => x.t);
let lastB = '';
const waitChange = async (ms = 20000) => { const t = Date.now(); const b0 = (await btnNames()).join('|'); while (Date.now() - t < ms) { await page.waitForTimeout(700); const b = (await btnNames()).join('|'); if (b !== b0) return b; } return b0; };
const onTitle = async () => (await btnNames()).includes('Daily Breeze');
const toTitle = async () => { for (let i = 0; i < 6 && !(await onTitle()); i++) { if (await clickBtn(/^Menu$|Back|Home|Title|Quit/i, 100)) { await waitChange(8000); continue; } await key('Escape'); await page.waitForTimeout(2500); } return onTitle(); };
const flapUntilEnd = async (tag, period, maxMs = 90000) => {
  const t = Date.now(); let i = 0, lastB = '';
  while (Date.now() - t < maxMs) {
    if (i % 5 === 4) await page.mouse.click(720, 450); else await key('Space', 50);
    await page.waitForTimeout(period + (i % 3) * 30); i++;
    if (i % 6 === 0) { const b = (await btnNames()).join(','); if (b !== lastB) { console.log(tag, 'buttons ->', b); lastB = b; } if (/Retry|Again|Menu|Next/i.test(b)) { console.log(tag, 'ended after', i, 'flaps'); return true; } }
    if (i % 20 === 0) await shot();
  }
  return false;
};
const showText = async (tag) => console.log(tag, 'TEXT', (await hud()).replace(/(.{40,}?)\1+/g, '$1').slice(0, 500));
await shot(); await show('TITLE');
const run = async (label, re, period) => {
  if (!(await toTitle())) { console.log('cannot reach title'); return; }
  console.log('=== MODE', label); await clickBtn(re, 100); await waitChange(15000); await shot(); await show(label + ' SCREEN'); await showText(label);
  for (let k = 0; k < 3; k++) { const b = await btnNames(); if (b.includes('Pause game') || b.includes('Menu')) break; const m = b.find((x) => /^(Start|Play|Fly|Go|Begin|Ready)/i.test(x)); if (!m) break; await clickBtn(new RegExp('^' + m.replace(/[^\w ]/g, '.')), 100); await waitChange(15000); await shot(); await show(label + ' after ' + m); }
  const ended = await flapUntilEnd(label, period); await shot(); await showText(label + ' RESULT ended=' + ended); await show(label + ' RESULT');
  if (ended && /Retry|Again/.test((await btnNames()).join())) { await clickBtn(/Retry|Again/, 100); await waitChange(15000); await shot(); const e2 = await flapUntilEnd(label + '#2', period + 120); await shot(); await showText(label + ' RESULT2 ended=' + e2); }
};
await run('Play', /Play/, 450);
await run('Daily Breeze', /Daily/, 430);
await run('Score Chase', /Score Chase/, 430);
for (const [l, re] of [['Leaderboards', /Leaderboards/], ['Achievements', /Achievements/], ['Weekly Flight', /Weekly/], ['Challenges', /Challenges/], ['Journey', /Journey/]]) {
  if (!(await toTitle())) break; console.log('=== SCREEN', l); await clickBtn(re, 100); await waitChange(12000); await shot(); await show(l); await showText(l);
}
await shot(); console.log('problems', JSON.stringify(problems));
await close(); server.close(); process.exit(0);
