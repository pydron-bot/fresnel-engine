#!/usr/bin/env node
/**
 * Immediate-drive check for Curbside deferred shaders (Job 199):
 * Opens `curbside-city` at Phone tier (`640x360`, matching `.github/workflows/pages.yml`) with `?play=1`
 * WITHOUT waiting for deferred shaders, starts driving immediately, and exercises the phone benchmark
 * scenarios on both WebGPU and WebGL 2 (including `mission=lightsout`).
 *
 * Fails if:
 *  - any console error, pageerror, or game warning (e.g. `"keeping procedural cars"`) fires,
 *  - any deferred group seen on screen has to wait (`totalWaits > 0`), or
 *  - any pipeline/program compiles outside `deferredShaders.pump()` (`untracked > 0`).
 *
 * Usage:
 *   node scripts/curbside-immediate-check.mjs [--backend=webgpu|webgl|both] [--blackout] [--port=4325] [--dist=DIR]
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : 'true'];
  }),
);
const backends = (args.backend ?? 'both') === 'both' ? ['webgpu', 'webgl'] : [args.backend];
const includeBlackout = args.blackout !== 'false';
const port = Number(args.port ?? 4325);
const IGNORE = [
  /Failed to load resource: the server responded with a status of/i,
  /GPU stall due to ReadPixels/i,
  /AudioContext was not allowed to start/i,
  /Automatic fallback to software WebGL has been deprecated/i,
];
const WARN_FAIL = /keeping procedural cars|deferred shader prewarm failed|validation error|WebGPU.*error|Shader.*error/i;

const preview = spawn(
  'npx',
  ['vite', 'preview', '--port', String(port), '--strictPort', ...(args.dist ? ['--outDir', args.dist] : [])],
  { stdio: 'ignore', detached: true },
);
const stopPreview = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try {
    ready = (await fetch(`http://localhost:${port}/index.html`)).ok;
  } catch {
    await sleep(200);
  }
}
if (!ready) {
  console.error('vite preview did not start (run `npm run build:demo` first)');
  stopPreview();
  process.exit(1);
}

async function runOne(backend, blackout) {
  const b = await launchGpuBrowser('vulkan');
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
  const pg = await ctx.newPage();
  const errors = [];
  const warnings = [];
  pg.on('pageerror', (e) => errors.push(`pageerror: ${e.message.split('\n')[0]}`));
  pg.on('console', (m) => {
    const t = m.text();
    if (IGNORE.some((r) => r.test(t))) return;
    if (m.type() === 'error' || /validation error|WebGPU.*error|Shader.*error/i.test(t)) errors.push(`console: ${t.slice(0, 260)}`);
    else if (m.type() === 'warning' || WARN_FAIL.test(t)) warnings.push(`warn: ${t.slice(0, 260)}`);
  });

  await pg.addInitScript(() => {
    const rec = { tracked: 0, shaderBook: 0, untracked: 0, active: false, samples: [], calls: [], stacks: [] };
    window.__j199Rec = rec;
    const isDeferredBusy = () => {
      try {
        const s = window.curbsideDeferredShaders?.();
        return Boolean(s && s.compiling !== null);
      } catch { return false; }
    };
    const countCompile = (kind, a) => {
      if (!rec.active) return;
      if (isDeferredBusy()) {
        rec.tracked++;
      } else if (kind === 'createRenderPipelineAsync' && a?.[0]?.label === 'from the shader book') {
        rec.shaderBook++;
      } else {
        rec.untracked++;
        const lbl = a?.[0]?.label ? `${kind}(${a[0].label})` : kind;
        if (rec.calls.length < 16) rec.calls.push(lbl);
        if (rec.stacks.length < 6) rec.stacks.push(`${lbl}: ${(new Error().stack || '').split('\n').slice(2, 8).map((l) => l.trim()).join(' | ')}`);
      }
    };
    const wrapProto = (proto, names) => {
      if (!proto) return;
      for (const n of names) {
        if (typeof proto[n] !== 'function') continue;
        const orig = proto[n];
        proto[n] = function (...a) {
          countCompile(n, a);
          return orig.apply(this, a);
        };
      }
    };
    wrapProto(globalThis.GPUDevice?.prototype, ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync']);
    wrapProto(globalThis.WebGL2RenderingContext?.prototype, ['linkProgram']);
  });

  const q = [
    'tier=phone',
    'play=1',
    'deferShaders=1',
    backend === 'webgl' ? 'backend=webgl' : '',
    blackout ? 'mission=lightsout' : '',
  ].filter(Boolean).join('&');
  const url = `http://localhost:${port}/curbside-city/index.html?${q}`;
  const label = `[${backend}/phone${blackout ? '/lightsout' : ''}] immediate`;
  const t0 = Date.now();
  try {
    await pg.goto(url, { waitUntil: 'load', timeout: 120_000 });
    // Wait until initial boot finishes (`loader.hide()` + `curbsideBootTimings` recorded), NOT for deferred shaders!
    await pg.waitForFunction(() => Boolean(window.curbsideBootTimings) && Boolean(window.curbsideDemo) && Boolean(window.curbsideDeferredShaders), null, { timeout: 180_000, polling: 100 });

    const startSnap = await pg.evaluate(() => {
      window.__j199Rec.active = true;
      window.curbsideDemo.setAutoDemo(true);
      return { deferred: window.curbsideDeferredShaders(), scene: document.body.dataset.scene };
    });

    const waitFrames = async (n = 12) => {
      await pg.evaluate((count) => new Promise((resolve) => {
        let i = 0;
        const tick = () => (++i >= count ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }), n);
    };

    // Start driving immediately and sweep the phone scenarios without waiting for deferred shaders first.
    await pg.keyboard.down('KeyW');
    await waitFrames(18);
    await pg.keyboard.up('KeyW');

    if (blackout) {
      // Drive immediately at the blackout mission's own night hour (no forced clock jump), then sweep to dawn.
      await pg.evaluate(() => {
        const g = window.curbsideDemo;
        g.setAutoDemo(true);
      });
      await waitFrames(24);
      const mid = await pg.evaluate(() => ({ waits: window.curbsideDeferredShaders().totalWaits, untracked: window.__j199Rec.untracked }));
      console.log(`  step lightsout-drive @ ${label}: waits=${mid.waits} untracked=${mid.untracked}`);
      await pg.evaluate(() => window.curbsideDemo.setTime(6.2));
      await waitFrames(18);
    } else {
      const steps = [
        ['chaseview', () => { const g = window.curbsideDemo; g.setCameraMode?.('chase'); g.setAutoDemo(true); }],
        ['hoodview', () => { const g = window.curbsideDemo; g.setCameraMode?.('firstPerson'); g.setLook?.(0, 0); g.setAutoDemo(true); }],
        ['fpview', () => { const g = window.curbsideDemo; g.setAutoDemo(false); if (!g.onFoot) g.toggleOnFoot(); g.setCameraMode?.('firstPerson'); g.setLook?.(Math.PI / 2, 0.1); }],
        ['combat', () => { const g = window.curbsideDemo; g.selectWeaponSlot(1); g.fireOnce(); g.selectWeaponSlot(2); g.fireOnce(); g.selectWeaponSlot(6); g.fireOnce(); }],
        ['fpboom', () => { window.curbsideDemo.blastNearestCars?.(4); }],
        ['chase', () => { const g = window.curbsideDemo; if (g.onFoot) g.toggleOnFoot(); g.setCameraMode?.('chase'); g.setAutoDemo(true); g.setHeat(3); }],
        ['eventview', () => { const g = window.curbsideDemo; g.setHeat(0); g.events?.start('van-heist'); const at = g.events?.where('van-heist'); if (at) g.teleport(at.x + 9, at.z + 9); }],
        ['idle', () => { const g = window.curbsideDemo; g.events?.stop(); g.setAutoDemo(false); g.setCameraMode?.('overhead'); }],
      ];
      for (const [name, fn] of steps) {
        await pg.evaluate(fn);
        await waitFrames(14);
        const s = await pg.evaluate(() => ({ waits: window.curbsideDeferredShaders().totalWaits, untracked: window.__j199Rec.untracked }));
        if (s.untracked > 0 || s.waits > 0) {
          console.log(`  step ${name} @ ${label}: waits=${s.waits} untracked=${s.untracked}`);
        }
      }
    }

    const finalState = await pg.evaluate(() => ({
      rec: window.__j199Rec,
      deferred: window.curbsideDeferredShaders(),
    }));
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`${label} (${secs}s) startPending=[${startSnap.deferred.pending.join(',')}] endPending=[${finalState.deferred.pending.join(',')}] allReady=${finalState.deferred.allReady} waits=${finalState.deferred.totalWaits} ${JSON.stringify(finalState.deferred.waits)} tracked=${finalState.rec.tracked} shaderBook=${finalState.rec.shaderBook} untracked=${finalState.rec.untracked} calls=[${finalState.rec.calls.join(',')}]`);
    for (const st of finalState.rec.stacks) console.log(`  stack: ${st}`);

    if (finalState.deferred.totalWaits > 0) errors.push(`deferred waits observed during immediate play: ${JSON.stringify(finalState.deferred.waits)}`);
    if (finalState.rec.untracked > 0) errors.push(`${finalState.rec.untracked} untracked pipeline compiles during immediate play: [${finalState.rec.calls.join(',')}]`);
  } catch (e) {
    errors.push(`run error: ${String(e).split('\n')[0]}`);
  }
  await ctx.close();
  await b.close();
  if (warnings.length) {
    console.log(`WARN ${label}:`);
    for (const w of [...new Set(warnings)].slice(0, 8)) console.log(`     ${w}`);
    if (warnings.some((w) => WARN_FAIL.test(w))) errors.push(...warnings.filter((w) => WARN_FAIL.test(w)));
  }
  if (errors.length) {
    console.log(`FAIL ${label}`);
    for (const e of [...new Set(errors)].slice(0, 10)) console.log(`     ${e}`);
    return false;
  }
  console.log(`PASS ${label}`);
  return true;
}

let ok = true;
for (const backend of backends) {
  if (!(await runOne(backend, false))) ok = false;
  if (includeBlackout && !(await runOne(backend, true))) ok = false;
}
stopPreview();
console.log(ok ? '\nimmediate-drive checks clean' : '\nimmediate-drive check FAILED');
process.exit(ok ? 0 : 1);
