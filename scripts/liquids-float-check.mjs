#!/usr/bin/env node
/**
 * Do a duck and a crate float at the same height on every quality level of the liquids, come to rest, and are never
 * thrown up? Runs the real WebGPU solver (`src/experimental/liquids`) in software, tick by tick, without drawing: slow,
 * but with the numbers of a graphics chip. The liquid's answers come `late` ticks after they were asked for, as they do
 * on a busy chip.
 *
 *   node scripts/liquids-float-check.mjs [--tiers=phone,high,ultra] [--mats=water,sand] [--late=6] [--drop=2.5]
 *     [--seconds=15] [--rough=1] [--src=src/experimental/liquids]
 *
 * The duck falls beside the middle of the tank, where sand and honey pour. Fails when an object goes up past 0.6 m,
 * still moves in the last three seconds, or floats 4 cm higher on one level than on another.
 * With `--rough=1` three waves and a tilt go through the tank from 4 s to 10 s, and it fails when an object is shot up
 * faster than 2.5 m/s: water that has been thrown about stands lower, so heights are not compared then.
 * Fifteen seconds of ultra take some minutes.
 */
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const list = (v, or) => (v ?? or).split(',');
const tiers = list(args.tiers, 'phone,high,ultra'), mats = list(args.mats, 'water,sand');
const late = Number(args.late ?? 6), drop = Number(args.drop ?? 2.5), seconds = Number(args.seconds ?? 15), rough = args.rough === '1';

const { outputFiles } = await build({
  stdin: { contents: `export { WebGpuLiquids } from ${JSON.stringify(resolve(args.src ?? 'src/experimental/liquids', 'gpuLiquids.ts'))};`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife', globalName: 'Liquids',
});
const browser = await launchGpuBrowser();
let failed = false;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e.message); failed = true; });
  page.on('console', (m) => console.log(m.text()));
  await page.route('http://localhost/', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas width="64" height="64"></canvas>' }));
  await page.goto('http://localhost/');
  await page.addScriptTag({ content: outputFiles[0].text });

  const settled = {};
  for (const mat of mats) for (const tier of tiers) {
    const from = Date.now();
    const seen = await page.evaluate(async ([mat, tier, late, drop, seconds, rough]) => {
      const liquids = new globalThis.Liquids.WebGpuLiquids(document.querySelector('canvas').cloneNode(), tier);
      await liquids.init();
      const device = liquids.device, faults = [];
      device.addEventListener('uncapturederror', (e) => faults.push(e.error.message));
      liquids.setMaterial(mat);
      // An answer is held back until `late` ticks after it was asked for.
      let tick = 0, held = [];
      for (const buffer of liquids.forceStage) {
        const map = buffer.mapAsync.bind(buffer);
        buffer.mapAsync = async (mode) => { const due = tick + late; await map(mode); await new Promise((go) => held.push({ due, go })); };
      }
      const says = () => liquids.floaters.map((b) => `${b.kind} ${b.y.toFixed(3)} m ${b.vy >= 0 ? '+' : ''}${b.vy.toFixed(3)} m/s`).join('   ');
      const range = {};
      for (tick = 1; tick <= seconds * 60; tick++) {
        held = held.filter((h) => h.due > tick || void h.go());
        await new Promise((r) => setTimeout(r));
        if (tick === Math.round(drop * 60) + 1) { liquids.dropFloater('duck', mat === 'water' ? -0.26 : 0.15, 0.88, mat === 'water' ? 0.14 : 0); liquids.dropFloater('crate', 0.44, 0.88, -0.1); }
        if (rough) {
          if (tick === 240 || tick === 270 || tick === 300) liquids.addWave();
          liquids.tiltX = tick > 480 && tick < 600 ? 0.49 : 0;
        }
        liquids.tick(tick / 60);
        await device.queue.onSubmittedWorkDone();
        if (tick % 90 === 0) console.log(`  ${tier} ${mat} ${(tick / 60).toFixed(1).padStart(4)} s   ${says()}`);
        for (const b of liquids.floaters) {
          const r = (range[b.kind] ??= { low: 9, high: 0, top: 0, up: 0 });
          if (b.vy > 0) r.top = Math.max(r.top, b.y);
          r.up = Math.max(r.up, b.vy);
          if (tick <= (seconds - 3) * 60) continue;
          r.low = Math.min(r.low, b.y);
          r.high = Math.max(r.high, b.y);
        }
      }
      liquids.dispose();
      if (faults.length) throw new Error(faults[0]);
      return range;
    }, [mat, tier, late, drop, seconds, rough]);
    for (const [kind, { low, high, top, up }] of Object.entries(seen)) {
      const good = rough ? up < 2.5 : high - low < 0.03 && top < 0.6;
      if (!good) failed = true;
      (settled[`${mat}, ${kind}`] ??= []).push((low + high) / 2);
      console.log(`${good ? 'ok  ' : 'FAIL'} ${tier} ${mat} ${kind}: ${low.toFixed(3)} to ${high.toFixed(3)} m in the last 3 s, went up as far as ${top.toFixed(3)} m, at most at ${up.toFixed(2)} m/s (${Math.round((Date.now() - from) / 1000)} s)`);
    }
  }
  if (!rough) for (const [what, ys] of Object.entries(settled)) {
    const apart = Math.max(...ys) - Math.min(...ys);
    if (apart > 0.04) failed = true;
    console.log(`${apart > 0.04 ? 'FAIL' : 'ok  '} ${what}: ${apart.toFixed(3)} m between the levels`);
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
