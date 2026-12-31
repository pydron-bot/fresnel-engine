#!/usr/bin/env node
/**
 * What do the volumetric fire's voxels, memory and ray steps come to? The real solver runs in headless Chromium on
 * SwiftShader (see `fire-volume-check.mjs`), set up as the feature page and as Curbside set it up, with a fire, one blast
 * and two blasts near the camera, 30 m and 80 m from it. Counts only: nothing here says how long a graphics card takes.
 *
 *   node scripts/fire-volume-counts.mjs [--only=page-near-blast,city-80-burn] [--size=1920x1080] [--json=file] [--fps=30]
 *     [--seconds=4] [--trace (every half second)] [--map (and the smoke as it stands, in tenths)]
 *
 * voxels: the most that computed at once (and at the end). MiB: the most asked of the card for the solver, and for the
 * screen-sized slices. rays x steps: the half-resolution march's rays and the most samples one of them takes.
 * denied: bricks the content wanted and did not get, which cuts the smoke off at a brick's face.
 * edge: how much the drawn smoke hides, over a brick's depth, right where the bricks end: a cut one can see.
 * hides: what is behind the smoke that it hides, seen along z: the most, m2, and the sum over the seconds.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { wideStorage } from './fire-volume-check.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const [width, height] = (args.size ?? '1920x1080').split('x').map(Number);
const port = Number(args.port ?? 4418);
const root = resolve(import.meta.dirname, '..');
const cases = [];
for (const setup of ['page', 'city'])
  for (const far of ['near', '30', '80'])
    for (const what of ['burn', 'blast', 'two']) cases.push(`${setup}-${far}-${what}`);
const wanted = args.only ? args.only.split(',') : cases;

const server = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* It is gone. */ } };
let browser;
let bad = 0;
const rows = [];
try {
  const url = `http://127.0.0.1:${port}/features/fire-volume/counts-page`;
  const module = `http://127.0.0.1:${port}/@fs${root}/scripts/fire-volume-counts-page.ts`;
  for (let i = 0; i < 300; i++) { if (await fetch(module).then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await launchGpuBrowser('vulkan');
  for (const name of wanted) {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    const errors = [];
    const start = Date.now();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' || /FireVolume|validation|invalid/i.test(m.text())) errors.push(m.text()); });
    if (args.trace) page.on('console', (m) => { if (m.text().startsWith('counts ')) console.log(`${m.text()} [${Math.round((Date.now() - start) / 1000)} s]`); });
    await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>counts</title>' }));
    await page.addInitScript(wideStorage);
    await page.goto(url);
    try {
      page.setDefaultTimeout(0);
      const row = await page.evaluate(async ([module, ...how]) => (await import(module)).count(...how), [module, name, width, height, Number(args.fps ?? 30), !!args.map, Number(args.seconds ?? 0)]);
      rows.push({ name, ...row });
      const mib = (n) => (n / 1048576).toFixed(1);
      console.log(`${name.padEnd(16)} voxels ${String(row.voxels).padStart(7)} (end ${row.endVoxels})  solver ${mib(row.solverBytes)} MiB (end ${mib(row.endSolverBytes)})  slices ${mib(row.sliceBytes)} MiB  rays ${row.rays} x ${row.steps}  voxel ${row.voxelSize} m  denied ${row.denied} in ${row.deniedSteps} steps  edge ${row.edge.toFixed(0)}% at ${row.edgeAt.toFixed(1)} s  hides ${row.hidden.toFixed(0)} m2, ${row.hiddenSeconds.toFixed(0)} m2s  volume ${row.volumetric}/${row.blasts}  [${Math.round((Date.now() - start) / 1000)} s]`);
    } catch (e) { errors.push(String(e)); }
    if (errors.length) { bad++; console.log(`FAIL ${name}: ${errors.slice(0, 4).join(' | ').slice(0, 1200)}`); }
    await page.close();
  }
  if (args.json) writeFileSync(args.json, JSON.stringify(rows, null, 1));
} finally {
  await browser?.close();
  stop();
}
process.exit(bad ? 1 : 0);
