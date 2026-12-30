/**
 * What `curbside-beach.mjs` (times) and `curbside-counts.mjs` (counts) share: the ways about Curbside's towns, the
 * server, and the code in the page that takes over its frames and drives. `takeOver` and `drive` run in the page: they
 * may use nothing from this file.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

/** Corners of each way round, on the City's own roads (its streets run every 64 m, the outermost at ±512). */
export const ROUTES = {
  // From the middle of town to the sea, down the front past both bridges, round the corner and home.
  // (`quiet`: from this many metres on nobody is on the way out of town, and nothing is built.)
  beach: { pts: [[64, 64], [512, 64], [512, 512], [64, 512], [64, 256]], quiet: 480 },
  // The same the other way round.
  back: { pts: [[64, 256], [64, 512], [512, 512], [512, 64], [64, 64]], quiet: 0 },
  // The far fronts, which no bridge leaves.
  north: { pts: [[64, -64], [64, -512], [-512, -512], [-512, -64], [-256, -64]], quiet: 0 },
  // As far, never nearer the water than two blocks.
  inland: { pts: [[-64, -64], [-384, -64], [-384, -384], [-128, -384], [-128, -128], [-384, -128], [-384, 192], [-256, 192]], quiet: 0 },
  // On foot, over the front by the bridge and along it.
  walk: { pts: [[500, 0], [522, 20], [522, 120]], foot: true, speed: 6 },
  walkin: { pts: [[-64, 0], [-64, 120]], foot: true, speed: 6 },
};

/**
 * A way about each place that doesn't leave it: from junction to junction by road, the nearest one to each point. A point
 * with a third entry is gone to straight, on or off the road. The first lies by the place's middle.
 */
export const TOURS = {
  // The whole north bank and past both bridges' mouths, over to the south bank, along both quays and through the freight yard.
  sterling: [[-300, -95], [0, -95], [300, -95], [300, -205], [0, -205], [-300, -205], [-300, -95], [-140, -95], [-140, -62, 1], [-122, -54, 1], [120, -54, 1], [140, -40, 1], [140, 40, 1],
    [158, 54, 1], [280, 54, 1], [288, 95, 1], [300, 95], [300, 205], [0, 205], [140, 205], [140, 95], [0, 95], [-140, 95], [-300, 95], [-300, 205], [-140, 205], [-140, -95], [0, -95], [0, -205], [140, -205], [140, -95], [0, -95]],
  lowkey: [[-24, -13], [200, 15], [433, -46], [373, 50], [81, 83], [-154, 43], [-369, 86], [-475, 45], [-460, -5], [-411, -52], [-160, -103], [109, -65], [317, -87], [344, -14], [95, 9], [-24, -13]],
  palmera: [[-180, -60], [-88, -60], [-88, -420], [-195, -420], [-180, -60], [-180, 180], [-190, 300], [16, 300], [-46, 486], [16, 300], [218, 300], [222, -60], [16, -60], [16, -420], [206, -420], [222, -60], [16, 60], [-88, 60]],
  northpass: [[92, 326], [226, 330], [262, 640], [214, 500], [90, 424], [-46, 336], [-300, 372], [-46, 336], [92, 326], [122, -20], [-40, -112], [-310, -260], [-206, -430], [128, -436], [462, -372], [650, -300], [596, -110], [226, 330]],
  northridge: [[0, 60], [210, 60], [470, 22], [210, 60], [210, 170], [0, 170], [22, 290], [-18, 540], [38, 672], [-18, 540], [-8, 405], [0, 170], [-105, 170], [-105, -50], [0, -50], [28, -355], [6, -505], [28, -355], [0, -50], [210, -50], [105, 60], [0, 60]],
  testlake: [[0, 0], [150, 0], [150, 150], [75, 170], [75, 0], [0, 0], [0, -150], [150, -150], [150, -75], [-150, -75], [-150, 150], [0, 150], [75, 170], [150, 150], [150, -150], [-150, -150], [-150, 0], [0, 0]],
  city: [[0, 0], [128, 0], [128, 128], [-128, 128], [-128, -64], [0, -64], [0, -256], [192, -256], [192, -64], [320, -64], [320, 128], [192, 128], [192, 256], [0, 256], [0, 128], [-256, 128], [-256, -192], [-64, -192], [-64, 0], [0, 0]],
};
/** What a player does on the way, by the second it begins and how long it goes on, s. */
export const DOINGS = [
  { at: 14, for: 5, what: 'stop' },
  { at: 34, for: 3, what: 'hit' },
  { at: 52, for: 12, what: 'walk' },
  { at: 78, for: 30, what: 'police' },
  { at: 118, for: 3, what: 'hit' },
  { at: 130, for: 5, what: 'stop' },
];

/** A built site, served on a port of its own. */
export async function serve(dir) {
  const root = resolve(dir);
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    try {
      const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? (path.endsWith('/') ? 'text/html' : 'application/octet-stream') });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/** In the page, before its scripts: a clock, a frame source and a random source the probe can take over. */
export function takeOver() {
  const now = performance.now.bind(performance);
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  const later = window.setTimeout.bind(window);
  const unlater = window.clearTimeout.bind(window);
  /** With a steady clock: how much of this frame has gone by, a hair for every look at it, ms. */
  let steady = false, hair = 0;
  let held = false, tick = 0, began = 0, waited = 0, state = 1, id = 1e9;
  let queue = new Map();
  /** Tasks asked for at once (`setTimeout(fn, 0)`), in turn and without the browser's 4 ms between nested ones. */
  const soon = new Map();
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = (e) => { const f = soon.get(e.data); soon.delete(e.data); f?.(); };
  const post = (f) => { soon.set(++id, f); port2.postMessage(id); return id; };
  // (It never stands still: work that goes on till its time is up still ends.)
  const clock = () => (steady ? tick + Math.min(16, (hair += 0.002)) : tick + (now() - began - waited));
  performance.now = () => (held ? clock() : now());
  window.requestAnimationFrame = (f) => {
    // (`__holdWhen`: the probe has the frames from the first one for which this says so, before the game sees it.)
    if (!held) return raf((t) => {
      if (!held && window.__holdWhen?.()) window.__beach.held = window.__beach.hold(true);
      if (held) queue.set(++id, f);
      else f(t);
    });
    queue.set(++id, f);
    return id;
  };
  window.cancelAnimationFrame = (n) => { if (!queue.delete(n)) caf(n); };
  window.setTimeout = (f, ms, ...a) => (held && !(ms > 0) && typeof f === 'function' ? post(() => f(...a)) : later(f, ms, ...a));
  window.clearTimeout = (n) => { if (!soon.delete(n)) unlater(n); };
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = { writes: 0, bytes: 0, pictures: 0, pictureBytes: 0, pipelines: 0, shaders: 0, buffers: 0, textures: 0, binds: 0, dom: 0 };
  /** This frame's large buffer writes, by name. */
  const big = [];
  const of = (x, off, size) => size ?? (x ? (x.byteLength ?? 0) - (ArrayBuffer.isView(x) ? (off ?? 0) * (x.BYTES_PER_ELEMENT ?? 1) : (off ?? 0)) : 0);
  const count = {
    GPUQueue: {
      writeBuffer: (b, o, d, from, size) => {
        const bytes = size !== undefined ? size * (ArrayBuffer.isView(d) ? d.BYTES_PER_ELEMENT ?? 1 : 1) : of(d, from);
        n.writes++;
        n.bytes += bytes;
        window.__beach.sent?.(bytes, b.label || 'a buffer');
        if (bytes > 131072) big.push(`${b.label || 'a buffer'} ${Math.round(bytes / 1024)} KB`);
      },
      writeTexture: (t, d, at, size) => {
        // (The rows it copies, not the whole array they are in.)
        const bytes = Math.min(d.byteLength ?? Infinity, (at.bytesPerRow ?? d.byteLength ?? 0) * (at.rowsPerImage ?? size.height ?? size[1] ?? 1) * (size.depthOrArrayLayers ?? size[2] ?? 1));
        n.pictures++; n.pictureBytes += bytes; window.__beach.sent?.(bytes, 'a picture');
      },
      copyExternalImageToTexture: (s, t, size) => {
        const bytes = (size.width ?? size[0]) * (size.height ?? size[1] ?? 1) * 4;
        n.pictures++; n.pictureBytes += bytes; window.__beach.sent?.(bytes, 'a picture');
      },
      submit: () => {},
    },
    GPUDevice: {
      createRenderPipeline: () => n.pipelines++, createRenderPipelineAsync: () => n.pipelines++, createComputePipeline: () => n.pipelines++, createComputePipelineAsync: () => n.pipelines++,
      createShaderModule: () => n.shaders++, createBuffer: () => n.buffers++, createTexture: () => n.textures++, createBindGroup: () => n.binds++,
    },
    GPUCanvasContext: { getCurrentTexture: () => {} },
    WebGL2RenderingContext: {
      bufferData: (t, d) => { const bytes = typeof d === 'number' ? 0 : d?.byteLength ?? 0; n.writes++; n.buffers++; n.bytes += bytes; window.__beach.sent?.(bytes, 'a buffer'); },
      bufferSubData: (t, o, d, from, size) => { const bytes = size ? size * (d.BYTES_PER_ELEMENT ?? 1) : d.byteLength; n.writes++; n.bytes += bytes; window.__beach.sent?.(bytes, 'a buffer'); },
      texSubImage2D: (...a) => {
        // (With a size it has nine arguments, and the last may be the data, of which it reads as much as the size asks for; without, six.)
        const d = a.at(-1), bytes = ArrayBuffer.isView(a[8]) ? Math.min(a[8].byteLength, a[4] * a[5] * 4 * a[8].BYTES_PER_ELEMENT) : (a.length > 6 ? a[4] * a[5] : (d?.width ?? 0) * (d?.height ?? 0)) * 4;
        n.pictures++; n.pictureBytes += bytes; window.__beach.sent?.(bytes, 'a picture');
      },
      texImage2D: () => n.pictures++, texStorage2D: () => n.textures++, linkProgram: () => n.pipelines++, compileShader: () => n.shaders++,
      getProgramParameter: () => {}, getShaderParameter: () => {}, finish: () => {}, flush: () => {}, clientWaitSync: () => {}, readPixels: () => {}, clear: () => {}, blitFramebuffer: () => {},
    },
  };
  for (const [api, calls] of Object.entries(count)) for (const [name, note] of Object.entries(calls)) {
    const proto = window[api]?.prototype, f = proto?.[name];
    if (!f) continue;
    proto[name] = function (...a) {
      if (!held) return f.apply(this, a);
      note(...a);
      const t = now();
      try { return f.apply(this, a); } finally { const ms = now() - t; if (ms > 1) waited += ms; }
    };
  }
  // Every pipeline the page asks for: when, by what name, how much shader code is in it, and which code (`__dump`: all of it).
  // `__hold`: each holds the page up for as long as an iPhone's took, one a frame, whichever way it was asked for (`holdMs`).
  const codes = new Map(), modules = new WeakMap(), owed = [];
  const compiles = [];
  const device = window.GPUDevice?.prototype;
  if (device) {
    const { createShaderModule } = device;
    device.createShaderModule = function (d) {
      const m = createShaderModule.call(this, d);
      let c = codes.get(d.code);
      if (!c) codes.set(d.code, (c = { id: codes.size, length: d.code.length, code: window.__dump ? d.code : '' }));
      modules.set(m, c);
      return m;
    };
    for (const name of ['createRenderPipeline', 'createRenderPipelineAsync']) {
      const make = device[name];
      device[name] = function (d) {
        const vs = modules.get(d.vertex.module), fs = d.fragment && modules.get(d.fragment.module), size = (vs?.length ?? 0) + (fs?.length ?? 0);
        const c = { label: d.label ?? '', at: Math.round(performance.now()), held, async: name.endsWith('Async'), vs: vs?.id, fs: fs?.id, vsLength: vs?.length ?? 0, fsLength: fs?.length ?? 0, ms: Math.round(size * (window.__hold ?? 0)) };
        if (window.__dump) c.state = JSON.stringify({ ...d, layout: 0, vertex: { ...d.vertex, module: 0 }, fragment: d.fragment && { ...d.fragment, module: 0 } });
        compiles.push(c);
        const made = make.call(this, d);
        if (!held || !c.ms) return made;
        if (!c.async) { owed.push({ ms: c.ms }); return made; }
        const paid = new Promise((r) => owed.push({ ms: c.ms, done: r }));
        return Promise.all([made, paid]).then(([p]) => p);
      };
    }
  }
  // (`__paint`: these frames are to be looked at.)
  const drop = (proto, names) => { for (const k of names) if (proto?.[k]) { const f = proto[k]; proto[k] = function (...a) { if (!held || window.__paint) f.apply(this, a); }; } };
  drop(window.WebGL2RenderingContext?.prototype, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']);
  drop(window.GPURenderPassEncoder?.prototype, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']);
  window.__beach = {
    big,
    n, now,
    codes, compiles,
    /**
     * From here on the probe has the frames: once the one the game had already asked the browser for has come over.
     * `always60`: every frame lasts a 60th of a second by the page's clock, however long the work in it takes.
     */
    async hold(always60 = false) {
      steady = always60;
      held = true;
      while (!queue.size) await new Promise((r) => later(r, 1));
      tick = now();
      began = tick;
      waited = 0;
    },
    seed(k) { state = Math.imul(k, 2654435761) | 0; },
    /** One frame, and what it (and everything that has arrived meanwhile) leaves to do before the next. */
    async frame(before, real) {
      const start = now();
      tick = steady ? tick + 1000 / 60 : Math.max(tick + 1000 / 60, Math.ceil(clock() / (1000 / 60)) * (1000 / 60));
      hair = 0;
      began = now();
      waited = 0;
      before?.();
      const q = queue;
      queue = new Map();
      for (const f of q.values()) f(tick);
      const mid = now() - began - waited;
      // Twice round: a task the frame asked for, and one that task asked for.
      await new Promise((r) => post(r));
      await new Promise((r) => post(r));
      const hold = owed.shift();
      if (hold) {
        // Nothing is shown until it is done: the page's clock goes on by that much.
        waited -= hold.ms;
        hold.done?.();
      }
      const after = now() - began - waited - mid;
      if (real) {
        const t = now();
        while (now() - start < 1000 / 60) await new Promise((r) => later(r, 1));
        waited += now() - t;
      }
      return { frame: mid, after, waited, held: hold?.ms ?? 0 };
    },
  };
}

/** In the page: drive `route` and note every frame. `__beach.each`, when there is one, is awaited after every frame. */
export async function drive({ first, pts, cross, tour, doings = [], from: before, foot, speed, seconds }) {
  const B = window.__beach;
  let cut = Infinity;
  if (cross || tour) {
    // By the shortest way over the town's own roads.
    const { crossing, traffic: { graph } } = window.curbsideDemo;
    // (On a road out, but for its mouth: no way through the town.)
    const out = (q) => crossing.roads.some((r) => r.xs.some((x, i) => i < r.xs.length - 1 && Math.hypot(x - q.x, r.zs[i] - q.z) < 8 && r.ds[r.xs.length - 1] - r.ds[i] > 8));
    const near = (x, z) => graph.nodes.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)).id;
    /** How far every junction is from `end`, and which comes next on the way there. (Each road there runs both ways.) */
    const waysTo = (end) => {
      const far = new Map([[end, 0]]), via = new Map(), open = [end];
      while (open.length) {
        open.sort((a, b) => far.get(a) - far.get(b));
        const k = open.shift();
        for (const { to, length } of graph.outgoing.get(k) ?? []) {
          const d = far.get(k) + length;
          if (d >= (far.get(to) ?? Infinity) || out(graph.nodes[to])) continue;
          far.set(to, d);
          via.set(to, k);
          open.push(to);
        }
      }
      return { far, via };
    };
    if (cross) {
      // Out along the road there: past its end the game itself moves everything back.
      const { xs, zs, ds } = crossing.roads.find((r) => r.to === cross), end = xs.length - 1;
      const mouth = near(xs[end], zs[end]), { far, via } = waysTo(mouth);
      let k = first ? near(...first.at(-1)) : [...far.keys()].reduce((a, b) => (Math.abs(far.get(b) - before) < Math.abs(far.get(a) - before) ? b : a));
      cut = far.get(k) + ds[end];
      pts = first ? first.slice(0, -1) : [];
      if (first) [...pts, [graph.nodes[k].x, graph.nodes[k].z]].forEach((p, i, a) => { if (i) cut += Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]); });
      for (; k !== mouth; k = via.get(k)) pts.push([graph.nodes[k].x, graph.nodes[k].z]);
      pts.push(...Array.from(xs, (x, i) => [x, zs[i]]).reverse());
    } else {
      pts = [];
      let here = null;
      for (const [x, z, straight] of tour) {
        const to = near(x, z);
        if (straight) pts.push([x, z]);
        else if (here === null) pts.push([graph.nodes[to].x, graph.nodes[to].z]);
        else {
          const { via } = waysTo(to);
          for (let k = here; k !== undefined; k = via.get(k)) pts.push([graph.nodes[k].x, graph.nodes[k].z]);
        }
        here = to;
      }
    }
    pts = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5);
  }
  const lane = foot ? 0 : 3.2;
  const seg = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
    seg.push({ ax, az, ox: (bx - ax) / len, oz: (bz - az) / len, len });
  }
  const total = seg.reduce((s, q) => s + q.len, 0);
  const at = (s) => {
    let k = 0;
    while (k + 1 < seg.length && s > seg[k].len) s -= seg[k++].len;
    const q = seg[k], next = seg[k + 1], prev = seg[k - 1];
    // Round the corners over 12 m.
    let { ox, oz } = q;
    const R = foot ? 2 : cross ? 0.01 : 12;
    if (next && q.len - s < R) { const f = 0.5 * (1 - (q.len - s) / R); ox += (next.ox - ox) * f; oz += (next.oz - oz) * f; }
    else if (prev && s < R) { const f = 0.5 * (1 - s / R); ox += (prev.ox - ox) * f; oz += (prev.oz - oz) * f; }
    const l = Math.hypot(ox, oz) || 1;
    ox /= l; oz /= l;
    return { x: q.ax + q.ox * s - oz * lane, z: q.az + q.oz * s + ox * lane, ox, oz };
  };
  /** In a town: its lane as points 1 m apart, corners and turns rounded, and how fast one goes at each. */
  let lap = null;
  if (tour) {
    const line = [], R = 9;
    const add = (x, z) => { const l = line.at(-1); if (!l || Math.hypot(x - l[0], z - l[1]) > 0.05) line.push([x, z]); };
    seg.forEach((q, i) => {
      const next = seg[i + 1], last = seg[i - 1], side = (e, s) => [e.ax + e.ox * s - e.oz * lane, e.az + e.oz * s + e.ox * lane];
      const cut = Math.min(R, q.len / 2);
      for (let s = last ? cut : 0; s <= q.len - cut; s++) add(...side(q, s));
      if (!next) return;
      const a = side(q, q.len - cut), b = side(next, Math.min(R, next.len / 2));
      if (q.ox * next.ox + q.oz * next.oz < -0.8) {
        // Round in the road: half a circle to the other lane.
        const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, ux = a[0] - cx, uz = a[1] - cz, r = Math.hypot(ux, uz);
        for (let k = 1; k < 12; k++) { const t = (k / 12) * Math.PI; add(cx + ux * Math.cos(t) + q.ox * r * Math.sin(t), cz + uz * Math.cos(t) + q.oz * r * Math.sin(t)); }
        return;
      }
      const c = side(q, q.len), d = side(next, 0), mx = (c[0] + d[0]) / 2, mz = (c[1] + d[1]) / 2;
      for (let k = 1; k < 12; k++) { const t = k / 12, u = 1 - t; add(u * u * a[0] + 2 * u * t * mx + t * t * b[0], u * u * a[1] + 2 * u * t * mz + t * t * b[1]); }
    });
    const pos = [0], way = [];
    for (let i = 1; i < line.length; i++) pos.push(pos[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    for (let i = 0; i < line.length; i++) { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; way.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]); }
    // 6 m/s² sideways at most, and as much on the brakes and the pedal.
    const most = way.map((w, i) => { const v = way[Math.min(way.length - 1, i + 1)], bend = Math.acos(Math.min(1, w[0] * v[0] + w[1] * v[1])) / Math.max(0.3, (pos[i + 1] ?? pos[i] + 1) - pos[i]); return Math.min(speed, Math.max(4, Math.sqrt(6 / Math.max(1e-4, bend)))); });
    for (let i = 1; i < most.length; i++) most[i] = Math.min(most[i], Math.sqrt(most[i - 1] ** 2 + 12 * (pos[i] - pos[i - 1])));
    for (let i = most.length - 2; i >= 0; i--) most[i] = Math.min(most[i], Math.sqrt(most[i + 1] ** 2 + 12 * (pos[i + 1] - pos[i])));
    let k = 0;
    lap = { total: pos.at(-1), at(s) {
      s %= pos.at(-1);
      if (pos[k] > s) k = 0;
      while (k + 2 < pos.length && pos[k + 1] < s) k++;
      const f = (s - pos[k]) / (pos[k + 1] - pos[k]), mix = (a, b) => a + (b - a) * f, ox = mix(way[k][0], way[k + 1][0]), oz = mix(way[k][1], way[k + 1][1]), l = Math.hypot(ox, oz) || 1;
      return { x: mix(line[k][0], line[k + 1][0]), z: mix(line[k][1], line[k + 1][1]), ox: ox / l, oz: oz / l, most: mix(most[k], most[k + 1]) };
    } };
  }
  const demo = window.curbsideDemo, page = window.curbsidePage;
  const p0 = lap ? lap.at(0) : at(0), yaw0 = Math.atan2(p0.ox, p0.oz);
  if (demo.onFoot !== !!foot) demo.toggleOnFoot();
  demo.teleport(p0.x, p0.z, yaw0);
  B.seed(7);
  const out = [];
  let s = 0, last = performance.now(), mark = { ...B.n }, heap = performance.memory?.usedJSHeapSize ?? 0;
  const log = demo.pipeline.perf;
  let put = null, crossed = null;
  /** In a town: what they are doing just now, since when, and where they left the road. */
  let act = null, since = 0, off = null, began = 0, going = 0;
  const live = () => {
    if (demo.playerHealth) demo.playerHealth.invulnerable = true;
    const { damage } = demo.playerPhys;
    if (damage) damage.health = damage.maxHealth;
  };
  const about = (dt) => {
    const t = (performance.now() - began) / 1000, now = doings.find((d) => t >= d.at && t < d.at + d.for) ?? null;
    if (now !== act) {
      if (act?.what === 'walk' && demo.onFoot) demo.toggleOnFoot();
      if (act?.what === 'police') demo.setHeat(0);
      if (now?.what === 'walk' && !demo.onFoot) demo.toggleOnFoot();
      if (now?.what === 'police') demo.setHeat(3);
      if (act?.what === 'hit' && off) off.back = t || 1;
      act = now;
      since = t;
    }
    live();
    const p = lap.at(s), v = demo.playerPhys, on = t - since;
    if (act?.what === 'walk') {
      // Round the car, a few steps from it.
      const a = on * 0.6, x = p.x + Math.cos(a) * 5 * Math.min(1, on), z = p.z + Math.sin(a) * 5 * Math.min(1, on);
      demo.player.position.x = x; demo.player.position.z = z; demo.player.yaw = Math.atan2(-Math.sin(a), Math.cos(a));
      going = 0;
      return { x, z };
    }
    if (act?.what === 'hit') {
      // Off the road to the right with the wheel let go of, until something is in the way.
      if (!off || off.back) { off = { back: 0 }; v.heading = Math.atan2(p.ox * 0.6 - p.oz * 0.8, p.oz * 0.6 + p.ox * 0.8); v.vx = Math.sin(v.heading) * 16; v.vz = Math.cos(v.heading) * 16; }
      off.x = v.x; off.z = v.z; off.yaw = v.heading;
      going = 0;
      return { x: v.x, z: v.z };
    }
    const want = act?.what === 'stop' ? 0 : p.most;
    going += Math.max(-9 * dt, Math.min(6 * dt, want - going));
    let { x, z } = p, yaw = Math.atan2(p.ox, p.oz);
    if (off) {
      // Back to the lane in two seconds.
      const f = Math.min(1, (t - off.back) / 2), e = f * f * (3 - 2 * f);
      x = off.x + (x - off.x) * e; z = off.z + (z - off.z) * e;
      yaw = off.yaw + Math.atan2(Math.sin(yaw - off.yaw), Math.cos(yaw - off.yaw)) * e;
      going = 0;
      if (f === 1) off = null;
    }
    s += going * dt;
    demo.car.position.x = v.x = x; demo.car.position.z = v.z = z; demo.car.yaw = v.heading = yaw;
    v.vx = Math.sin(yaw) * going; v.vz = Math.cos(yaw) * going;
    if (act?.what !== 'police') for (const a of demo.traffic.agents) {
      if (a.away) continue;
      const ax = a.x - x, az = a.z - z, ahead = ax * p.ox + az * p.oz;
      if (ahead > -4 && ahead < 40 && Math.abs(-ax * p.oz + az * p.ox) < 3) demo.traffic.recycleAgentNear(a, x, z, 220, 900);
    }
    return { x, z };
  };
  const step = (warm) => {
    if (lap && !warm) {
      const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      return about(dt);
    }
    if (cross && put) {
      const v = demo.playerPhys, back = (v.x - put.x) * put.ox + (v.z - put.z) * put.oz;
      if (back < -40) s = Math.max(0, s + back);
    }
    const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    if (!warm) s += dt * speed;
    const p = lap ? lap.at(s) : at(s);
    if (foot) {
      demo.player.position.x = p.x; demo.player.position.z = p.z; demo.player.yaw = Math.atan2(p.ox, p.oz);
      demo.camRig.yaw = Math.atan2(-p.ox, -p.oz);
      return p;
    }
    const v = demo.playerPhys, sp = warm ? 0 : speed;
    demo.car.position.x = v.x = p.x;
    demo.car.position.z = v.z = p.z;
    demo.car.yaw = v.heading = Math.atan2(p.ox, p.oz);
    v.vx = p.ox * sp; v.vz = p.oz * sp;
    put = p;
    if (v.damage) v.damage.health = v.damage.maxHealth;
    // The lane ahead clear: this is about the road, not about rear-ending whoever is slow on it.
    for (const a of demo.traffic.agents) {
      if (a.away) continue;
      const ax = a.x - p.x, az = a.z - p.z, ahead = ax * p.ox + az * p.oz;
      if (ahead > -4 && ahead < 45 && Math.abs(-ax * p.oz + az * p.ox) < 3) demo.traffic.recycleAgentNear(a, p.x, p.z, 220, 900);
    }
    return p;
  };
  for (let i = 0; i < 90; i++) await B.frame(() => step(true));
  mark = { ...B.n };
  B.big.length = 0;
  /** Pipelines asked for while the car stood still before and after aren't the road's. */
  const asked = [B.compiles.length, 0];
  const boots = page?.next ? 1 : 0;
  let was = page?.next?.map ?? null, i = 0;
  const from = (began = performance.now());
  const places = [];
  // What is going on in the town: the job or errand under way, the stars, the surprises, a panel that is open.
  const doing = () => [
    document.body.dataset.scene, demo.crossing?.d?.playing?.() === false ? 'not in play (held, or hurt)' : '', demo.crossing?.d?.busy?.() ? 'a job on (the bridge turns them back)' : '', document.body.dataset.activity === '1' ? 'an activity' : '', demo.wantedDirector?.stars ? `${demo.wantedDirector.stars} stars` : '',
    ...(demo.events?.director?.live ?? []).map((l) => l.id), [...document.querySelectorAll('[role=dialog]')].filter((d) => d.offsetParent).map((d) => d.id || d.className).join(' '),
  ].filter(Boolean).join(', ');
  const town = [];
  let did = '';
  const here = page?.map;
  if (cross) crossed = { began: null, cut: null, over: null, how: '', told: 0, line: [], left: null, report: null };
  const listed = () => {
    const { spots, slowest, events, segments, cutShort } = window.curbsideDemo.debugDiag.session.report();
    return { spots, slowest, events: events.filter((e) => e.kind === 'next place' || e.kind === 'map').map((e) => `${e.kind}: ${e.detail}`), empty: segments.filter((g) => !g.draws).length, cutShort: cutShort?.segments.length ?? null };
  };
  while ((cross ? !crossed.over && (!crossed.cut || performance.now() - crossed.cut < 150_000) : lap || s < total) && (!seconds || performance.now() - from < seconds * 1000)) {
    let p;
    const clock = performance.now();
    const t0 = B.now();
    const r = await B.frame(() => { p = step(false); }, !!cross || !!tour);
    const n = B.n, h = performance.memory?.usedJSHeapSize ?? 0, st = demo.pipeline.stats, next = page?.next ?? null;
    const f = { i: i++, at: Math.round(clock - from), real: t0, end: B.now(), s: Math.round(s), x: Math.round(p.x), z: Math.round(p.z), gap: performance.now() - clock, frame: r.frame, after: r.after, held: r.held, waited: r.waited, draws: st.draws, tris: Math.round(st.triangles), heap: h - heap, next: next ? `${next.map} ${next.state}` : '', doing: act?.what ?? (off ? 'hit' : '') };
    for (const k in n) f[k] = n[k] - mark[k];
    f.steps = next?.stats.steps ?? 0;
    if (crossed) {
      const t = performance.now();
      if (next && !crossed.began) crossed.began = t;
      if (s >= cut && !crossed.cut) {
        crossed.cut = t;
        crossed.left = listed();
      }
      if (next && t - crossed.told >= 3000) {
        crossed.told = t;
        const top = Object.entries(next.work).sort((a, b) => b[1].ms - a[1].ms).slice(0, 4).map(([what, w]) => `${what} ${Math.round(w.ms)}`);
        crossed.line.push(`${((t - from) / 1000).toFixed(0)} s: ${Math.round(next.progress * 100)}%, ${next.stats.steps} steps, ${Math.round(next.stats.totalMs)} ms, ${next.aside ? 'aside' : `share ${next.share}`} (${top.join(', ')})`);
      }
      if (page.map !== here || page.switching) crossed.over = t;
      crossed.how = page.map !== here ? 'on the road' : page.switching ? 'the old way' : '';
    }
    if (B.big.length) f.big = B.big.splice(0);
    const now = next?.map ?? null;
    if (now !== was) { places.push({ s: f.s, x: f.x, z: f.z, at: f.at, from: was, to: now }); was = now; }
    if (f.i % 10 === 0) {
      const d = doing();
      if (d !== did) { town.push({ x: f.x, z: f.z, at: f.at, now: d }); did = d; }
    }
    mark = { ...n };
    heap = h;
    out.push(f);
    await B.each?.(f);
  }
  asked[1] = B.compiles.length;
  if (crossed?.how === 'on the road') {
    // The first four seconds over there: the longest of their frames, and how many the page was held for.
    crossed.tail = { most: 0, over50: 0, over100: 0, held: 0 };
    for (let k = 0; k < 240; k++) {
      const r = await B.frame(null, true), ms = r.frame + r.after;
      crossed.tail.most = Math.max(crossed.tail.most, ms);
      crossed.tail.held = Math.max(crossed.tail.held, r.held);
      if (ms > 50) crossed.tail.over50++;
      if (ms > 100) crossed.tail.over100++;
    }
    crossed.report = listed();
  }
  const work = page?.next?.work ?? {};
  const mem = demo.pipeline.renderer.info.memory;
  if (crossed) for (const k of ['began', 'cut', 'over']) crossed[k] = crossed[k] && (crossed[k] - from) / 1000;
  return { crossed, compiles: B.compiles.slice(...asked), frames: out, places, town, boots, state: page?.next?.state ?? null, pacer: page?.next?.stats ?? null, work, mb: Math.round((mem.total ?? 0) / 1048576), inPlay: log.warm ? log.sinceWarm().pipelines : null, compiled: log.compileLog.filter((c) => !c.async).slice(-6).map((c) => c.label), resolution: demo.pacing ?? null };
}
