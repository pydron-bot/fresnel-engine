import { preview } from 'vite';
import { chromium } from 'playwright';
const [w, h] = process.argv[2].split('x').map(Number), phone = process.argv[3] === 'phone';
const server = await preview({ configFile: false, root: process.cwd(), build: { outDir: 'dist-tether' }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--disable-features=Vaapi,VaapiVideoDecoder'] });
const log = (...a) => console.log('UI', w + 'x' + h, ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
const page = await ctx.newPage(); page.on('pageerror', (e) => log('PAGEERROR', e.message)); page.setDefaultTimeout(60000);
await page.goto(server.resolvedUrls.local[0] + 'index.html?tier=phone' + (phone ? '&touch=1' : '')); await page.waitForFunction(() => !!window.__tether, null, { timeout: 180000 }); await page.waitForTimeout(2500);
const cdp = await ctx.newCDPSession(page);
const press = async (x, y, ms) => { if (phone) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await page.waitForTimeout(ms); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); } await page.waitForTimeout(600); };
const at = (sel) => page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, e = document.elementFromPoint(x, y); return { x, y, w: Math.round(r.width), h: Math.round(r.height), hit: e === el || el.contains(e), top: e && e.tagName + '#' + e.id + '.' + (e.className?.baseVal ?? e.className) }; }, sel);
const tac = () => page.evaluate(() => !document.querySelector('.tac-overlay').classList.contains('hidden'));
const step = async (n, f) => { try { await f(); } catch (e) { log('FAILED', n, String(e.message).replace(/\s+/g, ' ').slice(0, 700)); } };
const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (++n, performance.now() - t > 3000 ? r(n / 3) : requestAnimationFrame(f)); f(); })); log('frames per second here', fps);
const frontier = async () => { for (const [target, ms] of [['yard', 120], ['smelter', 120], ['yard', 250], ['railhead', 700]]) { if (!(await tac())) { const o = await at('#frontier-open'); await press(o.x, o.y, 60); } const p = await at(`.lat-node[data-map=${target}] circle`); if (!p) { log('no node'); continue; } await press(p.x, p.y, ms); await page.waitForTimeout(1500); log('press', ms, 'ms on', target, p, '-> overlay still open:', await tac(), 'chosen arena', await page.evaluate(() => JSON.parse(localStorage.getItem('tethered.settings') ?? '{}').map)); }
  // the same nodes with the page's own rebuilding stopped: does a press work then?
  await page.evaluate(() => { if (document.querySelector('.tac-overlay').classList.contains('hidden')) document.querySelector('#frontier-open').click(); }); await page.waitForTimeout(400); const same = await page.evaluate(() => new Promise((r) => { const a = document.querySelector('.lat-node'); requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r(a.isConnected)))); })); log('a sector node survives three frames:', same); await page.evaluate(() => document.querySelector('.tac-close').click()); };
await step('frontier', frontier);
await step('match', async () => {
  await page.evaluate(() => document.querySelector('.tac-overlay').classList.contains('hidden') || document.querySelector('.tac-close').click());
  await page.selectOption('#set-map', 'basin').catch(() => {}); await page.evaluate(() => document.querySelector('#btn-sortie').click()); await page.waitForFunction(() => __tether.match.world.time > 0.5 && __tether.match.human >= 0, null, { timeout: 240000 });
  await page.evaluate(() => { const w = __tether.match.world; for (const q of w.players) w.invulnerable.add(q.id); w.dev.freezeBots = true; });
  if (phone) {
    const m = await at('.minimap canvas'); log('minimap', m); await press(m.x, m.y, 80); log('opened from the minimap', await tac());
    for (const s of ['.tac-close', '[data-tab=sector]', '[data-tab=frontier]', '.tac-canvas-wrap canvas', '.tac-spawns button:nth-child(2)', '.tac-spawns button:nth-child(5)', '.tac-calls button:nth-child(1)', '.tac-calls button:nth-child(5)']) log(s, await at(s));
    const c = await at('.tac-canvas-wrap canvas'); await press(c.x, c.y, 80); log('after tapping the map: dropPos', await page.evaluate(() => { const m = __tether.match; const p = m.world.players[m.human]; return [p.dropPos, p.spawnTarget]; }));
    const b = await at('.tac-calls button:nth-child(1)'); await press(b.x, b.y, 80); await page.waitForTimeout(1500); log('after asking for a Runner: overlay open', await tac(), 'vehicles called', await page.evaluate(() => __tether.match.world.vehicles.filter((v) => v.pad === -1).map((v) => v.kind)));
    if (await tac()) { const x = await at('.tac-close'); await press(x.x, x.y, 80); log('closed by its button', !(await tac())); }
    const s = await at('.sc-skip'); log('coach skip', s); if (s) { await press(s.x, s.y, 120); log('coach gone', await page.evaluate(() => document.querySelector('.sortie-coach').classList.contains('hidden'))); }
    for (const kind of ['kestrel', 'tank']) { await page.evaluate((kind) => { const { match: m } = __tether, w = m.world, p = w.players[m.human]; if (p.vehicle >= 0) { w.vehicleById(p.vehicle).driver = -1; p.vehicle = -1; } const v = w.vehicles.find((v) => v.kind === kind && v.team === p.team); p.pos = { ...v.pos, z: v.pos.z + 2.4 }; }, kind); await page.waitForTimeout(1500); const u = await at('[data-action=use]'); await press(u.x, u.y, 80); await page.waitForTimeout(1500); log(kind, 'aboard as', await page.evaluate(() => { const m = __tether.match, p = m.world.players[m.human]; return p.vehicle >= 0 ? [m.world.vehicleById(p.vehicle).kind, p.seat] : null; }), 'buttons', await page.evaluate(() => [...document.querySelectorAll('#touch-controls button')].filter((b) => !b.hidden && b.getBoundingClientRect().width > 0).map((b) => b.dataset.action))); }
  } else {
    await page.keyboard.press('KeyM'); await page.waitForTimeout(500); log('M in a match opens', await tac(), await at('.tac-close')); await page.keyboard.press('Escape'); await page.waitForTimeout(500); log('Escape closes', !(await tac()), 'screen', await page.evaluate(() => document.body.dataset.screen));
  }
});
await browser.close(); await server.close(); process.exit(0);
