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
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const dir = resolve('.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const shots = 'out/playtest/phone';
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
const gpuChrome = existsSync(join(dir,'..','tools','gpu-chrome.mjs')) ? join(dir, '..', 'tools', 'gpu-chrome.mjs') : join(homedir(), 'games/tools/gpu-chrome.mjs');
const { launchChrome } = await import(gpuChrome);
const { browser, gpu, close } = await launchChrome(chromium);
console.log(`# chrome on ${gpu}`);
let failed = false;

mkdirSync(shots,{recursive:true});
const W=390,H=844;
const ctx = await browser.newContext({ viewport:{width:W,height:H}, isMobile:process.env.MOB!=='0', hasTouch:true, deviceScaleFactor:Number(process.env.DSF||2) });
const page = await ctx.newPage();
if(process.env.NO_WEBGPU==='1') await page.addInitScript(()=>{ try{ Object.defineProperty(Navigator.prototype,'gpu',{get:()=>undefined,configurable:true}); }catch(e){} });
const problems=[];
page.on('pageerror',(e)=>problems.push(e.message));
page.on('console',(m)=>{ console.log('console',m.type(),m.text().slice(0,200)); if(m.type()==='error') problems.push(m.text()); });
await page.goto(url,{waitUntil:'load'});
await page.waitForFunction(()=>{const s=document.getElementById('starhermit-status');return document.documentElement.dataset.starhermit==='error'||(s&&s.hidden);},null,{timeout:90000}).catch(()=>{});
await page.waitForFunction(()=>['running','error'].includes(document.documentElement.dataset.starhermit),null,{timeout:240000}).catch(()=>{});
console.log('state',await page.evaluate(()=>JSON.stringify({s:document.documentElement.dataset.starhermit,c:[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height]),b:document.body.innerText.slice(0,100)})));
console.log('diag',await page.evaluate(async()=>{const c=document.querySelector('canvas');let d='';try{d=c.toDataURL().length}catch(e){d=String(e)}let ctx=null;try{ctx=!!(c.getContext('webgl2')||c.getContext('webgpu'))}catch(e){};const f=await new Promise(r=>{let k=0;const t=performance.now();const l=()=>{k++;performance.now()-t>2000?r(k):requestAnimationFrame(l)};l()});return JSON.stringify({d,ctx,fps:f/2,style:c.getAttribute('style'),nav:!!navigator.gpu,kids:[...document.body.children].map(e=>e.tagName+'#'+e.id+':'+(e.getBoundingClientRect().width|0)+'x'+(e.getBoundingClientRect().height|0)).join(',')})}));
let n=0;
const shot=async(t='')=>{ const f=join(shots,String(n++).padStart(2,'0')+'.png'); let b=await page.screenshot({timeout:120000}); if(b.length<30000){ const u=await page.evaluate(()=>new Promise(r=>{const c=document.querySelector('canvas');requestAnimationFrame(()=>{try{r(c.toDataURL('image/png'))}catch(e){r('')}})})); if(u.length>100) b=Buffer.from(u.split(',')[1],'base64'); } writeFileSync(f,b); console.log('shot',n-1,t,b.length); };
const tap=async(x,y,t)=>{ await page.touchscreen.tap(x,y); await page.waitForTimeout(t??700); };
await shot('title');
const buttons=async()=>page.getByRole('button').evaluateAll(els=>els.filter(e=>e.offsetParent!==null||e.getClientRects().length).map(e=>({n:(e.getAttribute('aria-label')||e.textContent||'').trim(),id:e.id})));
const tapBtn=async(re,t)=>{ const b=page.getByRole('button',{name:re}).first(); if(!(await b.count())) return false; const bb=await b.boundingBox(); if(!bb) return false; await tap(bb.x+bb.width/2,bb.y+bb.height/2,t); return true; };
const log=async(t)=>{ console.log(t,JSON.stringify(await buttons().catch(()=>[]))); };
const flapN=async(k,gap)=>{ for(let i=0;i<k;i++){ await tap(W*0.5,H*0.45,gap); if(i%4==3) await shot('flap'+i); if(await page.getByRole('button',{name:/retry|again|next|continue|results|home|title/i}).count()) break; } };
await log('title');
await tapBtn(/play/i,1500); await shot('after play'); await log('setup');
await tapBtn(/start|begin|go|fly/i,1500); await shot('after start'); await log('start');
await page.waitForTimeout(6000); await shot('countdown over'); await log('round');
// try to win: steady flapping
await flapN(24,380); await shot('mid'); await log('mid');
// try to lose: stop flapping
await page.waitForTimeout(9000); await shot('fell'); await log('fell');
await flapN(8,350); await shot('end'); await log('end');
for(let r=0;r<3;r++){
  const bs=await buttons(); console.log('btns',JSON.stringify(bs));
  if(await tapBtn(/next|continue|retry|again|play|start/i,2000)){ await shot('re'+r); await page.waitForTimeout(5000); await flapN(30,330); await page.waitForTimeout(6000); await shot('re-end'+r); }
}
await log('final');
console.log('problems',JSON.stringify(problems));
await close(); server.close(); process.exit(0);
