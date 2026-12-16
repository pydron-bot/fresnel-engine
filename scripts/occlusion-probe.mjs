#!/usr/bin/env node
/**
 * Occlusion probe (6.16 study): how much of what Curbside's camera pass draws is fully hidden behind nearer geometry,
 * and what that hidden work costs on the GPU. Run after `npm run build:demo`, on a real GPU (headed Chromium; on a
 * headless box under `Xvfb :97 & DISPLAY=:97`, VK_ICD=/usr/share/vulkan/icd.d/nvidia_icd.json).
 *
 *   node scripts/occlusion-probe.mjs [--port=4351] [--tier=phone] [--views=idle,chase,…] [--samples=6] [--ab=160]
 *     [--size=1280x720] [--out=DIR] [--query=map=northridge] [--page=curbside-city|render-lab|cloud-lab]
 *
 * Per view: draws and triangles of the camera pass (and of every pass), the objects and instances whose screen
 * bounds lie entirely behind that frame's depth (exact and Hi-Z style tests, scripts/occlusion-probe-page.js), and
 * an A/B GPU timing: alternate frames with the hidden objects switched off, camera pass ms in each.
 * The views replay the bench scenarios' setups (examples/curbside-city/bench.ts) plus downtown street spots.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const port = Number(args.port ?? 4351);
const tier = args.tier ?? 'phone';
const samples = Number(args.samples ?? 6);
const abFrames = Number(args.ab ?? 160);
const [W, H] = (args.size ?? '1280x720').split('x').map(Number);
const out = args.out ?? null;
const page = args.page ?? 'curbside-city';
const DEFAULT_VIEWS = {
  'curbside-city': 'idle,chase,fpview,fpedge,hoodview,chaseview,street1,street2,street1chase',
  'render-lab': 'overview,meadow,forest1,forest2,forest3',
  'cloud-lab': 'ground,below,down',
};
const VIEWS = (args.views ?? DEFAULT_VIEWS[page]).split(',');
const pageJs = readFileSync(new URL('./occlusion-probe-page.js', import.meta.url), 'utf8');

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', ...(args.dist ? ['--outDir', args.dist] : [])], { stdio: 'ignore', detached: true });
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
const report = { page, tier, size: `${W}x${H}`, views: {} };
try {
  const pg = await browser.newPage({ viewport: { width: W, height: H } });
  const errors = [];
  pg.on('pageerror', (e) => errors.push(`pageerror: ${e.message.split('\n')[0]}`));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  const q = page === 'cloud-lab' ? `panel=0&tier=${tier}` : page === 'render-lab' ? `tier=${tier}` : `tier=${tier}&fresneldev&gputime`;
  await pg.goto(`http://localhost:${port}/${page}/index.html?${q}${args.query ? `&${args.query}` : ''}`, { timeout: 120_000 });
  await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300_000, polling: 500 });
  await pg.addScriptTag({ content: pageJs });
  if (page === 'render-lab') {
    report.info = await pg.evaluate(() => {
      const td = globalThis.td;
      let scene = td.forest.group; while (scene.parent) scene = scene.parent;
      globalThis.__probe = globalThis.__occlusionProbe.install({
        renderer: td.renderer, scene, camera: td.camera,
        wrap: { obj: td.post, key: 'render' },
        depthTexture: () => td.post?.scenePass?.renderTarget?.depthTexture ?? null,
      });
      // Forest spots: dense patches of the biggest tree batch, eye height above a trunk, looking at the forest's centre.
      const trees = [];
      td.forest.group.traverse((o) => { if (o.isInstancedMesh && o.count > 20) trees.push(o); });
      trees.sort((a, b) => b.count - a.count);
      const t = trees[0];
      const pts = [];
      const P = new (td.camera.position.constructor)();
      if (t) for (let i = 0; i < t.count; i += Math.max(1, Math.floor(t.count / 400))) {
        const e = t.instanceMatrix.array; const k = i * 16;
        P.set(e[k + 12], e[k + 13], e[k + 14]).applyMatrix4(t.matrixWorld);
        pts.push({ x: P.x, y: P.y, z: P.z });
      }
      const cx = pts.reduce((a, p) => a + p.x, 0) / Math.max(1, pts.length), cz = pts.reduce((a, p) => a + p.z, 0) / Math.max(1, pts.length);
      const dens = pts.map((p) => ({ ...p, n: pts.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 25).length })).sort((a, b) => b.n - a.n);
      const spots = [];
      for (const p of dens) if (spots.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 60)) { spots.push(p); if (spots.length === 3) break; }
      // Stand in a gap: the spot within 10 m of the patch's centre farthest from every trunk (all instances).
      const all = [];
      for (const b of trees) for (let i = 0; i < b.count; i++) {
        const e = b.instanceMatrix.array; const k = i * 16;
        P.set(e[k + 12], e[k + 13], e[k + 14]).applyMatrix4(b.matrixWorld);
        all.push({ x: P.x, y: P.y, z: P.z });
      }
      globalThis.__probeSpots = spots.map((p) => {
        let best = null;
        for (let a = 0; a < 24; a++) for (const r of [2, 4, 6, 8, 10]) {
          const x = p.x + Math.cos(a * 0.2618) * r, z = p.z + Math.sin(a * 0.2618) * r;
          let dmin = Infinity, ny = p.y;
          for (const q of all) { const d = Math.hypot(q.x - x, q.z - z); if (d < dmin) { dmin = d; ny = q.y; } }
          if (!best || dmin > best.d) best = { x, z, y: ny, d: dmin };
        }
        return { x: best.x, y: best.y + 1.7, z: best.z, tx: cx, ty: best.y + 1.6, tz: cz, clear: +best.d.toFixed(1) };
      });
      return { backend: td.backend, treeBatches: trees.map((o) => o.count), spots: globalThis.__probeSpots };
    });
  } else if (page === 'cloud-lab') {
    report.info = await pg.evaluate(() => {
      const f = globalThis.__fresnel;
      const p = f.pipeline;
      globalThis.__probe = globalThis.__occlusionProbe.install({
        renderer: p.renderer, scene: p.scene, camera: f.camera,
        wrap: { obj: p, key: 'render' },
        depthTexture: () => p.post?.scenePass?.renderTarget?.depthTexture ?? null,
      });
      return { backend: p.backendName, tier: p.tier, timestamps: !!p.renderer.backend.trackTimestamp };
    });
  } else {
    report.info = await pg.evaluate(() => {
      const g = globalThis.curbsideDemo;
      const p = g.pipeline;
      globalThis.__probe = globalThis.__occlusionProbe.install({
        renderer: p.renderer, scene: g.scene, camera: g.camera,
        wrap: { obj: p, key: 'render' },
        depthTexture: () => p.post?.scenePass?.renderTarget?.depthTexture ?? null,
      });
      // Downtown street spots: the road nodes with the most downtown building height within 45 m, 150 m apart.
      const bs = (g.cityNeon?.buildings ?? []).filter((b) => b.district === 'downtown');
      const score = (n) => bs.reduce((s, b) => {
        const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
        return Math.hypot(cx - n.x, cz - n.z) < 45 ? s + b.height : s;
      }, 0);
      const ranked = g.graph.nodes.map((n) => ({ x: n.x, z: n.z, s: score(n) })).sort((a, b) => b.s - a.s);
      const spots = [];
      for (const n of ranked) if (spots.every((q) => Math.hypot(q.x - n.x, q.z - n.z) > 150)) { spots.push(n); if (spots.length === 2) break; }
      globalThis.__probeSpots = spots;
      return { backend: p.backendName, tier: p.tier, adapter: p.info?.adapter ?? null, spawn: g.spawn ?? null, spots, downtownBuildings: bs.length };
    });
  }
  console.log('info', JSON.stringify(report.info));

  // Scenario setups (bench.ts), driven through curbsideDemo.
  const setup = {
    base: `const g = curbsideDemo; g.setAutoDemo(false); g.setHeat?.(0); g.setWeather?.('clear'); g.setTime?.(13);
           const sp = g.spawn ?? __probeSpots[0];`,
    onFoot: `if (!g.onFoot) g.toggleOnFoot();`,
    inCar: `if (g.onFoot) g.toggleOnFoot();`,
  };
  const looks = [[0, 0], [Math.PI / 2, 0], [Math.PI, 0], [-Math.PI / 2, 0]];
  const rl = (pos, target) => `const td = globalThis.td; td.camera.position.set(${pos}); td.controls.target.set(${target}); td.controls.update();`;
  const spot = (i) => `const td = globalThis.td; const s = __probeSpots[${i}]; if (s) { td.camera.position.set(s.x, s.y, s.z); td.controls.target.set(s.tx, s.ty, s.tz); td.controls.update(); }`;
  const views = page === 'render-lab' ? {
    overview: { init: rl('60, 40, 90', '0, 0, 0') },
    meadow: { init: rl('-25, 2.8, -14', '-38, 2.4, -2') },
    forest1: { init: spot(0) },
    forest2: { init: spot(1) },
    forest3: { init: spot(2) },
  } : page === 'cloud-lab' ? {
    ground: { init: `__fresnel.goTo('ground')` },
    below: { init: `__fresnel.goTo('below')` },
    down: { init: `__fresnel.goTo('down')` },
  } : {
    idle: { init: `${setup.base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); ${setup.onFoot}` },
    chase: { init: `${setup.base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); ${setup.inCar} g.setAutoDemo(true); g.setHeat(3); setTimeout(() => g.setHeat(5), 4000);`, moving: true },
    fpview: { init: `${setup.base} g.teleport(sp.x, sp.z); ${setup.onFoot} g.setCameraMode('firstPerson');`, looks },
    fpedge: { init: `${setup.base} g.teleport(g.mapEdge.x, g.mapEdge.z); ${setup.onFoot} g.setCameraMode('firstPerson');`, looks },
    hoodview: { init: `${setup.base} g.teleport(sp.x, sp.z); ${setup.inCar} g.setCameraMode('firstPerson'); g.setAutoDemo(true);`, moving: true },
    chaseview: { init: `${setup.base} g.teleport(sp.x, sp.z); ${setup.inCar} g.setCameraMode('chase'); g.setAutoDemo(true);`, moving: true },
    street1: { init: `${setup.base} const s = __probeSpots[0]; g.teleport(s.x, s.z); ${setup.onFoot} g.setCameraMode('firstPerson');`, looks },
    street2: { init: `${setup.base} const s = __probeSpots[1]; g.teleport(s.x, s.z); ${setup.onFoot} g.setCameraMode('firstPerson');`, looks },
    street1chase: { init: `${setup.base} const s = __probeSpots[0]; g.teleport(s.x, s.z); ${setup.inCar} g.setCameraMode('chase'); g.setAutoDemo(true);`, moving: true },
  };

  for (const name of VIEWS) {
    const v = views[name];
    if (!v) { console.log(`unknown view ${name}`); continue; }
    await pg.evaluate(v.init);
    await pg.waitForTimeout(3000);
    const dirs = v.looks ?? [null];
    const rows = [];
    for (const look of dirs) {
      if (look) { await pg.evaluate(([y, p]) => curbsideDemo.setLook(y, p), look); await pg.waitForTimeout(1200); }
      const a = [];
      for (let i = 0; i < samples; i++) {
        a.push(await pg.evaluate(() => __probe.analyse()));
        await pg.waitForTimeout(v.moving ? 400 : 150);
      }
      const t = await pg.evaluate((n) => __probe.timeAB(n), Math.round(abFrames / dirs.length) + 40);
      rows.push({ look, analyses: a, timing: t });
    }
    if (out) await pg.screenshot({ path: `${out}/${name}.png` }).catch(() => {});
    report.views[name] = summarise(rows);
    console.log(`\n${name}: ${fmt(report.views[name])}`);
  }
  if (page === 'curbside-city') await pg.evaluate(() => { const g = curbsideDemo; g.setAutoDemo(false); g.setHeat?.(0); g.setCameraMode('overhead'); });
  report.errors = errors.slice(0, 20);
} finally {
  await browser.close();
  stopPreview();
}
if (out) { mkdirSync(out, { recursive: true }); writeFileSync(`${out}/occlusion-${page}-${tier}.json`, JSON.stringify(report, null, 1)); }
console.log(`\nerrors: ${report.errors?.length ?? '?'}${report.errors?.length ? `\n  ${report.errors.join('\n  ')}` : ''}`);

function avg(xs) { const v = xs.filter((x) => typeof x === 'number' && isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function summarise(rows) {
  const an = rows.flatMap((r) => r.analyses).filter((a) => a && !a.error);
  const pick = (f) => avg(an.map(f));
  const allDraws = pick((a) => a.passes.reduce((s, p) => s + p.draws, 0));
  const allTris = pick((a) => a.passes.reduce((s, p) => s + p.tris, 0));
  const tm = rows.map((r) => r.timing).filter((t) => t && !t.error);
  const merged = new Map();
  for (const a of an) for (const l of a.topHidden) {
    const m = merged.get(l.label) ?? { label: l.label, hiddenTris: 0, hiddenInstances: 0, hiddenDraws: 0, n: 0 };
    m.hiddenTris += l.hiddenTris; m.hiddenInstances += l.hiddenInstances; m.hiddenDraws += l.hiddenDraws; m.n++;
    merged.set(l.label, m);
  }
  const top = [...merged.values()].map((m) => ({ label: m.label, hiddenTris: Math.round(m.hiddenTris / an.length), hiddenInstances: +(m.hiddenInstances / an.length).toFixed(1), hiddenDraws: +(m.hiddenDraws / an.length).toFixed(2) }))
    .sort((a, b) => b.hiddenTris - a.hiddenTris).slice(0, 8);
  return {
    frames: an.length,
    errors: rows.flatMap((r) => r.analyses).filter((a) => a?.error).map((a) => a.error).slice(0, 3),
    depth: an[0]?.depth,
    allPasses: { draws: allDraws, tris: allTris },
    main: { draws: pick((a) => a.main.draws), tris: pick((a) => a.main.tris), instances: pick((a) => a.main.instances) },
    exact: {
      hiddenDraws: pick((a) => a.exact.hiddenDraws), hiddenInstances: pick((a) => a.exact.hiddenInstances), hiddenTris: pick((a) => a.exact.hiddenInstanceTris),
      offscreenDraws: pick((a) => a.exact.offscreenDraws), offscreenInstances: pick((a) => a.exact.offscreenInstances), offscreenTris: pick((a) => a.exact.offscreenTris),
    },
    hiz: { hiddenDraws: pick((a) => a.hiz.hiddenDraws), hiddenInstances: pick((a) => a.hiz.hiddenInstances), hiddenTris: pick((a) => a.hiz.hiddenInstanceTris) },
    unbounded: { draws: pick((a) => a.unbounded.draws), tris: pick((a) => a.unbounded.tris) },
    hiddenObjects: pick((a) => a.hiddenObjectCount),
    gpu: {
      frames: tm.reduce((s, t) => s + Object.values(t.frames).reduce((a, b) => a + b, 0), 0),
      ...Object.fromEntries(['A', 'occ', 'frust'].map((m) => [m, Object.fromEntries(['main', 'persp', 'ortho', 'all'].map((k) => [k, avg(tm.map((t) => t[m]?.[k]))]))])),
    },
    topHidden: top,
    topOffscreen: an[0]?.topOffscreen ?? [],
    biggest: an[0]?.biggest ?? [],
  };
}
function fmt(s) {
  const k = (n) => (n == null ? '?' : `${(n / 1000).toFixed(0)}k`);
  const f = (n, d = 1) => (n == null ? '?' : n.toFixed(d));
  const pct = (a, b) => (a != null && b ? `${((100 * a) / b).toFixed(0)}%` : '?');
  return [
    `all passes ${f(s.allPasses.draws, 0)} draws ${k(s.allPasses.tris)} tris · camera pass ${f(s.main.draws, 0)} draws ${k(s.main.tris)} tris ${f(s.main.instances, 0)} objects+instances`,
    `  hidden (exact): ${f(s.exact.hiddenDraws)} whole draws, ${f(s.exact.hiddenInstances, 0)} objects+instances, ${k(s.exact.hiddenTris)} tris (${pct(s.exact.hiddenTris, s.main.tris)} of camera tris)`,
    `  hidden (Hi-Z): ${f(s.hiz.hiddenDraws)} whole draws, ${f(s.hiz.hiddenInstances, 0)} objects+instances, ${k(s.hiz.hiddenTris)} tris · off-screen yet drawn: ${f(s.exact.offscreenInstances, 0)} (${k(s.exact.offscreenTris)} tris) · unbounded ${f(s.unbounded.draws)} draws`,
    `  GPU ms camera pass: normal ${f(s.gpu.A.main, 3)} · hidden removed ${f(s.gpu.occ.main, 3)} · off-screen removed ${f(s.gpu.frust.main, 3)} | all passes ${f(s.gpu.A.all, 3)} / ${f(s.gpu.occ.all, 3)} / ${f(s.gpu.frust.all, 3)} (${s.gpu.frames} frames)`,
    `  top off-screen: ${s.topOffscreen.slice(0, 4).map((t) => `${t.label} ${k(t.offscreenTris)} of ${k(t.tris)}`).join(' | ')}`,
    `  top hidden: ${s.topHidden.slice(0, 5).map((t) => `${t.label} ${k(t.hiddenTris)}/${t.hiddenInstances}`).join(' | ')}`,
  ].join('\n');
}
