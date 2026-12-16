#!/usr/bin/env node
/**
 * Post-chain image check (6.21.0): frozen Curbside frames from two builds of the demo, compared pixel by pixel, so a
 * change to the post chain can be shown not to change the picture. Build each with `npm run build:demo` (the second
 * one in another worktree, or copy `dist-demo` aside first), then run on a real GPU (headed Chromium; on a headless box
 * under `Xvfb :97 & DISPLAY=:97`, VK_ICD=/usr/share/vulkan/icd.d/nvidia_icd.json):
 *
 *   node scripts/post-shot-compare.mjs --a=/path/to/old/dist-demo --b=dist-demo [--tier=high] [--views=idle,nightTop,rainTop,night,rain,blast]
 *     [--size=1280x720] [--query=backend=webgl] [--out=dir]
 *
 * Per view: each build's shot (time frozen: every frame gets the same timestamp, so the world holds still; the page's UI
 * hidden), a second shot of build A for the noise floor (temporal effects keep settling), and the share of pixels that
 * differ by more than 48/255 in any channel plus the mean difference. With `--out`, the shots and a ×4 difference image.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
if (!args.a || !args.b) { console.error('usage: --a=<old dist-demo> --b=<new dist-demo>'); process.exit(1); }
const tier = args.tier ?? 'high';
const [W, H] = (args.size ?? '1280x720').split('x').map(Number);
const views = (args.views ?? 'idle,night,rain,blast').split(',');
const out = args.out ? resolve(args.out) : null;
if (out) mkdirSync(out, { recursive: true });

const base = `const g = curbsideDemo; g.setAutoDemo(false); g.setHeat?.(0); g.setWeather?.('clear'); g.setTime?.(13); const sp = g.spawn;`;
const V = {
  idle: `${base} g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot();`,
  chase: `${base} g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase');`,
  night: `${base} g.setTime?.(22); g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase');`,
  // Overhead on foot: little traffic in view (it differs between runs), so what differs is the chain.
  nightTop: `${base} g.setTime?.(22); g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot();`,
  rainTop: `${base} g.setWeather?.('rain'); g.setCameraMode('overhead'); g.teleport(sp.x, sp.z); if (!g.onFoot) g.toggleOnFoot();`,
  rain: `${base} g.setWeather?.('rain'); g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase');`,
  // The late layer (fire, smoke, heat haze) in view: a car blast ahead of the player.
  blast: `${base} g.teleport(sp.x, sp.z); if (g.onFoot) g.toggleOnFoot(); g.setCameraMode('chase'); setTimeout(() => g.vehicleBlast('car', sp.x + 6, sp.z + 6, false, null), 1500);`,
};

async function shoot(dist, port) {
  const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--outDir', resolve(dist)], { stdio: 'ignore', detached: true });
  const stop = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) {
    try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
  }
  if (!ready) { stop(); throw new Error(`vite preview of ${dist} did not start`); }
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || chromium.executablePath(),
    headless: false,
    env: { ...process.env, ...(process.env.VK_ICD ? { VK_DRIVER_FILES: process.env.VK_ICD } : {}) },
    args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--ignore-gpu-blocklist',
      '--enable-unsafe-webgpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
  });
  const shots = {};
  try {
    for (const v of views) {
      // A fresh page per view: the same start for both builds.
      const pg = await browser.newPage({ viewport: { width: W, height: H } });
      await pg.goto(`http://localhost:${port}/curbside-city/index.html?tier=${tier}&fresneldev${args.query ? `&${args.query}` : ''}`, { timeout: 120_000 });
      await pg.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) > 60, null, { timeout: 300_000, polling: 500 });
      await pg.evaluate(V[v]);
      await pg.waitForTimeout(v === 'blast' ? 1900 : 4000);
      await pg.evaluate(() => {
        const t = performance.now();
        const raf = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (cb) => raf(() => cb(t));
        performance.now = () => t;
        const c = curbsideDemo.pipeline.renderer.domElement;
        for (const el of document.body.querySelectorAll('*')) if (!el.contains(c)) el.style.visibility = 'hidden';
      });
      await pg.waitForTimeout(1500);
      const a = await pg.screenshot();
      await pg.waitForTimeout(700);
      shots[v] = { a, a2: await pg.screenshot() };
      await pg.close();
    }
  } finally {
    await browser.close();
    stop();
  }
  return shots;
}

const A = await shoot(args.a, 4401);
const B = await shoot(args.b, 4402);
const browser = await chromium.launch({ headless: true });
try {
  const pg = await browser.newPage();
  for (const v of views) {
    const r = await pg.evaluate(async ([a, a2, b]) => {
      const load = async (s) => { const im = new Image(); im.src = `data:image/png;base64,${s}`; await im.decode(); const cv = new OffscreenCanvas(im.width, im.height); const x = cv.getContext('2d'); x.drawImage(im, 0, 0); return { d: x.getImageData(0, 0, im.width, im.height), w: im.width, h: im.height }; };
      const [P, P2, Q] = await Promise.all([load(a), load(a2), load(b)]);
      const cmp = (X, Y) => {
        let n = 0, sum = 0; const x = X.d.data, y = Y.d.data;
        for (let i = 0; i < x.length; i += 4) {
          const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
          sum += d; if (d > 48) n++;
        }
        return { over48: +(100 * n / (x.length / 4)).toFixed(3), mean: +(sum / (x.length / 4)).toFixed(2) };
      };
      // ×4 difference image (A vs B).
      const cv = new OffscreenCanvas(P.w, P.h), cx = cv.getContext('2d'), im = cx.createImageData(P.w, P.h);
      for (let i = 0; i < im.data.length; i += 4) {
        for (let k = 0; k < 3; k++) im.data[i + k] = Math.min(255, 4 * Math.abs(P.d.data[i + k] - Q.d.data[i + k]));
        im.data[i + 3] = 255;
      }
      cx.putImageData(im, 0, 0);
      const blob = await cv.convertToBlob({ type: 'image/png' });
      const u8 = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      const diffPng = btoa(bin);
      return { noise: cmp(P, P2), change: cmp(P, Q), diffPng };
    }, [A[v].a.toString('base64'), A[v].a2.toString('base64'), B[v].a.toString('base64')]);
    console.log(`${v}: A vs B ${JSON.stringify(r.change)}   (noise floor, A vs A later: ${JSON.stringify(r.noise)})`);
    if (out) {
      writeFileSync(`${out}/${v}-a.png`, A[v].a);
      writeFileSync(`${out}/${v}-b.png`, B[v].a);
      writeFileSync(`${out}/${v}-diff4.png`, Buffer.from(r.diffPng, 'base64'));
    }
  }
} finally {
  await browser.close();
}
