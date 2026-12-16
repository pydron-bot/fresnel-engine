#!/usr/bin/env node
/**
 * Shadow probe (2026-12-15, OPTIMIZATION_BACKLOG item 2): what draws into Curbside's sun shadow map, and the GPU time
 * of each kind of pass: the shadow map, the camera pass, and the post chain's full-screen quads (also orthographic:
 * counting every orthographic pass as "shadows" is how the backlog first over-estimated them at ~1.2 ms).
 * Run after `npm run build:demo`, on a real GPU (headed Chromium; under `Xvfb :97 & DISPLAY=:97` on a headless box).
 *
 *   node scripts/shadow-probe.mjs [--port=4393] [--tier=phone|high] [--views=idle,fpview,chaseview]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : 'true']; }));
const port = Number(args.port ?? 4393);
const tier = args.tier ?? 'phone';
const views = (args.views ?? 'idle,fpview,chaseview').split(',');
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch {} };
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://localhost:${port}/index.html`)).ok) break; } catch {} await sleep(200); }
const browser = await chromium.launch({ headless: false, env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
try {
  const pg = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await pg.goto(`http://localhost:${port}/curbside-city/index.html?tier=${tier}&fresneldev&gputime`, { timeout: 120000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300000, polling: 500 });
  await pg.evaluate(() => {
    const g = curbsideDemo, p = g.pipeline, be = p.renderer.backend, info = p.renderer.info.render;
    let rec = null;
    const od = be.draw.bind(be);
    be.draw = (ro, inf) => {
      const t0 = info.triangles, d0 = info.drawCalls;
      const r = od(ro, inf);
      if (rec) {
        const ctx = ro.context;
        let c = rec.get(ctx);
        if (!c) { let uid = null; try { uid = be.get(ctx).timestampUID ?? null; } catch {} c = { uid, ortho: !!ro.camera.isOrthographicCamera, main: ctx.depthTexture === p.post?.scenePass?.renderTarget?.depthTexture, objs: new Map(), tris: 0, draws: 0 }; rec.set(ctx, c); }
        const o = ro.object; const key = o;
        const e = c.objs.get(key) ?? { name: o.name || (Array.isArray(o.material) ? '' : o.material?.name) || o.type, inst: o.isInstancedMesh ? o.count : 0, tris: 0, draws: 0, r: Math.round((o.geometry.boundingSphere?.radius ?? 0) * 10) / 10 };
        e.tris += info.triangles - t0; e.draws += info.drawCalls - d0; c.objs.set(key, e);
        c.tris += info.triangles - t0; c.draws += info.drawCalls - d0;
      }
      return r;
    };
    globalThis.__sp = {
      async frame() {
        rec = new Map();
        await new Promise((r) => requestAnimationFrame(() => r()));
        const out = [...rec.values()];
        rec = null;
        return out;
      },
      async time(n) {
        const pool = () => be.timestampQueryPool?.render;
        const acc = { ortho: 0, shadow: 0, main: 0, other: 0, frames: new Set() };
        const kinds = new Map();
        const seen = new Set();
        const harvest = async () => { try { await p.renderer.resolveTimestampsAsync('render'); } catch { return; } const ts = pool()?.timestamps; if (!ts) return; for (const [uid, v] of ts) { if (seen.has(uid) || !kinds.has(uid)) continue; seen.add(uid); acc[kinds.get(uid)] += v; acc.frames.add(uid.slice(uid.lastIndexOf(':f'))); } };
        for (let i = 0; i < n; i++) {
          rec = new Map();
          await new Promise((r) => requestAnimationFrame(() => r()));
          for (const c of rec.values()) if (c.uid) kinds.set(c.uid, c.ortho ? (c.tris > 100 ? 'shadow' : 'ortho') : c.main ? 'main' : 'other');
          rec = null;
          void harvest();
        }
        await new Promise((r) => setTimeout(r, 300)); await harvest();
        const f = acc.frames.size;
        return { frames: f, orthoQuadsMs: +(acc.ortho / f).toFixed(3), shadowMs: +(acc.shadow / f).toFixed(3), mainMs: +(acc.main / f).toFixed(3), otherMs: +(acc.other / f).toFixed(3) };
      },
    };
  });
  const base = `const g = curbsideDemo; g.setAutoDemo(false); g.setHeat?.(0); g.setWeather?.('clear'); g.setTime?.(13); const sp = g.spawn;`;
  const V = {
    idle: `${base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot();`,
    fpview: `${base} g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot(); g.setCameraMode('firstPerson');`,
    chaseview: `${base} g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase'); g.setAutoDemo(true);`,
  };
  for (const v of views) {
    await pg.evaluate(V[v]);
    await pg.waitForTimeout(3000);
    const ctxs = await pg.evaluate(async () => (await __sp.frame()).map((c) => ({ ortho: c.ortho, main: c.main, tris: c.tris, draws: c.draws, objs: [...c.objs.values()].sort((a, b) => b.tris - a.tris).slice(0, 25) })));
    const t = await pg.evaluate((n) => __sp.time(n), 120);
    console.log(`\n=== ${v} ${JSON.stringify(t)}`);
    for (const c of ctxs) {
      console.log(`  pass ${c.ortho ? 'ORTHO(shadow)' : c.main ? 'MAIN' : 'other'} draws=${c.draws} tris=${c.tris}`);
      if (c.ortho) for (const o of c.objs) console.log(`    ${o.name} inst=${o.inst} r=${o.r} tris=${o.tris} draws=${o.draws}`);
    }
  }
} finally { await browser.close(); stop(); }
