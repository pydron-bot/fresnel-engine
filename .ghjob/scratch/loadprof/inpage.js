// Runs in the page before anything else. With ?prof: records each node build and the prewarm's own windows.
(() => {
  const opt = window.__opt = JSON.parse(document.currentScript?.dataset?.opt ?? 'null') ?? window.__optIn ?? {};
  const rec = window.__rec = { slices: [], force: [], builds: [], marks: [], gets: [], t: {}, calls: {}, ext: null };
  if (opt.fakeParallel) {
    // As in a browser that has KHR_parallel_shader_compile: nothing is asked of a program until every shader is built.
    const P = WebGL2RenderingContext.prototype;
    const { getExtension, getProgramParameter } = P;
    P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91B1 } : getExtension.call(this, n); };
    P.getProgramParameter = function (p, q) { return q === 0x91B1 ? !!rec.t.built : getProgramParameter.call(this, p, q); };
  }
  const now = () => performance.now();
  let pipe = null;
  Object.defineProperty(window, '__fresnelPipeline', { configurable: true, get: () => pipe, set(p) { pipe = p; try { install(p); } catch (e) { console.error('prof install', e); } } });
  const interned = new Map();
  window.__texts = [];
  const intern = (s) => { let i = interned.get(s); if (i === undefined) { interned.set(s, (i = window.__texts.length)); window.__texts.push(s); } return i; };
  function install(p) {
    if (p.__prof) return;
    p.__prof = true;
    const r = p.renderer;
    if (opt.records) {
      const counted = (proto, names) => { for (const n of names) { const f = proto?.[n]; if (typeof f !== 'function') continue; proto[n] = function () { if (rec.t.start && !rec.t.built) rec.calls[n] = (rec.calls[n] ?? 0) + 1; return f.apply(this, arguments); }; } };
      if (r.backend.isWebGPUBackend) {
        counted(self.GPUDevice?.prototype, ['createShaderModule', 'createRenderPipelineAsync', 'createRenderPipeline', 'createBindGroup', 'createBindGroupLayout', 'createPipelineLayout', 'createBuffer', 'createTexture', 'createSampler', 'createCommandEncoder']);
        counted(self.GPUQueue?.prototype, ['submit', 'writeBuffer', 'writeTexture', 'copyExternalImageToTexture']);
      } else counted(WebGL2RenderingContext.prototype, ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'useProgram', 'getUniformBlockIndex', 'uniformBlockBinding', 'getUniformLocation', 'shaderSource', 'texImage2D', 'texSubImage2D', 'texStorage2D', 'bufferData', 'bufferSubData', 'generateMipmap', 'checkFramebufferStatus', 'readPixels']);
      const stack = [];
      r.debug.onNodeBuilderCreated = (b, ro) => {
        const e = { t0: now(), t1: 0, st: {}, ro, b, sc: ro.scene?.name || ro.scene?.type || '', tx: (ro.context?.textures ?? []).map((t) => t.name || '?').join('|'), wh: `${ro.context?.width}x${ro.context?.height}`, nodes: 0, parent: stack.length ? stack[stack.length - 1] : -1, code: 0, upd: 0, vs: -1, fs: -1 };
        const id = rec.builds.push(e) - 1;
        const { build, setBuildStage, buildCode, buildUpdateNodes } = b;
        let cur = 'prebuild', last = 0;
        b.setBuildStage = function (s) {
          const t = now();
          e.st[cur] = (e.st[cur] ?? 0) + t - last; last = t;
          const next = s ?? 'none';
          if (next !== cur) rec.marks.push(t, next);
          cur = next;
          return setBuildStage.call(this, s);
        };
        b.buildCode = function () { const t = now(); rec.marks.push(t, 'buildCode'); const x = buildCode.call(this); e.code = now() - t; return x; };
        b.buildUpdateNodes = function () { rec.marks.push(now(), 'updateNodes'); return buildUpdateNodes.call(this); };
        b.build = function () {
          stack.push(id); e.t0 = last = now(); rec.marks.push(last, 'prebuild');
          try { return build.call(this); } finally {
            e.t1 = now(); rec.marks.push(e.t1, 'after');
            stack.pop();
            e.vs = intern(this.vertexShader ?? ''); e.fs = intern(this.fragmentShader ?? this.computeShader ?? ''); e.nodes = this.nodes?.length ?? 0;
            e.b = null;
          }
        };
      };
      const { recordFrame, forcePrewarmState } = p;
      if (opt.whatIf) {
        // What if a pass whose MRT writes no lit colour (the pre-pass: normals, reflectivity) didn't build the lighting?
        const on = r.debug.onNodeBuilderCreated; let patched = false; rec.skipped = 0;
        r.debug.onNodeBuilderCreated = (b, ro) => {
          if (!patched) { let q = ro.material; while (q && !(Object.hasOwn(q, 'setupLighting') && Object.hasOwn(q, 'setupOutgoingLight'))) q = Object.getPrototypeOf(q); if (q) { patched = true; const { setupLighting } = q; q.setupLighting = function (builder) { const m = r.getMRT(); if (m?.outputNodes?.reflectivity && r.getRenderTarget() !== null) { rec.skipped++; return this.setupOutgoingLight(builder); } return setupLighting.call(this, builder); }; } }
          on(b, ro);
        };
      }
      p.recordFrame = function (...a) { const t = now(); try { return recordFrame.apply(this, a); } finally { rec.slices.push([t, now()]); } };
      p.forcePrewarmState = function (...a) { const t = now(); const undo = forcePrewarmState.apply(this, a); rec.force.push([t, now()]); return () => { const u = now(); undo(); rec.force.push([u, now()]); }; };
    }
    const { prewarm } = p;
    p.prewarm = async function (o = {}) {
      if (rec.t.start) return prewarm.call(this, o);
      if (window.__profStart) await window.__profStart();
      const { onProgress } = o;
      rec.t.start = now();
      const res = await prewarm.call(this, { ...o, onProgress(d, n, phase) { if (phase === 'compile' && !rec.t.built) rec.t.built = now(); return onProgress?.(d, n, phase); } });
      rec.t.end = now();
      rec.result = res;
      if (window.__profStop) await window.__profStop();
      return res;
    };
  }
  /** What each build was for, worked out once the profile is over. */
  window.__summary = () => {
    const h = (s) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (b >>> 0).toString(36) + (a >>> 0).toString(36); };
    const tryIt = (f) => { try { return f(); } catch (e) { return `!${e.message}`.slice(0, 60); } };
    // The same code but for the numbers three gave its names; and also but for the sizes of its arrays.
    const plain = (code) => { const names = new Map(); return code.replace(/\b(nodeUniform|nodeVarying|nodeVar|nodeConst|nodeAttribute|NodeBuffer_|nodeBuffer|f_|v_)(\d+)\b/g, (all, k) => { if (!names.has(all)) names.set(all, `${k}#${names.size}`); return names.get(all); }); };
    // (Declarations in a uniform block follow the order of the names: sort the lines as well.)
    const sorted = (code) => plain(code).split('\n').map((l) => l.trim()).sort().join('\n');
    const sizes = (code) => code.replace(/\[\s*\d+u?\s*\]/g, '[N]').replace(/(array<[^,<>]+(?:<[^<>]*>)?),\s*\d+u?\s*>/g, '$1, N>').replace(/\/\/.*$/gm, '');
    const texts = window.__texts.map((s) => ({ n: s.length, exact: h(s), plain: h(plain(s)), size: h(sorted(sizes(s))) }));
    const props = (m) => { let k = ''; for (const n of Object.keys(m)) { if (/^(is[A-Z]|_)|^(visible|version|uuid|name|opacity|userData)$/.test(n)) continue; const v = m[n]; const t = typeof v; k += `${n}=${v === null ? 'null' : t === 'number' ? (n === 'side' ? v : v !== 0 ? 1 : 0) : t === 'object' ? (v.isTexture ? `{tex${v.mapping}}` : '{}') : t === 'function' ? 'fn' : v},`; } return k; };
    const path = (o) => { const a = []; for (let p = o; p && a.length < 5; p = p.parent) if (p.name) a.push(p.name); return a.join(' < '); };
    const builds = rec.builds.map((e) => {
      const { ro } = e; const o = ro.object ?? {}; const m = ro.material ?? {}; const c = ro.context ?? {}; const src = ro._sourceMaterial;
      return {
        t0: e.t0, t1: e.t1, st: e.st, code: e.code, nodes: e.nodes, parent: e.parent, vs: e.vs, fs: e.fs,
        key: ro.initialCacheKey, mat: m.uuid, matName: m.name || '', matType: m.type, matVer: m.version, shadowMat: m.isShadowPassMaterial === true,
        src: src?.uuid ?? null, srcName: src ? src.name || src.type : null,
        obj: o.uuid, objName: path(o), objType: o.type, inst: o.isInstancedMesh === true, count: o.count ?? null, skin: o.skeleton?.bones?.length ?? 0, batched: o.isBatchedMesh === true,
        ctx: c.id ?? null, mrt: c.mrt?.id ?? null, tex: e.tx, size: e.wh, samples: c.sampleCount,
        scene: e.sc, cam: `${ro.camera?.type}:${ro.camera?.name ?? ''}`, lights: ro.lightsNode?.id ?? null, nLights: ro.lightsNode?._lights?.length ?? null,
        geom: tryIt(() => ro.getGeometryCacheKey()), custom: h(tryIt(() => String(m.customProgramCacheKey?.()))), props: h(tryIt(() => props(m))), dyn: tryIt(() => ro.getDynamicCacheKey()), clip: ro.clippingContextCacheKey ?? null, recv: o.receiveShadow === true, cast: o.castShadow === true,
        pass: ro.passId ?? null,
      };
    });
    return { builds, texts, slices: rec.slices, force: rec.force, marks: rec.marks, t: rec.t, calls: rec.calls, skipped: rec.skipped, result: rec.result };
  };
})();
