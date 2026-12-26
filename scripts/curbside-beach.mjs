#!/usr/bin/env node
/**
 * Where Curbside's frames get long: a drive (and a walk) along the City's seafront, frame by frame, beside a drive of
 * the same length inland. Run after `npm run build:demo`, or give another build with `--dir`.
 *
 *   node scripts/curbside-beach.mjs [--routes=beach,inland] [--view=chase|overhead] [--rain] [--night] [--tier=phone]
 *     [--backend=webgpu|webgl] [--dir=DIR] [--page=/curbside-city/index.html] [--speed=22] [--seconds=N]
 *     [--profile] [--slow=16] [--list=12] [--json=FILE] [--budget]
 *   node scripts/curbside-beach.mjs --map=city --cross=sterling [--from=750 | --after=X,Z;X,Z;...]
 *   node scripts/curbside-beach.mjs --map=sterling --town [--seconds=150] [--dpr=3] [--still]
 *
 * The probe turns the page's frames over itself: each comes at the first 60 Hz tick after everything the last one left
 * to do is done, as on a phone whose main thread is busy, and `performance.now` runs with the work, not with the waits
 * for a GPU drawn in software. The draws are counted and then not sent. So a frame's time is the page's own: the game,
 * three's bookkeeping, and what is got ready between frames. The car is held on its lane at one speed, the randomness is
 * seeded, and a run repeats but for what comes from outside the page (downloads, compiles).
 *
 * For each frame: ms in the frame and between it and the next, draws, triangles, bytes and calls to the GPU's buffers
 * and textures, pipelines made, garbage collected, the place in town, and which other place is being got ready.
 * --profile samples the main thread, and says which code the slow frames were in and the others weren't. Names need a
 * build that wasn't minified (`npx vite build --config vite.curbside.config.ts --minify false --outDir DIR`, with
 * `--dir=DIR --page=/index.html`).
 * With --profile a frame's time is what the page's thread did in it; without, it includes any stall of the machine's.
 * --budget exits 1 when a pipeline is made in play, the phone's draws or triangles are passed, a place is got ready
 * and thrown away on the way, or, where the route leaves the streets that lead to a bridge, a place is still built or
 * one frame in twenty is over --slow.
 *
 * --cross drives out of town instead, by the town's own roads from about `--from` m before the mouth of that road, and says how long the
 * player was in the fog past the cut before the next place took over. There each frame lasts at least a real 1/60 s, so
 * that downloads and workers have the time they'd have; what the GPU is waited for is still software's.
 * Then it reads the Performance report over there: with --budget it fails if a place in it was never on screen (0 draws),
 * if the town they left is gone from it, or if it tells of a session before this one that never was.
 *
 * --after drives through these points first, and then to the road out from the junction at the last of them. Down the
 * main street and up it, another town is begun before they turn off to this one's bridge:
 *   --map=sterling --after='-300,-95;300,-95;0,-95' --cross=city (`npm run test:curbside:leave`)
 *
 * --town drives about inside one place (`TOURS`), on its own roads and by day or night, as somebody playing would: fast
 * down a street and slowly round its corners, up to a bridge and away from it again, turning round, stopping, off the
 * road into something, out of the car and back, and with the police behind them for a while (`DOINGS`; `--still` leaves
 * those out). The page is an iPhone's: 852x393 at three pixels a point, and a browser that doesn't say how much memory
 * it has. Frames last at least a real 1/60 s, as with --cross. With --budget no
 * other place may be begun and thrown away, and at most one frame in 200 may be over 50 ms. In its TABLE line "worked
 * on" is the share of the frames in which a step of another place ran, "begun" the share in which there was one that
 * wasn't ready, put aside or not.
 *
 * A run that ends early says so in one FAILED line with the whole error, what the page last said, and where it was.
 */
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const backend = args.backend ?? 'webgpu';
const tier = args.tier ?? 'phone';
const view = args.view ?? 'chase';
const speed = Number(args.speed ?? (args.town ? 19 : 22));
const SLOW = Number(args.slow ?? 16);
const LIST = Number(args.list ?? 12);
/** With --town --budget: at most this share of the frames may be over 50 ms (0.102.2 had 2.5 % in Port Sterling). */
const LONG_SHARE = 0.005;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

/** Corners of each way round, on the City's own roads (its streets run every 64 m, the outermost at ±512). */
const ROUTES = {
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
const TOURS = {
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
const DOINGS = [
  { at: 14, for: 5, what: 'stop' },
  { at: 34, for: 3, what: 'hit' },
  { at: 52, for: 12, what: 'walk' },
  { at: 78, for: 30, what: 'police' },
  { at: 118, for: 3, what: 'hit' },
  { at: 130, for: 5, what: 'stop' },
];

const root = resolve(args.dir ?? 'dist-demo');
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
const base = `http://127.0.0.1:${server.address().port}${args.page ?? '/curbside-city/index.html'}`;

/** In the page, before its scripts: a clock, a frame source and a random source the probe can take over. */
function takeOver() {
  const now = performance.now.bind(performance);
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  const later = window.setTimeout.bind(window);
  const unlater = window.clearTimeout.bind(window);
  let held = false, tick = 0, began = 0, waited = 0, state = 1, id = 1e9;
  let queue = new Map();
  /** Tasks asked for at once (`setTimeout(fn, 0)`), in turn and without the browser's 4 ms between nested ones. */
  const soon = new Map();
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = (e) => { const f = soon.get(e.data); soon.delete(e.data); f?.(); };
  const post = (f) => { soon.set(++id, f); port2.postMessage(id); return id; };
  const clock = () => tick + (now() - began - waited);
  performance.now = () => (held ? clock() : now());
  window.requestAnimationFrame = (f) => {
    if (!held) return raf((t) => (held ? queue.set(++id, f) : f(t)));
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
        if (bytes > 131072) big.push(`${b.label || 'a buffer'} ${Math.round(bytes / 1024)} KB`);
      },
      writeTexture: (t, d) => { n.pictures++; n.pictureBytes += d.byteLength ?? 0; },
      copyExternalImageToTexture: (s, t, size) => { n.pictures++; n.pictureBytes += (size.width ?? size[0]) * (size.height ?? size[1] ?? 1) * 4; },
      submit: () => {},
    },
    GPUDevice: {
      createRenderPipeline: () => n.pipelines++, createRenderPipelineAsync: () => n.pipelines++, createComputePipeline: () => n.pipelines++, createComputePipelineAsync: () => n.pipelines++,
      createShaderModule: () => n.shaders++, createBuffer: () => n.buffers++, createTexture: () => n.textures++, createBindGroup: () => n.binds++,
    },
    GPUCanvasContext: { getCurrentTexture: () => {} },
    WebGL2RenderingContext: {
      bufferData: (t, d) => { n.writes++; n.buffers++; n.bytes += typeof d === 'number' ? 0 : d?.byteLength ?? 0; },
      bufferSubData: (t, o, d, from, size) => { n.writes++; n.bytes += size ? size * (d.BYTES_PER_ELEMENT ?? 1) : d.byteLength; },
      texSubImage2D: () => n.pictures++, texImage2D: () => n.pictures++, texStorage2D: () => n.textures++, linkProgram: () => n.pipelines++, compileShader: () => n.shaders++,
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
  const drop = (proto, names) => { for (const k of names) if (proto?.[k]) { const f = proto[k]; proto[k] = function (...a) { if (!held) f.apply(this, a); }; } };
  drop(window.WebGL2RenderingContext?.prototype, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']);
  drop(window.GPURenderPassEncoder?.prototype, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']);
  window.__beach = {
    big,
    n, now,
    /** From here on the probe has the frames: once the one the game had already asked the browser for has come over. */
    async hold() {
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
      tick = Math.max(tick + 1000 / 60, Math.ceil(clock() / (1000 / 60)) * (1000 / 60));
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
      const after = now() - began - waited - mid;
      if (real) {
        const t = now();
        while (now() - start < 1000 / 60) await new Promise((r) => later(r, 1));
        waited += now() - t;
      }
      return { frame: mid, after, waited };
    },
  };
}

/** In the page: drive `route` and note every frame. */
async function drive({ first, pts, cross, tour, doings = [], from: before, foot, speed, seconds }) {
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
    const f = { i: i++, at: Math.round(clock - from), real: t0, end: B.now(), s: Math.round(s), x: Math.round(p.x), z: Math.round(p.z), gap: performance.now() - clock, frame: r.frame, after: r.after, waited: r.waited, draws: st.draws, tris: Math.round(st.triangles), heap: h - heap, next: next ? `${next.map} ${next.state}` : '', doing: act?.what ?? (off ? 'hit' : '') };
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
  }
  if (crossed?.how === 'on the road') {
    for (let k = 0; k < 240; k++) await B.frame(null, true);
    crossed.report = listed();
  }
  const work = page?.next?.work ?? {};
  const mem = demo.pipeline.renderer.info.memory;
  if (crossed) for (const k of ['began', 'cut', 'over']) crossed[k] = crossed[k] && (crossed[k] - from) / 1000;
  return { crossed, frames: out, places, town, boots, state: page?.next?.state ?? null, pacer: page?.next?.stats ?? null, work, mb: Math.round((mem.total ?? 0) / 1048576), inPlay: log.warm ? log.sinceWarm().pipelines : null, compiled: log.compileLog.filter((c) => !c.async).slice(-6).map((c) => c.label), resolution: demo.pacing ?? null };
}

const q = (a, f) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : 0);
const ms = (x) => x.toFixed(1);

/** Where a sampled run spent the frames in `slow`, beside the others: ms a frame, by function (with what it called). */
function readProfile(profile, offset, frames, slow) {
  const nodes = new Map(profile.nodes.map((d) => [d.id, d]));
  const parent = new Map();
  for (const d of profile.nodes) for (const c of d.children ?? []) parent.set(c, d.id);
  const name = (d) => `${d.callFrame.functionName || '(anonymous)'}${d.callFrame.functionName ? '' : `:${d.callFrame.lineNumber + 1}`}`;
  const chains = new Map();
  const chain = (id) => {
    let c = chains.get(id);
    if (!c) {
      const set = new Set();
      for (let k = id; k !== undefined; k = parent.get(k)) set.add(name(nodes.get(k)));
      chains.set(id, (c = { all: [...set], self: name(nodes.get(id)) }));
    }
    return c;
  };
  const isSlow = new Set(slow);
  const total = [new Map(), new Map()], self = [new Map(), new Map()];
  let t = profile.startTime / 1000 + offset, k = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000;
    t += dt;
    while (k < frames.length && frames[k].end < t) k++;
    if (k >= frames.length || t < frames[k].real) return;
    const which = isSlow.has(frames[k]) ? 0 : 1, c = chain(id);
    if (c.self === '(idle)' || c.self === '(program)') return;
    for (const f of c.all) total[which].set(f, (total[which].get(f) ?? 0) + dt);
    self[which].set(c.self, (self[which].get(c.self) ?? 0) + dt);
  });
  const count = [slow.length || 1, frames.length - slow.length || 1];
  const rows = (m) => [...m[0]].map(([f, v]) => ({ f, slow: v / count[0], other: (m[1].get(f) ?? 0) / count[1] })).sort((a, b) => b.slow - b.other - (a.slow - a.other));
  return { total: rows(total), self: rows(self), all: [...total[1]].map(([f, v]) => ({ f, ms: v / count[1] })).sort((a, b) => b.ms - a.ms) };
}

/** Time the page's thread had nothing to do isn't its work: in software the browser's own processes hold it up. */
function takeIdleOut(profile, offset, frames) {
  const idle = new Set(profile.nodes.filter((d) => d.callFrame.functionName === '(idle)').map((d) => d.id));
  let t = profile.startTime / 1000 + offset, k = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000;
    t += dt;
    while (k < frames.length && frames[k].end < t) k++;
    const f = frames[k];
    if (f && t >= f.real && idle.has(id)) f.idle = (f.idle ?? 0) + Math.min(dt, t - f.real);
  });
  for (const f of frames) if (f.idle) f.after = Math.max(0, f.after - Math.max(0, f.idle - f.waited));
}

/** What ran in one frame, by the function on top, `(idle)` (nothing: the machine) and `(program)` (the browser) too, ms. */
function inFrame(profile, offset, f) {
  const nodes = new Map(profile.nodes.map((d) => [d.id, d]));
  const by = new Map();
  let t = profile.startTime / 1000 + offset;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000;
    t += dt;
    if (t < f.real || t > f.end) return;
    const { functionName: n, lineNumber } = nodes.get(id).callFrame, k = n || `(anonymous):${lineNumber + 1}`;
    by.set(k, (by.get(k) ?? 0) + dt);
  });
  return [...by].sort((a, b) => b[1] - a[1]);
}

const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
const result = { backend, tier, view, rain: !!args.rain, routes: {} };
let failed = 0, page = null, closing = false;
/** What the page and the browser said last, for a run that ends early. */
const said = [];
const hear = (text) => { said.push(`${(performance.now() / 1000).toFixed(1)} s ${text}`); if (said.length > 25) said.shift(); };
browser.on('disconnected', () => closing || hear('the browser is gone'));
try {
  const context = await browser.newContext({ viewport: args.town ? { width: 852, height: 393 } : { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: Number(args.dpr ?? (args.town ? 3 : 0.5)) });
  page = await context.newPage();
  page.on('crash', () => hear('the page crashed'));
  page.on('close', () => closing || hear('the page was closed'));
  page.on('framenavigated', (f) => f.parentFrame() || hear(`went to ${f.url().slice(0, 200)}`));
  page.on('requestfailed', (q) => hear(`not loaded: ${q.url().slice(0, 160)} (${q.failure()?.errorText})`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && hear(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => { failed++; console.log(`pageerror: ${(e.stack ?? e.message).slice(0, 400)}`); });
  if (args.verbose) page.on('console', (m) => console.log(`[console] ${m.text().slice(0, 300)}`));
  await page.addInitScript(takeOver);
  // Safari doesn't say how much memory there is.
  if (args.town) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined }));
  const params = new URLSearchParams({ map: args.map ?? 'city', play: '1', tier, hour: args.night ? '22' : '14', rain: args.rain ? '1' : '0', view, ...(backend === 'webgl' ? { backend: 'webgl' } : {}), ...Object.fromEntries(new URLSearchParams(args.query ?? '')) });
  await page.goto(`${base}?${params}`, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600_000, polling: 500 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (view) => { await window.__beach.hold(); window.curbsideDemo.setCameraMode(view); }, view);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  for (const name of args.cross ? [`to ${args.cross}`] : args.town ? [`in ${args.map ?? 'city'}`] : (args.routes ?? 'beach,inland').split(',')) {
    const route = args.cross ? { cross: args.cross, from: Number(args.from ?? 750), first: args.after?.split(';').map((p) => p.split(',').map(Number)) } : args.town ? { tour: TOURS[args.map ?? 'city'], doings: args.still ? [] : DOINGS, seconds: 150 } : ROUTES[name];
    // Between routes: nothing left over from the last one.
    await page.evaluate(() => window.curbsidePage.letGo?.());
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const before = await metrics();
    let offset = 0;
    if (args.profile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
      await cdp.send('Profiler.start');
      // The profiler's clock against the page's: a function whose start and end are known.
      offset = await page.evaluate(() => { const t = window.__beach.now(); (function __mark() { while (window.__beach.now() - t < 30); })(); return t; });
    }
    const r = await page.evaluate(drive, { speed, seconds: 0, ...route, ...(args.seconds ? { seconds: Number(args.seconds) } : {}) });
    let profile = null;
    if (args.profile) {
      ({ profile } = await cdp.send('Profiler.stop'));
      const marks = new Set(profile.nodes.filter((d) => d.callFrame.functionName === '__mark').map((d) => d.id));
      let t = profile.startTime / 1000, first = null;
      profile.samples.forEach((id, i) => { t += profile.timeDeltas[i] / 1000; if (first === null && marks.has(id)) first = t; });
      offset -= first ?? t;
    }
    const after = await metrics();
    const { frames } = r;
    // With a profile, what a frame spent doing nothing (the machine was busy with something else) is left out.
    if (profile) takeIdleOut(profile, offset, frames);
    const work = frames.map((f) => f.frame + f.after);
    const slow = frames.filter((f) => f.frame + f.after > SLOW);
    const km = frames.at(-1).s / 1000;
    const sum = (k) => frames.reduce((s, f) => s + f[k], 0);
    const peak = (k) => frames.reduce((m, f) => (f[k] > m[k] ? f : m), frames[0]);
    result.routes[name] = { ...r, frames: args.json ? frames : undefined, slow: slow.length };
    console.log(`\n== ${name} · ${view}${args.rain ? ' · rain' : ''}${args.night ? ' · night' : ''} · ${tier}/${backend}: ${frames.length} frames over ${km.toFixed(2)} km, ${(frames.at(-1).at / 1000).toFixed(0)} s`);
    console.log(`  the page's own ms a frame: median ${ms(q(work, 0.5))}, 95% ${ms(q(work, 0.95))}, 99% ${ms(q(work, 0.99))}, most ${ms(Math.max(...work))}; the game's part median ${ms(q(frames.map((f) => f.frame), 0.5))}, most ${ms(peak('frame').frame)}; between frames ${ms(sum('after') / frames.length)} on average, most ${ms(peak('after').after)}`);
    console.log(`  frames over ${SLOW} ms: ${slow.length} (${(slow.length / km).toFixed(0)} a km); over 33: ${work.filter((w) => w > 33).length}; over 50: ${work.filter((w) => w > 50).length}; over 100: ${work.filter((w) => w > 100).length}; over 250: ${work.filter((w) => w > 250).length}`);
    console.log(`  draws median ${q(frames.map((f) => f.draws), 0.5)}, most ${peak('draws').draws} at (${peak('draws').x}, ${peak('draws').z}); triangles median ${Math.round(q(frames.map((f) => f.tris), 0.5) / 1000)}k, most ${Math.round(peak('tris').tris / 1000)}k at (${peak('tris').x}, ${peak('tris').z})`);
    console.log(`  a frame: ${ms(sum('writes') / frames.length)} buffer writes, ${(sum('bytes') / frames.length / 1024).toFixed(0)} KB (most ${(peak('bytes').bytes / 1024).toFixed(0)} KB); pictures ${sum('pictures')} (${(sum('pictureBytes') / 1048576).toFixed(1)} MB); pipelines ${sum('pipelines')}, shaders ${sum('shaders')}, buffers ${sum('buffers')}, textures ${sum('textures')}, bind groups ${sum('binds')}; compiled in play ${r.inPlay}${r.inPlay ? ` (${r.compiled.join(' | ')})` : ''}`);
    console.log(`  garbage: ${(frames.reduce((s, f) => s + Math.max(0, f.heap), 0) / frames.length / 1024).toFixed(0)} KB a frame, collected ${frames.filter((f) => f.heap < -262144).length} times; layouts ${after.LayoutCount - before.LayoutCount}, styles ${after.RecalcStyleCount - before.RecalcStyleCount}; GPU memory ${r.mb} MB; resolution ${JSON.stringify(r.resolution)}`);
    if (r.crossed) {
      const { began, cut, over, how } = r.crossed, s = (x) => (x === null ? 'never' : `${x.toFixed(1)} s`);
      console.log(`  CROSSING ${args.map ?? 'city'} to ${args.cross} at ${speed} m/s: begun at ${s(began)}, past the cut at ${s(cut)}, over there at ${s(over)} ${how}: ${over && cut ? `${Math.max(0, over - cut).toFixed(1)} s in the fog` : 'NOT OVER'}`);
      const at = cut === null ? Infinity : cut * 1000;
      for (const [part, some] of [['before the cut', (f) => f.at < at], ['past the cut', (f) => f.at >= at]]) {
        const w = frames.filter(some).map((f) => f.frame + f.after);
        console.log(`    ${part}: ${w.length} frames, over 33: ${w.filter((x) => x > 33).length}; over 50: ${w.filter((x) => x > 50).length}; over 100: ${w.filter((x) => x > 100).length}; most ${ms(Math.max(0, ...w))}`);
      }
      for (const l of r.crossed.line) console.log(`    ${l}`);
      for (const p of r.crossed.report?.spots ?? []) console.log(`    the report: ${p.map} ${p.x},${p.z}: ${p.slow} of ${p.frames} frames slow, up to ${p.draws} draws`);
      for (const e of r.crossed.report?.events ?? []) console.log(`    the report: ${e}`);
    }
    const getting = frames.filter((f) => f.next.endsWith('preparing'));
    const wg = getting.map((f) => f.frame + f.after), wo = frames.filter((f) => !f.next.endsWith('preparing')).map((f) => f.frame + f.after);
    // (Begun is not worked on: put aside, nothing of it runs.)
    const share = (n) => `${(n / frames.length * 100).toFixed(0)} %`, stepped = frames.filter((f, i) => f.next && f.steps > (frames[i - 1]?.next.split(' ')[0] === f.next.split(' ')[0] ? frames[i - 1].steps : 0)).length;
    console.log(`  another place begun and not ready during ${getting.length} frames (${share(getting.length)}), worked on in ${stepped} (${share(stepped)}): while begun median ${ms(q(wg, 0.5))}, 95% ${ms(q(wg, 0.95))}, over 33: ${wg.filter((w) => w > 33).length}; otherwise median ${ms(q(wo, 0.5))}, 95% ${ms(q(wo, 0.95))}, over 33: ${wo.filter((w) => w > 33).length}`);
    for (const p of r.town) console.log(`    at (${p.x}, ${p.z}), ${(p.at / 1000).toFixed(1)} s, the town: ${p.now || 'nothing'}`);
    for (const p of r.places) console.log(`    at (${p.x}, ${p.z}), ${(p.at / 1000).toFixed(1)} s: ${p.from ?? 'nothing'} → ${p.to ?? 'nothing'}`);
    console.log(`    now: ${r.state ?? 'nothing'}${r.pacer ? `, steps ${r.pacer.steps}, longest ${Math.round(r.pacer.longestMs)} ms, together ${Math.round(r.pacer.totalMs)} ms` : ''}`);
    for (const [what, w] of Object.entries(r.work).sort((a, b) => b[1].most - a[1].most).slice(0, LIST)) console.log(`      ${String(Math.round(w.most)).padStart(5)} ms at most  ${what} (${w.times}×, ${Math.round(w.ms)} ms)`);
    if (args.town) {
      const by = {};
      for (const f of frames) if (f.frame + f.after > 33) (by[f.doing || 'driving'] ??= []).push(f);
      console.log(`  over 33 ms while: ${Object.entries(by).map(([k, v]) => `${k} ${v.length}`).join(', ') || 'never'}`);
      const n = r.places.filter((p) => p.to).length, bad = r.places.filter((p) => p.from).length;
      console.log(`TABLE | ${args.label ?? ''} | ${args.map ?? 'city'} | ${view}${args.rain ? ' rain' : ''}${args.night ? ' night' : ''} ${backend} | ${frames.length} | ${work.filter((w) => w > 33).length} | ${work.filter((w) => w > 50).length} | ${ms(q(work, 0.95))} | ${ms(q(work, 0.99))} | worked on ${share(stepped)}, begun ${share(getting.length)} | ${n} begun, ${bad} let go | ${wo.filter((w) => w > 33).length} over 33 otherwise | median ${ms(q(work, 0.5))} | ${(frames.reduce((s, f) => s + Math.max(0, f.heap), 0) / frames.length / 1024).toFixed(0)} KB | ${peak('draws').draws} draws, ${Math.round(peak('tris').tris / 1000)}k | ${r.mb} MB | play ${r.inPlay}`);
    }
    const large = frames.filter((f) => f.big).sort((a, b) => b.bytes - a.bytes);
    console.log(`  frames that wrote a large buffer (over 128 KB): ${large.length}`);
    for (const f of large.slice(0, 5)) console.log(`    ${(f.bytes / 1024).toFixed(0).padStart(7)} KB at (${f.x}, ${f.z}): ${f.big.slice(0, 6).join(', ')}`);
    console.log('  the longest frames:');
    let at = 0;
    for (const f of [...frames].sort((a, b) => b.frame + b.after - a.frame - a.after).slice(0, LIST)) {
      console.log(`    ${ms(f.frame + f.after).padStart(7)} ms (${ms(f.frame)} + ${ms(f.after)}) at (${f.x}, ${f.z}) ${(f.at / 1000).toFixed(1)} s · ${f.draws} draws ${Math.round(f.tris / 1000)}k · ${(f.bytes / 1024).toFixed(0)} KB, ${f.pictures} pictures, ${f.buffers} buffers, ${f.binds} binds, ${f.pipelines} pipelines · heap ${(f.heap / 1048576).toFixed(1)} MB${f.next ? ` · ${f.next}` : ''}${f.doing ? ` · ${f.doing}` : ''}`);
      if (profile && at++ < Number(args.top ?? 5)) console.log(`              ${inFrame(profile, offset, f).slice(0, 7).map(([n, t]) => `${ms(t)} ${n}`).join(', ')}`);
    }
    if (profile) {
      const own = frames.filter((f) => !f.next.endsWith('preparing'));
      const cut = q(own.map((f) => f.frame), 0.97);
      for (const [title, all, some] of [
        [`the frames over ${SLOW} ms`, frames, slow],
        [`the game's slowest frames with nothing being got ready (over ${ms(cut)} ms)`, own, own.filter((f) => f.frame > cut)],
      ]) {
        const p = readProfile(profile, offset, all, some);
        console.log(`  ${title}, ${some.length}: code they spent more in than the others (ms a frame, there / otherwise)`);
        for (const r2 of p.total.slice(0, LIST * 2)) console.log(`    ${ms(r2.slow).padStart(7)} / ${ms(r2.other).padEnd(6)} ${r2.f}`);
        console.log('    in themselves:');
        for (const r2 of p.self.slice(0, LIST)) console.log(`    ${ms(r2.slow).padStart(7)} / ${ms(r2.other).padEnd(6)} ${r2.f}`);
        if (all === own) {
          console.log('  every other frame:');
          for (const r2 of p.all.slice(0, LIST * 4)) console.log(`    ${r2.ms.toFixed(2).padStart(7)}  ${r2.f}`);
        }
      }
    }
    if (args.budget) {
      const wrong = [];
      if (r.inPlay) wrong.push(`${r.inPlay} pipelines compiled in play`);
      if (tier === 'phone' && peak('draws').draws > 165) wrong.push(`${peak('draws').draws} draws`);
      if (tier === 'phone' && peak('tris').tris > 310_000) wrong.push(`${peak('tris').tris} triangles`);
      // Gone over to is not thrown away. After a drive about the town (--after) the one begun there may go, once.
      const gone = r.places.filter((p) => p.from), there = !!r.crossed?.over && gone.at(-1)?.from === args.cross;
      const thrown = gone.length - (there ? 1 : 0);
      if (thrown > (args.after ? 1 : 0)) wrong.push(`${thrown} times a place being got ready was thrown away`);
      if (r.crossed && !r.crossed.over) wrong.push('never got there');
      const { left, report } = r.crossed ?? {};
      if (report) {
        const unseen = report.spots.filter((p) => !p.draws).length + report.empty;
        if (unseen) wrong.push(`${unseen} places or stretches in the report were never on screen`);
        const lost = left.spots.slice(0, 1).filter((p) => !report.spots.some((o) => o.map === p.map && o.x === p.x && o.z === p.z));
        for (const p of lost) wrong.push(`the report lost ${p.map} ${p.x},${p.z}, the slowest place of the town they left`);
        if (!report.events.some((e) => e.startsWith('next place')) || !report.events.some((e) => e.startsWith('map'))) wrong.push('the report does not say when they went where');
        if (report.cutShort !== null) wrong.push('the report tells of a session that was cut short');
      }
      // Inside a town the next one may be made behind the game, but in pieces nobody feels.
      const long = work.filter((w) => w > 50).length;
      if (args.town && long > frames.length * LONG_SHARE) wrong.push(`${long} of ${frames.length} frames over 50 ms`);
      // Past the turn-off: what was begun is put aside (the step under way may end), and frames are short.
      const quiet = route.quiet === undefined ? [] : frames.filter((f) => f.s >= route.quiet);
      if (quiet.length) {
        const steps = quiet.at(-1).steps - quiet[0].steps, late = q(quiet.map((f) => f.frame + f.after), 0.95);
        if (steps > 3) wrong.push(`${steps} steps at another place with nobody on the way there`);
        if (late > SLOW) wrong.push(`one frame in twenty over ${ms(late)} ms where nothing is to be built`);
      }
      if (!sum('writes')) wrong.push('the game never drew a frame: nothing was measured');
      if (wrong.length) { failed++; console.log(`  FAILED: ${wrong.join('; ')}`); }
    }
  }
  if (args.json) await writeFile(args.json, JSON.stringify(result));
} catch (e) {
  // In one line, all of it: whoever reads only the last lines, or those with FAILED in them, still learns what it was.
  failed++;
  const where = await Promise.race([
    page?.evaluate(() => ({ at: window.curbsideDemo && [window.curbsideDemo.playerPhys?.x, window.curbsideDemo.playerPhys?.z].map(Math.round), next: window.curbsidePage?.next?.state ?? null, seconds: Math.round(performance.now() / 1000), mb: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576) })).catch((x) => `the page doesn't answer: ${x.message.split('\n')[0]}`),
    new Promise((r) => setTimeout(r, 5000, "the page doesn't answer")),
  ]);
  const text = [e?.stack ?? String(e), e?.cause && `cause: ${e.cause.stack ?? e.cause}`, `the page: ${JSON.stringify(where)}`, 'last heard:', ...said].filter(Boolean).join('\n');
  // (A browser that goes prints its whole command line first, and every try to reach a desktop that isn't there.)
  console.log(`  FAILED: ended early: ${text.split('\n').filter((l) => !/<launching>|dbus/.test(l)).join('\n').replace(/\s*\n\s*/g, ' / ')}`);
} finally {
  closing = true;
  await browser.close().catch(() => {});
  server.close();
}
process.exit(failed ? 1 : 0);
