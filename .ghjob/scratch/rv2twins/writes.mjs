import { spawn } from 'node:child_process';
const [root, dist, backend, map, tier] = process.argv.slice(2);
const { launchGpuBrowser } = await import(`${root}/scripts/headless-gpu.mjs`);
const port = 4900 + Math.floor(Math.random() * 90);
const p = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--outDir', dist], { cwd: root, stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch {} await sleep(300); }
const b = await launchGpuBrowser('vulkan');
const pg = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage();
pg.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
pg.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 200)); });
await pg.addInitScript(() => {
  const c = globalThis.__w = { log: [], cur: null };
  const fresh = () => ({ writes: 0, bytes: 0, bufs: new Set(), small: 0, sizes: {}, binds: 0, setBG: 0 });
  c.cur = fresh();
  const hit = (buf, n) => { c.cur.writes++; c.cur.bytes += n; c.cur.bufs.add(buf); c.cur.sizes[n] = (c.cur.sizes[n] ?? 0) + 1; };
  if (globalThis.GPUQueue) {
    const w = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function (buf, off, data, o, size) { if (buf.usage & GPUBufferUsage.UNIFORM) hit(buf, size ? size * (data.BYTES_PER_ELEMENT ?? 1) : data.byteLength); return w.apply(this, arguments); };
    const s = GPURenderPassEncoder.prototype.setBindGroup;
    GPURenderPassEncoder.prototype.setBindGroup = function () { c.cur.setBG++; return s.apply(this, arguments); };
  }
  const G = WebGL2RenderingContext.prototype;
  let bound = null;
  const bb = G.bindBuffer; G.bindBuffer = function (t, x) { if (t === 35345) bound = x; return bb.apply(this, arguments); };
  const bbb = G.bindBufferBase; G.bindBufferBase = function (t, i, x) { if (t === 35345) { bound = x; c.cur.setBG++; } return bbb.apply(this, arguments); };
  for (const k of ['bufferData', 'bufferSubData']) { const f = G[k]; G[k] = function (t, a, d) { if (t === 35345) { const x = k === 'bufferData' ? a : d; hit(bound, typeof x === 'number' ? x : x.byteLength); } return f.apply(this, arguments); }; }
  const tick = () => { const x = c.cur; if (x.writes) { c.log.push({ writes: x.writes, bytes: x.bytes, bufs: x.bufs.size, setBG: x.setBG, sizes: x.sizes }); if (c.log.length > 400) c.log.shift(); } c.cur = fresh(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
await pg.goto(`http://localhost:${port}/curbside-city/index.html?bench=idle&benchQuick&tier=${tier}&map=${map}${backend === 'webgl' ? '&backend=webgl' : ''}`, { timeout: 120000 });
const t0 = Date.now();
while (Date.now() - t0 < 900000) { if (await pg.evaluate(() => globalThis.__fresnel?.bench?.done).catch(() => 0)) break; await sleep(1000); }
const r = await pg.evaluate(() => ({ log: globalThis.__w.log.slice(-45, -5), d: globalThis.__fresnel.bench.report?.scenarios?.[0]?.draws }));
const med = (k) => r.log.map((x) => x[k]).sort((a, b) => a - b)[r.log.length >> 1];
const last = r.log.find((x) => x.writes === med('writes'));
console.log(`RESULT ${dist} ${backend} ${map} ${tier}: per frame (median of ${r.log.length}) uniform writes ${med('writes')}, bytes ${med('bytes')}, buffers ${med('bufs')}, bind-group sets ${med('setBG')}; draws ${JSON.stringify(r.d)}; sizes ${JSON.stringify(last?.sizes)}`);
await b.close(); try { process.kill(-p.pid); } catch {}
process.exit(0);
