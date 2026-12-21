#!/usr/bin/env node
/**
 * Attribute upload audit (`src/webgpu/core/attributeUploads.ts`): bytes a frame three sends for vertex / instance
 * buffers, split into uploads whose data changed and repeats of an unchanged version (three re-sends every
 * `DynamicDrawUsage` buffer on every render call). Counts, not times, so SwiftShader is good enough.
 *
 *   node scripts/attribute-upload-probe.mjs [--page=curbside-city|tether] [--query=tier=phone] [--backend=webgpu|webgl]
 *     [--frames=60] [--port=4396] [--keys=KeyW] [--audit=false]
 *
 * `calls` / `kb` are what three asks for, `repeat*` the unchanged part of it, and `gpu*` what is really written after
 * `installAttributeUploadSkip`. "silent" lists buffers whose array changed without `needsUpdate`: they only ever drew right because of the repeats,
 * so each one is a bug to fix. Run after `npm run build:demo`. Exits 1 when there are any.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const page = args.page ?? 'curbside-city';
const backend = args.backend ?? 'webgpu';
const port = Number(args.port ?? 4396);
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let browser;
let bad = false;
try {
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) {
    try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
  }
  if (!ready) throw new Error('vite preview did not start');
  browser = await launchGpuBrowser();
  const pg = await browser.newPage({ viewport: { width: 640, height: 360 } });
  pg.on('pageerror', (e) => console.error('page error:', e.message));
  const query = `${args.query ?? 'tier=phone'}${backend === 'webgl' ? '&backend=webgl' : ''}`;
  await pg.goto(`http://localhost:${port}/${page}/index.html?${query}`, { timeout: 120_000 });
  const found = await pg.waitForFunction(() => {
    const isR = (o) => !!o && typeof o === 'object' && !!o.backend?.updateAttribute;
    const g = globalThis;
    const t = g.__tether?.renderer;
    const c = [g.curbsideDemo?.pipeline?.renderer, g.__fresnel?.renderer, t, t?.renderer, t?.gl, t?.pipeline?.renderer, ...Object.values(t ?? {})];
    const r = c.find(isR);
    if (r) g.__probeRenderer = r;
    return !!r && (g.__fresnel?.stats?.().frames ?? 100) > 40;
  }, null, { timeout: 400_000, polling: 500 });
  await found.dispose();
  await pg.waitForTimeout(6000);
  if (args.keys) await pg.keyboard.down(args.keys);
  const out = await pg.evaluate(async ([frames, audit]) => {
    const be = globalThis.__probeRenderer.backend;
    const own = Object.hasOwn(be, 'updateAttribute');
    const orig = be.updateAttribute;
    const seen = new WeakMap();
    const silent = new Map();
    const n = { calls: 0, bytes: 0, repeatCalls: 0, repeatBytes: 0 };
    // What reaches the GPU while an attribute update runs.
    let inside = false;
    const gpu = { calls: 0, bytes: 0 };
    const count = (data, offset = 0, size = 0) => {
      if (!inside) return;
      const unit = data.BYTES_PER_ELEMENT ?? 1;
      gpu.calls++;
      gpu.bytes += size ? size * unit : data.byteLength - offset * unit;
    };
    const [sink, method] = be.device ? [be.device.queue, 'writeBuffer'] : [be.gl, 'bufferSubData'];
    const write = sink[method];
    sink[method] = function (...w) { count(...w.slice(2)); return write.apply(sink, w); };
    be.updateAttribute = function (attr) {
      const b = attr.isInterleavedBufferAttribute ? attr.data : attr;
      const a = b.array;
      const r = b.updateRanges;
      const bytes = r.length ? r.reduce((s, x) => s + x.count, 0) * a.BYTES_PER_ELEMENT : a.byteLength;
      n.calls++; n.bytes += bytes;
      const s = seen.get(b);
      if (s && s.version === b.version) {
        n.repeatCalls++; n.repeatBytes += bytes;
        if (audit && s.copy.length === a.length) {
          for (let i = 0; i < a.length; i++) if (a[i] !== s.copy[i] && !(a[i] !== a[i] && s.copy[i] !== s.copy[i])) {
            const k = `${b.constructor.name} ${a.constructor.name}(${a.length}) stride ${b.stride ?? b.itemSize} ${b.name ?? ''}`;
            silent.set(k, (silent.get(k) ?? 0) + 1);
            s.copy.set(a);
            break;
          }
        }
      } else seen.set(b, { version: b.version, copy: audit ? a.slice() : a });
      inside = true;
      try { return orig.call(be, attr); } finally { inside = false; }
    };
    let f = 0;
    await new Promise((res) => { const t = () => (++f >= frames ? res() : requestAnimationFrame(t)); requestAnimationFrame(t); });
    delete sink[method];
    if (own) be.updateAttribute = orig; else delete be.updateAttribute;
    const kb = (x) => +(x / frames / 1024).toFixed(1);
    return { callsPerFrame: +(n.calls / frames).toFixed(1), kbPerFrame: kb(n.bytes), repeatCallsPerFrame: +(n.repeatCalls / frames).toFixed(1), repeatKbPerFrame: kb(n.repeatBytes), gpuCallsPerFrame: +(gpu.calls / frames).toFixed(1), gpuKbPerFrame: kb(gpu.bytes), silent: [...silent] };
  }, [Number(args.frames ?? 60), args.audit !== 'false']);
  console.log(`${page} ${backend} ${query}`, JSON.stringify(out));
  bad = out.silent.length > 0;
} finally {
  await browser?.close();
  stop();
}
process.exit(bad ? 1 : 0);
