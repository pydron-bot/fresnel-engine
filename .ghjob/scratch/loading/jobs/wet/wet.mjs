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
for (let r = 0; r < 5; r++) {
  const browser = await launchGpuBrowser('vulkan');
  const { page } = await open(browser, server.url, scene, 'webgl');
  const frames = [];
  await page.evaluate(() => {
    const real = Math.random; window.__rng = { n: 0, by: {} };
    Math.random = () => { __rng.n++; const s = new Error().stack.split('\n').slice(2, 5).map((l) => l.trim().replace(/https?:\S*\//, '')).join(' < '); __rng.by[s] = (__rng.by[s] ?? 0) + 1; return real(); };
  });
  for (const shot of scene.shots.slice(0, 2)) {
    await reseed(page); await page.evaluate(shot.pose, shot.arg);
    for (let f = 0; f < shot.frames + 4; f++) {
      await step(page, 1, f < shot.frames ? 1000 / 60 : 0);
      frames.push(await page.evaluate(() => {
        const by = __rng.by; const n = __rng.n; __rng.by = {}; const p = window.__fresnelPipeline; const g = window.curbsideDemo;
        return { n, by, exposure: p.renderer?.toneMappingExposure, car: g.car?.position?.toArray?.().map((x) => +x.toFixed(5)), post: p.isApplying, info: p.renderer?.info?.render?.drawCalls, tris: p.renderer?.info?.render?.triangles, tex: p.renderer?.info?.memory?.textures };
      }));
    }
  }
  runs.push({ frames, picture: await grab(page, 480) });
  await browser.close();
  if (!r) continue;
  const c = compare(runs[0].picture, runs[r].picture);
  console.log(`run ${r} against 0: ${(100 * c.area).toFixed(2)}% ${(100 * c.block).toFixed(1)}% at ${JSON.stringify(c.at)}`);
  let said = 0;
  for (let f = 0; f < frames.length && said < 4; f++) {
    const a = runs[0].frames[f], b = frames[f];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    said++;
    const d = Object.keys({ ...a.by, ...b.by }).filter((k) => a.by[k] !== b.by[k]).map((k) => `${a.by[k] ?? 0}/${b.by[k] ?? 0} ${k}`);
    console.log(`  frame ${f}:`, JSON.stringify({ ...a, by: undefined }), JSON.stringify({ ...b, by: undefined }), d.slice(0, 4).join('\n      '));
  }
}
await server.close();
process.exit(0);
