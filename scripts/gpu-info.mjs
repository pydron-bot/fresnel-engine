#!/usr/bin/env node
/**
 * Print the headless browser's GPU environment for each launch configuration the smoke test can use:
 * the WebGPU adapter (info + key limits), whether a WebGPU canvas keeps presenting frames, and the
 * WebGL unmasked renderer, which names the ANGLE backend in use (chrome:// pages are blocked in headless). Run it in CI before the smoke test so a
 * runner whose graphics stack differs (and makes WebGPU drop its device) is diagnosable from the log. The first entry
 * (`smoke`) is the launch the smoke test uses (scripts/headless-gpu.mjs); `GPUINFO_LOG=1` adds Chromium's stderr
 * logging (with `DEBUG=pw:browser`), `GPUINFO_HEADED=1` runs headed (under xvfb-run).
 *
 *   node scripts/gpu-info.mjs
 */
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { bundledSwiftShaderIcd, launchGpuBrowser } from './headless-gpu.mjs';

const CONFIGS = {
  'angle-vulkan': ['--use-angle=vulkan', '--use-vulkan=swiftshader'],
  'angle-swiftshader': ['--use-angle=swiftshader'],
};
const COMMON = [
  ...(process.env.GPUINFO_LOG === '1' ? ['--enable-logging=stderr', '--v=0'] : []),
  '--enable-unsafe-webgpu',
  '--enable-unsafe-swiftshader',
  '--use-webgpu-adapter=swiftshader',
  '--enable-features=Vulkan',
  '--ignore-gpu-blocklist',
];
/** Browser builds to probe: Playwright's headless shell, its full Chromium in new-headless mode, and the system's
 * Google Chrome stable (preinstalled on GitHub's Ubuntu runners). `--browsers=shell,chromium,chrome` to pick. */
const HEADED = process.env.GPUINFO_HEADED === '1'; // run under xvfb-run on CI
const BROWSERS = {
  shell: { headless: !HEADED },
  chromium: { headless: !HEADED, channel: 'chromium' },
  chrome: { headless: !HEADED, channel: 'chrome' },
};
const pickArg = process.argv.find((a) => a.startsWith('--browsers='));
const browserNames = pickArg ? pickArg.split('=')[1].split(',') : Object.keys(BROWSERS);

// A tiny page on http://localhost (WebGPU needs a secure context) that renders frames to a WebGPU canvas.
const PAGE = `<!doctype html><canvas id=c width=256 height=256></canvas><script type=module>
const out = { gpu: !!navigator.gpu };
try {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  out.webglRenderer = gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : null;
} catch (e) { out.webglRenderer = 'error: ' + e; }
try {
  const a = await navigator.gpu?.requestAdapter();
  if (a) {
    const l = a.limits;
    out.adapter = { ...(a.info ? { vendor: a.info.vendor, arch: a.info.architecture, device: a.info.device, desc: a.info.description } : {}) };
    out.limits = { maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxSamplers: l.maxSamplersPerShaderStage, maxTex2D: l.maxTextureDimension2D };
    const d = await a.requestDevice();
    let lost = null; d.lost.then((i) => { lost = i.reason + ': ' + i.message; });
    const ctx = document.getElementById('c').getContext('webgpu');
    ctx.configure({ device: d, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
    let frames = 0, err = null;
    for (let i = 0; i < 60; i++) {
      try {
        const enc = d.createCommandEncoder();
        const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: i / 60, g: 0.3, b: 0.6, a: 1 } }] });
        pass.end();
        d.queue.submit([enc.finish()]);
        const buf = d.createBuffer({ size: 4096, usage: GPUBufferUsage.VERTEX, mappedAtCreation: true }); buf.unmap(); buf.destroy();
        await new Promise((r) => requestAnimationFrame(r));
        frames++;
      } catch (e) { err = String(e).slice(0, 200); break; }
    }
    out.present = { frames, err, lost };
  }
} catch (e) { out.error = String(e).slice(0, 200); }
window.__done = out;
</script>`;

const server = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE); }).listen(0);
const port = server.address().port;

// The configuration the smoke test uses (bundled SwiftShader ICD forced for the Vulkan loader).
console.log(`bundled SwiftShader ICD: ${bundledSwiftShaderIcd() ?? 'not found'}`);
browserNames.unshift('smoke');
for (const bn of browserNames) for (const [name, flags] of Object.entries(CONFIGS)) {
  let b;
  try {
    if (bn === 'smoke' && name !== 'angle-vulkan') continue;
    b = bn === 'smoke' ? await launchGpuBrowser('vulkan', { extraArgs: process.env.GPUINFO_LOG === '1' ? ['--enable-logging=stderr', '--v=0'] : [] }) : await chromium.launch({ ...BROWSERS[bn], args: [...COMMON, ...flags] });
  } catch (e) {
    console.log(`== ${bn} / ${name}: not available (${String(e).split('\n')[0].slice(0, 120)})`);
    continue;
  }
  try {
    const p = await b.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 200)); });
    await p.goto(`http://localhost:${port}/`);
    const res = await p.waitForFunction(() => window.__done, null, { timeout: 60_000 }).then((h) => h.jsonValue()).catch((e) => ({ timeout: String(e).split('\n')[0] }));
    console.log(`== ${bn} / ${name} (${b.version()})`);
    const { webglRenderer, ...gpu } = res;
    console.log(`   WebGL renderer (ANGLE backend): ${webglRenderer}`);
    console.log(`   WebGPU: ${JSON.stringify(gpu)}`);
    if (errors.length) console.log(`   console: ${[...new Set(errors)].slice(0, 4).join(' | ')}`);
  } finally {
    await b.close();
  }
}
server.close();
