// game.mjs <webgpu|webgl> <mode>: the live game as an iPhone, with one upload or bake lost on the way to the GPU. Pictures as base64 in the log.
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
const [be, mode] = process.argv.slice(2);
const b = await launchGpuBrowser(be === 'webgl' ? 'swiftshader' : 'vulkan');
const p = await b.newPage({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1' });
if (process.env.NOGUARD) await p.addInitScript(() => { globalThis.__noDfgGuard = true; });
await p.addInitScript((mode) => {
  const T0 = performance.now(), say = (...a) => console.log('@@', ((performance.now() - T0) / 1000).toFixed(1), ...a);
  if (globalThis.GPUQueue) {
    const W = GPUQueue.prototype.writeTexture; let held = null;
    GPUQueue.prototype.writeTexture = function (d, data, l, s) {
      const t = d.texture;
      if (t.format === 'rg16float' && t.width === 16 && t.height === 16) { say('DFG table upload', t.label, mode); if (mode.startsWith('dfg')) { held = [{ texture: d.texture }, data.slice(), { bytesPerRow: 64 }, [16, 16], this]; if (mode === 'dfgback') setTimeout(() => { W.call(held[4], held[0], held[1], held[2], held[3]); say('DFG table uploaded again'); }, 110000); return; } }
      return W.call(this, d, data, l, s);
    };
    const C = GPUDevice.prototype.createCommandEncoder; let n = 0;
    GPUDevice.prototype.createCommandEncoder = function (d) { const e = C.call(this, d); const B = e.beginRenderPass; e.beginRenderPass = function (x) { if (/PMREM/.test(e.label + (x.label || ''))) n++; return B.call(this, x); }; return e; };
    if (mode === 'env') { const S = GPUQueue.prototype.submit; const V = GPUTexture.prototype.createView; const pm = new WeakSet(); GPUTexture.prototype.createView = function (d) { const v = V.call(this, d); if (/PMREM/.test(this.label)) pm.add(v); return v; };
      const lost = new WeakSet(); GPUDevice.prototype.createCommandEncoder = function (d) { const e = C.call(this, d); const B = e.beginRenderPass, F = e.finish; let bad = false; e.beginRenderPass = function (x) { for (const c of x.colorAttachments) if (c && pm.has(c.view)) bad = true; return B.call(this, x); }; e.finish = function (x) { const c = F.call(this, x); if (bad) { lost.add(c); if (n++ < 2) say('a bake pass lost'); } return c; }; return e; };
      GPUQueue.prototype.submit = function (l) { return S.call(this, l.filter((c) => !lost.has(c))); }; }
  }
  const G = globalThis.WebGL2RenderingContext?.prototype;
  if (G) for (const k of ['texSubImage2D', 'texImage2D']) { const f = G[k]; G[k] = function (...a) { if (a.includes(16) && a.includes(this.RG) && a.includes(this.HALF_FLOAT)) { say('DFG table upload', k, mode); if (mode.startsWith('dfg')) return; } return f.apply(this, a); }; }
}, mode);
p.on('console', (m) => { const t = m.text(); if (t.startsWith('@@') || m.type() === 'error') console.log(t.slice(0, 300)); }); p.on('pageerror', (e) => console.log('PAGE', e.message));
await p.goto((process.env.URL || 'https://deeek.org/fresnel-engine/curbside/') + (be === 'webgl' ? '?backend=webgl' : ''));
for (let i = 0; i < 4; i++) {
  await p.waitForTimeout(45000);
  const s = await p.screenshot({ type: 'jpeg', quality: 60 }).catch((e) => (console.log(e.message), null)); if (!s) continue;
  console.log('@@@ pic ' + be + '-' + mode + '-' + i); console.log(s.toString('base64').replace(/(.{900})/g, '$1\n')); console.log('@@@ endpic');
  if (i === 1) await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find((b) => /^\s*Drive/i.test(b.innerText)); x?.click(); console.log('@@ drive', !!x); });
}
await b.close();
