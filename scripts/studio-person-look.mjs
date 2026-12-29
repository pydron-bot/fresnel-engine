#!/usr/bin/env node
/**
 * Job 200 verification & comparison capture script for `studio-person-look`:
 *   - Captures side-by-side comparison sheets (Studio present hair vs Hazel long waves vs Ashley low bun,
 *     same camera/views/light, `720×720`, `85 mm`, `1.3 m`, cream `#f2eae0`) on High and Phone.
 *   - Captures lighting proof (studio soft, side key, backlit sunset, cool night) comparing Studio basic
 *     vs close-skin + Burley SSS.
 *   - Measures real-GPU 60 fps numbers for 1 person and 8 people (WebGPU & WebGL 2).
 */
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { launchGpuBrowser } from './headless-gpu.mjs';

const outDir = process.env.J200_SHOTS ?? 'docs/benchmarks/j200_proof';
mkdirSync(outDir, { recursive: true });
const benchOnly = process.argv.includes('--bench-only');
const webglOnly = process.argv.includes('--webgl');

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser('vulkan');
  const baseUrl = server.resolvedUrls.local[0];
  const results = {};

  for (const webgl of webglOnly ? [true] : [false, true]) {
    const tag = webgl ? 'gl' : 'gpu';
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 820, height: 860 } });
    page.on('pageerror', (e) => { console.error(`[${tag}] pageerror:`, e.message); errors.push(e.message); });
    page.on('console', (m) => {
      const t = m.text();
      if (m.type() === 'error' || /device lost|THREE\.TSL|validation error/i.test(t)) {
        if (!/Failed to load resource/.test(t)) {
          console.error(`[${tag}] console:`, t.slice(0, 420));
          errors.push(t);
        }
      }
    });
    await page.goto(`${baseUrl}studio-person-look/index.html${webgl ? '?webgl' : ''}`);
    await page.waitForFunction(() => Boolean(window.studioLook), null, { timeout: 60_000 });

    const shot = async (name, cfg) => {
      const info = await page.evaluate((c) => window.studioLook.set(c), cfg);
      assert.equal(info.backend, webgl ? 'WebGL 2' : 'WebGPU');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const png = await page.locator('canvas').screenshot();
      writeFileSync(join(outDir, `${tag}-${name}.png`), png);
      console.log(`  shot ${tag}-${name}: tris=${info.triangles} draws=${info.drawCalls}`);
      return info;
    };

    if (!benchOnly && !webgl) {
      // Hair side-by-side comparison shots (same view, same studio soft light, #f2eae0).
      for (const hair of ['studio', 'hazel', 'ashley']) {
        for (const [vIdx, vName] of [[0, 'front'], [1, 'three'], [2, 'profile']]) {
          const info = await shot(`high-${hair}-${vName}`, { hair, skin: 'sss', light: 'studio', phone: false, view: vIdx, smile: false, crowd: false });
          assert.ok(info.triangles <= 150000, `${hair} High over 150k: ${info.triangles}`);
        }
        await shot(`high-${hair}-front-smile`, { hair, skin: 'sss', light: 'studio', phone: false, view: 0, smile: true, crowd: false });
        const pInfo = await shot(`phone-${hair}-front`, { hair, skin: 'sss', light: 'studio', phone: true, view: 0, smile: false, crowd: false });
        assert.ok(pInfo.triangles <= 25000, `${hair} Phone over 25k: ${pInfo.triangles}`);
        assert.ok(pInfo.drawCalls <= 12, `${hair} Phone over 12 draws: ${pInfo.drawCalls}`);
        await shot(`phone-${hair}-three`, { hair, skin: 'sss', light: 'studio', phone: true, view: 1, smile: false, crowd: false });
      }
      // Lighting proof (close-skin + Burley SSS vs Studio basic under varied lights).
      for (const light of ['studio', 'side', 'sunset', 'night']) {
        await shot(`light-${light}-sss`, { hair: 'hazel', skin: 'sss', light, phone: false, view: 1, smile: false, crowd: false });
        await shot(`light-${light}-basic`, { hair: 'hazel', skin: 'studio', light, phone: false, view: 1, smile: false, crowd: false });
      }
      // Waist view check
      await shot('high-hazel-waist', { hair: 'hazel', skin: 'sss', light: 'studio', phone: false, view: 3, smile: false, crowd: false });
      await shot('high-ashley-waist', { hair: 'ashley', skin: 'sss', light: 'studio', phone: false, view: 3, smile: false, crowd: false });
    } else if (!benchOnly && webgl) {
      // Cross-backend parity shots on WebGL 2 + strict Phone budgets.
      for (const hair of ['hazel', 'ashley']) {
        const hi = await shot(`high-${hair}-three`, { hair, skin: 'sss', light: 'studio', phone: false, view: 1, smile: false, crowd: false });
        assert.ok(hi.triangles <= 150000);
        const ph = await shot(`phone-${hair}-front`, { hair, skin: 'sss', light: 'studio', phone: true, view: 0, smile: false, crowd: false });
        assert.ok(ph.triangles <= 25000, `${hair} GL Phone over 25k: ${ph.triangles}`);
        assert.ok(ph.drawCalls <= 12, `${hair} GL Phone over 12 draws: ${ph.drawCalls}`);
      }
      await shot('light-side-sss', { hair: 'hazel', skin: 'sss', light: 'side', phone: false, view: 1, smile: false, crowd: false });
    }

    // Real-GPU 1× and 8× frame-time benchmarks (High & Phone, Hazel long waves + close-skin SSS).
    results[tag] = {};
    for (const [label, cfg] of [
      ['1x-high-hazel', { hair: 'hazel', skin: 'sss', light: 'side', phone: false, view: 1, smile: false, crowd: false }],
      ['8x-high-hazel', { hair: 'hazel', skin: 'sss', light: 'side', phone: false, view: 0, smile: false, crowd: true }],
      ['1x-phone-hazel', { hair: 'hazel', skin: 'sss', light: 'side', phone: true, view: 1, smile: false, crowd: false }],
      ['8x-phone-hazel', { hair: 'hazel', skin: 'sss', light: 'side', phone: true, view: 0, smile: false, crowd: true }],
      ['1x-high-ashley', { hair: 'ashley', skin: 'sss', light: 'side', phone: false, view: 1, smile: false, crowd: false }],
      ['8x-high-ashley', { hair: 'ashley', skin: 'sss', light: 'side', phone: false, view: 0, smile: false, crowd: true }],
    ]) {
      await page.evaluate((c) => window.studioLook.set(c), cfg);
      const b = await page.evaluate(() => window.studioLook.bench(60, 10));
      results[tag][label] = b;
      console.log(`  BENCH ${tag} ${label}: med=${b.medianMs}ms p95=${b.p95Ms}ms fps=${b.fps} cpuPose=${b.cpuPoseMs}ms tris=${b.triangles} draws=${b.drawCalls} gpu="${b.gpu}"`);
    }

    assert.deepEqual(errors, [], `${tag} errors: ${errors.join(' | ')}`);
    await page.close();
  }

  writeFileSync(join(outDir, 'bench.json'), JSON.stringify(results, null, 2));
  console.log('\nDONE ->', outDir);
} finally {
  await browser?.close();
  await server.close();
}
