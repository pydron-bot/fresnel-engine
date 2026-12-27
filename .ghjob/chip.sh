set -e; mkdir -p /tmp/scratch
cat > ./open.mjs <<'JJJ'
import { createServer } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
export const W = '/home/runner/work/fresnel-engine/fresnel-engine', out = '/tmp/scratch/';
process.chdir(W);
const server = await createServer({ configFile: W + '/vite.config.ts', logLevel: 'error', cacheDir: out + 'vite', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const base = server.resolvedUrls.local[0] + 'features/flocks/index.html', browser = await launchGpuBrowser('vulkan');
const VIEW = { desk: [{ width: 1440, height: 900 }, false], up: [{ width: 390, height: 844 }, true], side: [{ width: 844, height: 390 }, true] };
export const open = async (view, query, { init = [], scale = 1, ...more } = {}) => {
  const [viewport, touch] = VIEW[view], context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale, ...more }), page = await context.newPage();
  page.setDefaultTimeout(500000);
  for (const f of init) await page.addInitScript(f);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  const t = Date.now();
  await page.goto(base + '?' + query);
  await page.waitForFunction(() => globalThis.__fresnel || document.querySelector('.ll-failed'), null, { polling: 200 });
  console.log('==', view, query, 'open in', Date.now() - t, 'ms');
  await page.waitForTimeout(400);
  return page;
};
export const go = (page, s) => page.evaluate(async (s) => { for (let t = 0; t < s; t += 0.25) { globalThis.__fresnel.run(Math.min(0.25, s - t)); await new Promise((r) => setTimeout(r, 0)); } }, s);
export const end = async () => { await browser.close().catch(() => {}); await server.close(); process.exit(0); };
JJJ
cat > ./chip.mjs <<'JJJ'
import { open, W, end, out } from './open.mjs';
import { writeFileSync } from 'node:fs';
const page = await open('up', 'tier=phone&count=2000&still=1&warm=1', { init: [() => { const l = globalThis.__wgsl = []; const f = GPUDevice.prototype.createShaderModule; GPUDevice.prototype.createShaderModule = function (d) { l.push(d.code); return f.call(this, d); }; }] });
const ws = await page.evaluate(() => globalThis.__wgsl.filter((c) => c.includes('@compute')).slice(0, 11));
ws.forEach((c, i) => writeFileSync(`${out}pass-${i}.wgsl`, c));
console.log(await page.evaluate(async (W) => {
  const { PageFlock } = await import('/@fs' + W + '/src/experimental/flocks/page.ts');
  const { birds, renderer } = globalThis.__fresnel, F = birds.constructor, out = [];
  const read = async (b) => new Float32Array(await renderer.getArrayBufferAsync(b));
  const cmp = async (name, o, acts, n = 40, every = 5) => {
    const f = new F({ renderer, home: { x: 5, y: 40, z: -90, r: 25 }, ground: (x, z) => 3 * Math.sin(x * 0.05) + 3 * Math.cos(z * 0.04), ...o }), p = new PageFlock(f.count, f.rules, f.world.home, o.seed), line = [];
    for (let i = 1; i <= n; i++) {
      acts?.(f, i); f.step(); p.step(f.world);
      if (i % every && i > 2) continue;
      const a = await read(f.chip.placeBuffer), b = await read(f.chip.wayBuffer), d = [], w = []; let waves = 0, bad = 0;
      for (let k = 0; k < f.count; k++) {
        const e = Math.hypot(a[k * 4] - p.place[k * 4], a[k * 4 + 1] - p.place[k * 4 + 1], a[k * 4 + 2] - p.place[k * 4 + 2]);
        d.push(e); w.push(Math.abs(a[k * 4 + 3] - p.place[k * 4 + 3])); waves += Math.abs(b[k * 4 + 3] - p.way[k * 4 + 3]) > 0.02; bad += !Number.isFinite(e);
      }
      d.sort((x, y) => x - y); w.sort((x, y) => x - y);
      line.push(`${i}: med ${d[d.length >> 1].toExponential(1)} p99 ${d[Math.floor(d.length * 0.99)].toExponential(1)} max ${d.at(-1).toExponential(1)} lean99 ${w[Math.floor(w.length * 0.99)].toExponential(1)} waves differ ${waves}${bad ? ' BAD ' + bad : ''}`);
    }
    out.push('## ' + name + ' ' + f.count + '\n  ' + line.join('\n  '));
    f.dispose();
  };
  await cmp('plain', { count: 1777, seed: 7 });
  await cmp('dense', { count: 9000, seed: 12, home: { x: 5, y: 40, z: -90, r: 9 } }, null, 20);
  await cmp('threat+hunt+call', { count: 1500, seed: 3 }, (f, i) => { f.threat(0, { x: 5 + i, y: 40, z: -90 }, 20); if (i > 10) f.hunt({ x: 0, y: 5, z: 3 }, 15); if (i > 20) f.call({ x: 60, y: 10, z: -50 }); if (i === 15) f.scare(f.where); });
  await cmp('things, low', { count: 1500, seed: 3, home: { x: 5, y: 7, z: -90, r: 25 }, things: [{ x: 5, z: -90, r: 6, y0: 0, y1: 30 }, { x: -10, z: -80, r: 3, y0: 0, y1: 12 }] }, null, 60, 10);
  await cmp('fish', { kind: 'sardines', count: 1500, seed: 9, roof: -1, home: { x: 0, y: -4, z: -9, r: 3 } }, null, 60, 10);
  await cmp('settle, up', { count: 700, seed: 2, home: { x: 0, y: 15, z: 0, r: 15 }, perches: Float32Array.from({ length: 1500 }, (_, i) => i % 3 === 1 ? 5 : (i * 7.3) % 30) }, (f, i) => { if (i === 1) f.settle(); if (i === 600) f.flyUp(); }, 660, 60);
  // One step a frame or three at once.
  for (const kind of ['starlings', 'sardines']) {
    const mk = () => new F({ renderer, kind, count: 3001, seed: 21, home: { x: 0, y: 40, z: 0, r: 20 } }), a = mk(), b = mk();
    for (let i = 0; i < 90; i++) { a.step(); if (i % 30 === 0) await read(a.chip.placeBuffer); }
    for (let i = 0; i < 30; i++) { b.step(); b.step(); b.step(); }
    const p = await read(a.chip.placeBuffer), q = await read(b.chip.placeBuffer); let n = 0; p.forEach((v, i) => { n += v !== q[i]; });
    out.push(kind + ' one by one or three at once, numbers that differ: ' + n);
  }
  return out.join('\n');
}, W));
await end();
JJJ
 timeout 1500 node ./chip.mjs
for f in /tmp/scratch/pass-*.wgsl; do echo "#### $f"; cat $f; done
