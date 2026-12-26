// The joints of Palmera's long bridge under a moving camera. node bridge.mjs <old|new|none> <webgl|webgpu> <tier> <outdir>; run from the checkout.
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const root = process.cwd() + '/';
const { createServer } = await import(pathToFileURL(createRequire(root + 'x.js').resolve('vite').replace(/index\.cjs$/, 'dist/node/index.js')));
const { launchGpuBrowser } = await import(pathToFileURL(root + 'scripts/headless-gpu.mjs'));
const [variant, backend, tier, out] = process.argv.slice(2), phone = tier === 'phone', want = { old: 0.02, new: 0.034, none: -0.5, dark: 0.034, now: 0 }[variant];
mkdirSync(out, { recursive: true });
const swap = { name: 'joint', enforce: 'pre', transform(c, id) { if (variant !== 'now' && id.includes('curbside-city/causeways.ts')) { const n = c.replace('DECK_Y + 0.034;', `DECK_Y + ${want};`); if (!n.includes(`DECK_Y + ${want};`)) throw new Error('joint not found'); return variant === 'dark' ? n.replace('[[-0.17, -0.06, STEEL], [-0.06, 0.06, DARK], [0.06, 0.17, STEEL]]', '[[-0.17, -0.06, DARK], [-0.06, 0.06, DARK], [0.06, 0.17, DARK]]') : n; } } };
const server = await createServer({ configFile: root + 'vite.config.ts', plugins: [swap], cacheDir: process.env.LENS_CACHE, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const page = await browser.newPage(phone ? { isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
page.setDefaultTimeout(1200000);
page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=palmera&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=${tier}&backend=${backend}`);
await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
await page.evaluate(() => {
  const d = window.curbsideDemo, w = (window.W = { cam: null });
  window.F = async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
  const own = d.camRig.update.bind(d.camRig), lift = (x, z) => d.lift?.at(x, z) ?? 0, carry = d.lift?.carry.bind(d.lift);
  const place = (c) => { if (!w.cam) return false; const [ex, ey, ez, tx, ty, tz] = w.cam; c.position.set(ex, lift(ex, ez) + ey, ez); c.lookAt(tx, lift(tx, tz) + ty, tz); c.updateMatrixWorld(); return true; };
  w.lift = lift;
  d.camRig.update = (...a) => { own(...a); place(d.camera); };
  if (carry) d.lift.carry = (c, up) => { if (!place(c)) carry(c, up); };
});
const info = await page.evaluate(() => {
  const d = curbsideDemo, plan = d.causeways.plan;
  const b = plan.bridges.filter((b) => !b.plain).sort((a, b) => b.joints.length - a.joints.length)[0]; W.b = b;
  // The straightest run of six joints.
  let best = 0, at = 0; for (let i = 0; i + 6 < b.joints.length; i++) { const p = b.joints[i], q = b.joints[i + 6], k = p.tx * q.tx + p.tz * q.tz; if (k > best) { best = k; at = i; } }
  W.at = at; return { bridges: plan.bridges.map((b) => [b.plain, b.joints.length, b.width]), at, best, first: b.joints[at], lift: !!d.lift, heights: b.joints.slice(at, at + 7).map((j) => +(d.lift?.height(j.x, j.z) ?? 0).toFixed(2)), near: d.camera.near, far: d.camera.far };
});
console.log('INFO', variant, backend, tier, JSON.stringify(info));
const hours = (process.env.HOURS ?? '13').split(',').map(Number);
for (const hour of hours) for (const [view, eye, fwd] of [['driver', 1.25, 0], ['chase', 2.9, 0]]) {
  const res = await page.evaluate(async ({ hour, eye }) => {
    const d = curbsideDemo, l = d.loop, J = W.b.joints, j0 = J[W.at], w = W;
    l.start?.(); d.setWeather('clear'); d.setTime(hour); w.cam = null;
    const sgn = Math.sign((J[W.at + 1].x - j0.x) * j0.tx + (J[W.at + 1].z - j0.z) * j0.tz) || 1, tx = j0.tx * sgn, tz = j0.tz * sgn;
    d.teleport(j0.x - tx * 34, j0.z - tz * 34, Math.atan2(tx, tz)); await F(20);
    // The road clear of traffic.
    for (const a of d.traffic.agents) if (Math.hypot(a.x - j0.x, a.z - j0.z) < 260) { a.x += 3000; if (a.sim) a.sim.x += 3000; }
    await F(4); l.stop(); l.timeScale = 0.0001;
    const cv = d.pipeline.renderer.domElement, g = document.createElement('canvas'); g.width = cv.width; g.height = cv.height; const c = g.getContext('2d', { willReadFrequently: true });
    w.g = g; w.pics = [];
    const lum = (D, x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= g.width || y >= g.height) return NaN; const i = (y * g.width + x) * 4; return (0.2126 * D[i] + 0.7152 * D[i + 1] + 0.0722 * D[i + 2]) / 255; };
    const V = d.camera.position.clone(), proj = (x, y, z) => { V.set(x, w.lift(x, z) + y, z).project(d.camera); return [(V.x * 0.5 + 0.5) * g.width, (0.5 - V.y * 0.5) * g.height, V.z]; };
    let t = (w.t ??= performance.now() + 1e6); l.lastMs = t; const N = 48, rows = [];
    for (let f = -6; f < N; f++) {
      const s = -22 + (f * 25) / 60; // 90 km/h
      const ex = j0.x + tx * s + tz * 1.8, ez = j0.z + tz * s - tx * 1.8;
      w.cam = [ex, eye, ez, ex + tx * 30, eye > 2 ? 1.1 : 1.1, ez + tz * 30];
      t += 1000 / 60; w.t = t; l.step(t); c.drawImage(cv, 0, 0);
      if (f < 0) { await new Promise((r) => setTimeout(r)); continue; }
      const D = c.getImageData(0, 0, g.width, g.height).data;
      for (let k = 0; k < 6; k++) {
        const j = J[W.at + k], far = Math.hypot(j.x - ex, j.z - ez), ahead = (j.x - ex) * tx + (j.z - ez) * tz; if (ahead < 4) continue;
        const half = W.b.width / 2 * 0.82, v = [];
        for (let a = -10; a <= 10; a++) {
          const x = j.x - j.tz * half * a / 10, z = j.z + j.tx * half * a / 10, p = proj(x, 0.084, z); if (p[2] > 1 || p[0] < 2 || p[0] > g.width - 3 || p[1] > g.height - 3) { v.push(null); continue; }
          let m = -1, lo = 2; for (const o of [-1, 0, 1]) { const q = lum(D, p[0], p[1] + o); m = Math.max(m, q); lo = Math.min(lo, q); }
          const q0 = proj(x + tx * 1.1, 0.072, z + tz * 1.1), q1 = proj(x - tx * 1.1, 0.072, z - tz * 1.1), r = [lum(D, q0[0], Math.min(q0[1], p[1] - 3)), lum(D, q1[0], Math.max(q1[1], p[1] + 3))];
          { const road = (r[0] + r[1]) / 2, up = m - road, down = lo - road; v.push(+(up > -down ? up : down).toFixed(3)); }
        }
        rows.push({ f, k, far: +far.toFixed(1), v });
      }
      if (f % 4 === 0 || (f >= 20 && f < 28)) { const u = document.createElement('canvas'), y0 = Math.round(g.height * 0.4), h = Math.round(g.height * 0.42); u.width = g.width; u.height = h; u.getContext('2d').drawImage(g, 0, -y0); w.pics.push([f, u.toDataURL('image/jpeg', 0.92)]); }
      await new Promise((r) => setTimeout(r));
    }
    l.timeScale = 1; l.start(); return { rows, pics: w.pics, size: [g.width, g.height] };
  }, { hour, eye });
  for (const [f, u] of res.pics) writeFileSync(`${out}/br-${backend}-${tier}-${hour}-${view}-${String(f).padStart(2, '0')}-${variant}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
  // By distance: how bright the line stands out of the road, how patchy it is across the road, and how much each spot changes from a frame to the next.
  const bins = {}; const by = new Map(res.rows.map((r) => [`${r.f},${r.k}`, r]));
  for (const r of res.rows) { const b = (bins[r.far < 10 ? '04-10' : r.far < 20 ? '10-20' : r.far < 40 ? '20-40' : r.far < 70 ? '40-70' : '70+'] ??= { n: 0, mean: 0, on: 0, change: 0, flips: 0, m: 0 }); const p = by.get(`${r.f - 1},${r.k}`);
    r.v.forEach((v, i) => { if (v === null || Number.isNaN(v)) return; b.n++; b.mean += v; if (Math.abs(v) > 0.08) b.on++; const o = p?.v[i]; if (o != null && !Number.isNaN(o)) { b.m++; b.change += Math.abs(v - o); if (Math.abs(v) > 0.08 !== Math.abs(o) > 0.08) b.flips++; } }); }
  for (const [k, b] of Object.entries(bins).sort()) console.log('BIN', variant, backend, tier, hour, view, res.size.join('x'), k, 'm: stands out', (b.mean / b.n).toFixed(3), 'on', ((100 * b.on) / b.n).toFixed(1) + '%', 'change/frame', (b.change / b.m).toFixed(4), 'flips/frame', ((100 * b.flips) / b.m).toFixed(1) + '%', 'n', b.n);
}
await browser.close(); await server.close(); process.exit(0);
