// Shared by the review checks. Counts what the page asks of the graphics interface and gives back.
export const counters = () => {
  const live = (window.__live = { made: {}, gone: {}, bytes: 0, contexts: 0, pipelines: 0, lost: 0 });
  const refs = (window.__refs = {}); const dead = new WeakSet(); const keep = (k, o) => { (refs[k] ??= []).push(new WeakRef(o)); return o; }; window.__held = () => { const r = {}; for (const k in refs) r[k] = refs[k].filter((w) => { const o = w.deref(); return o && !dead.has(o); }).length; return r; };
  const add = (o, k) => (o[k] = (o[k] ?? 0) + 1);
  const p = WebGL2RenderingContext.prototype;
  for (const k of ['Buffer', 'Texture', 'Program', 'Shader', 'Framebuffer', 'Renderbuffer', 'VertexArray', 'Sampler']) {
    const c = p['create' + k], d = p['delete' + k];
    p['create' + k] = function (...a) { add(live.made, k); return keep(k, c.apply(this, a)); };
    p['delete' + k] = function (x) { if (x) { add(live.gone, k); dead.add(x); } return d.call(this, x); };
  }
  const link = p.linkProgram; p.linkProgram = function (x) { live.pipelines++; return link.call(this, x); };
  const get = HTMLCanvasElement.prototype.getContext; const seen = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (t, ...a) { const c = get.call(this, t, ...a); if (/webg/.test(t) && c && !seen.has(c)) { seen.add(c); live.contexts++; this.addEventListener('webglcontextlost', () => live.lost++); (window.__canvases ??= []).push(new WeakRef(this)); } return c; };
  if (window.GPUDevice) {
    const d = GPUDevice.prototype;
    for (const [m, C, k] of [['createBuffer', GPUBuffer, 'Buffer'], ['createTexture', GPUTexture, 'Texture']]) {
      const c = d[m]; const mine = new WeakSet();
      d[m] = function (desc) { const o = c.call(this, desc); add(live.made, k); mine.add(o); return keep(k, o); };
      const x = C.prototype.destroy; C.prototype.destroy = function () { if (mine.delete(this)) { add(live.gone, k); dead.add(this); } return x.call(this); };
    }
    for (const m of ['createRenderPipeline', 'createRenderPipelineAsync']) { const c = d[m]; d[m] = function (...a) { live.pipelines++; const o = c.apply(this, a); if (o instanceof GPURenderPipeline) keep('Pipeline', o); else o.then((q) => keep('Pipeline', q), () => {}); return o; }; }
  }
};
export const alive = () => { const l = window.__live, o = {}; for (const k in l.made) o[k] = l.made[k] - (l.gone[k] ?? 0); return { ...o, pipelines: l.pipelines, contexts: l.contexts, lost: l.lost, reachableAfterGC: window.__held() }; };
export const heap = async (cdp) => { for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage'); return +((await cdp.send('Runtime.getHeapUsage')).usedSize / 2 ** 20).toFixed(1); };
