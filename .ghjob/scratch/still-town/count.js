// Counts every device call per animation frame, by world (play / behind), with stacks for the big ones.
(() => {
  if (!window.GPUDevice || window.__cnt) return;
  Error.stackTraceLimit = 40;
  const C = (window.__cnt = { frames: [], cur: null, inflight: 0, seen: new Map(), usedOnce: new WeakSet(), madeBy: new WeakMap(), notes: [], marks: [], steps: [], step: null, bursts: [], burst: null });
  const T = () => performance.now();
  let stepNo = 0;
  const raf = window.requestAnimationFrame.bind(window);
  const fresh = (i, t) => ({ i, t, play: {}, behind: {}, big: [], notes: [], inflight: 0, peak: 0 });
  C.cur = fresh(0, 0);
  let perf = null;
  const world = () => {
    try { const d = window.curbsideDemo; perf ??= d?.pipeline?.perf ?? null; } catch {}
    return perf && perf.tot && perf.tot === perf.backgroundTotals ? 'behind' : 'play';
  };
  const hook = () => {
    if (!perf || perf.__hooked) return;
    perf.__hooked = true;
    const nb = perf.noteBehind.bind(perf);
    perf.noteBehind = (ms, what) => { if (C.on && (C.step || ms > 3)) { const p = window.curbsidePage?.next; C.steps.push({ n: stepNo, frame: C.cur.i, t: Math.round(T()), ms: Math.round(ms * 10) / 10, what, prog: p ? +p.progress.toFixed(3) : 0, inflight: C.inflight, ops: C.step?.ops ?? {}, list: C.step?.list ?? [] }); } C.step = null; stepNo++; C.cur.notes.push([Math.round(ms * 10) / 10, what]); return nb(ms, what); };
  };
  let n = 0;
  const tick = (t) => {
    raf(tick);
    hook();
    let s = {};
    try {
      const p = window.curbsidePage, d = window.curbsideDemo;
      s = { map: p?.map, next: p?.next?.state, prog: p?.next ? +p.next.progress.toFixed(3) : 0, x: Math.round(d?.playerPhys?.x ?? 0), z: Math.round(d?.playerPhys?.z ?? 0), v: Math.round(Math.hypot(d?.playerPhys?.vx ?? 0, d?.playerPhys?.vz ?? 0) * 3.6), phase: d?.crossing?.phase };
    } catch {}
    Object.assign(C.cur, s, { inflight: C.inflight, dt: Math.round(t - C.cur.t) });
    if (C.on) C.frames.push(C.cur);
    C.cur = fresh(++n, t);
    C.cur.peak = C.inflight;
  };
  raf(tick);
  const stack = () => (new Error().stack ?? '').split('\n').slice(3).map((l) => l.trim().replace(/^at /, '').replace(/\(?(https?:\/\/[^/]+)?\/[^ ]*\/([^/ ]+?)(\?[^:]*)?:(\d+):\d+\)?/, '$4')).filter((l) => !/count|__cnt/.test(l)).slice(0, 26);
  C.copies = [];
  const add = (op, bytes = 0, k = 1) => { const at = world(); const w = C.cur[at]; const e = (w[op] ??= [0, 0]); e[0] += k; e[1] += bytes; if (!C.on) return;
    if (at === 'behind') { const q = ((C.step ??= { ops: {}, list: [] }).ops[op] ??= [0, 0]); q[0] += k; q[1] += bytes; }
    else if (/^kill/.test(op)) { if (!C.burst) { const b = (C.burst = { frame: C.cur.i, t: Math.round(T()), map: window.curbsidePage?.map, next: window.curbsidePage?.next?.state, ops: {} }); queueMicrotask(() => { if (C.burst === b) C.burst = null; if (C.bursts.length < 20000) C.bursts.push(b); }); } const q = (C.burst.ops[op] ??= [0, 0]); q[0] += k; q[1] += bytes; const nn = q[0]; if (nn === 1 || nn === 200 || nn === 2000) (C.burst.by ??= []).push(op + nn + ': ' + stack().slice(2, 14).join(' < ')); } };
  const big = (op, bytes, what) => { if (C.on && world() === 'behind' && op !== 'writeTexture' && (C.step ??= { ops: {}, list: [] }).list.length < 60) C.step.list.push(`${op}${bytes ? ' ' + (bytes / 1048576).toFixed(2) + 'MB' : ''} ${what}`); if (C.on && C.cur.big.length < 400) C.cur.big.push([op, bytes, what, world(), stack()]); };
  const BPP = (f) => /bc|astc|etc2/.test(f) ? (/bc1|bc4|etc2-rgb8unorm|r11/.test(f) ? 0.5 : 1) : /rgba32/.test(f) ? 16 : /rgba16|rg32/.test(f) ? 8 : /^r8|stencil8$/.test(f) && !/depth/.test(f) ? 1 : /^rg8|^r16|depth16/.test(f) ? 2 : /32float-stencil8/.test(f) ? 5 : 4;
  const size = (s) => Array.isArray(s) || s?.[Symbol.iterator] ? [...s].concat([1, 1]).slice(0, 3) : [s.width, s.height ?? 1, s.depthOrArrayLayers ?? 1];
  const wrap = (P, name, before, after) => {
    const f = P?.prototype?.[name];
    if (!f) return;
    P.prototype[name] = function (...a) { before?.call(this, a); const r = f.apply(this, a); after?.call(this, r, a); return r; };
  };
  const D = GPUDevice, Q = GPUQueue;
  const lab = (d) => d?.label ?? '';
  wrap(D, 'createRenderPipelineAsync', null, function (p, [d]) {
    add('pipeAsync'); C.inflight++; C.cur.peak = Math.max(C.cur.peak, C.inflight);
    big('pipeAsync', 0, lab(d) + kb(d) + ' -> ' + (d.fragment?.targets ? [...d.fragment.targets].map((t) => t?.format).join('+') : 'depth only'));
    const w = world();
    const t0 = T(), s0 = stepNo; p.then((o) => { C.inflight--; if (C.on) C.marks.push([Math.round(t0), Math.round(T() - t0), s0, stepNo, lab(d)]); C.madeBy.set(o, [lab(d), w]); }, () => C.inflight--);
  });
  wrap(D, 'createRenderPipeline', null, (p, [d]) => { add('pipeSync'); big('pipeSync', 0, lab(d)); C.madeBy.set(p, [lab(d), world()]); });
  wrap(D, 'createComputePipeline', null, (p, [d]) => { add('compSync'); big('compSync', 0, lab(d)); });
  wrap(D, 'createComputePipelineAsync', ([d]) => { add('compAsync'); big('compAsync', 0, lab(d)); });
  const code = new WeakMap();
  wrap(D, 'createShaderModule', ([d]) => { add('module', d.code.length); }, (m, [d]) => code.set(m, d.code.length));
  const kb = (d) => ` wgsl v ${((code.get(d.vertex?.module) ?? 0) / 1024).toFixed(1)}K f ${((code.get(d.fragment?.module) ?? 0) / 1024).toFixed(1)}K`;
  wrap(D, 'createTexture', ([d]) => {
    const [w, h, l] = size(d.size), m = d.mipLevelCount ?? 1;
    const b = Math.round(w * h * l * BPP(d.format) * (d.sampleCount ?? 1) * (m > 1 ? 4 / 3 : 1));
    const rt = (d.usage & 16) !== 0;
    add(rt ? 'targetTex' : 'tex', b);
    if (b >= 65536 || rt) big('createTexture', b, `${w}x${h}x${l} ${d.format} mips ${m} s${d.sampleCount ?? 1}${rt ? ' ATTACH' : ''} ${lab(d)}`);
  });
  wrap(D, 'createBuffer', ([d]) => { add('buffer', d.size); if (d.size >= 262144) big('createBuffer', d.size, `${d.mappedAtCreation ? 'mapped ' : ''}usage ${d.usage} ${lab(d)}`); });
  wrap(D, 'createBindGroup', () => add('bindGroup'));
  wrap(Q, 'writeBuffer', ([, , data, off, n]) => { const el = data.BYTES_PER_ELEMENT ?? 1; const b = n !== undefined ? n * el : data.byteLength - (off ?? 0) * el; add('writeBuffer', b); if (b >= 262144) big('writeBuffer', b, ''); });
  wrap(Q, 'writeTexture', ([dst, , , s]) => { const [w, h, l] = size(s); const b = Math.round(w * h * l * BPP(dst.texture.format)); add('writeTexture', b); if (b >= 65536) big('writeTexture', b, `${w}x${h}x${l} ${dst.texture.format} ${dst.texture.label}`); });
  wrap(Q, 'copyExternalImageToTexture', ([src, dst, s]) => { const [w, h] = size(s); add('copyImage', w * h * 4); big('copyImage', w * h * 4, `${w}x${h} ${src.source?.constructor?.name} ${dst.texture.label} mips ${dst.texture.mipLevelCount}`); });
  { const f = Q.prototype.copyExternalImageToTexture; Q.prototype.copyExternalImageToTexture = function (...a) { const t = T(); try { return f.apply(this, a); } finally { if (C.on) C.copies.push([Math.round((T() - t) * 10) / 10, a[0].source?.constructor?.name, size(a[2]).join('x'), C.inflight, world(), window.curbsidePage?.next?.progress ?? 0]); } }; }
  wrap(Q, 'submit', ([l]) => add('submit', 0));
  wrap(Q, 'onSubmittedWorkDone', () => add('workDone'));
  wrap(GPUCommandEncoder, 'beginRenderPass', ([d]) => {
    add('pass');
  }, (p, [d]) => { p.__l = lab(d); });
  wrap(GPUCommandEncoder, 'beginComputePass', () => add('computePass'));
  wrap(GPUCommandEncoder, 'copyTextureToTexture', () => add('copyT2T'));
  const used = (p) => {
    if (!p || C.usedOnce.has(p)) return;
    C.usedOnce.add(p);
    add('firstUse');
    if (C.on) big('firstUse', 0, (C.madeBy.get(p) ?? ['?']).join(' made in '));
  };
  for (const E of [GPURenderPassEncoder, window.GPURenderBundleEncoder]) {
    wrap(E, 'setPipeline', function ([p]) { this.__p = p; });
    wrap(E, 'draw', function ([v, i = 1]) { add('draw', (v * i) / 3); used(this.__p); });
    wrap(E, 'drawIndexed', function ([v, i = 1]) { add('draw', (v * i) / 3); used(this.__p); });
    wrap(E, 'drawIndirect', function () { add('drawInd'); used(this.__p); });
    wrap(E, 'drawIndexedIndirect', function () { add('drawInd'); used(this.__p); });
  }
  wrap(GPUComputePassEncoder, 'dispatchWorkgroups', () => add('dispatch'));
  wrap(GPUTexture, 'destroy', function () { add('killTex', Math.round(this.width * this.height * this.depthOrArrayLayers * BPP(this.format))); });
  wrap(GPUBuffer, 'destroy', function () { add('killBuf', this.size); });
})();
