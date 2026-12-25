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

  for (const [n, x, y] of [['8 px below pause', P.x, P.b + 8], ['30 px below pause', P.x, P.b + 30], ['mid stick', 185, 250]]) for (const d of [10, 14, 18, 40]) {
    await hud(); const el = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return (e.id || e.className); }, [x, y]);
    await send('touchStart', [T(x, y)]); for (let k = 1; k <= 3; k++) await send('touchMove', [T(x, y + d * k / 3)]);
    const now = await out(); await wait(300); const later = await out(); const act = await page.evaluate(() => document.querySelector('.stick-base').className); await up(x, y + d); console.log(`${n} on ${el}: push ${d}: now ${JSON.stringify(now)} 300 ms later ${JSON.stringify(later)} ${act}; pressed ${await taps()}; after ${JSON.stringify(await out())}`); }
  // on foot
  await hud('foot'); for (const d of [10, 14, 18]) { await send('touchStart', [T(P.x, P.b + 8)]); for (let k = 1; k <= 3; k++) await send('touchMove', [T(P.x, P.b + 8 + d * k / 3)]); const now = await out(); await wait(1500); await up(P.x, P.b + 8 + d); console.log(`foot, 8 px below pause, push ${d}, 1.5 s: ${JSON.stringify(now)} pressed ${await taps()}`); }
} finally { await browser.close(); await server.close(); }
PROBE
node scripts/_probe.mjs
