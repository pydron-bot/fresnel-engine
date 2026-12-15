#!/usr/bin/env node
/**
 * Cloud Lab real-GPU check (6.12): opens examples/cloud-lab on the machine's GPU (headed Chromium; on a headless box
 * run under `Xvfb :97 & DISPLAY=:97`), visits camera spots, saves a screenshot of each in both cost modes (6.11
 * classic and 6.12 optimised) and runs the page's cloud GPU timer there.
 *
 *   node scripts/cloud-bench.mjs [--url=http://127.0.0.1:5182/cloud-lab/index.html] [--out=DIR] [--spots=ground,below,inside,above]
 *     [--size=1280x720] [--query=tier=high] [--no-bench] [--no-shots]
 *   env: CHROME=<chrome binary>, VK_ICD=<vulkan ICD json> (hive1: /usr/share/vulkan/icd.d/nvidia_icd.json)
 *
 * Prints a JSON report (per spot: the bench rows in ms) and writes it to DIR/report.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const url = args.url ?? 'http://127.0.0.1:5182/cloud-lab/index.html';
const out = args.out ?? 'cloud-bench-out';
const spots = (args.spots ?? 'ground,below,inside,above').split(',');
const [w, h] = (args.size ?? '1280x720').split('x').map(Number);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME || chromium.executablePath(),
  headless: false,
  env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
  args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu', '--disable-features=Vaapi,VaapiVideoDecoder'],
});
const page = await browser.newPage({ viewport: { width: w, height: h } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 240)); });
await page.goto(`${url}?panel=0${args.query ? `&${args.query}` : ''}`);
await page.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 30, null, { timeout: 240000 });
const info = await page.evaluate(() => {
  const f = globalThis.__fresnel;
  return { backend: f.pipeline.backendName, tier: f.pipeline.tier, adapter: f.pipeline.info?.adapter ?? null };
});
const report = { info, size: `${w}x${h}`, spots: {} };
for (const spot of spots) {
  await page.evaluate((s) => {
    const f = globalThis.__fresnel;
    f.camera.position.set(0, 0, 0);
    f.look.yaw = Math.PI * 0.85;
    f.goTo(s);
  }, spot);
  await page.waitForTimeout(2500);
  if (args['no-shots'] !== 'true') {
    const MODES = {
      classic: { block: 2, lightMap: false, lod: false, skyMask: false, skip: false },
      'x4': { block: 4, lightMap: false, lod: false, skyMask: false },
      lightmap: { block: 2, lightMap: true, lod: false, skyMask: false },
      lod: { block: 2, lightMap: false, lod: true, skyMask: false },
      optimised: { block: 'auto', lightMap: true, lod: true, skyMask: true, skip: false },
    };
    const modes = (args.modes ?? 'classic,optimised').split(',');
    for (const mode of modes) {
      await page.evaluate((q) => {
        const f = globalThis.__fresnel;
        f.state.wind = 0; f.applyLook(); // freeze the drift so shots compare like for like
        f.setQuality(q);
      }, MODES[mode]);
      await page.waitForTimeout(2500); // let the temporal history converge
      await page.screenshot({ path: `${out}/${spot}-${mode}.png` });
    }
  }
  if (args['no-bench'] !== 'true') {
    const rows = await page.evaluate(() => globalThis.__fresnel.runBench());
    report.spots[spot] = Object.fromEntries(rows.map((r) => [r.name, Number(r.ms.toFixed(3))]));
  }
}
report.errors = errors;
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
