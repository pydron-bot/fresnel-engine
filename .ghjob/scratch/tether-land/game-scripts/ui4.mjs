import { preview } from 'vite';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const [w, h] = process.argv[2].split('x').map(Number), phone = process.argv[3] === 'phone';
const server = await preview({ configFile: false, root: process.cwd(), build: { outDir: 'dist-tether' }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--disable-features=Vaapi,VaapiVideoDecoder'] });
const log = (...a) => console.log('UI', w + 'x' + h, ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const base = server.resolvedUrls.local[0] + 'index.html?tier=phone' + (phone ? '&touch=1' : '');
const open = async (saves) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); if (saves) await ctx.addInitScript((s) => { if (!localStorage.getItem('zz')) { localStorage.setItem('zz', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } }, saves); const page = await ctx.newPage(); page.on('pageerror', (e) => log('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && log('console', m.text().slice(0, 200))); page.setDefaultTimeout(60000); await page.goto(base); await page.waitForFunction(() => !!window.__tether, null, { timeout: 180000 }); await page.waitForTimeout(2500); return page; };
let page = await open();
const cdp = await page.context().newCDPSession(page);
const press = async (x, y, ms) => { if (phone) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await page.waitForTimeout(ms); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); } await page.waitForTimeout(600); };
const at = (sel) => page.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, e = document.elementFromPoint(x, y); return { x: Math.round(x), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height), hit: e === el || el.contains(e), top: e && e.tagName + '#' + e.id + '.' + (e.className?.baseVal ?? e.className) }; }, sel);
const tac = () => page.evaluate(() => !document.querySelector('.tac-overlay').classList.contains('hidden'));
const pic = async (n) => { const b = await page.screenshot({ type: 'jpeg', quality: 45, scale: 'css' }).catch(() => null); if (b) console.log('PIC ' + n + '-' + w + 'x' + h + ' ' + b.toString('base64')); };
const step = async (n, f) => { try { await f(); } catch (e) { log('FAILED', n, String(e.message).replace(/\s+/g, ' ').slice(0, 500)); } };
const outside = (root) => page.evaluate((root) => { const w = innerWidth, h = innerHeight; const bs = [...document.querySelectorAll(root + ' button, ' + root + ' select, ' + root + ' input')].map((b) => [b.dataset?.action || b.id || b.textContent.trim().slice(0, 18), b, b.getBoundingClientRect()]).filter(([, b, r]) => r.width > 0 && getComputedStyle(b).visibility !== 'hidden'); const off = bs.filter(([, , r]) => r.right > w + 1 || r.x < -1 || r.bottom > h + 1 || r.y < -1).map(([n, , r]) => n + '@' + [r.x, r.y, r.right, r.bottom].map(Math.round)); const over = []; bs.forEach(([a, , r], i) => bs.slice(i + 1).forEach(([b, , s]) => { if (Math.min(r.right, s.right) - Math.max(r.x, s.x) > 3 && Math.min(r.bottom, s.bottom) - Math.max(r.y, s.y) > 3) over.push(a + ' x ' + b); })); return { n: bs.length, off, over }; }, root);
const deadline = setTimeout(() => { log('gave up at 14 min'); process.exit(3); }, 840000);
await step('menu', async () => { log('menu', await outside('#menu')); await pic('menu'); });
await step('frontier from the menu', async () => {
  const o = await at('#frontier-open'); log('War button', o); await press(o.x, o.y, 60); await page.waitForTimeout(1500);
  log('frontier from the menu: open', await tac(), 'state', await page.evaluate(() => document.body.dataset.screen), await page.evaluate(() => ({ nodes: document.querySelectorAll('.lat-node').length, svg: !!document.querySelector('.tac-war-graph svg'), text: document.querySelector('.tac-war').textContent.replace(/\s+/g, ' ').trim(), card: document.querySelector('.tac-card').getBoundingClientRect().height })));
  await pic('frontier-menu');
  const c = await at('.tac-close'); if (c) await press(c.x, c.y, 60); log('closed', !(await tac()));
});
await step('match', async () => {
  await page.evaluate(() => document.querySelector('#btn-sortie').click()); await page.waitForFunction(() => __tether.match.world.time > 0.5 && __tether.match.human >= 0, null, { timeout: 300000 });
  await page.evaluate(() => { const w = __tether.match.world; for (const q of w.players) w.invulnerable.add(q.id); w.dev.freezeBots = true; });
  await pic('sortie');
  log('coach', await page.evaluate(() => { const c = document.querySelector('.sortie-coach'), r = c.getBoundingClientRect(); const over = [...document.querySelectorAll('#touch-controls button, .minimap, #relay, .vitals, .weapon, .topbar, .squad-badge')].filter((b) => !b.hidden && b.getBoundingClientRect().width).filter((b) => { const s = b.getBoundingClientRect(); return Math.min(r.right, s.right) - Math.max(r.x, s.x) > 4 && Math.min(r.bottom, s.bottom) - Math.max(r.y, s.y) > 4; }).map((b) => b.dataset.action || b.className); return { box: [r.x, r.y, r.right, r.bottom].map(Math.round), over, hint: document.querySelector('.sc-hint')?.textContent, badge: document.querySelector('.squad-badge')?.textContent }; }));
  if (phone) log('touch buttons on foot', await outside('#touch-controls'));
  const openMap = async () => { if (await tac()) return; if (phone) { const m = await at('.minimap canvas'); await press(m.x, m.y, 80); } else { await page.keyboard.press('KeyM'); await page.waitForTimeout(500); } };
  await openMap(); log('map open', await tac()); await pic('sector'); if (phone) log('map card', await outside('.tac-card'));
  const cv = await at('.tac-canvas-wrap canvas'); log('canvas', cv); await press(cv.x, cv.y, 80); log('after tapping the map', await page.evaluate(() => { const m = __tether.match, p = m.world.players[m.human]; return [p.dropPos, p.spawnTarget]; }));
  const t = await at('[data-tab=frontier]'); await press(t.x, t.y, 60); await page.waitForTimeout(500); await pic('frontier-match');
  log('frontier nodes in a match', await page.evaluate(() => document.querySelectorAll('.lat-node').length));
  log('one node still there after 5 frames', await page.evaluate(() => new Promise((r) => { const a = document.querySelector('.lat-node'); let n = 0; const f = () => (++n > 5 ? r(!!a && a.isConnected) : requestAnimationFrame(f)); f(); })));
  const before = await page.evaluate(() => { const m = __tether.match; window.__m0 = m; return m.world.map.id; });
  for (const [sec, ms] of [['yard', 60], ['smelter', 120], ['railhead', 200], ['terminal', 400]]) { if (!(await tac())) break; const n = await at(`.lat-node[data-map=${sec}] circle`); if (!n) { log('no node', sec); continue; } await press(n.x, n.y, ms); await page.waitForTimeout(1200); log('press of', ms, 'ms on', sec, n, 'map', before, '->', await page.evaluate(() => __tether.match.world.map.id), 'overlay open', await tac()); }
  if (await tac()) { const c = await at('.tac-close'); await press(c.x, c.y, 60); log('closed', !(await tac())); }
});
await step('vehicles', async () => {
  if (!phone) return;
  for (const kind of ['kestrel', 'tank']) {
    await page.evaluate((kind) => { const { match: m } = __tether, w = m.world, p = w.players[m.human]; if (p.vehicle >= 0) { w.vehicleById(p.vehicle).driver = -1; p.vehicle = -1; } const v = w.vehicles.find((v) => v.kind === kind && v.team === p.team); p.pos = { ...v.pos, z: v.pos.z + 2.4 }; }, kind);
    await page.waitForTimeout(1500); const u = await at('[data-action=use]'); if (!u) { log(kind, 'no Enter button'); continue; } await press(u.x, u.y, 80); await page.waitForTimeout(1500);
    log(kind, 'aboard as', await page.evaluate(() => { const m = __tether.match, p = m.world.players[m.human]; return p.vehicle >= 0 ? [m.world.vehicleById(p.vehicle).kind, p.seat] : null; }), 'buttons', await page.evaluate(() => [...document.querySelectorAll('#touch-controls button')].filter((b) => !b.hidden && b.getBoundingClientRect().width > 0).map((b) => b.dataset.action)), 'vehicle line', await page.evaluate(() => document.querySelector('.vpanel, .vehicle, .ride')?.textContent ?? [...document.querySelectorAll('.hud div')].map((d) => d.textContent).find((t) => /GET OFF/.test(t) && t.length < 120)));
    await pic(kind);
  }
});
await step('quick chat', async () => {
  if (phone) return;
  await page.evaluate(() => { const { match: m } = __tether, p = m.world.players[m.human]; for (let i = 0; i < 8; i++) { p.has[i] = true; p.ammo[i] = 50; } });
  await page.mouse.click(w / 2, h / 2); await page.waitForTimeout(800); await page.keyboard.press('Digit4'); await page.waitForTimeout(1500); const w0 = await page.evaluate(() => __tether.match.world.players[__tether.match.human].weapon);
  await page.keyboard.press('KeyV'); await page.waitForTimeout(400); const shown = await page.evaluate(() => !document.querySelector('.quick-chat').classList.contains('hidden')); await page.keyboard.press('Digit3'); await page.waitForTimeout(1500);
  log('quick chat: weapon before', w0, 'strip shown', shown, 'after V then 3', await page.evaluate(() => { const p = __tether.match.world.players[__tether.match.human]; return [p.weapon, p.nextWeapon ?? null, __tether.match.world.pings.map((x) => x.label)]; }), 'screen', await page.evaluate(() => document.body.dataset.screen));
});
await step('quit', async () => { await page.evaluate(() => document.querySelector('#btn-quit').click()); await page.waitForTimeout(1200); log('in the menu after quitting: coach', await page.evaluate(() => { const c = document.querySelector('.sortie-coach'), r = c.getBoundingClientRect(); return { screen: document.body.dataset.screen, shown: !c.classList.contains('hidden') && r.width > 0, box: [r.x, r.y, r.right, r.bottom].map(Math.round) }; }), 'touch buttons', phone ? (await outside('#touch-controls')).n : 0); await pic('menu-after'); });
await step('options', async () => { await page.click('#settings-open'); await page.evaluate(() => document.querySelectorAll('#options details').forEach((d) => (d.open = true))); await page.waitForTimeout(400); log('options wider than the screen', await page.evaluate(() => { const o = document.querySelector('#options'); return [o.scrollWidth, o.clientWidth, [...o.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 2; }).slice(0, 5).map((e) => e.tagName + '#' + e.id + '.' + e.className)]; })); await pic('options'); });
await step('old saves', async () => { await page.context().close(); page = await open(JSON.parse(readFileSync('tests/fixtures/formats/tether-saves-v1.json', 'utf8'))); log('released saves', await page.evaluate(() => ({ rank: document.querySelector('#rank-name').textContent, settings: JSON.parse(localStorage.getItem('tethered.settings')), custom: [...document.querySelectorAll('#set-map option')].map((o) => o.value).filter((v) => v.startsWith('custom')), fov: document.querySelector('#set-fov').value, keys: Object.keys(localStorage) }))); await page.click('#career-open'); await page.waitForTimeout(500); log('career text', await page.evaluate(() => document.querySelector('#career').innerText.replace(/\s+/g, ' ').slice(0, 900))); await pic('career'); });
clearTimeout(deadline); await browser.close(); await server.close(); process.exit(0);
