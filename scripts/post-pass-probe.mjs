#!/usr/bin/env node
/**
 * Post-pass probe (2026-12-15, OPTIMIZATION_BACKLOG "post chain"): the GPU time of every render pass of a Curbside
 * frame, named after what it draws (the full-screen quads' materials: AO, bloom levels, SMAA, the grade …), so the
 * post chain's cost can be split pass by pass. Run after `npm run build:demo`, on a real GPU (headed Chromium; on a
 * headless box under `Xvfb :97 & DISPLAY=:97`, VK_ICD=/usr/share/vulkan/icd.d/nvidia_icd.json).
 *
 *   node scripts/post-pass-probe.mjs [--port=4396] [--tier=phone|high] [--views=idle,chaseview] [--frames=120]
 *     [--size=1280x720] [--query=…] [--set=aa:off,upscaler:off]   (pipeline settings applied before measuring)
 *     [--split]   (each render call of a pass on its own row: a pass's nested quad renders share its render context)
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const port = Number(args.port ?? 4396);
const tier = args.tier ?? 'phone';
const frames = Number(args.frames ?? 120);
const [W, H] = (args.size ?? '1280x720').split('x').map(Number);
const views = (args.views ?? 'idle,chaseview').split(',');

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
}
if (!ready) { console.error('vite preview did not start'); stop(); process.exit(1); }
const browser = await chromium.launch({
  executablePath: process.env.CHROME || chromium.executablePath(),
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});
try {
  const pg = await browser.newPage({ viewport: { width: W, height: H } });
  await pg.goto(`http://localhost:${port}/curbside-city/index.html?tier=${tier}&fresneldev&gputime${args.query ? `&${args.query}` : ''}`, { timeout: 120_000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300_000, polling: 500 });
  await pg.evaluate(() => {
    const p = curbsideDemo.pipeline, be = p.renderer.backend, info = p.renderer.info.render;
    let rec = null;
    const od = be.draw.bind(be);
    be.draw = (ro, inf) => {
      const t0 = info.triangles;
      const r = od(ro, inf);
      if (rec) {
        const ctx = ro.context;
        let c = rec.get(ctx);
        if (!c) {
          const rt = ctx.renderTarget;
          c = { uids: new Map(), ortho: !!ro.camera.isOrthographicCamera, main: ctx.depthTexture === p.post?.scenePass?.renderTarget?.depthTexture,
            size: `${ctx.width ?? rt?.width ?? '?'}x${ctx.height ?? rt?.height ?? '?'}`, names: new Map(), targets: new Set(), tris: 0, draws: 0, mrt: !!ctx.mrt };
          rec.set(ctx, c);
        }
        // Every render call into this context has its own timestamp (nested quad renders share the context): keep all.
        const tn = ctx.renderTarget?.texture?.name || ctx.renderTarget?.textures?.[0]?.name; if (tn) c.targets.add(tn);
        const o = ro.object, m = ro.material;
        try { const uid = be.get(ctx).timestampUID; if (uid && !c.uids.has(uid)) c.uids.set(uid, `${tn || 'canvas'} ${m?.name || m?.type || ''}`); } catch { /* */ }
        const n = (m?.name || m?.type || '?') + (o.name && o.name !== 'Mesh' ? `/${o.name}` : '');
        c.names.set(n, (c.names.get(n) ?? 0) + 1);
        c.tris += info.triangles - t0; c.draws++;
      }
      return r;
    };
    globalThis.__pp = {
      async run(n, split) {
        const pool = () => be.timestampQueryPool?.render;
        const byKey = new Map();
        const keyOf = new Map();
        const seen = new Set();
        const frames = new Set();
        const harvest = async () => {
          try { await p.renderer.resolveTimestampsAsync('render'); } catch { return; }
          const ts = pool()?.timestamps; if (!ts) return;
          for (const [uid, v] of ts) {
            if (seen.has(uid) || !keyOf.has(uid)) continue;
            seen.add(uid);
            const k = keyOf.get(uid);
            const e = byKey.get(k); e.ms += v;
            frames.add(uid.slice(uid.lastIndexOf(':f')));
          }
        };
        for (let i = 0; i < n; i++) {
          rec = new Map();
          await new Promise((r) => requestAnimationFrame(() => r()));
          let idx = 0;
          for (const c of rec.values()) {
            const kind0 = c.main ? 'SCENE' : c.ortho && c.tris > 100 * c.draws ? 'SHADOW' : c.ortho ? 'quad' : 'pass';
            if (!c.uids.size) { const k = `${String(idx).padStart(2, '0')} ${kind0} ${c.size} [${[...c.names.keys()].slice(0, 3).join(' + ')}] (no GPU timer)`; if (!byKey.has(k)) byKey.set(k, { ms: 0 }); idx++; continue; }
            const kind = c.main ? 'SCENE' : c.ortho && c.tris > 100 * c.draws ? 'SHADOW' : c.ortho ? 'quad' : 'pass';
            const names = [...c.names.keys()].slice(0, 3).join(' + ');
            const k = `${String(idx).padStart(2, '0')} ${kind} ${c.size}${c.mrt ? ' mrt' : ''} [${names}]${c.targets.size ? ` → ${[...c.targets].slice(0, 3).join(' + ')}` : ''}`;
            if (!byKey.has(k)) byKey.set(k, { ms: 0 });
            let j = 0;
            for (const [uid, what] of c.uids) {
              const kk = split && c.uids.size > 1 ? `${k}\n           #${j++} ${what}` : k;
              if (!byKey.has(kk)) byKey.set(kk, { ms: 0 });
              keyOf.set(uid, kk);
            }
            idx++;
          }
          rec = null;
          void harvest();
        }
        await new Promise((r) => setTimeout(r, 400));
        await harvest();
        const f = frames.size || 1;
        const rows = [...byKey].map(([k, v]) => [k, +(v.ms / f).toFixed(3)]);
        const total = rows.reduce((t, r) => t + r[1], 0);
        return { frames: f, total: +total.toFixed(3), rows };
      },
    };
  });
  const base = `const g = curbsideDemo; g.setAutoDemo(false); g.setHeat?.(0); g.setWeather?.('clear'); g.setTime?.(13); const sp = g.spawn;`;
  const V = {
    idle: `${base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot();`,
    fpview: `${base} g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot(); g.setCameraMode('firstPerson');`,
    chaseview: `${base} g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase'); g.setAutoDemo(true);`,
    night: `${base} g.setTime?.(22); g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot();`,
    rain: `${base} g.setWeather?.('rain'); g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase'); g.setAutoDemo(true);`,
  };
  if (args.set) {
    const kv = args.set.split(',').map((x) => x.split(':'));
    await pg.evaluate((kv) => { for (const [k, v] of kv) curbsideDemo.pipeline.set(k, v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v); }, kv);
    // The chain rebuilds (and recompiles) behind the last frame: wait until frames flow again.
    const f0 = await pg.evaluate(() => globalThis.__fresnel.stats().frames);
    await pg.waitForFunction((f0) => globalThis.__fresnel.stats().frames > f0 + 90, f0, { timeout: 300_000, polling: 500 });
  }
  for (const v of views) {
    await pg.evaluate(V[v]);
    await pg.waitForTimeout(3000);
    const r = await pg.evaluate(([n, split]) => __pp.run(n, split), [frames, !!args.split]);
    console.log(`\n=== ${tier} ${v}: ${r.total} ms over ${r.frames} frames`);
    for (const [k, ms] of r.rows) console.log(`  ${ms.toFixed(3).padStart(7)}  ${k}`);
  }
} finally {
  await browser.close();
  stop();
}
