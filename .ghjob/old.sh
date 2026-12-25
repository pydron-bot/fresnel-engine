set -e
git checkout a9fd928 -- src examples
cat > scripts/_probe.mjs <<'PROBE'
import { createRequire } from 'node:module';
const root = '/home/runner/work/fresnel-engine/fresnel-engine';
const req = createRequire(root + '/package.json');
const { chromium } = req('playwright');
const { createServer } = await import(root + '/node_modules/vite/dist/node/index.js');
const server = await createServer({ configFile: false, root, logLevel: 'error', 
  optimizeDeps: { entries: ['scripts/curbside-screens/index.html'] }, define: { 'import.meta.env.VITE_APP_VERSION': '"9.0.0"' },
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const browser = await chromium.launch();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 393 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.addInitScript(() => {
    window.block = false; window.log = [];
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture', 'touchend', 'touchcancel']) window.addEventListener(t, (e) => { if (window.block) e.stopImmediatePropagation(); }, { capture: true });
    for (const t of ['pointercancel', 'click']) window.addEventListener(t, (e) => window.log.push(t + (e.isTrusted ? '' : '*')), { capture: true });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/curbside-screens/index.html?device=touch`);
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 120000 });
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const T = (x, y, id = 1) => ({ id, x: Math.round(x), y: Math.round(y) });
  const settle = () => page.evaluate(async () => { await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === 1).map((a) => a.finish())); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
  const hud = async (mode = 'car') => { await page.evaluate((mode) => {
    for (const [k, v] of [['l', 59], ['r', 59], ['b', 21]]) document.documentElement.style.setProperty('--safe-' + k, v + 'px');
    document.querySelectorAll('.ui-overlay').forEach((o) => { o.hidden = true; });
    const s = window.screens; s.show(mode === 'foot' ? 'hud-foot' : 'hud-car'); document.body.dataset.foot = mode === 'foot' ? '1' : '0'; s.pad.setLeftHanded(false); s.freshInsets(); window.dispatchEvent(new Event('resize')); s.taps.length = 0; window.log.length = 0; }, mode); await settle(); };
  const box = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  const taps = () => page.evaluate(() => window.screens.taps.splice(0).map((t) => t.split(' ')[0]).join('+') || '-');
  const out = () => page.evaluate(() => ({ x: +window.screens.out.moveX.toFixed(2), y: +window.screens.out.moveY.toFixed(2) }));
  const drag = async (x, y, dx, dy, ms = 60, steps = 4) => { await send('touchStart', [T(x, y)]); for (let k = 1; k <= steps; k++) { if (dx || dy) await send('touchMove', [T(x + dx * k / steps, y + dy * k / steps)]); } if (ms) await wait(ms); };
  const up = (x, y) => send('touchEnd', [T(x, y)]);
  await hud();
  const P = await box('.hud-pause'), V = await box('#view-btn'), M = await box('#map-btn');
  console.log('A. thumb set down 8 px below pause, small push, held, lifted (car and stick area before)');
  for (const [dy, ms] of [[0, 3000], [12, 3000], [18, 1500], [18, 400]]) { await drag(P.x, P.b + 8, 0, dy, ms); const o = await out(); await up(P.x, P.b + 8 + dy); console.log(`   push ${dy} px for ${ms} ms: stick ${JSON.stringify(o)} pressed ${await taps()}`); }
  console.log('B. down beside, rolls ONTO the button, lifted on it');
  for (const [n, x, y, dx, dy] of [['pause from 10 px below', P.x, P.b + 10, 0, -22], ['pause from 10 px below', P.x, P.b + 10, 0, -30], ['pause from 10 px right', P.r + 10, P.y, -24, 0], ['view from 10 px left', V.l - 10, V.y, 24, 0], ['map from 10 px right', M.r + 10, M.y, -26, 0]]) { await drag(x, y, dx, dy, 60); await up(x + dx, y + dy); console.log(`   ${n}, ${Math.hypot(dx, dy)} px towards it: pressed ${await taps()}`); }
  console.log('C. a finger from the very top edge, taken by the system before it moved');
  for (const [n, b] of [['view', V], ['map', M]]) for (const y of [1, 3]) { await send('touchStart', [T(b.x, y)]); await wait(70); await send('touchMove', [T(b.x, y + 5)]); await send('touchCancel', []); await wait(20); console.log(`   over ${n} at y=${y}: pressed ${await taps()}`); }
  console.log('E. button hidden under the finger');
  await send('touchStart', [T(M.x, M.y)]); await page.evaluate(() => { document.getElementById('map-btn').style.visibility = 'hidden'; }); await wait(50); await up(M.x, M.y); console.log('   pressed', await taps()); await page.evaluate(() => { document.getElementById('map-btn').style.visibility = ''; });
  console.log('F. release lost (as iOS does): does the button stay lit, does the stick stay held?');
  await send('touchStart', [T(P.x, P.y)]); await page.evaluate(() => { window.block = true; }); await up(P.x, P.y); await page.evaluate(() => { window.block = false; }); await wait(400);
  await send('touchStart', [T(500, 250)]); await up(500, 250); await wait(200);
  console.log('   pause class:', await page.evaluate(() => document.querySelector('.hud-pause').className), await taps());
  await send('touchStart', [T(P.x, P.y)]); await up(P.x, P.y); await wait(200); console.log('   after another press:', await page.evaluate(() => document.querySelector('.hud-pause').className), await taps());
  await drag(P.x, P.b + 9, 0, 60, 50); console.log('   passed on, stick', JSON.stringify(await out())); await page.evaluate(() => { window.block = true; }); await up(P.x, P.b + 69); await page.evaluate(() => { window.block = false; }); await send('touchStart', [T(500, 250)]); await up(500, 250); console.log('   its release lost, after another touch', JSON.stringify(await out()), await taps());
  console.log('H. two fingers');
  await send('touchStart', [T(V.x, V.y, 1)]); await send('touchStart', [T(V.x, V.y, 1), T(P.x, P.y, 2)]); await send('touchEnd', [T(V.x, V.y, 1)]); await send('touchEnd', []); console.log('   view down, pause down, one up, other up:', await taps());
  console.log('L. mouse, keyboard, script');
  await page.mouse.click(V.x, V.y); console.log('   mouse', await taps()); await page.mouse.move(400, 200); await page.mouse.down(); await page.mouse.up();
  await send('touchStart', [T(V.x, V.y)]); await up(V.x, V.y); await page.focus('#view-btn'); await page.keyboard.press('Enter'); console.log('   touch then Enter', await taps());
  await page.evaluate(() => document.querySelector('.hud-pause').click()); console.log('   click()', await taps());
  console.log('G. pause opens the pause menu under the same finger');
  for (const ms of [0, 60, 700]) { await hud(); await page.evaluate(() => { const s = window.screens; s.activated.length = 0; const push = Array.prototype.push; s.taps.push = function (...a) { s.show('pause'); return push.apply(this, a); }; });
    await drag(P.x, P.y, 0, 0, ms); await up(P.x, P.y); await wait(500); console.log(`   held ${ms}: taps ${await taps()} activated ${await page.evaluate(() => window.screens.activated.length)} log ${await page.evaluate(() => window.log.join(','))}`); }
  await page.evaluate(() => { delete window.screens.taps.push; });
  console.log('D. menus: a roll up or down on every button (nothing to scroll = list none)');
  for (const screen of ['pause', 'settings', 'shop', 'title', 'town', 'world', 'results']) {
    const open = async () => { await page.evaluate((s) => { document.querySelectorAll('.ui-overlay').forEach((o) => { o.hidden = true; }); window.screens.show(s); document.querySelectorAll('.ui-overlay *').forEach((o) => { o.scrollTop = 0; }); }, screen); await settle(); };
    await open();
    const bs = await page.evaluate(() => { const sp = (el) => { for (let c = el.parentElement; c; c = c.parentElement) { const o = getComputedStyle(c).overflowY; if ((o === 'auto' || o === 'scroll') && c.scrollHeight > c.clientHeight + 2) return true; } return false; };
      window.bs = () => [...document.querySelectorAll('.ui-overlay:not([hidden]) button')].filter((el) => { if (el.disabled || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false; const b = el.getBoundingClientRect(); const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return b.top >= 0 && b.bottom <= innerHeight && at && el.contains(at); });
      return window.bs().map((el) => ({ n: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 18), h: Math.round(el.getBoundingClientRect().height), list: sp(el), ta: getComputedStyle(el).touchAction })); });
    const seen = {};
    for (let i = 0; i < Math.min(bs.length, 9); i++) for (const dy of [12, 17, 20, 26, -20]) {
      await open(); const b = await page.evaluate((i) => { const el = window.bs()[i]; if (!el) return null; window.screens.activated.length = 0; window.log.length = 0; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, i); if (!b) continue;
      await drag(b.x, b.y, 0, dy, 40); await up(b.x, b.y + dy); await wait(20);
      const r = await page.evaluate(() => ({ a: window.screens.activated.length, l: window.log.join(',') }));
      const k = `${bs[i].list ? 'in a list' : 'no list'} ${bs[i].ta} dy ${dy}`; (seen[k] ??= []).push(`${r.a}${r.l.includes('pointercancel') ? 'c' : ''}`);
    }
    console.log('  ', screen, bs.length, 'buttons'); for (const [k, v] of Object.entries(seen)) console.log('      ', k, v.join(' '));
  }
  console.log('K. counts after scrolling lists: what the report lists first');
  const top = await page.evaluate(async () => { const m = await import('/src/ui/tap.ts'); const lost = (t) => Object.values(t.lost).reduce((a, b) => a + b, 0); return (m.tapCounts?.() ?? []).sort((a, b) => lost(b) - lost(a)).map((t) => `${t.control} ${t.pressed} ${JSON.stringify(t.lost)}`); });
  top.forEach((t, i) => console.log(`   ${i + 1}. ${t}`));
} finally { await browser.close(); await server.close(); }
PROBE
node scripts/_probe.mjs
