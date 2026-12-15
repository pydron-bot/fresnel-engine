#!/usr/bin/env node
/**
 * `scripts/bake-sfx-flipbooks.mjs` — Reproducible SFX Lab → 8×8 WebP flipbook atlas baker.
 *
 * Renders 64-frame sequences from octopus7/rustlab's `sfxlab` CLI (MIT Licence) on the GPU,
 * removes the dark studio backdrop, derives premultiplied-alpha coverage with radial edge
 * feathering, and packs each effect into an 8×8 WebP atlas at two resolutions:
 *   - 1024×1024 (`128px` cells) for Phone / Low / Medium tiers
 *   - 2048×2048 (`256px` cells) for High / Ultra tiers
 *
 * Usage:
 *   SFXLAB_BIN=/tmp/rustlab/sfxlab/target/release/sfxlab \
 *   VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json \
 *   node scripts/bake-sfx-flipbooks.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const SFXLAB_BIN = process.env.SFXLAB_BIN || '/tmp/rustlab/sfxlab/target/release/sfxlab';
const SFXLAB_ROOT = process.env.SFXLAB_ROOT || '/tmp/rustlab/sfxlab/effects';
const SFXLAB_LICENSE = process.env.SFXLAB_LICENSE || '/tmp/rustlab/LICENSE';
const OUT_DIR = path.resolve(process.cwd(), 'examples/public/assets/vfx/sfxlab');
const TMP_CAPTURE = '/tmp/sfxlab-bake';

export const FLIPBOOK_SPECS = [
  { name: 'explosion', id: 'flashover', time: 0.04, frames: 64, fps: 42, pitch: 12, zoom: 1.05, alphaGain: 1.35, radialClip: 0.96 },
  { name: 'burning', id: 'inferno', time: 0.5, frames: 64, fps: 32, pitch: 10, zoom: 1.15, alphaGain: 1.45, radialClip: 0.94 },
  { name: 'smoke', id: 'wildfire-wall', time: 0.5, frames: 64, fps: 32, pitch: 10, zoom: 1.15, alphaGain: 1.55, radialClip: 0.94 },
  { name: 'sparks', id: 'spiral-flare', time: 0.1, frames: 64, fps: 40, pitch: 20, zoom: 1.1, alphaGain: 1.4, radialClip: 0.96 },
  { name: 'shockwave', id: 'airburst', time: 0.05, frames: 64, fps: 40, pitch: 24, zoom: 1.05, alphaGain: 1.4, radialClip: 0.96 },
  { name: 'muzzle', id: 'catalyst-flare', time: 0.02, frames: 64, fps: 64, pitch: 8, zoom: 1.15, alphaGain: 1.5, radialClip: 0.95 },
];

fs.mkdirSync(OUT_DIR, { recursive: true });
if (fs.existsSync(SFXLAB_LICENSE)) {
  fs.copyFileSync(SFXLAB_LICENSE, path.join(OUT_DIR, 'LICENSE'));
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const manifest = [];

  try {
    for (const spec of FLIPBOOK_SPECS) {
      const workDir = path.join(TMP_CAPTURE, spec.name);
      fs.rmSync(workDir, { recursive: true, force: true });
      fs.mkdirSync(workDir, { recursive: true });

      console.log(`[bake] Rendering ${spec.name} (${spec.id}, ${spec.frames} frames @ ${spec.fps} fps)...`);
      execFileSync(
        SFXLAB_BIN,
        [
          '--root', SFXLAB_ROOT,
          '--capture', workDir,
          '--time', String(spec.time),
          '--frames', String(spec.frames),
          '--fps', String(spec.fps),
          '--pitch', String(spec.pitch),
          '--zoom', String(spec.zoom),
          '-j', '4',
          spec.id,
        ],
        { stdio: 'inherit' },
      );

      const runSub = fs.readdirSync(workDir).find((d) => d.startsWith('run-'));
      if (!runSub) throw new Error(`No run-* directory produced for ${spec.id}`);
      const frameDir = path.join(workDir, runSub, spec.id);
      const frameFiles = fs.readdirSync(frameDir).filter((f) => f.endsWith('.png')).sort();
      if (frameFiles.length !== spec.frames) {
        throw new Error(`Expected ${spec.frames} frames for ${spec.id}, got ${frameFiles.length}`);
      }

      const dataUrls = frameFiles.map((f) => 'data:image/png;base64,' + fs.readFileSync(path.join(frameDir, f)).toString('base64'));

      const packed = await page.evaluate(async ({ urls, alphaGain, radialClip }) => {
        const imgs = await Promise.all(
          urls.map(
            (src) =>
              new Promise((resolve, reject) => {
                const im = new Image();
                im.onload = () => resolve(im);
                im.onerror = reject;
                im.src = src;
              }),
          ),
        );

        const packAt = (cell) => {
          const cols = 8;
          const rows = 8;
          const atlas = document.createElement('canvas');
          atlas.width = cell * cols;
          atlas.height = cell * rows;
          const actx = atlas.getContext('2d');

          const tmp = document.createElement('canvas');
          tmp.width = cell;
          tmp.height = cell;
          const tctx = tmp.getContext('2d', { willReadFrequently: true });

          for (let i = 0; i < 64; i++) {
            tctx.clearRect(0, 0, cell, cell);
            tctx.drawImage(imgs[i], 0, 0, cell, cell);
            const imgData = tctx.getImageData(0, 0, cell, cell);
            const d = imgData.data;

            // Sample top-row background studio colour (average of corners) so studio vignette is stripped cleanly
            let bgR = 0, bgG = 0, bgB = 0, bgN = 0;
            for (let y = 0; y < 3; y++) {
              for (let x = 0; x < 3; x++) {
                const k1 = (y * cell + x) * 4;
                const k2 = (y * cell + (cell - 1 - x)) * 4;
                bgR += d[k1] + d[k2];
                bgG += d[k1 + 1] + d[k2 + 1];
                bgB += d[k1 + 2] + d[k2 + 2];
                bgN += 2;
              }
            }
            bgR /= bgN; bgG /= bgN; bgB /= bgN;

            const half = cell * 0.5;
            for (let y = 0; y < cell; y++) {
              const ny = (y + 0.5 - half) / half;
              for (let x = 0; x < cell; x++) {
                const nx = (x + 0.5 - half) / half;
                const rad = Math.hypot(nx, ny);
                const edgeFade = rad >= radialClip ? 0 : rad <= radialClip - 0.16 ? 1 : (radialClip - rad) / 0.16;
                const k = (y * cell + x) * 4;
                const r = Math.max(0, d[k] - bgR) / 255;
                const g = Math.max(0, d[k + 1] - bgG) / 255;
                const b = Math.max(0, d[k + 2] - bgB) / 255;
                const peak = Math.max(r, g, b);
                // Smooth coverage alpha from background-subtracted intensity
                const t = Math.max(0, Math.min(1, (peak - 0.015) / 0.32));
                const a = Math.max(0, Math.min(1, t * t * (3 - 2 * t) * alphaGain * edgeFade));
                // Straight RGB un-multiplied for WebP storage (GPU shader premultiplies on sample)
                const invA = a > 0.004 ? Math.min(1.0 / a, 3.5) : 0;
                d[k] = Math.min(255, Math.round(r * invA * 255));
                d[k + 1] = Math.min(255, Math.round(g * invA * 255));
                d[k + 2] = Math.min(255, Math.round(b * invA * 255));
                d[k + 3] = Math.round(a * 255);
              }
            }
            tctx.putImageData(imgData, 0, 0);
            actx.drawImage(tmp, (i % cols) * cell, Math.floor(i / cols) * cell);
          }
          return atlas.toDataURL('image/webp', 0.86);
        };

        return { low: packAt(128), high: packAt(256) };
      }, { urls: dataUrls, alphaGain: spec.alphaGain, radialClip: spec.radialClip });

      const lowBuf = Buffer.from(packed.low.split(',')[1], 'base64');
      const highBuf = Buffer.from(packed.high.split(',')[1], 'base64');
      const lowFile = `${spec.name}-128.webp`;
      const highFile = `${spec.name}-256.webp`;
      fs.writeFileSync(path.join(OUT_DIR, lowFile), lowBuf);
      fs.writeFileSync(path.join(OUT_DIR, highFile), highBuf);

      manifest.push({
        name: spec.name,
        sourceId: spec.id,
        grid: 8,
        frames: spec.frames,
        fps: spec.fps,
        lowFile,
        lowBytes: lowBuf.length,
        highFile,
        highBytes: highBuf.length,
      });
      console.log(`  -> ${lowFile} (${(lowBuf.length / 1024).toFixed(1)} KB), ${highFile} (${(highBuf.length / 1024).toFixed(1)} KB)`);
    }

    fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify({ license: 'MIT (Copyright (c) 2026 octopus7)', effects: manifest }, null, 2));
    console.log('Done! Wrote manifest.json and 12 WebP atlases to', OUT_DIR);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
