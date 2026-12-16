#!/usr/bin/env node
/**
 * View culling check (6.17, `InstanceCuller`): Curbside with per-instance frustum culling on and off, on a real GPU.
 * Run after `npm run build:demo` (headed Chromium; on a headless box under `Xvfb :97 & DISPLAY=:97`,
 * VK_ICD=/usr/share/vulkan/icd.d/nvidia_icd.json).
 *
 *   node scripts/view-cull-check.mjs [--port=4361] [--tier=phone] [--backend=webgpu|webgl] [--views=idle,chase,…]
 *     [--frames=240] [--size=1280x720] [--out=DIR]
 *
 * Per view:
 *  - the culler's counters (instances culled, triangles, uploads, CPU ms),
 *  - draws and triangles of the frame (all passes) and the CPU ms of the render call, with culling on / off,
 *  - WebGPU: GPU ms of the camera pass and of all passes, frames alternating on / off (timestamp queries),
 *  - images: time frozen, one shot with culling off and one on; pixels differing by more than 48/255, against
 *    two shots both off (the noise floor: temporal effects).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const port = Number(args.port ?? 4361);
const tier = args.tier ?? 'phone';
const backend = args.backend ?? 'webgpu';
const frames = Number(args.frames ?? 240);
const [W, H] = (args.size ?? '1280x720').split('x').map(Number);
const out = args.out ?? null;
const VIEWS = (args.views ?? 'idle,chase,fpview,hoodview,chaseview').split(',');
if (out) mkdirSync(out, { recursive: true });

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stopPreview = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
}
if (!ready) { console.error('vite preview did not start'); stopPreview(); process.exit(1); }

const browser = await chromium.launch({
  executablePath: process.env.CHROME || chromium.executablePath(),
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu', '--disable-features=Vaapi,VaapiVideoDecoder', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});

/** Installed in the page: alternate culling per frame, collect draws / triangles and GPU time per mode. */
const PAGE = () => {
  const g = globalThis.curbsideDemo;
  const p = g.pipeline;
  const renderer = p.renderer;
  const be = renderer.backend;
  const cull = p.instanceCuller;
  const info = renderer.info.render;
  let ctxs = new Map();
  const origDraw = be.draw.bind(be);
  be.draw = (ro, inf) => {
    const r = origDraw(ro, inf);
    const ctx = ro.context;
    if (!ctxs.has(ctx)) {
      let uid = null;
      try { uid = be.get(ctx).timestampUID ?? null; } catch { /* */ }
      ctxs.set(ctx, { uid, main: !!ctx.depthTexture && ctx.depthTexture === p.post?.scenePass?.renderTarget?.depthTexture });
    }
    return r;
  };
  const modeByFrame = new Map();
  const mainUid = new Set();
  let ab = false;
  let next = true;
  const acc = { on: { draws: 0, tris: 0, n: 0, cpu: 0, stats: [] }, off: { draws: 0, tris: 0, n: 0, cpu: 0 } };
  const origRender = p.render.bind(p);
  p.render = (...a) => {
    ctxs = new Map();
    const mode = ab ? (next ? 'on' : 'off') : null;
    if (mode) cull.enabled = mode === 'on';
    const t0 = performance.now();
    const r = origRender(...a);
    const cpu = performance.now() - t0;
    if (mode) {
      const st = p.stats;
      const m = acc[mode];
      m.draws += st.draws; m.tris += st.triangles; m.n++; m.cpu += cpu;
      if (mode === 'on') m.stats.push({ ...cull.stats });
      for (const c of ctxs.values()) {
        if (!c.uid) continue;
        modeByFrame.set(c.uid.slice(c.uid.lastIndexOf(':f')), mode);
        if (c.main) mainUid.add(c.uid);
      }
      next = !next;
    }
    return r;
  };
  globalThis.__vc = {
    async run(n) {
      for (const k of ['on', 'off']) Object.assign(acc[k], { draws: 0, tris: 0, n: 0, cpu: 0 });
      acc.on.stats = [];
      modeByFrame.clear();
      const gpu = { on: { main: 0, all: 0, f: new Set() }, off: { main: 0, all: 0, f: new Set() } };
      const pool = () => be.timestampQueryPool?.render;
      const seen = new Set();
      const harvest = async () => {
        if (!pool()) return;
        try { await renderer.resolveTimestampsAsync('render'); } catch { return; }
        const ts = pool()?.timestamps;
        if (!ts) return;
        for (const [uid, v] of ts) {
          if (seen.has(uid)) continue;
          const f = uid.slice(uid.lastIndexOf(':f'));
          const mode = modeByFrame.get(f);
          if (!mode) continue;
          seen.add(uid);
          gpu[mode].all += v;
          gpu[mode].f.add(f);
          if (mainUid.has(uid)) gpu[mode].main += v;
        }
      };
      await harvest();
      ab = true;
      for (let i = 0; i < n; i++) {
        await new Promise((r) => requestAnimationFrame(() => r()));
        void harvest();
      }
      ab = false;
      cull.enabled = true;
      await new Promise((r) => setTimeout(r, 300));
      await harvest();
      const avg = (m) => ({ draws: +(acc[m].draws / acc[m].n).toFixed(1), tris: Math.round(acc[m].tris / acc[m].n), renderCpuMs: +(acc[m].cpu / acc[m].n).toFixed(3) });
      const s = acc.on.stats;
      const mean = (k) => +(s.reduce((t, x) => t + x[k], 0) / Math.max(1, s.length)).toFixed(3);
      const g2 = (m) => {
        const f = gpu[m].f.size;
        return f ? { main: +(gpu[m].main / f).toFixed(3), all: +(gpu[m].all / f).toFixed(3), frames: f } : null;
      };
      return {
        on: avg('on'), off: avg('off'), gpuOn: g2('on'), gpuOff: g2('off'),
        culler: { batches: mean('batches'), instances: mean('instances'), culled: mean('culled'), trianglesCulled: Math.round(mean('trianglesCulled')), uploadsPerFrame: mean('uploads'), cpuMs: mean('cpuMs'), cpuMsMax: +Math.max(0, ...s.map((x) => x.cpuMs)).toFixed(3) },
      };
    },
    /** Culling on / off for the next frames (for the image shots). */
    set(on) { cull.enabled = on; },
    registered() { return cull.registered.map((m) => `${m.name || (Array.isArray(m.material) ? '' : m.material.name) || 'unnamed'}:${m.count}/${m.instanceMatrix.count}`); },
  };
  return { backend: p.backendName, tier: p.tier, timestamps: !!be.trackTimestamp };
};

const report = { tier, backend, size: `${W}x${H}`, views: {} };
const errors = [];
try {
  const pg = await browser.newPage({ viewport: { width: W, height: H } });
  pg.on('pageerror', (e) => errors.push(`pageerror: ${e.message.split('\n')[0]}`));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  const q = `tier=${tier}&fresneldev${backend === 'webgpu' ? '&gputime' : '&backend=webgl'}`;
  await pg.goto(`http://localhost:${port}/curbside-city/index.html?${q}`, { timeout: 120_000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300_000, polling: 500 });
  report.info = await pg.evaluate(PAGE);
  console.log('info', JSON.stringify(report.info));

  const base = `const g = curbsideDemo; g.setAutoDemo(false); g.setHeat?.(0); g.setWeather?.('clear'); g.setTime?.(13); const sp = g.spawn;`;
  const onFoot = `if (!g.onFoot) g.toggleOnFoot();`;
  const inCar = `if (g.onFoot) g.toggleOnFoot();`;
  const views = {
    idle: `${base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); ${onFoot}`,
    chase: `${base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); ${inCar} g.setAutoDemo(true); g.setHeat(3);`,
    fpview: `${base} g.teleport(sp.x, sp.z); ${onFoot} g.setCameraMode('firstPerson');`,
    hoodview: `${base} g.teleport(sp.x, sp.z); ${inCar} g.setCameraMode('firstPerson'); g.setAutoDemo(true);`,
    chaseview: `${base} g.teleport(sp.x, sp.z); ${inCar} g.setCameraMode('chase'); g.setAutoDemo(true);`,
    edge: `${base} g.teleport(g.mapEdge.x, g.mapEdge.z); ${onFoot} g.setCameraMode('firstPerson');`,
  };
  for (const name of VIEWS) {
    if (!views[name]) { console.log(`unknown view ${name}`); continue; }
    await pg.evaluate(views[name]);
    await pg.waitForTimeout(3000);
    const r = await pg.evaluate((n) => __vc.run(n), frames);
    // Images: time frozen (every frame gets the same timestamp: dt 0, the world holds still), the page's UI hidden,
    // shots off / off / on.
    await pg.evaluate(() => {
      const g = curbsideDemo;
      g.setAutoDemo(false);
      const t = performance.now();
      const raf = window.requestAnimationFrame.bind(window);
      const now = performance.now.bind(performance);
      globalThis.__vcThaw = () => { window.requestAnimationFrame = raf; performance.now = now; };
      window.requestAnimationFrame = (cb) => raf(() => cb(t));
      performance.now = () => t;
    });
    await pg.waitForTimeout(600);
    await pg.evaluate(() => {
      const c = curbsideDemo.pipeline.renderer.domElement;
      for (const el of document.body.querySelectorAll('*')) if (!el.contains(c)) el.style.visibility = 'hidden';
    });
    const shot = async (on) => {
      await pg.evaluate((v) => __vc.set(v), on);
      await pg.waitForTimeout(500);
      return pg.screenshot();
    };
    const offA = await shot(false);
    const offB = await shot(false);
    const onA = await shot(true);
    r.pixels = await pg.evaluate(async ([a, b, c]) => {
      const load = async (b64) => { const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode(); const cv = new OffscreenCanvas(im.width, im.height); const x = cv.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
      const [A, B, C] = await Promise.all([load(a), load(b), load(c)]);
      const diff = (P, Q) => { let n = 0; for (let i = 0; i < P.length; i += 4) if (Math.abs(P[i] - Q[i]) > 48 || Math.abs(P[i + 1] - Q[i + 1]) > 48 || Math.abs(P[i + 2] - Q[i + 2]) > 48) n++; return +(100 * n / (P.length / 4)).toFixed(3); };
      return { noiseOffOff: diff(A, B), offOn: diff(B, C) };
    }, [offA.toString('base64'), offB.toString('base64'), onA.toString('base64')]);
    if (out) { writeFileSync(`${out}/${name}-off.png`, offB); writeFileSync(`${out}/${name}-on.png`, onA); }
    await pg.evaluate(() => { for (const el of document.body.querySelectorAll('*')) el.style.visibility = ''; globalThis.__vcThaw(); });
    await pg.waitForTimeout(400);
    report.views[name] = r;
    console.log(`\n${name}: ${JSON.stringify(r)}`);
  }
  report.registered = await pg.evaluate(() => __vc.registered());
  report.errors = errors.slice(0, 20);
} finally {
  await browser.close();
  stopPreview();
}
console.log('\nregistered', report.registered?.length, JSON.stringify(report.registered?.slice(0, 60)));
console.log('errors', JSON.stringify(report.errors ?? errors));
if (out) writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
