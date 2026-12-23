#!/usr/bin/env node
/**
 * Does the comparison notice? Breaks two scenes the way they really break and expects a failure for each, then
 * takes the unbroken pictures again and expects them to match (after `npm run build:demo`).
 *
 *   npm run test:visual:self -- [--backend=webgl|webgpu|both] [--out=visual-self] [--dist=dist-demo]
 *
 *  - a missing model: the server has no robots (`frame_*.glb`), so TETHER draws its stand-in for them;
 *  - a broken material: the ground of a Studio world loses its painted colours.
 *
 * The sheets land in `<out>`, broken ones included, to see what a failure looks like.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { compare } from './compare.mjs';
import { approvedPath, open, percent, serve, shoot, studio } from './run.mjs';
import { PAGES } from './scenes.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const out = resolve(args.out ?? 'visual-self');
const backends = args.backend === 'both' ? ['webgpu', 'webgl'] : [args.backend ?? 'webgl'];

const FAULTS = [
  {
    scene: 'tether',
    name: 'a missing model',
    before: (page) => page.route('**/frame_*.glb*', (route) => route.fulfill({ status: 404 })),
  },
  {
    scene: 'studio-world',
    name: 'a broken material',
    fault: (page) =>
      page.evaluate(() => {
        let broken = 0;
        window.__world.view.root.traverse((o) => {
          if (!o.material?.vertexColors) return;
          o.material.vertexColors = false;
          o.material.needsUpdate = true;
          broken++;
        });
        if (!broken) throw new Error('no painted ground to break');
      }),
  },
];

mkdirSync(out, { recursive: true });
const server = await serve(args.dist);
let wrong = 0;
try {
  for (const backend of backends)
    for (const { scene: sceneName, name, before, fault } of FAULTS) {
      const scene = PAGES.find((p) => p.name === sceneName);
      const [shot] = scene.shots;
      const id = `${scene.name}-${shot.name}-${backend}`;
      for (const broken of [false, true]) {
        const browser = await launchGpuBrowser('vulkan');
        try {
          const pictures = await studio(browser);
          const expected = await pictures.read(approvedPath(id));
          const { page } = await open(browser, server.url, scene, backend, { before: broken ? before : undefined });
          const now = await shoot(page, shot, backend, { fault: broken ? fault : undefined });
          const result = compare(expected, now, scene.limits);
          const right = result.same !== broken;
          if (!right) wrong++;
          const numbers = `${percent(result.area)} changed, worst block ${percent(result.block)}`;
          console.log(`${right ? 'ok  ' : 'FAIL'} ${id}, ${broken ? name : 'unbroken'}: ${result.same ? 'matches' : 'differs'} (${numbers})`);
          if (!result.same) await pictures.sheet(`${out}/${id}-${broken ? 'broken' : 'unbroken'}.png`, `${id}, ${broken ? name : 'unbroken'} · ${numbers}`, expected, now, result);
        } finally {
          await browser.close();
        }
      }
    }
} finally {
  await server.close();
}
console.log(wrong ? `\n${wrong} wrong` : '\nthe comparison notices both faults and passes the unbroken scenes');
process.exitCode = wrong ? 1 : 0;
