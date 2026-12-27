set -e
cat > /tmp/fl.mjs <<'J'
import { createServer } from 'file:///home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
import { launchGpuBrowser } from 'file:///home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const server = await createServer({ configFile: process.cwd() + '/vite.config.ts', logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls.local[0] + 'features/flocks/index.html', browser = await launchGpuBrowser('vulkan');
// Counts what is made on the chip.
const spy = () => {
  const n = globalThis.__made = {};
  const wrap = (proto, names) => { if (proto) for (const k of names) { const f = proto[k]; if (f) proto[k] = function (...a) { n[k] = (n[k] || 0) + 1; return f.apply(this, a); }; } };
  wrap(globalThis.GPUDevice?.prototype, ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync', 'createShaderModule', 'createBuffer', 'createTexture', 'createBindGroup']);
  wrap(globalThis.GPUQueue?.prototype, ['writeBuffer', 'submit']);
  wrap(globalThis.WebGL2RenderingContext?.prototype, ['linkProgram', 'createBuffer', 'createTexture', 'bufferSubData', 'bufferData']);
};
export const open = async (query, more = {}) => {
  const { size = [390, 844], ...rest } = more;
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 0.5, hasTouch: true, ...rest }), page = await context.newPage();
  page.setDefaultTimeout(300000);
  await page.addInitScript(spy);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  const t = Date.now();
  await page.goto(base + '?' + query);
  await page.waitForFunction(() => globalThis.__fresnel || document.querySelector('.ll-failed'), null, { polling: 100 });
  console.log('==', query, JSON.stringify(more), 'opened in', Date.now() - t, 'ms');
  return page;
};
export const stats = (page) => page.evaluate(() => JSON.stringify({ ...globalThis.__fresnel.stats(), made: { ...globalThis.__made } }));
export const end = async () => { await browser.close(); await server.close(); process.exit(0); };
J
cp /tmp/fl.mjs ./fl.mjs
cat > c.mjs <<'J'
import { open, stats, end } from './fl.mjs';
// The compute passes: whole numbers, a real order, the same twice, made pipelines, a second flock let go.
const page = await open('tier=phone&count=9999&still=1&warm=2');
console.log(await stats(page));
console.log(await page.evaluate(async () => {
  const { birds, renderer, fish } = globalThis.__fresnel, F = birds.constructor, out = [];
  const read = async (b) => await renderer.getArrayBufferAsync(b);
  const make = () => new F({ renderer, count: 9999, seed: 4, home: { x: 0, y: 40, z: -90, r: 25 }, ground: () => 0 });
  const mem = () => ({ ...renderer.info.memory });
  out.push('before ' + JSON.stringify(mem()));
  const a = make(), b = make();
  for (const f of [a, b]) await f.warm(6);
  const got = [];
  for (const f of [a, b]) got.push({ place: new Float32Array(await read(f.chip.placeBuffer)), way: new Float32Array(await read(f.chip.wayBuffer)) });
  const bad = (x) => x.reduce((n, v) => n + !Number.isFinite(v), 0);
  out.push('not numbers ' + got.map((g) => bad(g.place) + bad(g.way)));
  let diff = 0; for (let i = 0; i < got[0].place.length; i++) diff += got[0].place[i] !== got[1].place[i];
  out.push('different after 6 s with the same seed ' + diff);
  const buffers = a.chip.buffers, sizes = buffers.map((x) => x.array.constructor.name + x.array.length);
  out.push(sizes.join(' '));
  const ints = buffers.filter((x) => x.array.constructor === Uint32Array), order = new Uint32Array(await read(ints[4])), starts = new Uint32Array(await read(ints[1]));
  const seen = new Uint8Array(9999); for (const i of order) seen[i]++;
  out.push('order a permutation ' + seen.every((n) => n === 1) + ' starts rise ' + starts.every((n, i) => !i || n >= starts[i - 1]) + ' last ' + starts.at(-1) + ' before last ' + starts.at(-2));
  let most = 0; for (let i = 1; i < starts.length; i++) most = Math.max(most, starts[i] - starts[i - 1]);
  let lo = 1e9, hi = 0; for (let i = 0; i < 9999; i++) { const v = Math.hypot(...got[0].way.subarray(i * 4, i * 4 + 3)); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  out.push('most in a square ' + most + ' speeds ' + lo.toFixed(2) + ' to ' + hi.toFixed(2) + ' rules ' + a.rules.slowest.toFixed(2) + ' to ' + a.rules.fastest.toFixed(2));
  // `where` against the mean of the birds near it.
  const w = a.where, p = got[0].place; let sx = 0, sy = 0, sz = 0, n = 0;
  for (let i = 0; i < 9999; i++) if (Math.hypot(p[i * 4] - w.x, p[i * 4 + 1] - w.y, p[i * 4 + 2] - w.z) < 25) { sx += p[i * 4]; sy += p[i * 4 + 1]; sz += p[i * 4 + 2]; n++; }
  out.push('where ' + w.toArray().map((v) => v.toFixed(1)) + ', mean of the ' + n + ' near it ' + [sx / n, sy / n, sz / n].map((v) => v.toFixed(1)));
  out.push('with two more ' + JSON.stringify(mem()));
  a.update(0.3); a.dispose(); b.dispose(); a.update(0.1); a.dispose();
  await new Promise((r) => setTimeout(r, 500));
  out.push('after dispose ' + JSON.stringify(mem()));
  // Extremes: one, two, an odd few; scared from inside; settle and up.
  for (const count of [1, 2, 65, 300]) {
    const f = new F({ renderer, count, seed: 4, home: { x: 0, y: 40, z: -90, r: 25 }, ground: () => 0, perches: Float32Array.from({ length: 30 }, (_, i) => i % 3 === 1 ? 5 : i) });
    await f.warm(2); f.scare(f.where); await f.warm(1); f.settle(); await f.warm(25);
    const v = new Float32Array(await read(f.chip.wayBuffer)); let sit = 0; for (let i = 0; i < count; i++) sit += Math.hypot(v[i * 4], v[i * 4 + 1], v[i * 4 + 2]) < 0.05;
    f.flyUp(); await f.warm(3);
    const pl = new Float32Array(await read(f.chip.placeBuffer)), u = new Float32Array(await read(f.chip.wayBuffer)); let up = 0; for (let i = 0; i < count; i++) up += Math.hypot(u[i * 4], u[i * 4 + 1], u[i * 4 + 2]) > 1;
    out.push(count + ' of them: not numbers ' + (bad(pl) + bad(v) + bad(u)) + ', sitting ' + sit + ', up again ' + up);
    f.dispose();
  }
  return out.join('\n');
}));
await end();
J
timeout 1000 node c.mjs
