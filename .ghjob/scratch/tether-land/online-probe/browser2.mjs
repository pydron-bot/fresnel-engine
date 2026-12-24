// Real pages, relay and server; pictures are switched off after boot so that the match runs at its own speed.
import { spawn } from 'node:child_process'; import { resolve } from 'node:path'; import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const req = createRequire(process.cwd() + '/x.js'); const { chromium } = req('playwright'); const { preview } = await import(pathToFileURL(resolve('node_modules/vite/dist/node/index.js')));
const what = process.argv[2];
const server = await preview({ configFile: false, appType: 'mpa', build: { outDir: resolve('dist-tether') }, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0]; const kids = [];
async function run(args) { const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] }); kids.push(c); let o = ''; c.stdout.on('data', (x) => (o += x)); for (let i = 0; i < 400 && !o.includes('\n'); i++) await delay(50); return o.match(/ws:\/\/127\.0\.0\.1:\d+/)[0]; }
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
async function open(tag, saved = {}) {
  const c = await browser.newContext({ viewport: { width: 850, height: 490 }, serviceWorkers: 'block' });
  await c.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, saved);
  const p = await c.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', (e) => console.log(tag, 'PAGE ERROR:', e.message, (e.stack ?? '').split('\n')[1] ?? ''));
  await p.goto(base + '?tier=phone&backend=webgl&seed=9'); await p.waitForFunction(() => window.__tether && !document.querySelector('#deploy').disabled);
  await p.evaluate(() => { const r = window.__tether.renderer; r.render = () => {}; r.prepare = async () => {}; for (const k of ['busy', 'needsPrepare']) Object.defineProperty(r, k, { get: () => false }); });
  return p;
}
const st = (p) => p.evaluate(() => { const t = window.__tether, w = t.match.world, q = w.players[Math.max(0, t.match.human)]; return { room: t.room && t.room.tick, status: document.querySelector('#room-status').textContent, screen: document.body.dataset.screen, deaths: q.deaths, spawnTarget: q.spawnTarget, time: +w.time.toFixed(1) }; });
async function pair(pick, saved) {
  const url = await run(['scripts/tether-room.mjs', '--port', '0', '--origin', new URL(base).origin]);
  const pages = [await open('A', saved), await open('B')];
  for (const p of pages) { await p.locator('#set-map').selectOption('yard'); await p.click('#settings-open'); await p.click('#link summary'); await p.fill('#room-server', url); await p.fill('#room-name', 'pair'); }
  await pages[0].click('#join-room'); await pages[0].waitForFunction(() => document.querySelector('#room-status').textContent.includes('Waiting')); await pages[1].click('#join-room');
  for (const p of pages) await p.waitForFunction(() => window.__tether.room?.active);
  await pages[0].bringToFront(); await pages[0].click('#btn-resume').catch((e) => console.log('resume', e.message.slice(0, 80)));
  if (pick) { await pages[0].keyboard.press('m'); await delay(400); console.log('picked', await pages[0].evaluate((l) => { const b = [...document.querySelectorAll('.tac-spawns button')]; const x = b.find((q) => q.textContent.includes(l)); x?.click(); return (x?.textContent ?? 'NOT FOUND') + ' of ' + b.map((q) => q.textContent).join('/'); }, pick)); await pages[0].keyboard.press('m'); }
  await pages[0].keyboard.down('w'); let sa, sb, died = -1; const t = Date.now();
  while (Date.now() - t < 200000) { const a = await st(pages[0]), b = await st(pages[1]); if (a.room == null) { console.log('ENDED after', ((Date.now() - t) / 1000).toFixed(0), 's; last tick', sa?.room, 'deaths', sa?.deaths, '| A:', a.status, '| B:', b.status); return; } if (a.deaths && died < 0) { died = a.room; console.log('A died first at tick', died); } sa = a; sb = b; await delay(250); }
  console.log('STILL IN STEP', JSON.stringify(sa), JSON.stringify(sb));
}
try {
  if (what === 'none') await pair('');
  if (what === 'base') await pair('Home Base');
  if (what === 'drop') await pair('Drop Pod');
  if (what === 'pace') await pair('', { 'tethered.settings': { pace: 'classicUt' } });
  if (what === 'auth') {
    const url = await run(['--experimental-transform-types', '--no-warnings', 'scripts/tether-auth-server.mjs', '--port', '0', '--team-size', '4', '--origin', new URL(base).origin]);
    const p = await open('P'); await p.click('#settings-open'); await p.click('#auth-net summary'); await p.fill('#auth-server', url); await p.click('#join-auth'); await delay(3000);
    console.log('after joining', JSON.stringify(await st(p)), await p.locator('#auth-status').textContent());
    await p.click('#deploy', { timeout: 5000 }).catch((e) => console.log('deploy', e.message.slice(0, 200))); await delay(6000); console.log('then Deploy, solo, 6 s later', JSON.stringify(await st(p)));
    const q = await open('Q'); await q.click('#settings-open'); await q.click('#auth-net summary'); await q.click('#join-auth'); await delay(3000); console.log('no server at the default address:', await q.locator('#auth-status').textContent(), JSON.stringify(await st(q))); await q.click('#settings-close'); await q.click('#deploy'); await delay(4000); console.log('then solo', JSON.stringify(await st(q)));
  }
} finally { await browser.close(); kids.forEach((k) => k.kill()); server.httpServer.closeAllConnections(); server.httpServer.close(); }
process.exit(0);
