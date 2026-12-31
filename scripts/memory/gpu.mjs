// Every WebGPU buffer and texture alive, in bytes, over City -> Port Sterling -> Palmera. Not part of the suite.
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
const route = (process.argv[2] ?? 'city,sterling,palmera').split(','), drive = process.argv[3] !== 'cold';
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await launchGpuBrowser('vulkan');
const page = await browser.newPage({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true });
page.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
await page.addInitScript(() => {
  const live = new Map(), L = (window.__gpu = { tex: 0, buf: 0, lost: 0, top: 0, live });
  const reg = new FinalizationRegistry((id) => { const e = live.get(id); if (e) { L[e.k] -= e.b; L.lost += e.b; live.delete(id); } });
  let n = 0;
  const px = { r8unorm: 1, rg8unorm: 2, rgba8unorm: 4, 'rgba8unorm-srgb': 4, bgra8unorm: 4, rgba16float: 8, r16float: 2, rg16float: 4, rgba32float: 16, r32float: 4, rg32float: 8, depth24plus: 4, 'depth24plus-stencil8': 4, depth32float: 4, rg11b10ufloat: 4, rgb9e5ufloat: 4 };
  const note = (o, k, b, what) => { const id = ++n; live.set(id, { k, b, what, at: performance.now() }); L[k] += b; L.top = Math.max(L.top, L.tex + L.buf); reg.register(o, id); const d = o.destroy; o.destroy = function () { const e = live.get(id); if (e) { L[e.k] -= e.b; live.delete(id); } return d.call(this); }; };
  const P = GPUDevice.prototype, ct = P.createTexture, cb = P.createBuffer;
  P.createTexture = function (d) {
    const t = ct.call(this, d), s = d.size, w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, z = s.depthOrArrayLayers ?? s[2] ?? 1;
    let b = 0; for (let m = 0; m < (d.mipLevelCount ?? 1); m++) b += Math.max(1, w >> m) * Math.max(1, h >> m) * (d.dimension === '3d' ? Math.max(1, z >> m) : z);
    const f = px[d.format] ?? (/^bc|^astc|^etc/.test(d.format) ? 1 : 4);
    note(t, 'tex', b * f * (d.sampleCount ?? 1), `${d.label || '-'} ${d.format} ${w}x${h}x${z} m${d.mipLevelCount ?? 1} s${d.sampleCount ?? 1}`);
    return t;
  };
  P.createBuffer = function (d) { const o = cb.call(this, d); note(o, 'buf', d.size, 'buffer ' + (d.label || '-').replace(/\d+/g, '#').slice(0, 50)); return o; };
});
const cdp = await page.context().newCDPSession(page), mb = (v) => (v / 1048576).toFixed(0);
let heapTop = 0;
async function say(label, gc = true) {
  if (gc) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(400); }
  const h = await cdp.send('Runtime.getHeapUsage'), g = await page.evaluate(() => { const { tex, buf, lost, top } = window.__gpu; window.__gpu.top = tex + buf; return { tex, buf, lost, top }; });
  console.log(`${label}: heap ${mb(h.usedSize)} + arrays ${mb(h.backingStorageSize)} | gpu textures ${mb(g.tex)} buffers ${mb(g.buf)} (peak since last ${mb(g.top)}, never destroyed ${mb(g.lost)}) | all ${mb(h.usedSize + h.backingStorageSize + g.tex + g.buf)} MiB`);
}
async function groups(label) {
  console.log(label, JSON.stringify(await page.evaluate(() => { const m = {}; for (const e of window.__gpu.live.values()) { const k = e.what; (m[k] ??= [0, 0])[0]++; m[k][1] += e.b; } return Object.entries(m).sort((a, b) => b[1][1] - a[1][1]).slice(0, 22).map(([k, [c, b]]) => `${k} ×${c} ${(b / 1048576).toFixed(1)}`); }), null, 1));
}
const settled = async (map) => {
  await page.waitForFunction((m) => window.curbsidePage?.map === m && !window.curbsidePage.switching && window.curbsideDemo?.loop?.isRunning, map, { timeout: 200000, polling: 200 });
  await page.evaluate(() => { window.curbsideDemo.teleport(0, 0); window.curbsidePage.letGo(); });
  await page.waitForFunction(() => !window.curbsidePage.going && !window.curbsidePage.next, null, { timeout: 90000, polling: 200 });
  await page.waitForTimeout(1500);
};
await page.goto(server.resolvedUrls.local[0] + `curbside-city/index.html?map=${route[0]}&play=1&tier=phone&backend=webgpu`, { waitUntil: 'domcontentloaded' });
await settled(route[0]); await say('settled ' + route[0]); if (!drive) { await groups('what'); console.log(JSON.stringify(await page.evaluate(() => {
  const d = window.curbsideDemo, seen = new Set(), by = {}, add = (k, a) => { if (!a?.buffer || seen.has(a.buffer)) return; seen.add(a.buffer); by[k] = (by[k] ?? 0) + a.buffer.byteLength; };
  const img = {};
  d.scene.traverse((o) => { const top = (() => { let p = o; while (p.parent && p.parent !== d.scene) p = p.parent; return p.name || p.type; })(); const g = o.geometry; if (g) for (const [n, a] of [...Object.entries(g.attributes), ['index', g.index]]) if (a) add(`${top} / ${o.name || g.name || o.type} / ${n}`, (a.data ?? a).array); if (o.instanceMatrix) add(`${top} / ${o.name || o.type} / instances`, o.instanceMatrix.array);
    for (const m of [].concat(o.material ?? [])) for (const v of Object.values(m)) if (v?.isTexture) { const i = v.image; if (i && !seen.has(i)) { if (i.data) add('picture data ' + (v.name || m.name), i.data); else { seen.add(i); img[`${i.constructor.name} ${v.name || m.name || ''} ${i.width}x${i.height}`] = (i.width * i.height * 4) / 1048576; } } } });
  const t = (o, q) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 32).map(([k, v]) => k + ' ' + (v / q).toFixed(1));
  return { total: Object.values(by).reduce((a, b) => a + b, 0) / 1048576, arrays: t(by, 1048576), images: t(img, 1) };
}), null, 1)); }
for (const to of drive ? route.slice(1) : []) {
  await page.evaluate((to) => {
    const d = window.curbsideDemo, { xs, zs, ds } = d.crossing.roads.find((r) => r.to === to), k = ds.findIndex((v) => v > -10), len = ds[k] - ds[k - 1], x = (xs[k - 1] - xs[k]) / len, z = (zs[k - 1] - zs[k]) / len;
    window.__hold = setInterval(() => { if (window.curbsidePage.map === to) return clearInterval(window.__hold); if (window.curbsidePage.next?.progress === 1 && !window.__go) return; d.teleport(xs[k] + x * (ds[k] + 10) - 3.2 * z, zs[k] + z * (ds[k] + 10) + 3.2 * x, Math.atan2(x, z)); }, 400);
  }, to);
  const t0 = Date.now(); let last = -1, seen = false;
  while (Date.now() - t0 < 200000) {
    const s = await page.evaluate(() => ({ map: window.curbsidePage.map, p: window.curbsidePage.next?.progress ?? -1, to: window.curbsidePage.next?.map }));
    if (s.map === to) break;
    if (s.p >= last + 0.34) { last = s.p; await say(`  preparing ${s.to} ${s.p.toFixed(2)}`, false); if (s.p >= 0.7) await groups('two towns'); }
    if (s.p === 1 && !seen) { seen = true; await say(`  both whole`); await groups('both'); await page.evaluate(() => { window.__go = 1; const d = window.curbsideDemo; }); await page.keyboard.down('KeyW');
      await page.evaluate((to) => { clearInterval(window.__hold); const d = window.curbsideDemo, { xs, zs, ds } = d.crossing.roads.find((r) => r.to === to), k = ds.findIndex((v) => v > -10), len = ds[k] - ds[k - 1], x = (xs[k - 1] - xs[k]) / len, z = (zs[k - 1] - zs[k]) / len; d.teleport(xs[k] + x * (ds[k] + 10) - 3.2 * z, zs[k] + z * (ds[k] + 10) + 3.2 * x, Math.atan2(x, z)); d.playerPhys.vx = x * 19; d.playerPhys.vz = z * 19; }, to); }
    await page.waitForTimeout(400);
  }
  await page.keyboard.up('KeyW'); await say(`  arrived ${to}`, false); await settled(to); await say('settled ' + to); await page.evaluate(() => { window.__go = 0; });
}
await browser.close(); server.httpServer.close(); process.exit(0);
