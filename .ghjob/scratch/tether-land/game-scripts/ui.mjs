import { preview } from 'vite';
import { chromium } from 'playwright';
const which = process.argv[2];
const server = await preview({ configFile: false, root: process.cwd(), build: { outDir: 'dist-tether' }, preview: { host: '127.0.0.1', port: 0 } });
const url = server.resolvedUrls.local[0] + 'index.html';
const browser = await chromium.launch({ args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--disable-features=Vaapi,VaapiVideoDecoder'] });
const log = (...a) => console.log('UI', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const open = async (o, q) => { const ctx = await browser.newContext(o); const page = await ctx.newPage(); page.on('pageerror', (e) => log('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && log('console', m.text().slice(0, 200))); page.setDefaultTimeout(60000); await page.goto(url + q); await page.waitForFunction(() => !!window.__tether, null, { timeout: 120000 }); await page.waitForTimeout(1500); return page; };
const tac = (page) => page.evaluate(() => !document.querySelector('.tac-overlay').classList.contains('hidden'));
const step = async (name, fn) => { try { await fn(); } catch (e) { log('FAILED STEP', name, String(e.message).replace(/\s+/g,' ').slice(0, 1600)); } };
if (which === 'desk') {
  let page; const fresh = async () => { if (page) await page.context().close(); page = await open({ viewport: { width: 1280, height: 760 } }, '?tier=phone'); };
  await step('typing', async () => {
    await fresh();
    await page.click('#settings-open');
    await page.evaluate(() => document.querySelectorAll('#options details').forEach((d) => (d.open = true)));
    for (const sel of ['#room-name', '#auth-room']) {
      await page.fill(sel, ''); await page.click(sel); await page.keyboard.type('mike', { delay: 60 });
      log('typed mike in', sel, '->', await page.inputValue(sel), 'tactical map open:', await tac(page));
      if (await tac(page)) { log('at the close button', await page.evaluate(() => { const r = document.querySelector('.tac-close').getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [r.x, r.y, r.width, e && (e.id || e.className), innerWidth, innerHeight]; })); await page.evaluate(() => document.querySelector('.tac-close').click()); log('closed', !(await tac(page))); }
    }
    await page.click('#settings-close');
  });
  await step('frontier', async () => {
    await fresh();
    await page.click('#frontier-open'); await page.waitForTimeout(400);
    log('frontier open', await tac(page), 'map before', await page.inputValue('#set-map'));
    for (const ms of [100, 100, 0]) {
      const target = ms ? 'yard' : 'smelter';
      const b = await page.locator(`.lat-node[data-map=${target}] circle`).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 8); await page.waitForTimeout(100);
      await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); await page.waitForTimeout(500);
      log('press of', ms, 'ms on', target, '-> still open', await tac(page), 'settings map', await page.evaluate(() => JSON.parse(localStorage.getItem('tethered.settings') ?? '{}').map), 'picker', await page.inputValue('#set-map'));
      if (!(await tac(page))) { await page.click('#frontier-open'); await page.waitForTimeout(300); }
    }
    await page.evaluate(() => document.querySelector('.tac-close').click());
    log('menu says', await page.textContent('#sector-name'), 'match map', await page.evaluate(() => __tether.match.world.map.id));
  });
  await step('sortie', async () => {
    await fresh();
    await page.click('#btn-sortie'); await page.waitForFunction(() => __tether.match.world.time > 1 && __tether.match.world.map.id === 'basin', null, { timeout: 120000 });
    const coach = () => page.evaluate(() => { const c = document.querySelector('.sortie-coach'); const r = c?.getBoundingClientRect(); return c && { shown: !c.classList.contains('hidden') && r.width > 0, text: c.textContent.slice(0, 60), screen: document.body.dataset.screen, cls: document.body.className }; });
    log('coach', await coach());
    const s = await page.locator('.sc-skip').boundingBox();
    if (s) { await page.evaluate(() => { document.exitPointerLock?.(); }); await page.waitForTimeout(500);
      const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 80), [s.x + s.width / 2, s.y + s.height / 2]); log('what is at Skip while paused', top); }
    await page.evaluate(() => document.querySelector('#btn-quit').click()); await page.waitForTimeout(1000);
    log('coach after quitting to the menu', await coach());
    await page.evaluate(() => __tether.input.keybinds); 
  });
  await step('m while paused etc', async () => {
    await fresh();
    await page.click('#settings-open'); await page.evaluate(() => document.querySelectorAll('#options details').forEach((d) => (d.open = true)));
    const btn = page.locator('.kb-row button').first(); await btn.click(); await page.keyboard.press('KeyT'); await page.waitForTimeout(200);
    log('bound forward to T:', await page.evaluate(() => JSON.parse(localStorage.getItem('tethered.settings')).keybinds), 'any warning', await page.evaluate(() => document.querySelector('#keybind-list').textContent));
    log('options mentions dodge on keyboard', await page.evaluate(() => /double-tap|shift/i.test(document.querySelector('#options').textContent)), 'weapon keys', await page.evaluate(() => /1–8|wheel/.test(document.querySelector('#options').textContent)));
  });
}
if (which === 'phone') {
  for (const [w, h] of [[390, 745], [360, 640], [320, 568], [852, 330], [667, 320]]) await step('phone' + w, async () => {
    const page = await open({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }, '?tier=phone&touch=1&map=basin');
    const off = (root) => page.evaluate(([root, w, h]) => [...document.querySelectorAll(root + ' button, ' + root + ' select')].filter((b) => b.offsetParent || getComputedStyle(b).position === 'fixed').map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.textContent.trim().slice(0, 16) || b.getAttribute('aria-label'), x: Math.round(r.x), y: Math.round(r.y), r: Math.round(r.right), b: Math.round(r.bottom), h: Math.round(r.height) }; }).filter((r) => r.r > w + 1 || r.x < -1 || r.b > h + 1 || r.y < -1), [root, w, h]);
    log(w, h, 'menu buttons off screen', await off('#menu'));
    log(w, h, 'menu button overlaps', await page.evaluate(() => { const bs = [...document.querySelectorAll('#menu button')].filter((b) => b.offsetParent).map((b) => [b.id || b.className, b.getBoundingClientRect()]); const out = []; bs.forEach(([a, r], i) => bs.slice(i + 1).forEach(([b, s]) => { if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 3 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 3) out.push(a + ' x ' + b); })); return out; }));
    await page.tap('#btn-sortie'); await page.waitForFunction(() => __tether.match.world.time > 0.6 && __tether.match.human >= 0, null, { timeout: 180000 });
    const vis = () => page.evaluate(() => [...document.querySelectorAll('#touch-controls button')].filter((b) => !b.hidden && b.getBoundingClientRect().width > 0).map((b) => b.dataset.action));
    log(w, h, 'on foot', await vis());
    log(w, h, 'coach', await page.evaluate(() => { const r = document.querySelector('.sortie-coach').getBoundingClientRect(); const hit = [...document.querySelectorAll('#touch-controls button, .hud .topbar, .minimap, #relay, .vitals, .weapon')].filter((b) => !b.hidden && b.getBoundingClientRect().width).filter((b) => { const s = b.getBoundingClientRect(); return Math.min(r.right, s.right) - Math.max(r.left, s.left) > 2 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 2; }).map((b) => b.dataset.action || b.className); return { box: [r.x, r.y, r.right, r.bottom].map(Math.round), over: hit, hint: document.querySelector('.sc-hint').textContent }; }));
    const sk = await page.locator('.sc-skip').boundingBox();
    if (sk) { const cdp = await page.context().newCDPSession(page); const pt = { x: sk.x + sk.width / 2, y: sk.y + sk.height / 2, id: 1 }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] }); await page.waitForTimeout(120); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(400); log(w, h, 'coach hidden after a 120 ms tap on Skip', await page.evaluate(() => document.querySelector('.sortie-coach').classList.contains('hidden'))); }
    for (const kind of ['kestrel', 'tank']) {
      await page.evaluate((kind) => { const { match: m } = __tether, w = m.world, p = w.players[m.human]; for (const q of w.players) w.invulnerable.add(q.id); w.dev.freezeBots = true; if (p.vehicle >= 0) w.vehicleById(p.vehicle).driver = -1, (p.vehicle = -1); const v = w.vehicles.find((v) => v.kind === kind && v.team === p.team); p.pos = { ...v.pos, z: v.pos.z + 2.4 }; }, kind);
      await page.waitForTimeout(1200); await page.locator('[data-action=use]').tap(); await page.waitForTimeout(1500);
      log(w, h, kind, 'driver', await page.evaluate(() => { const { match: m } = __tether, p = m.world.players[m.human]; return [p.vehicle >= 0 && m.world.vehicleById(p.vehicle).kind, p.seat]; }), 'buttons', await vis());
    }
    const mm = await page.locator('.minimap canvas').boundingBox(); await page.touchscreen.tap(mm.x + mm.width / 2, mm.y + mm.height / 2); await page.waitForTimeout(600);
    log(w, h, 'tactical open by tapping the minimap', await tac(page), await page.evaluate(() => { const c = document.querySelector('.tac-card'), r = c.getBoundingClientRect(); const x = document.querySelector('.tac-close').getBoundingClientRect(); const cv = c.querySelector('canvas').getBoundingClientRect(); return { card: [r.x, r.y, r.right, r.bottom].map(Math.round), scroll: [c.scrollWidth, c.clientWidth, c.scrollHeight, c.clientHeight], close: [x.x, x.y, x.right, x.bottom].map(Math.round), canvas: [cv.width, cv.height].map(Math.round) }; }));
    const target = await page.evaluate(() => { const c = document.querySelector('.tac-canvas-wrap canvas'); c.scrollIntoView(); const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
    await page.touchscreen.tap(target[0] + target[2] / 2, target[1] + target[3] / 2); await page.waitForTimeout(400);
    log(w, h, 'tap on the middle of the map asks for a drop at', await page.evaluate(() => { const { match: m } = __tether; return m.world.players[m.human].dropPos; }));
    const cdp2 = await page.context().newCDPSession(page);
    await page.tap('[data-tab=frontier]'); await page.waitForTimeout(400); const n = await page.locator('.lat-node[data-map=yard] circle').boundingBox();
    log(w, h, 'frontier node size', n && [n.width, n.height].map(Math.round));
    await cdp2.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: n.x + n.width / 2, y: n.y + n.height / 2, id: 1 }] }); await page.waitForTimeout(120); await cdp2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(1500);
    log(w, h, 'after a 120 ms tap on Refinery Yard: open', await tac(page), 'map', await page.evaluate(() => __tether.match.world.map.id));
    await page.context().close();
  });
}
await browser.close(); await server.close(); process.exit(0);
