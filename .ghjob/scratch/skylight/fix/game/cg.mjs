// cg.mjs <webgpu|webgl> <none|first|all> <url> <tag>: Curbside as an iPhone, with three's DFG table lost on its way to the GPU (the first time, or every time).
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [be, mode, url, tag] = process.argv.slice(2);
const b = await launchGpuBrowser(be === 'webgl' ? 'swiftshader' : 'vulkan');
const p = await b.newPage({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1' });
await p.addInitScript((mode) => {
  window.lost = 0; const lose = () => mode === 'all' ? !!++window.lost : mode === 'first' && !window.lost++;
  if (globalThis.GPUQueue) { const W = GPUQueue.prototype.writeTexture; GPUQueue.prototype.writeTexture = function (d, ...r) { const t = d.texture; if (t.format === 'rg16float' && t.width === 16 && t.height === 16) { console.log('@@ table upload'); if (lose()) return; } return W.call(this, d, ...r); }; }
  const G = WebGL2RenderingContext.prototype; for (const k of ['texSubImage2D', 'texImage2D']) { const f = G[k]; G[k] = function (...a) { if (a.includes(16) && a.includes(this.RG) && a.includes(this.HALF_FLOAT) && a.at(-1)) { console.log('@@ table upload'); if (lose()) return; } return f.apply(this, a); }; }
}, mode);
p.on('console', (m) => { const t = m.text(); if (t.startsWith('@@') || t.includes('[lighting]') || m.type() === 'error') console.log(tag, t.slice(0, 300)); }); p.on('pageerror', (e) => console.log('PAGE', e.message));
const t0 = Date.now(); await p.goto(url + (be === 'webgl' ? '?backend=webgl' : ''));
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(i ? 30000 : 60000);
  const s = await p.screenshot({ type: 'jpeg', quality: 60 }).catch((e) => (console.log(e.message), null)); if (!s) continue;
  const r = await p.evaluate(async (d) => { const m = new Image(); m.src = 'data:image/jpeg;base64,' + d; await m.decode(); const c = Object.assign(document.createElement('canvas'), { width: 852, height: 393 }), g = c.getContext('2d'); g.drawImage(m, 0, 0); const q = g.getImageData(300, 100, 550, 290).data; let n = 0; for (let i = 0; i < q.length; i += 4) if (q[i] + q[i + 1] + q[i + 2] < 15) n++; const P = globalThis.__fresnelPipeline; return { black: +(n / (q.length / 4)).toFixed(3), lost: window.lost, lighting: P?.lighting, clock: (document.body.innerText.match(/\d?\d:\d\d ?[ap]m/i) || [])[0], frames: P?.renderer?.info?.frame }; }, s.toString('base64'));
  console.log('RESULT', tag, be, mode, ((Date.now() - t0) / 1000).toFixed(0) + 's', JSON.stringify(r));
  if (i === 0 || i === 1 || i === 5) { console.log(`PIC ${tag}-${be}-${mode}-${i} ` + s.toString('base64')); }
  if (i === 1) await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find((b) => /^\s*Drive/i.test(b.innerText)); x?.click(); console.log('@@ drive', !!x); });
}
await b.close();
