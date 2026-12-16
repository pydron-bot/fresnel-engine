/**
 * Occlusion probe, page side (scripts/occlusion-probe.mjs injects it). Plain browser JS, no imports: it reaches the
 * renderer through the page's own objects.
 *
 *   const probe = __occlusionProbe.install({ renderer, scene, camera, wrap: { obj, key }, depthTexture: () => tex })
 *   await probe.analyse()     one frame: what the camera pass drew, and what of it is hidden behind that frame's depth
 *   await probe.timeAB(n)     n frames alternating normal / object-hidden: the camera pass's GPU ms in each
 *
 * "Hidden" = the object's (or instance's) world bounding box projects to a screen rectangle in which every depth
 * texel is nearer than the box's nearest corner: drawing it changed no pixel. Two tests:
 *   exact  every texel under the rectangle (at most ~40k texels: coarser max-depth mip for bigger rectangles)
 *   hiz    a Hi-Z style test: the max-depth mip where the rectangle spans ≤ 4 texels a side (what a GPU culler gets)
 * Bounds are the CPU-side geometry boxes (instance matrices, batched geometry boxes); objects the CPU cannot bound
 * (GPU-driven instances, displaced terrain) are reported as "unbounded" and counted visible.
 */
(() => {
  const WGSL = (ms) => /* wgsl */ `
    @group(0) @binding(0) var src: ${ms ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'};
    @group(0) @binding(1) var<storage, read_write> dst: array<f32>;
    @group(0) @binding(2) var<uniform> dims: vec4<u32>;
    @compute @workgroup_size(8, 8)
    fn main(@builtin(global_invocation_id) id: vec3<u32>) {
      if (id.x >= dims.x || id.y >= dims.y) { return; }
      ${ms
        ? `var d = textureLoad(src, vec2<i32>(id.xy), 0);
           for (var s = 1u; s < dims.z; s++) { let v = textureLoad(src, vec2<i32>(id.xy), i32(s)); d = select(max(d, v), min(d, v), dims.w == 1u); }
           dst[id.y * dims.x + id.x] = d;`
        : `dst[id.y * dims.x + id.x] = textureLoad(src, vec2<i32>(id.xy), 0);`}
    }`;

  function install(o) {
    const { renderer, scene } = o;
    const backend = renderer.backend;
    const device = backend.device;
    const reversed = !!renderer.reversedDepthBuffer;
    /** Per render context seen this frame: { id, uid, label, draws, tris, records[] } */
    let frameCtx = new Map();
    let capture = false;
    /** From the latest analysis: what each timing mode removes. { occ|frust: { objects: Set, inst: Map<mesh, number[]> } } */
    let cullSets = null;
    const MODES = ['A', 'occ', 'frust'];
    const modeByFrame = new Map(); // ':f123' -> 'A' | 'B'
    const kindByUid = new Map(); // uid -> 'main' | 'persp' | 'ortho'
    let frameMode = 'A';

    // --- draw hook: every real draw (backend.draw) with its render context ---------------------------------------
    const info = renderer.info.render;
    const origDraw = backend.draw.bind(backend);
    backend.draw = (ro, inf) => {
      const t0 = info.triangles;
      const d0 = info.drawCalls;
      const r = origDraw(ro, inf);
      const ctx = ro.context;
      let c = frameCtx.get(ctx);
      if (!c) {
        const dt = ctx.depthTexture;
        let uid = null;
        try { uid = backend.get(ctx).timestampUID ?? null; } catch { /* */ }
        c = { ctx, uid, isMain: dt && dt === o.depthTexture(), cam: ro.camera, draws: 0, tris: 0, records: capture ? [] : null };
        frameCtx.set(ctx, c);
      }
      c.draws += info.drawCalls - d0;
      c.tris += info.triangles - t0;
      if (c.records) c.records.push({ object: ro.object, geometry: ro.geometry, material: ro.material, tris: info.triangles - t0, draws: info.drawCalls - d0 });
      return r;
    };

    // --- frame hook: around the page's render call -----------------------------------------------------------------
    const target = o.wrap.obj;
    const key = o.wrap.key;
    const origRender = target[key].bind(target);
    let onAfter = null;
    let timing = null;
    target[key] = (...a) => {
      frameCtx = new Map();
      const set = timing && frameMode !== 'A' && cullSets ? cullSets[frameMode] : null;
      const was = [];
      const swaps = [];
      if (set) {
        for (const ob of set.objects) { was.push(ob.visible); ob.visible = false; }
        for (const [m, drop] of set.inst) compact(m, drop, swaps);
      }
      let r;
      try { r = origRender(...a); } finally {
        if (set) { let i = 0; for (const ob of set.objects) ob.visible = was[i++]; }
        for (const f of swaps) f();
      }
      if (timing) {
        for (const c of frameCtx.values()) {
          if (!c.uid) continue;
          modeByFrame.set(c.uid.slice(c.uid.lastIndexOf(':f')), frameMode);
          kindByUid.set(c.uid, c.isMain ? 'main' : c.cam?.isOrthographicCamera ? 'ortho' : 'persp');
        }
        frameMode = MODES[(MODES.indexOf(frameMode) + 1) % MODES.length];
      }
      const cb = onAfter;
      onAfter = null;
      capture = false;
      if (cb) cb(frameCtx);
      return r;
    };

    /** Draw only the instances not in `drop` this frame (timing only): every per-instance attribute compacted. */
    function compact(m, drop, swaps) {
      const n = m.count;
      const dropSet = new Set(drop);
      const keep = [];
      for (let i = 0; i < n; i++) if (!dropSet.has(i)) keep.push(i);
      if (keep.length === n) return;
      const attrs = [m.instanceMatrix, m.instanceColor, ...Object.values(m.geometry.attributes).filter((a) => a.isInstancedBufferAttribute && a !== m.instanceMatrix)]
        .filter((a) => a && a.array && !a.isStorageBufferAttribute && !a.isInterleavedBufferAttribute);
      for (const a of attrs) {
        const sz = a.itemSize;
        const src = a.array;
        const dst = new src.constructor(src.length);
        for (let j = 0; j < keep.length; j++) { const k = keep[j] * sz; for (let c = 0; c < sz; c++) dst[j * sz + c] = src[k + c]; }
        const ranges = a.updateRanges;
        a.updateRanges = [];
        a.array = dst;
        a.needsUpdate = true;
        swaps.push(() => { a.array = src; a.updateRanges = ranges ?? []; a.needsUpdate = true; });
      }
      m.count = keep.length;
      swaps.push(() => { m.count = n; });
    }

    // --- depth readback (raw WebGPU: any depth format, MSAA folded to the farthest sample) -------------------------
    const pipes = {};
    function pipeFor(ms) {
      if (!pipes[ms]) {
        const module = device.createShaderModule({ code: WGSL(ms) });
        pipes[ms] = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
      }
      return pipes[ms];
    }
    async function readDepth() {
      const tex = o.depthTexture();
      const gtex = backend.get(tex).texture;
      const w = gtex.width;
      const h = gtex.height;
      const ms = gtex.sampleCount > 1;
      const pipe = pipeFor(ms);
      const size = w * h * 4;
      const buf = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const uni = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(uni, 0, new Uint32Array([w, h, gtex.sampleCount, reversed ? 1 : 0]));
      const bg = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: gtex.createView({ aspect: 'depth-only' }) },
          { binding: 1, resource: { buffer: buf } },
          { binding: 2, resource: { buffer: uni } },
        ],
      });
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
      pass.end();
      enc.copyBufferToBuffer(buf, 0, read, 0, size);
      device.queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(read.getMappedRange().slice(0));
      read.unmap();
      buf.destroy(); read.destroy(); uni.destroy();
      return { data, w, h, format: gtex.format, samples: gtex.sampleCount };
    }

    /** Farthest-depth mip chain (max, or min with a reversed buffer). */
    function pyramid(d) {
      const far = reversed ? Math.min : Math.max;
      const levels = [{ data: d.data, w: d.w, h: d.h }];
      while (levels.length < 12) {
        const p = levels[levels.length - 1];
        if (p.w <= 1 && p.h <= 1) break;
        const w = Math.max(1, Math.ceil(p.w / 2));
        const h = Math.max(1, Math.ceil(p.h / 2));
        const out = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const x0 = 2 * x, y0 = 2 * y, x1 = Math.min(x0 + 1, p.w - 1), y1 = Math.min(y0 + 1, p.h - 1);
            out[y * w + x] = far(far(p.data[y0 * p.w + x0], p.data[y0 * p.w + x1]), far(p.data[y1 * p.w + x0], p.data[y1 * p.w + x1]));
          }
        }
        levels.push({ data: out, w, h });
      }
      return levels;
    }

    // --- bounds ---------------------------------------------------------------------------------------------------
    const V = () => [0, 0, 0];
    const corners = Array.from({ length: 8 }, V);
    function boxCorners(bb, m) {
      // world corners of box bb ({min,max}) under 4x4 column-major m (Float32Array/number[] elements)
      let i = 0;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
        const x = a ? bb.max.x : bb.min.x, y = b ? bb.max.y : bb.min.y, z = c ? bb.max.z : bb.min.z;
        const o3 = corners[i++];
        o3[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
        o3[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        o3[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
    }
    function mul(a, b, out) { // out = a*b, column-major 4x4
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return out;
    }

    /**
     * Classify one world box against the depth: 'offscreen' | 'near' (crosses the near plane: visible) | 'visible' |
     * 'hidden', for the exact and the hiz test.
     */
    function testBox(bb, m, vp, levels, pad) {
      boxCorners(bb, m);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, nearZ = reversed ? -Infinity : Infinity;
      for (const p of corners) {
        let x = p[0], y = p[1], z = p[2];
        if (pad) { /* pad applied to bb by caller */ }
        const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
        const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
        const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14];
        const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
        if (cw <= 1e-4) return { exact: 'near', hiz: 'near' };
        const nx = cx / cw, ny = cy / cw, nz = cz / cw;
        if (nx < minX) minX = nx; if (nx > maxX) maxX = nx;
        if (ny < minY) minY = ny; if (ny > maxY) maxY = ny;
        nearZ = reversed ? Math.max(nearZ, nz) : Math.min(nearZ, nz);
      }
      if (maxX < -1 || minX > 1 || maxY < -1 || minY > 1) return { exact: 'offscreen', hiz: 'offscreen' };
      if (reversed ? nearZ < 0 : nearZ > 1) return { exact: 'offscreen', hiz: 'offscreen' };
      const L0 = levels[0];
      // NDC → texels (y down)
      const tx0 = Math.max(0, Math.floor((minX * 0.5 + 0.5) * L0.w));
      const tx1 = Math.min(L0.w - 1, Math.floor((maxX * 0.5 + 0.5) * L0.w));
      const ty0 = Math.max(0, Math.floor((0.5 - maxY * 0.5) * L0.h));
      const ty1 = Math.min(L0.h - 1, Math.floor((0.5 - minY * 0.5) * L0.h));
      const behind = (d) => (reversed ? d > nearZ : d < nearZ); // the stored depth is nearer than the box
      const scan = (lv) => {
        const L = levels[lv];
        const s = 1 << lv;
        const x0 = tx0 >> lv, x1 = Math.min(L.w - 1, tx1 >> lv), y0 = ty0 >> lv, y1 = Math.min(L.h - 1, ty1 >> lv);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!behind(L.data[y * L.w + x])) return 'visible';
        void s;
        return 'hidden';
      };
      let ex = 0;
      while ((((tx1 - tx0) >> ex) + 1) * (((ty1 - ty0) >> ex) + 1) > 40000 && ex < levels.length - 1) ex++;
      let hz = 0;
      while ((((tx1 >> hz) - (tx0 >> hz)) + 1 > 4 || ((ty1 >> hz) - (ty0 >> hz)) + 1 > 4) && hz < levels.length - 1) hz++;
      return { exact: scan(ex), hiz: scan(hz) };
    }

    function labelOf(ob) {
      const names = [];
      for (let p = ob; p && p !== scene && names.length < 3; p = p.parent) if (p.name) names.push(p.name);
      const kind = ob.isBatchedMesh ? 'batched' : ob.isInstancedMesh ? 'instanced' : ob.isSkinnedMesh ? 'skinned' : ob.isMesh ? 'mesh' : ob.type;
      const g = ob.geometry;
      const per = g ? Math.round((g.index ? g.index.count : g.attributes?.position?.count ?? 0) / 3) : 0;
      const mat = Array.isArray(ob.material) ? ob.material[0] : ob.material;
      const what = names.length ? '' : ` ${per}t ${mat?.type?.replace('NodeMaterial', '') ?? ''}${mat?.name ? `:${mat.name}` : ''}${ob.isInstancedMesh ? ` cap ${ob.instanceMatrix.count}` : ''}`;
      return `${names.join(' < ') || '(unnamed)'} [${kind}${what}]`;
    }

    const _m = new Float32Array(16);
    const _bb = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
    function padded(bb, pad) {
      _bb.min.x = bb.min.x - pad; _bb.min.y = bb.min.y - pad; _bb.min.z = bb.min.z - pad;
      _bb.max.x = bb.max.x + pad; _bb.max.y = bb.max.y + pad; _bb.max.z = bb.max.z + pad;
      return _bb;
    }

    /** Analyse one frame's records for the main camera context against its depth. */
    function analyseRecords(c, cam, depth, pad) {
      const levels = pyramid(depth);
      const vp = mul(cam.projectionMatrix.elements, cam.matrixWorldInverse.elements, new Float32Array(16));
      const tot = { draws: 0, tris: 0, instances: 0 };
      const res = {
        exact: { hiddenDraws: 0, hiddenDrawTris: 0, hiddenInstances: 0, hiddenInstanceTris: 0, offscreenDraws: 0, offscreenInstances: 0, offscreenTris: 0 },
        hiz: { hiddenDraws: 0, hiddenDrawTris: 0, hiddenInstances: 0, hiddenInstanceTris: 0, offscreenDraws: 0, offscreenInstances: 0, offscreenTris: 0 },
        unbounded: { draws: 0, tris: 0 },
      };
      const byLabel = new Map();
      const hiddenObjects = new Set();
      const sets = { occ: { objects: hiddenObjects, inst: new Map() }, frust: { objects: new Set(), inst: new Map() } };
      for (const r of c.records) {
        const ob = r.object;
        tot.draws += r.draws;
        tot.tris += r.tris;
        const lab = labelOf(ob);
        let L = byLabel.get(lab);
        if (!L) byLabel.set(lab, L = { label: lab, draws: 0, tris: 0, instances: 0, hiddenInstances: 0, hiddenTris: 0, hiddenDraws: 0, offscreenTris: 0 });
        L.draws += r.draws;
        L.tris += r.tris;
        const g = r.geometry;
        const objPad = pad + (r.material?.positionNode ? 0.5 : 0) + (ob.isSkinnedMesh ? 0.3 : 0);
        if (ob.isBatchedMesh) {
          // one multi-draw; per instance: its geometry box × its matrix
          const n = ob._instanceInfo?.length ?? 0;
          if (!Box3) { ob.geometry.computeBoundingBox?.(); Box3 = ob.geometry.boundingBox?.constructor; }
          const M4 = ob.matrixWorld.constructor;
          const tmpM = new M4();
          const tmpB = Box3 ? new Box3() : null;
          if (!tmpB) { res.unbounded.draws += r.draws; res.unbounded.tris += r.tris; L.unbounded = true; continue; }
          let live = 0, hidE = 0, hidH = 0, off = 0;
          const per = [];
          for (let i = 0; i < n; i++) {
            const inf = ob._instanceInfo?.[i];
            if (inf && (!inf.active || !inf.visible)) continue;
            const gid = ob.getGeometryIdAt(i);
            const bb = ob.getBoundingBoxAt(gid, tmpB);
            if (!bb || !bb.min) continue;
            ob.getMatrixAt(i, tmpM);
            mul(ob.matrixWorld.elements, tmpM.elements, _m);
            live++;
            const t = testBox(padded(bb, objPad), _m, vp, levels);
            per.push(t);
            if (t.exact === 'hidden') hidE++;
            if (t.hiz === 'hidden') hidH++;
            if (t.exact === 'offscreen') off++;
          }
          const triPer = live ? r.tris / live : 0;
          tot.instances += live;
          L.instances += live;
          res.exact.hiddenInstances += hidE; res.exact.hiddenInstanceTris += hidE * triPer;
          res.hiz.hiddenInstances += hidH; res.hiz.hiddenInstanceTris += hidH * triPer;
          res.exact.offscreenInstances += off; res.exact.offscreenTris += off * triPer;
          L.hiddenInstances += hidE; L.hiddenTris += hidE * triPer; L.offscreenTris += off * triPer;
          if (live && hidE === live) { res.exact.hiddenDraws += r.draws; L.hiddenDraws += r.draws; }
          if (live && hidH === live) res.hiz.hiddenDraws += r.draws;
          continue;
        }
        if (!g || !g.attributes?.position) { res.unbounded.draws += r.draws; res.unbounded.tris += r.tris; L.unbounded = true; continue; }
        if (!g.boundingBox) g.computeBoundingBox();
        if (!Box3 && g.boundingBox) Box3 = g.boundingBox.constructor;
        const bb = g.boundingBox;
        if (!bb || !isFinite(bb.min.x) || !isFinite(bb.max.x)) { res.unbounded.draws += r.draws; res.unbounded.tris += r.tris; L.unbounded = true; continue; }
        if (ob.isInstancedMesh) {
          const n = ob.count;
          const arr = ob.instanceMatrix.array;
          const triPer = n ? r.tris / n : 0;
          let hidE = 0, hidH = 0, off = 0;
          const hi = [], of = [];
          for (let i = 0; i < n; i++) {
            mul(ob.matrixWorld.elements, arr.subarray(i * 16, i * 16 + 16), _m);
            const t = testBox(padded(bb, objPad), _m, vp, levels);
            if (t.exact === 'hidden') { hidE++; hi.push(i); }
            if (t.hiz === 'hidden') hidH++;
            if (t.exact === 'offscreen') { off++; of.push(i); }
          }
          if (hi.length) sets.occ.inst.set(ob, hi);
          if (of.length) sets.frust.inst.set(ob, of);
          tot.instances += n;
          L.instances += n;
          res.exact.hiddenInstances += hidE; res.exact.hiddenInstanceTris += hidE * triPer;
          res.hiz.hiddenInstances += hidH; res.hiz.hiddenInstanceTris += hidH * triPer;
          res.exact.offscreenInstances += off; res.exact.offscreenTris += off * triPer;
          L.hiddenInstances += hidE; L.hiddenTris += hidE * triPer; L.offscreenTris += off * triPer;
          if (n && hidE === n) { res.exact.hiddenDraws += r.draws; L.hiddenDraws += r.draws; }
          if (n && hidH === n) res.hiz.hiddenDraws += r.draws;
          continue;
        }
        tot.instances += 1;
        L.instances += 1;
        const t = testBox(padded(bb, objPad), ob.matrixWorld.elements, vp, levels);
        if (t.exact === 'hidden') {
          res.exact.hiddenDraws += r.draws; res.exact.hiddenDrawTris += r.tris; res.exact.hiddenInstances++; res.exact.hiddenInstanceTris += r.tris;
          L.hiddenDraws += r.draws; L.hiddenInstances++; L.hiddenTris += r.tris;
          hiddenObjects.add(ob);
        } else if (t.exact === 'offscreen') {
          sets.frust.objects.add(ob);
          res.exact.offscreenDraws += r.draws; res.exact.offscreenTris += r.tris; L.offscreenTris += r.tris;
        }
        if (t.hiz === 'hidden') { res.hiz.hiddenDraws += r.draws; res.hiz.hiddenDrawTris += r.tris; res.hiz.hiddenInstances++; res.hiz.hiddenInstanceTris += r.tris; }
      }
      const top = [...byLabel.values()].filter((l) => l.hiddenTris > 0 || l.hiddenDraws > 0)
        .sort((a, b) => b.hiddenTris - a.hiddenTris).slice(0, 12)
        .map((l) => ({ ...l, hiddenTris: Math.round(l.hiddenTris), offscreenTris: Math.round(l.offscreenTris) }));
      const topOff = [...byLabel.values()].filter((l) => l.offscreenTris > 0)
        .sort((a, b) => b.offscreenTris - a.offscreenTris).slice(0, 10)
        .map((l) => ({ label: l.label, instances: l.instances, tris: l.tris, offscreenTris: Math.round(l.offscreenTris) }));
      const big = [...byLabel.values()].sort((a, b) => b.tris - a.tris).slice(0, 12).map((l) => ({ label: l.label, draws: l.draws, tris: l.tris, instances: l.instances, unbounded: !!l.unbounded }));
      return { tot, res, top, topOff, big, hiddenObjects, sets };
    }
    let Box3 = null;

    /** One analysed frame. */
    function analyse({ pad = 0.05 } = {}) {
      return new Promise((resolve, reject) => {
        capture = true;
        onAfter = (ctxs) => {
          const all = [...ctxs.values()];
          const main = all.find((c) => c.isMain);
          const passes = all.map((c) => ({ main: !!c.isMain, ortho: !!c.cam?.isOrthographicCamera, draws: c.draws, tris: c.tris, uid: c.uid }));
          if (!main) { resolve({ error: 'no main pass this frame', passes }); return; }
          // snapshot camera now (same frame as the depth)
          const cam = { projectionMatrix: { elements: Float32Array.from(main.cam.projectionMatrix.elements) }, matrixWorldInverse: { elements: Float32Array.from(main.cam.matrixWorldInverse.elements) } };
          // instance matrices can change before the readback lands: test synchronously against a pending depth?
          // The depth must be read first, so snapshot the instance arrays now.
          const snaps = new Map();
          for (const r of main.records) {
            const ob = r.object;
            if (ob.isInstancedMesh && !snaps.has(ob)) snaps.set(ob, { arr: ob.instanceMatrix.array.slice(0, ob.count * 16), count: ob.count, mw: Float32Array.from(ob.matrixWorld.elements) });
            else if (!snaps.has(ob)) snaps.set(ob, { mw: Float32Array.from(ob.matrixWorld.elements) });
          }
          readDepth().then((depth) => {
            // test against the snapshot: swap snapshot arrays in for the duration of the (synchronous) analysis
            const restore = [];
            for (const [ob, s] of snaps) {
              const mw = ob.matrixWorld.elements;
              restore.push([ob, Float32Array.from(mw), s.arr ? ob.instanceMatrix.array : null, s.arr ? ob.count : null]);
              for (let i = 0; i < 16; i++) mw[i] = s.mw[i];
              if (s.arr) { ob.instanceMatrix.array = s.arr; ob.count = s.count; }
            }
            let out;
            try { out = analyseRecords(main, cam, depth, pad); } finally {
              for (const [ob, mw, arr, count] of restore) {
                for (let i = 0; i < 16; i++) ob.matrixWorld.elements[i] = mw[i];
                if (arr) { ob.instanceMatrix.array = arr; ob.count = count; }
              }
            }
            cullSets = out.sets;
            resolve({
              passes, depth: { w: depth.w, h: depth.h, format: depth.format, samples: depth.samples, reversed },
              main: out.tot, exact: out.res.exact, hiz: out.res.hiz, unbounded: out.res.unbounded,
              hiddenObjectCount: out.hiddenObjects.size, topHidden: out.top, topOffscreen: out.topOff, biggest: out.big,
            });
          }, reject);
        };
      });
    }

    /** GPU ms of the camera pass (and all passes) over n frames, alternating normal (A) / hidden objects off (B). */
    async function timeAB(frames = 240, refreshEvery = 20) {
      const pool = () => backend.timestampQueryPool?.render;
      if (!pool()) return { error: 'no timestamp pool (trackTimestamp off?)' };
      try { await renderer.resolveTimestampsAsync('render'); } catch { /* */ }
      modeByFrame.clear();
      kindByUid.clear();
      const mk = () => ({ main: 0, persp: 0, ortho: 0, other: 0, all: 0, n: new Set() });
      const acc = { A: mk(), occ: mk(), frust: mk() };
      timing = true;
      let done = 0;
      let lastRefresh = -1e9;
      await new Promise((finish) => {
        const tick = async () => {
          if (done - lastRefresh >= refreshEvery && frameMode === 'A') {
            lastRefresh = done;
            timing = false; // the analysed frame itself is normal
            await analyse();
            timing = true;
            frameMode = 'A';
          }
          await new Promise((r) => requestAnimationFrame(() => r()));
          done++;
          renderer.resolveTimestampsAsync('render').then(() => {
            const ts = pool()?.timestamps;
            if (!ts) return;
            for (const [uid, v] of ts) {
              const mode = modeByFrame.get(uid.slice(uid.lastIndexOf(':f')));
              if (!mode) continue;
              if (acc[mode].n.has(uid)) continue;
              acc[mode].n.add(uid);
              acc[mode].all += v;
              acc[mode][kindByUid.get(uid) ?? 'other'] += v;
            }
          }, () => {});
          if (done < frames) tick(); else finish();
        };
        tick();
      });
      timing = false;
      frameMode = 'A';
      await new Promise((r) => setTimeout(r, 300));
      const frameCount = (m) => new Set([...acc[m].n].map((u) => u.slice(u.lastIndexOf(':f')))).size;
      const res = { frames: {} };
      for (const m of MODES) {
        const f = frameCount(m);
        res.frames[m] = f;
        res[m] = Object.fromEntries(['main', 'persp', 'ortho', 'other', 'all'].map((k) => [k, f ? +(acc[m][k] / f).toFixed(3) : null]));
      }
      return res;
    }

    return { analyse, timeAB, restore() { backend.draw = origDraw; target[key] = origRender; } };
  }

  globalThis.__occlusionProbe = { install };
})();
