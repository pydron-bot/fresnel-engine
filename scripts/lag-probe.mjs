#!/usr/bin/env node
/**
 * Job 330 — Queued-line GPU lag probe (WebGPU, phone tier).
 * Hooks `GPUQueue.prototype.submit` (+ `onSubmittedWorkDone`) and `GPUDevice.prototype.createRenderPipelineAsync`
 * before page scripts run, recording longest wait in line, max queue depth, longest single pipeline compile,
 * and phase ('start' vs 'play' vs 'setting') on each target.
 *
 * Usage:
 *   FRESNEL_GPU=1 node scripts/lag-probe.mjs [--only=tether,grass,...] [--port=4380] [--out=docs/proof/j330/lag.json]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split(/=(.*)/s);
    return [k, v ?? 'true'];
  }),
);
const port = Number(args.port ?? 4380);
const only = args.only ? new Set(args.only.split(',').map((s) => s.trim())) : null;
const outPath = resolve(args.out ?? 'docs/proof/j330/lag.json');

const HEAVY_FEATURES = [
  'towns',
  'grass',
  'open-water',
  'shadows-gi',
  'clustered-lighting',
  'materials',
  'explosions',
  'lens-light',
  'ground-tracks',
  'fire-volume',
];

const TARGETS = [
  { id: 'tether', url: '/tethered/index.html?quality=phone&tier=phone&autoplay=1&bot=1&watch=1&seed=7' },
  { id: 'storm-rescue-live', fullUrl: 'https://deeek.org/fresnel-engine/storm-rescue/index.html?quality=phone' },
  { id: 'night-drive', url: '/night-drive/index.html?tier=phone&quality=phone' },
  ...HEAVY_FEATURES.map((id) => ({ id, url: `/features/${id}/index.html?tier=phone` })),
].filter((t) => !only || only.has(t.id));

const HOOK_SCRIPT = () => {
  const s = {
    phase: 'start',
    inFlight: 0,
    maxInFlight: 0,
    submits: [],
    pipelines: [],
    errors: [],
    bootMs: 0,
  };
  window.__lag = s;
  window.addEventListener('error', (e) => s.errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => s.errors.push(String(e.reason?.message || e.reason || e)));

  if (typeof GPUQueue !== 'undefined') {
    const origSubmit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (...a) {
      const t0 = performance.now();
      const ph = s.phase;
      s.inFlight++;
      if (s.inFlight > s.maxInFlight) s.maxInFlight = s.inFlight;
      const depth = s.inFlight;
      const res = origSubmit.apply(this, a);
      try {
        this.onSubmittedWorkDone().then(
          () => {
            s.inFlight = Math.max(0, s.inFlight - 1);
            s.submits.push({ ph, ms: performance.now() - t0, depth });
          },
          () => { s.inFlight = Math.max(0, s.inFlight - 1); },
        );
      } catch {
        s.inFlight = Math.max(0, s.inFlight - 1);
      }
      return res;
    };
  }
  if (typeof GPUDevice !== 'undefined') {
    const origPipe = GPUDevice.prototype.createRenderPipelineAsync;
    if (origPipe) {
      GPUDevice.prototype.createRenderPipelineAsync = function (...a) {
        const t0 = performance.now();
        const ph = s.phase;
        return origPipe.apply(this, a).then(
          (p) => { s.pipelines.push({ ph, ms: performance.now() - t0 }); return p; },
          (e) => { s.pipelines.push({ ph, ms: performance.now() - t0, err: true }); throw e; },
        );
      };
    }
  }
};

function summarize(raw) {
  const byPhase = (ph) => {
    const subs = raw.submits.filter((x) => x.ph === ph);
    const pipes = raw.pipelines.filter((x) => x.ph === ph);
    const maxSub = subs.reduce((m, x) => Math.max(m, x.ms), 0);
    const maxDepth = subs.reduce((m, x) => Math.max(m, x.depth), 0);
    const maxPipe = pipes.reduce((m, x) => Math.max(m, x.ms), 0);
    return {
      submits: subs.length,
      maxWaitMs: +maxSub.toFixed(1),
      maxDepth,
      pipes: pipes.length,
      maxPipeMs: +maxPipe.toFixed(1),
    };
  };
  return {
    bootMs: +raw.bootMs.toFixed(0),
    maxInFlight: raw.maxInFlight,
    start: byPhase('start'),
    play: byPhase('play'),
    setting: byPhase('setting'),
    errors: raw.errors.slice(0, 5),
  };
}

const vite = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: process.cwd(), stdio: 'ignore', detached: true });
const stopVite = () => { try { process.kill(-vite.pid); } catch { vite.kill(); } };
let ok = false;
for (let i = 0; i < 150 && !ok; i++) {
  try { ok = (await fetch(`http://localhost:${port}/features/grass/index.html`)).ok; } catch { await sleep(200); }
}
if (!ok) { stopVite(); throw new Error('vite failed to start'); }

const browser = await launchGpuBrowser('vulkan');
const results = [];
try {
  for (const t of TARGETS) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.addInitScript(HOOK_SCRIPT);
    const t0 = performance.now();
    const targetUrl = t.fullUrl ?? `http://localhost:${port}${t.url}`;
    try {
      await page.goto(targetUrl, { waitUntil: 'load', timeout: 45_000 });
      await page.waitForFunction(() => {
        const c = document.querySelector('canvas');
        return !!c && (document.documentElement.dataset.ready === 'true' || (window.__lag && window.__lag.submits.length >= 4));
      }, null, { timeout: 20_000 });
    } catch {
      // Capture partial data honestly.
    }
    const bootMs = performance.now() - t0;
    await page.evaluate(() => {
      if (window.__lag) window.__lag.phase = 'play';
    });
    await sleep(3000);

    // Optional setting switch test (toggle first visible quality/tier <select> or checkbox if present).
    await page.evaluate(() => {
      if (!window.__lag) return;
      window.__lag.phase = 'setting';
      const sel = document.querySelector('select');
      if (sel && sel.options.length > 1) {
        sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await sleep(2000);

    // Drain any in-flight GPU submits (up to 6 s) so open queues report their real latency instead of 0.
    await page.evaluate(() => new Promise((resolve) => {
      const start = performance.now();
      const tick = () => {
        if (!window.__lag || window.__lag.inFlight === 0 || performance.now() - start > 6000) return resolve();
        setTimeout(tick, 100);
      };
      tick();
    }));

    const raw = await page.evaluate(() => window.__lag ?? { phase: 'start', inFlight: 0, maxInFlight: 0, submits: [], pipelines: [], errors: ['no __lag'] });
    raw.bootMs = bootMs;
    const sum = { id: t.id, url: page.url(), inFlightAtEnd: raw.inFlight, ...summarize(raw) };
    results.push(sum);
    console.log(
      `${t.id.padEnd(20)} boot=${String(sum.bootMs).padStart(5)}ms | start wait=${String(sum.start.maxWaitMs).padStart(6)}ms (d=${sum.start.maxDepth}, sub=${sum.start.submits}, pipe=${sum.start.maxPipeMs}ms/${sum.start.pipes}) | play wait=${String(sum.play.maxWaitMs).padStart(6)}ms (pipe=${sum.play.maxPipeMs}ms/${sum.play.pipes}) | set wait=${String(sum.setting.maxWaitMs).padStart(6)}ms | open=${raw.inFlight} maxD=${sum.maxInFlight} errs=${sum.errors.length}`,
    );
    await ctx.close();
  }
} finally {
  await browser.close();
  stopVite();
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify({ measuredAt: new Date().toISOString(), gpu: 'Quadro P1000 (not an iPhone)', results }, null, 2));
console.log(`WROTE ${outPath}`);
