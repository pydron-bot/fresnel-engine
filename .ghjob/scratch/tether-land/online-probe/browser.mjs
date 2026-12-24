import { spawn } from 'node:child_process'; import { resolve } from 'node:path'; import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const req = createRequire(process.cwd() + '/x.js'); const { chromium } = await import(pathToFileURL(req.resolve('playwright'))); const { preview } = await import(pathToFileURL(resolve('node_modules/vite/dist/node/index.js')));
const what = process.argv[2], dist = process.argv[3] ?? 'dist-tether';
const server = await preview({ configFile: false, appType: 'mpa', build: { outDir: resolve(dist) }, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const kids = []; async function run(args) { const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] }); kids.push(c); let o = ''; c.stdout.on('data', (x) => (o += x)); for (let i = 0; i < 400 && !o.includes('\n'); i++) await delay(50); return o.match(/ws:\/\/127\.0\.0\.1:\d+/)[0]; }
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
async function open(tag, saved = {}) {
  const c = await browser.newContext({ viewport: { width: 850, height: 490 }, serviceWorkers: 'block' });
  await c.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, saved);
  const page = await c.newPage(); page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => console.log(tag, 'PAGE ERROR:', e.message, (e.stack ?? '').split('\n')[1] ?? '')); page.on('console', (m) => m.type() === 'error' && console.log(tag, 'console error:', m.text().slice(0, 200)));
  page.on('websocket', (w) => console.log(tag, 'websocket opened:', w.url().slice(0, 120))); page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) console.log(tag, 'OUTSIDE request:', r.url().slice(0, 150)); });
  await page.goto(base + '?tier=phone&backend=webgl&seed=9'); await page.waitForFunction(() => window.__tether && !document.querySelector('#deploy').disabled); return page;
}
const st = (p) => p.evaluate(() => { const t = window.__tether; const w = t.match.world; return { room: t.room, auth: t.auth, screen: document.body.dataset.screen, menuHidden: document.querySelector('#menu').classList.contains('hidden'), roomStatus: document.querySelector('#room-status').textContent, authStatus: document.querySelector('#auth-status').textContent, authBtn: document.querySelector('#join-auth').textContent, human: t.match.human, size: w.players.length, tick: w.tick, time: +w.time.toFixed(2), sp: w.players.slice(0, 2).map((q) => q.spawnTarget) }; });
async function pair(url, saveA, drop) {
  const pages = [await open('A', saveA), await open('B')];
  for (const p of pages) { await p.click('#settings-open'); await p.click('#link summary'); await p.fill('#room-server', url); await p.fill('#room-name', 'r' + Date.now().toString(36).slice(0, 6)); }
  const name = 'r' + Date.now().toString(36); for (const p of pages) await p.fill('#room-name', name);
  await pages[0].click('#join-room'); await pages[0].waitForFunction(() => document.querySelector('#room-status').textContent.includes('Waiting')); await pages[1].click('#join-room');
  for (const p of pages) await p.waitForFunction(() => window.__tether.room?.active);
  await pages[0].bringToFront(); await pages[0].click('#btn-resume'); 
  if (drop) { await pages[0].keyboard.press('m'); await delay(1500); await pages[0].getByText('Orbital Drop Pod').click(); await delay(1500); console.log('after picking the drop pod in the map: A', (await st(pages[0])).sp, 'B', (await st(pages[1])).sp); }
  else await pages[0].keyboard.down('w');
  const t = Date.now(); while (Date.now() - t < 60000) { const s = await st(pages[0]).catch(() => null); if (!s?.room || s.room.tick > 400) break; await delay(500); }
  console.log('A', JSON.stringify(await st(pages[0]))); console.log('B', JSON.stringify(await st(pages[1])));
  for (const p of pages) await p.context().close();
}
try {
  if (what === 'default') { const p = await open('default'); await delay(8000); console.log(JSON.stringify(await st(p))); await p.click('#settings-open'); console.log('options panel text:', (await p.locator('#auth-net').innerText()).slice(0, 200), '| visible', await p.locator('#auth-net').isVisible(), '| server', await p.inputValue('#auth-server')); }
  if (what === 'rooms') { const url = await run(['scripts/tether-room.mjs', '--port', '0', '--origin', new URL(base).origin]);
    const key = process.env.SKEY; console.log('--- both standard pace'); await pair(url, {}); console.log('--- pilot A has Pace: Classic UT saved'); await pair(url, { [key]: { pace: 'classicUt' } }); console.log('--- pilot A picks the drop pod on the map'); await pair(url, {}, true); }
  if (what === 'auth') { const url = await run(['--experimental-transform-types', '--no-warnings', 'scripts/tether-auth-server.mjs', '--port', '0', '--team-size', '8', '--origin', new URL(base).origin]);
    const p = await open('P'); await p.click('#settings-open'); await p.click('#auth-net summary'); await p.fill('#auth-server', url); console.log('health before', (await (await fetch(url.replace('ws', 'http') + '/health')).json()).humans); await p.click('#join-auth'); await delay(6000); console.log(JSON.stringify(await st(p)));
    await p.keyboard.down('w'); await delay(10000); await p.keyboard.up('w'); console.log(JSON.stringify(await st(p))); const h = await (await fetch(url.replace('ws', 'http') + '/health')).json(); console.log('server', JSON.stringify(h.details));
    console.log('server side vehicles/projectiles shown locally:', await p.evaluate(() => { const w = window.__tether.match.world; return [w.vehicles.length, w.projectiles.length]; })); }
} finally { await browser.close(); kids.forEach((k) => k.kill()); server.httpServer.closeAllConnections(); server.httpServer.close(); }
process.exit(0);
