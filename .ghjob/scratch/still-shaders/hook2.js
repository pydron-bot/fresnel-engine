// Runs in the page before the game: notes every shader build (which world, material, ms by stage, code) and every record slice.
(() => {
  const S = (window.__sh = { builds: [], slices: [], cal: [], pairs: {}, on: false });
  const now = () => performance.now();
  const ids = new WeakMap(); let made = 0;
  const idOf = (o) => (o && typeof o === 'object' || typeof o === 'function') ? (ids.get(o) ?? (ids.set(o, ++made), made)) : 0;
  const hash = (s) => { let a = 0x811c9dc5, b = 0x9e3779b9; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ (c + (i & 255)), 16777619); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const DECLARED = /^[ \t]*(?:(nodeUniform\d+) : (.+?),?|(?:uniform )?((?:(?:low|medium|high)p )?\w+) (nodeUniform\d+);)$\n/gm;
  const norm = (code) => {
    const names = new Map();
    const types = [...code.matchAll(DECLARED)].map((m) => m[2] ?? m[3]).sort().join();
    return hash(types + code.replace(DECLARED, '').replace(/nodeUniform\d+|(?:NodeBuffer_|\bbuffer)\d+/g, (n) => { if (!names.has(n)) names.set(n, `u${names.size}`); return names.get(n); }));
  };
  // A fixed sum of work, to set the times against: objects, maps, strings, as a build does.
  const cal = () => { const t = now(); let s = 0; const m = new Map(); for (let i = 0; i < 24000; i++) { const o = { id: i, k: 'n' + (i & 1023), c: [i, i + 1] }; m.set(o.k, o); s += m.get('n' + ((i * 7) & 1023))?.id ?? 0; } let q = ''; for (let i = 0; i < 6000; i++) q += 'x' + (s & 255) + i; hash(q); return now() - t; };
  S.calNow = () => { const a = []; for (let i = 0; i < 9; i++) a.push(cal()); a.sort((x, y) => x - y); S.cal.push(+a[4].toFixed(2)); return a[4]; };
  // Self times.
  let stack = [], slice = null;
  const part = (label, fn, name) => {
    const e = { c: 0 }, t = now(); stack.push(e);
    try { return fn(); } finally { const d = now() - t; stack.pop(); if (stack.length) stack[stack.length - 1].c += d; if (slice) { slice.p[label] = (slice.p[label] ?? 0) + d - e.c; if (name && d - e.c > 1.5 && d - e.c > (slice.x[label]?.[0] ?? 0)) slice.x[label] = [+(d - e.c).toFixed(1), `${name.material?.name || name.material?.type}/${name.object?.name || ''}/${name.geometry?.attributes?.position?.count ?? ''}`]; } }
  };
  const worlds = new Map();
  const worldOf = (books) => {
    let w = worlds.get(books);
    if (!w) {
      const p = window.curbsidePage, first = new URLSearchParams(location.search).get('map');
      const name = worlds.size ? (p?.next?.map ?? p?.map ?? '?') : first;
      worlds.set(books, (w = { id: worlds.size, name }));
    }
    return w;
  };
  let cur = null;
  const instrument = (b) => {
    const rec = { t: {}, at: 'pre', since: now(), depth: 0 };
    const mark = (next) => { const t = now(); rec.t[rec.at] = (rec.t[rec.at] ?? 0) + t - rec.since; rec.at = next; rec.since = t; };
    const { flowNodeFromShaderStage, setShaderStage, buildCode, buildUpdateNodes } = b;
    b.flowNodeFromShaderStage = function (...a) { rec.depth++; try { return flowNodeFromShaderStage.apply(this, a); } finally { rec.depth--; } };
    b.setShaderStage = function (s) { if (!rec.depth && s !== null && s !== 'compute') mark(`${this.buildStage}-${s}`); return setShaderStage.call(this, s); };
    b.buildCode = function () { mark('code'); const r = buildCode.call(this); return r; };
    b.buildUpdateNodes = function () { mark('nodes'); const r = buildUpdateNodes.call(this); mark('post'); return r; };
    rec.end = () => mark('done');
    return rec;
  };
  const kindOf = (n) => { const x = n?.isTextureNode ? `Texture(${(n.value?.constructor?.name?.length > 2 && n.value.name) || (n.value?.isDepthTexture ? 'depth' : n.value?.isRenderTargetTexture ? 'rt' : 'picture')})` : (n?.type ?? n?.constructor?.type ?? '?'); return x + (n?.name ? ':' + n.name : '') + (n?.property ? '.' + n.property : ''); };
  // What two states of the same code hold that isn't the same object.
  const compare = (a, b) => {
    const out = {};
    const add = (k) => (out[k] = (out[k] ?? 0) + 1);
    a.bindings.forEach((g, i) => {
      const h = b.bindings[i]; if (!h || g.bindings.length !== h.bindings.length) return add('BINDINGS DIFFER');
      const shared = g.bindings[0]?.groupNode?.shared ? 'shared' : 'own';
      g.bindings.forEach((x, j) => {
        const y = h.bindings[j];
        if (x.uniforms) { if (x.uniforms.length !== y.uniforms?.length) return add('UNIFORMS DIFFER'); x.uniforms.forEach((u, k) => { const n = u.nodeUniform?.node, m = y.uniforms[k]?.nodeUniform?.node; if (n !== m) add(`${shared} uniform ${kindOf(n)}`); }); }
        else if (x.textureNode) { if (x.textureNode !== y.textureNode) add(`${shared} ${kindOf(x.textureNode)}${x.textureNode.value === y.textureNode.value ? ' (same picture)' : ''}`); }
        else if (x.nodeUniform !== y.nodeUniform) add(`${shared} buffer ${x.constructor.name.length > 2 ? x.constructor.name : ''}${kindOf(x.nodeUniform)}`);
      });
    });
    for (const l of ['updateNodes', 'updateBeforeNodes', 'updateAfterNodes']) { const s = new Set(b[l]); for (const n of a[l]) if (!s.has(n)) add(`${l} ${kindOf(n)}`); }
    return out;
  };
  const fnText = new WeakMap();
  const textOf = (f) => fnText.get(f) ?? (fnText.set(f, hash(String(f))), fnText.get(f));
  const SKIP = /^(_|uuid$|id$|version$|updateType|updateBeforeType|updateAfterType|parents$|needsUpdate$|global$)/;
  const picKey = (t) => t ? [Object.keys(t).filter((k) => /^is[A-Z]/.test(k) && t[k] === true).join(), t.type, t.format, t.colorSpace, t.mapping, t.magFilter, t.minFilter, t.wrapS, t.wrapT, t.channel, t.flipY, t.generateMipmaps, t.compareFunction].join() : '-';
  // The nodes of a material as text: kinds, constants, functions by their source, uniforms and pictures by kind only. Module-wide nodes by their number.
  const graph = (root, seen2, common) => {
    if (seen2.has(root)) return '#' + seen2.get(root);
    seen2.set(root, seen2.size);
    const out = [root.type ?? root.constructor?.type ?? '?'];
    for (const k of Object.getOwnPropertyNames(root)) {
      if (SKIP.test(k)) continue;
      const v = root[k], t = typeof v;
      if (k === 'value' && (root.isUniformNode || root.isTextureNode || root.isInputNode && !root.isConstNode)) { out.push('v:' + (v?.isTexture ? picKey(v) : v?.isBufferAttribute ? 'attr' + v.itemSize + v.isInstancedBufferAttribute : Array.isArray(v) ? 'arr' + v.length : '')); continue; }
      if (v === null || t === 'undefined') continue;
      if (t === 'function') out.push(k + '=' + textOf(v));
      else if (t !== 'object') out.push(k + '=' + String(v));
      else if (v.isNode) out.push(k + ':' + graph(v, seen2));
      else if (Array.isArray(v)) out.push(k + '[' + v.map((x) => (x?.isNode ? graph(x, seen2) : typeof x === 'object' && x ? 'o' : String(x))).join() + ']');
      else if (v.isColor || v.isVector2 || v.isVector3 || v.isVector4) out.push(k + '=' + v.toArray().join());
      else if (Object.getPrototypeOf(v) === Object.prototype) for (const j in v) out.push(k + '.' + j + ':' + (v[j]?.isNode ? graph(v[j], seen2) : typeof v[j] === 'function' ? textOf(v[j]) : typeof v[j] === 'object' ? 'o' : String(v[j])));
      else out.push(k + ':o');
    }
    return '(' + out.join(';') + ')';
  };
  const keyOf = (ro, r) => {
    const m = ro.material, o = ro.object, out = [m.type], seen2 = new Map();
    let own = 0;
    for (const k of Object.keys(m).sort()) {
      if (/^(_|uuid$|id$|version$|name$|visible$|userData$|isShadowPassMaterial$)/.test(k)) continue;
      const v = m[k], t = typeof v;
      if (v?.isNode) { own++; out.push(k + ':' + graph(v, seen2)); }
      else if (v?.isTexture) out.push(k + ':' + picKey(v));
      else if (t === 'number') out.push(k + '=' + (k === 'side' || k === 'normalMapType' || k === 'combine' || k === 'blending' ? v : v ? 1 : 0));
      else if (t === 'function') out.push(k + '=' + textOf(v));
      else if (t !== 'object' || v === null) out.push(k + '=' + v);
    }
    out.push(ro.getGeometryCacheKey(), o.type, !!o.isInstancedMesh, !!o.instanceColor, !!o.skeleton, o.skeleton?.bones?.length ?? 0, o.count > 1, o.receiveShadow, o.isInstancedMesh ? '' : !!o.morphTexture);
    const c = ro.context, mrt = r.getMRT();
    out.push(c.sampleCount, (c.textures ?? []).map((t) => t.format + '/' + t.type + '/' + t.name).join(), !!c.depthTexture, mrt ? Object.keys(mrt.outputNodes).join() : '-', r.toneMapping, r.currentColorSpace);
    if (!m.isShadowPassMaterial) out.push(ro.lightsNode?.getLights?.().map((l) => l.type + l.castShadow).join(), !!nodesOf.getFogNode(ro.scene), !!nodesOf.getEnvironmentNode(ro.scene));
    return { k: hash(out.join('|')), own };
  };
  let nodesOf = null;
  S.codes = {};
  const KEEP = new Set(['weapons', 'player_hair', 'fe-kerb', 'storm-sea', 'ShadowMaterial', 'Contrails']);
  // Everything that isn't the same object, as pairs of numbers.
  const swaps = (a, b) => {
    const out = [];
    const add = (n, m, where) => { if (n && m && n !== m) out.push([idOf(n), idOf(m), where + ' ' + kindOf(n)]); };
    a.bindings.forEach((g, i) => { const h = b.bindings[i], sh = g.bindings[0]?.groupNode?.shared ? 'shared' : 'own'; g.bindings.forEach((x, j) => { const y = h?.bindings[j]; if (!y) return out.push([0, 0, 'BINDINGS DIFFER']); if (x.uniforms) x.uniforms.forEach((u, k) => add(u.nodeUniform?.node, y.uniforms?.[k]?.nodeUniform?.node, sh)); else if (x.textureNode) { if (x.textureNode.value !== y.textureNode?.value) add(x.textureNode.value, y.textureNode?.value, sh + ' pic'); } else add(x.nodeUniform?.value ?? x.nodeUniform, y.nodeUniform?.value ?? y.nodeUniform, sh + ' buf'); }); });
    return out;
  };
  const seen = new Map(), seenNorm = new Map(); // code -> records
  function install(p) {
    const r = p.renderer, nodes = r._nodes, backend = r.backend; nodesOf = nodes;
    S.backend = p.renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl';
    const create = backend.createNodeBuilder;
    backend.createNodeBuilder = function (...a) { const b = create.apply(this, a); if (cur) (cur.b = b, cur.rec = instrument(b)); return b; };
    const get = nodes.getForRender;
    nodes.getForRender = function (ro, useAsync) {
      if (useAsync || this.get(ro).nodeBuilderState !== undefined) return get.call(this, ro, useAsync);
      const size = this.nodeBuilderCache.has(ro.initialCacheKey);
      const outer = cur, me = (cur = { b: null, rec: null });
      const t = now(); let nested = stack.length ? stack[stack.length - 1].c : 0;
      let st, ms;
      const e = { c: 0 }; stack.push(e);
      try { st = get.call(this, ro, useAsync); } finally { ms = now() - t; stack.pop(); me.rec?.end(); cur = outer; if (stack.length) stack[stack.length - 1].c += ms; if (slice) slice.p.build = (slice.p.build ?? 0) + ms - e.c; }
      const t2 = now();
      const w = worldOf(r._objects), m = ro.material, o = ro.object;
      const how = me.rec ? 'built' : size ? 'three' : 'twin';
      const q = { w: w.id, wn: w.name, n: m.name || '', mt: m.type, on: o.name || '', ot: o.type, sh: m.isShadowPassMaterial ? 1 : 0, how, ms: +ms.toFixed(2), nest: +e.c.toFixed(2), mat: idOf(m), geo: hash(ro.getGeometryCacheKey()), cu: String(m.customProgramCacheKey?.()), dyn: ro.initialNodesCacheKey, ctx: ro.context.id, li: idOf(ro.lightsNode), env: idOf(nodes.getEnvironmentNode(ro.scene)), fog: idOf(nodes.getFogNode(ro.scene)), rs: ro.object.receiveShadow ? 1 : 0, sl: S.slices.length };
      if (how === 'built') {
        q.t = Object.fromEntries(Object.entries(me.rec.t).map(([k, v]) => [k, +v.toFixed(2)]));
        const code = `${st.vertexShader}\n//F\n${st.fragmentShader}`;
        { const tk = now(); try { const x = keyOf(ro, r); q.k = x.k; q.own = x.own; } catch (e) { q.k = 'ERR ' + e.message; } q.kms = +(now() - tk).toFixed(2); }
        if (KEEP.has(q.n)) { const id = `${w.id}|${q.n}|${q.on}`; if (!S.codes[id]) S.codes[id] = code; }
        q.src = hash(code); q.nm = norm(code); q.len = code.length; q.at = +(t / 1000).toFixed(1);
        const other = (map, k) => (map.get(k) ?? []).map((x) => ({ x, alive: (x.st.deref()?.usedTimes ?? 0) > 0 }));
        const raw = other(seen, q.src), nm = other(seenNorm, q.nm);
        const f = (l, test) => l.filter(({ x, alive }) => test(x, alive)).length;
        // Same code: before in this world; in another world still alive; in one gone.
        q.raw = [f(raw, (x) => x.w === w.id), f(raw, (x, a) => x.w !== w.id && a), f(raw, (x, a) => x.w !== w.id && !a)];
        q.nor = [f(nm, (x) => x.w === w.id), f(nm, (x, a) => x.w !== w.id && a), f(nm, (x, a) => x.w !== w.id && !a)];
        const pick = raw.find(({ x, alive }) => alive && x.w !== w.id) ?? raw.find(({ x, alive }) => alive);
        if (pick) {
          const y = pick.x.q;
          q.why = ['mat', 'cu', 'geo', 'li', 'env', 'fog', 'ctx', 'dyn'].filter((k) => q[k] !== y[k]).join('+');
          const key = `${y.w !== q.w ? 'ACROSS' : 'WITHIN'} ${q.sh ? 'SHADOW ' : ''}${q.n || q.mt}`;
          { const s2 = pick.x.st.deref(); if (s2 && y.w !== q.w) q.swap = swaps(s2, st); }
          if (!S.pairs[key]) { const s2 = pick.x.st.deref(); if (s2) S.pairs[key] = compare(s2, st); }
        }
        const x = { q, w: w.id, st: new WeakRef(st) };
        for (const [map, k] of [[seen, q.src], [seenNorm, q.nm]]) { if (!map.has(k)) map.set(k, []); map.get(k).push(x); }
      }
      S.builds.push(q);
      const d = now() - t2; if (stack.length) stack[stack.length - 1].c += d; if (slice) slice.probe += d;
      return st;
    };
    const wrap = (o, k, label) => { const f = o[k]; if (typeof f !== 'function') return; o[k] = function (...a) { return slice ? part(label, () => f.apply(this, a), a[0]?.isRenderObject || a[0]?.getMaterialCacheKey ? a[0] : null) : f.apply(this, a); }; };
    wrap(nodes, 'updateBefore', 'before'); wrap(nodes, 'updateForRender', 'nodeup'); wrap(nodes, 'updateAfter', 'after');
    wrap(r._geometries, 'updateForRender', 'geom'); wrap(r._bindings, 'updateForRender', 'bind'); wrap(r._pipelines, 'getForRender', 'pipe');
    wrap(Object.getPrototypeOf(r._objects), 'get', 'ro');
    const proto = Object.getPrototypeOf(p), rec = proto.recordFrame;
    if (!rec) S.noRecord = true;
    else proto.recordFrame = function (...a) {
      const w = worldOf(r._objects);
      const mine = (slice = { w: w.id, wn: w.name, wait: this.waiting ? 1 : 0, p: {}, x: {}, probe: 0, b0: S.builds.length });
      const before = stack; stack = [];
      const t = now();
      try { return part('walk', () => rec.apply(this, a)); } finally {
        mine.ms = +(now() - t - mine.probe).toFixed(2); mine.nb = S.builds.length - mine.b0; mine.done = this.recorded?.done; mine.left = this.recorded?.left; mine.long = this.longestBuild;
        mine.p = Object.fromEntries(Object.entries(mine.p).map(([k, v]) => [k, +v.toFixed(2)])); mine.probe = +mine.probe.toFixed(2);
        S.slices.push(mine); slice = null; stack = before;
      }
    };
  }
  let pipe;
  Object.defineProperty(window, '__fresnelPipeline', { configurable: true, get: () => pipe, set: (p) => { pipe = p; if (!S.on) { S.on = true; install(p); } } });
  setInterval(() => { if (S.on && window.curbsideDemo) S.calNow(); }, 8000);
})();
