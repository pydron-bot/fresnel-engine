#!/usr/bin/env node
/**
 * Where Curbside's map switches spend their time (run after `npm run build:demo`, or `npx vite build`).
 *
 *   node scripts/crossing-probe.mjs [--route=lowkey,city,lowkey] [--tier=phone] [--backend=webgpu|webgl] [--port=4198]
 *     [--json=FILE] [--dump=DIR] [--url=http://host:port/curbside-city/index.html]
 *
 * Serves dist-demo/ with `vite preview` (unless `--url`), boots the route's first map straight into play, then
 * switches to each next one in the same page (`window.curbsidePage.switchMap`, what the menu and a crossing do), and
 * prints each boot's steps (`bootTimings.ts`). On SwiftShader the times are many times a real GPU's; the split
 * between steps, and how many pipelines carry over from map to map, are what to read.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);
const route = (args.route ?? 'lowkey,city,lowkey').split(',');
const tier = args.tier ?? 'phone';
const backend = args.backend ?? 'webgpu';
const port = Number(args.port ?? 4198);
const BOOT_TIMEOUT = Number(args.timeout ?? 900) * 1000;

let stopPreview = () => {};
let base = args.url;
if (!base) {
  const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  stopPreview = () => {
    try {
      process.kill(-preview.pid);
    } catch {
      preview.kill();
    }
  };
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    await sleep(500);
    ready = await fetch(`http://localhost:${port}/index.html`).then((r) => r.ok, () => false);
  }
  if (!ready) {
    console.error('vite preview did not start (build dist-demo first)');
    stopPreview();
    process.exit(1);
  }
  base = `http://localhost:${port}/curbside-city/index.html`;
}

const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
const records = [];
/** `--dump=DIR`: each boot's shader programs (WGSL / GLSL), to see what differs from map to map. */
const dumps = [];
const dumpPrograms = (page) =>
  page.evaluate(() => {
    const p = window.curbsideDemo?.pipeline?.renderer?._pipelines?.programs;
    return p ? { vertex: [...p.vertex.keys()], fragment: [...p.fragment.keys()], compute: [...p.compute.keys()] } : null;
  });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning' || args.verbose) console.error(`[console ${m.type()}]`, m.text().slice(0, 400));
  });
  const q = new URLSearchParams({ map: route[0], play: '1', tier, ...(backend === 'webgl' ? { backend: 'webgl' } : {}) });
  await page.goto(`${base}?${q}`, { waitUntil: 'load', timeout: 120_000 });
  const boots = () => page.evaluate(() => (window.curbsideBootTimings ?? []).length);
  const waitBoots = (n) =>
    page.waitForFunction((k) => (window.curbsideBootTimings ?? []).length >= k, n, { timeout: BOOT_TIMEOUT, polling: 500 }).catch(async (e) => {
      // Where it stuck: the loading screen's stage.
      const at = await page.evaluate(() => document.getElementById('cs-loader-label')?.textContent ?? '?').catch(() => '?');
      const steps = await page.evaluate(() => (window.curbsideBootPending?.steps ?? []).map((s) => s.step)).catch(() => []);
      throw new Error(`boot ${n} not done in ${BOOT_TIMEOUT / 1000} s (loading screen at: ${at}; steps done: ${steps.join(', ')})`, { cause: e });
    });
  await waitBoots(1);
  if (args.dump) dumps.push(await dumpPrograms(page));
  for (const to of route.slice(1)) {
    const n = await boots();
    // A moment of play first, as a player would have.
    await sleep(1500);
    await page.evaluate((m) => void window.curbsidePage.switchMap(m, 'switch'), to);
    await waitBoots(n + 1);
    if (args.dump) dumps.push(await dumpPrograms(page));
  }
  records.push(...(await page.evaluate(() => window.curbsideBootTimings)));
  if (args.resources) {
    const res = await page.evaluate(() =>
      performance.getEntriesByType('resource').filter((e) => /\.(glb|png|ktx2|json|webp|wasm)(\?|$)/.test(e.name)).map((e) => ({ name: e.name.split('/').pop().split('?')[0], start: Math.round(e.startTime), ms: Math.round(e.duration), bytes: e.transferSize })),
    );
    console.log('\n== resources (start ms since page load, duration, bytes over the wire: 0 = from cache)');
    for (const r of res) console.log(`  ${r.name.padEnd(28)} @${String(r.start).padStart(7)}  ${String(r.ms).padStart(5)} ms  ${r.bytes}`);
  }
} finally {
  await browser.close();
  stopPreview();
}

for (const r of records) {
  console.log(`\n== ${r.map} (${r.how}): ${Math.round(r.total)} ms  ${JSON.stringify(r.notes)}`);
  for (const s of r.steps) {
    if (s.step === '(paint)') continue;
    console.log(`  ${s.parallel ? '∥' : ' '} ${s.step.padEnd(36)} ${String(Math.round(s.ms)).padStart(7)} ms   (at ${Math.round(s.at)})`);
  }
}
if (args.dump) {
  mkdirSync(args.dump, { recursive: true });
  dumps.forEach((d, i) => writeFileSync(`${args.dump}/boot${i}-${route[i]}.json`, JSON.stringify(d)));
}
if (args.json) writeFileSync(args.json, JSON.stringify(records, null, 2));
