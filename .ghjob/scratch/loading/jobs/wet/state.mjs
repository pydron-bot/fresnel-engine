// Which frame, and what, makes the wet-night picture differ between two runs of one build.
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
import { compare } from './scripts/visual/compare.mjs';
import { open, serve, studio } from './scripts/visual/run.mjs';
import { PAGES } from './scripts/visual/scenes.mjs';
import { grab, reseed, step } from './scripts/visual/still.mjs';
const map = process.argv[2];
const scene = PAGES.find((p) => p.name === `curbside-${map}-high`);
const server = await serve();
const runs = [];
for (let r = 0; r < 6; r++) {
  const browser = await launchGpuBrowser('vulkan');
  const { page } = await open(browser, server.url, scene, 'webgl');
  const frames = [];
  await page.evaluate(() => {
    const real = Math.random; window.__rng = { n: 0, by: {} };
    Math.random = () => { __rng.n++; const s = new Error().stack.split('\n').slice(2, 5).map((l) => l.trim().replace(/https?:\S*\//, '')).join(' < '); __rng.by[s] = (__rng.by[s] ?? 0) + 1; return real(); };
  });
  const snap = () => page.evaluate(() => {
    const p = window.__fresnelPipeline; const out = {};
    const h = (a) => { let x = 5381; for (let i = 0; i < a.length; i++) x = (Math.imul(x, 33) ^ Math.round(a[i] * 1e4)) >>> 0; return x; };
    const scenes = new Set([p.scene].filter(Boolean)); let i = 0;
    for (const sc of scenes) sc.traverse((o) => { const k = `${i++} ${o.type} ${o.name}`; out[k] = [o.visible, h(o.matrixWorld.elements), o.count, o.intensity, o.instanceMatrix ? h(o.instanceMatrix.array) : 0, o.instanceColor ? h(o.instanceColor.array) : 0].join(); 
      for (const [n, t] of Object.entries(o.geometry?.attributes ?? {})) { const arr = (t.data ?? t).array; if ((t.version || t.data?.version)) out[`${k}.${n}`] = h(arr) + ' v' + (t.version ?? t.data.version); } });
    let s = 0;
    for (const st of p.renderer._nodes.nodeBuilderCache.values()) { s++; for (const g of st.bindings) for (const b of g.bindings) {
      for (const u of b.uniforms ?? []) { const v = u.nodeUniform?.node?.value; const n = v?.toArray ? h(v.toArray()) : typeof v === 'object' ? '' : v; out[`u ${s} ${g.name} ${u.name} ${u.nodeUniform?.node?.name ?? ''}`] = String(n); }
      const t = b.textureNode?.value; if (t) out[`t ${s} ${b.name} ${t.name} ${t.image?.width}x${t.image?.height}`] = `v${t.isRenderTargetTexture ? 'rt' : t.version} ${t.image?.data ? h(t.image.data.subarray ? t.image.data.subarray(0, 60000) : []) : ''}`;
      if (b.isUniformBuffer && b.nodeUniform?.isArrayBufferNode) out[`b ${s} ${b.name}`] = h(b.nodeUniform.value ?? []); } }
    return out;
  });
  const shots = process.argv[3] === 'alone' ? [scene.shots[1]] : scene.shots.slice(0, 2);
  const snaps = [];
  for (const shot of shots) {
    await reseed(page); await page.evaluate(shot.pose, shot.arg);
    for (const n of [1, 14, 15, 15]) { await step(page, n); snaps.push(await snap()); }
    await step(page, 4, 0); snaps.push(await snap());
  }
  runs.push({ snaps, picture: await grab(page, 480) });
  await browser.close();
  if (!r) continue;
  const c = compare(runs[0].picture, runs[r].picture);
  console.log(`run ${r} against 0: ${(100 * c.area).toFixed(2)}% ${(100 * c.block).toFixed(1)}% at ${JSON.stringify(c.at)}`);
  const where = {}; const d = c.difference.data;
  for (let y = 0; y < 270; y++) for (let x = 0; x < 480; x++) { const i = (y * 480 + x) * 4; const e = Math.abs(runs[0].picture.data[i] - runs[r].picture.data[i]) + Math.abs(runs[0].picture.data[i + 1] - runs[r].picture.data[i + 1]) + Math.abs(runs[0].picture.data[i + 2] - runs[r].picture.data[i + 2]); if (e > 30) { const k = `${Math.floor(x / 48)},${Math.floor(y / 27)}`; where[k] = (where[k] ?? 0) + 1; } }
  console.log('  tenths of the picture with changed pixels:', JSON.stringify(where));
  snaps.forEach((now, k) => {
    const was = runs[0].snaps[k]; const keys = Object.keys({ ...was, ...now }).filter((x) => was[x] !== now[x]);
    if (keys.length) console.log(`  at ${k}: ${keys.length} differ:`, keys.slice(0, 12).map((x) => `${x}: ${was[x]} / ${now[x]}`).join('\n     '));
  });
}
await server.close();
process.exit(0);
