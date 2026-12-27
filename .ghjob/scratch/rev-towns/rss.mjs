import { preview } from 'vite';
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
const server = await preview({ configFile: 'tools/editor/vite.config.ts', preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser();
const { execSync } = await import('node:child_process');
const rss = () => execSync('ps -eo rss,args').toString().split('\n').filter((l) => l.includes('--type=gpu-process')).reduce((a, l) => a + Number(l.trim().split(' ')[0]), 0) / 1024 | 0;
for (const gpu of [false, true]) try {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 } }), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.addInitScript(() => { const P = globalThis.GPUDevice?.prototype; window.__gpu = { bufs: 0, tex: 0 }; if (!P) return; for (const [k, n, c] of [['createBuffer', 'bufs', GPUBuffer], ['createTexture', 'tex', GPUTexture]]) { const f = P[k]; P[k] = function (d) { const r = f.call(this, d); __gpu[n] += k === 'createBuffer' ? d.size : 1; r.__n = k === 'createBuffer' ? d.size : 1; return r; }; const x = c.prototype.destroy; c.prototype.destroy = function () { if (this.__n) { __gpu[n] -= this.__n; this.__n = 0; } return x.call(this); }; } });
  await page.goto(server.resolvedUrls.local[0] + 'world.html?world=town&probe' + (gpu ? '' : '&webgl'));
  const ready = () => page.waitForFunction(() => window.__roads?.view.metrics.ready && window.__roads.view.metrics.draws > 0, null, { timeout: 120000 });
  await ready(); await page.click('#town'); await page.click('#newTown'); await ready(); await page.click('#undo'); await ready();
  const held = async (n) => { try { const { result } = await cdp.send('Runtime.evaluate', { expression: n + '.prototype' }); if (!result.objectId) return null; const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId }); const { result: r } = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, functionDeclaration: 'function(){return this.length}' }); await cdp.send('Runtime.releaseObject', { objectId: objects.objectId }); return r.value; } catch (e) { return null; } };
  const mem = async (n) => { for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage'); const o = { gpuProcessMB: rss(), heapMB: Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e5) / 10, gpu: await page.evaluate(() => __gpu) }; for (const k of gpu ? ['GPURenderPipeline', 'GPUShaderModule', 'GPUBuffer', 'GPUTexture', 'GPUBindGroup'] : ['WebGLProgram', 'WebGLShader', 'WebGLBuffer', 'WebGLTexture', 'WebGLVertexArrayObject']) o[k] = await held(k); console.log(gpu ? 'webgpu' : 'webgl', n, JSON.stringify(o)); };
  await mem('start');
  for (let i = 1; i <= 40; i++) { await page.click('#redo'); await page.waitForTimeout(50); await ready(); await page.waitForTimeout(100); await page.click('#undo'); await page.waitForTimeout(50); await ready(); await page.waitForTimeout(100); if (i % 10 === 0) await mem('after ' + i + ' redo+undo'); }
  await ctx.close();
} catch (e) { console.log('FAILED', gpu, e.message.slice(0, 400)); }
await browser.close(); await server.close();
