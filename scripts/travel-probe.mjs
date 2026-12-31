#!/usr/bin/env node
/**
 * Drives Curbside's roads from place to place and says what the player would have seen (run after `npm run build:demo`).
 *
 *   node scripts/travel-probe.mjs [--route=city,lowkey,city] [--backend=webgpu|webgl] [--tier=phone|--quality=high] [--shots=DIR]
 *     [--json=FILE] [--query='view=chase&…'] [--trace=FILE] [--profile=FILE] [--menu] [--old] [--first=1] [--bar=0.25] [--picked=0.3] [--settings=low] [--throttle=4] [--laps=N] [--heap=DIR] [--turnback=0.2,0.6] [--stars=N] [--lose] [--save] [--midnight] [--dir=dist-demo] [--page=/curbside-city/index.html]
 *     [--url=http://host:port/curbside-city/index.html] [--shaky] [--own] [--share=0.05] [--pieces=N]
 *
 * For each leg of the route (default: every road, both ways) it drives the player's car out of town along the link,
 * the throttle key held from start to finish, the car kept in its lane. From
 * outside both sessions it notes every frame the page draws. It reports, for each leg:
 *
 *   still     the longest time without a new picture of the game (frozen, a card, a loading screen), ms; and the
 *             longest before the hand-over (while the next place got ready) and from it on
 *   task      the hand-over itself, one task between two frames, ms
 *   slice     the longest single step of getting the next place ready while the last one was played, ms
 *   ready in  how long that took altogether, s
 *   frames    the usual frame (median) while driving with nothing else going on, and while the next was got ready, ms
 *
 * and fails when a leg didn't arrive, went by the solid mist, lost the speed, the key held, the car, the wanted level
 * or the hour, has another picture quality (level, shadows, flares, effects) than the first place, or when a pipeline
 * was compiled in play. `--quality=high`: that quality chosen in Settings, which holds itself smooth, and not one from
 * the address (`--tier`). `--laps=N` goes round the route N times and compares what
 * the page and the GPU hold after each lap (`--heap=DIR`: with a heap snapshot after the first and the last).
 * `--turnback=0.2,0.6`: before each leg the next place is let go once it is that far along, each time, and must still
 * get ready afterwards. `--stars=N`: with that many stars; the car on its rail can't dodge, so it is mended every
 * frame, and whoever is after it must be so on the other side too. `--lose`: at the end the browser takes the GPU away; play must go on in the last place, with
 * the car where it was. `--save`: something of everything the save holds is earned once the next place has read it, and
 * must be there and stay there, and a midnight on the way counts as one day (`--midnight`: there is one on each leg). `--menu` travels by the menu instead, `--old` by the one-after-the-other
 * switch (what every crossing was before), for comparison; both say where the time went and how the picture on the way
 * moved, and fail with `--first=1` when a place took longer than that many first starts, and with `--bar=0.25` when the
 * bar stood still for more than that part of the wait. `--menu --picked=0.3`: the place is begun by road first, and
 * picked on the map when it is that far along (`--picked=0.3@lowkey`: that one is begun, and the route's is picked).
 * `--menu --settings=low`: before the first leg that picture quality is chosen in Settings and the place picked at once,
 * before the change has got far; the place must come up on it, and the one left must stand still all the way.
 * (`--settings=low,high`: one after the other, and the last is what counts.)
 * `--throttle=4`: the page's main thread that many times slower, first start and all. `--shaky`, with `--menu` or
 * `--old`: first the car drives out towards the next place while the server fails or doesn't answer; it turns back in
 * the middle of that, the server is well again, and the place is picked from the menu. Every model must arrive.
 * `--profile=FILE`: a CPU profile of each leg, `%` in the name standing for its two places.
 *
 * `--share=0.05` also fails when a single step of getting a place ready took more than that part of all the work for it:
 * one long call among many short ones, which stands out alike on a fast machine and a slow one. With `--own` the page's
 * clocks stop while a call to the graphics API waits (over 3 ms): in software the browser's GPU process shares the
 * processor with the page, and a texture upload that takes half a millisecond with an idle GPU waits half a second for
 * it. What is left is the page's own work. The frames are still timed by the real clock.
 *
 * Headless Chromium draws in software (SwiftShader): the figures say whether it holds together and how the work is
 * split, not how fast a phone or a PC is.
 */
import { createServer } from 'node:http';
import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { loseGpu } from './reliability-lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split(/=(.*)/s);
  return [k, v ?? 'true'];
}));
const route = (args.route ?? 'city,lowkey,northridge,lowkey,city,sterling,city').split(',');
const laps = Number(args.laps ?? 1);
const backend = args.backend ?? 'webgpu';
const TIMEOUT = Number(args.timeout ?? 420) * 1000;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' };

let server = null;
/** `--shaky`: what the server does with the models and maps asked for just now, and how often it did. */
const weak = { on: false, failed: 0, silent: 0 };
let base = args.url;
if (!base) {
  const root = resolve(args.dir ?? 'dist-demo');
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (weak.on && /\/assets\/.*\.(glb|json)$/.test(path)) {
      // Every third gets no answer at all.
      if ((weak.failed + weak.silent) % 3 === 2) return void weak.silent++;
      weak.failed++;
      return void res.writeHead(503).end();
    }
    try {
      const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? (path.endsWith('/') ? 'text/html' : 'application/octet-stream') });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}${args.page ?? '/curbside-city/index.html'}`;
}

/** Runs in the page before anything else: notes every frame, whoever draws it. */
function watch() {
  const raf = window.requestAnimationFrame.bind(window);
  const log = (window.__travel = { frames: [], errors: [], drive: null, upAt: {} });
  performance.setResourceTimingBufferSize?.(10_000);
  let lastDrawn = -1;
  const tick = (t) => {
    raf(tick);
    const demo = window.curbsideDemo;
    const page = window.curbsidePage;
    const drawn = demo?.pipeline?.renderer?.info?.frame ?? -1;
    const mist = document.getElementById('crossing-mist');
    const solid = !!mist && !mist.hidden && (mist.classList.contains('cover') || mist.classList.contains('card'));
    const loading = !!document.querySelector('#cs-loader:not([hidden]):not(.done)') && getComputedStyle(document.getElementById('cs-loader')).display !== 'none' && getComputedStyle(document.getElementById('cs-loader')).opacity !== '0';
    const why = solid ? 'mist' : loading ? 'loading' : !demo?.loop?.isRunning ? 'stopped' : drawn === lastDrawn ? 'nothing drawn' : '';
    const live = !why;
    lastDrawn = drawn;
    // Since when each place has been on screen, by this clock.
    if (live && page?.map && !page.switching && log.upOn !== page.map) log.upAt[(log.upOn = page.map)] = t;
    if (log.frames.length < 60000) log.frames.push([t, live ? 1 : 0, page?.next?.state === 'preparing' ? 1 : 0, page?.map, why, page?.next?.progress ?? 0]);
    // The car stays in the picture: the camera and it never move apart from one frame to the next.
    const car = demo?.car?.group?.position;
    const eye = demo?.camRig?.camera?.position;
    if (live && car && eye && !demo.onFoot) {
      const apart = Math.hypot(car.x - eye.x, car.z - eye.z);
      // A place just taken over has drawn nothing yet: its first frame is measured against the last one of the old place.
      if (log.demo === demo || !log.demo) {
        // (Setting out is a jump of its own: from when the camera has caught up.)
        if (log.caughtUp) log.jump = Math.max(log.jump, Math.abs(apart - log.apart));
        log.caughtUp ||= apart < 40;
        log.apart = apart;
      }
    }
    log.demo = demo;
    log.drive?.(t);
  };
  raf(tick);
}

/** Runs in the page before anything else, after {@link watch}: its clocks leave out the waits for a GPU drawn in software. */
function ownTimeOnly() {
  const now = performance.now.bind(performance);
  const waited = (window.__gpuWaits = { ms: 0, times: 0, by: {} });
  performance.now = () => now() - waited.ms;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => raf((t) => fn(t - waited.ms));
  for (const api of ['GPUQueue', 'GPUDevice', 'GPUCanvasContext', 'WebGL2RenderingContext']) {
    const proto = window[api]?.prototype;
    for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(proto ?? {}))) {
      if (typeof d.value !== 'function' || name === 'constructor') continue;
      proto[name] = function (...a) {
        const t = now();
        try {
          return d.value.apply(this, a);
        } finally {
          const ms = now() - t;
          if (ms > 3) {
            waited.ms += ms;
            waited.times++;
            waited.by[name] = (waited.by[name] ?? 0) + ms;
          }
        }
      };
    }
  }
}

/** Runs in the page: put the car on the road to `to`, `from` m before its cut, and keep it in its lane from there. */
function driveTo({ to, from, mend }) {
  const log = window.__travel;
  const at = (road, d) => {
    const { xs, zs, ds } = road;
    for (let k = 0; k + 1 < xs.length; k++) {
      if (d > ds[k + 1] && k + 2 < xs.length) continue;
      const len = ds[k + 1] - ds[k];
      const f = (d - ds[k]) / len;
      return { x: xs[k] + (xs[k + 1] - xs[k]) * f, z: zs[k] + (zs[k + 1] - zs[k]) * f, ox: (xs[k] - xs[k + 1]) / len, oz: (zs[k] - zs[k + 1]) / len };
    }
    return null;
  };
  /** The nearest point of any road out, and which way it leads out there. */
  const here = () => {
    const demo = window.curbsideDemo;
    const p = demo.playerPhys;
    let best = null;
    for (const road of demo.crossing.roads) {
      for (let k = 0; k + 1 < road.xs.length && road.ds[k] < 500; k++) {
        const ax = road.xs[k], az = road.zs[k], sx = road.xs[k + 1] - ax, sz = road.zs[k + 1] - az;
        const len = Math.hypot(sx, sz) || 1;
        const f = Math.max(0, Math.min(1, ((p.x - ax) * sx + (p.z - az) * sz) / (len * len)));
        const off = Math.hypot(ax + sx * f - p.x, az + sz * f - p.z);
        if (!best || off < best.off) best = { road, off, x: ax + sx * f, z: az + sz * f, ox: -sx / len, oz: -sz / len };
      }
    }
    return best;
  };
  const demo = window.curbsideDemo;
  const road = demo.crossing.roads.find((r) => r.to === to);
  if (!road) return false;
  const p = at(road, Math.min(from, road.ds[road.ds.length - 1] - 12));
  // Its lane: on the right.
  const lane = 3.2;
  demo.teleport(p.x - p.oz * lane, p.z + p.ox * lane, Math.atan2(p.ox, p.oz));
  const start = demo.crossing;
  const goal = to;
  log.jump = 0;
  log.caughtUp = false;
  log.trace = [];
  log.hits = [];
  log.drive = (t) => {
    const d = window.curbsideDemo;
    const q = d?.playerPhys;
    if (q && log.trace.length < 20000) log.trace.push([Math.round(t), window.curbsidePage.map, d.crossing?.phase, d.onFoot, +q.x.toFixed(2), +q.z.toFixed(2), +(q.y ?? 0).toFixed(2), +q.heading.toFixed(3), +Math.hypot(q.vx, q.vz).toFixed(1), here()?.off.toFixed(1)]);
    if (q && d.carHealth !== undefined) {
      // What the car's health fell by, and who was next to it.
      const lost = log.health - d.carHealth;
      if (log.healthOf === d && lost > 0.5) {
        const beside = (g, me) => {
          const a = g.traffic.agents.filter((c) => !c.away).sort((m, n) => Math.hypot(m.x - me.x, m.z - me.z) - Math.hypot(n.x - me.x, n.z - me.z))[0];
          const dx = a ? a.x - me.x : 0, dz = a ? a.z - me.z : 0, s = Math.sin(me.heading), c = Math.cos(me.heading);
          return a && { ahead: +(dx * s + dz * c).toFixed(1), side: +(dx * c - dz * s).toFixed(1), speed: +a.speed.toFixed(1), locked: a.sceneLocked, x: Math.round(a.x), z: Math.round(a.z) };
        };
        const near = (cars) => Math.round(Math.min(...cars.map((c) => Math.hypot(c.x - q.x, c.z - q.z))) * 10) / 10;
        log.hits.push({ map: window.curbsidePage.map, lost: Math.round(lost), left: Math.round(d.carHealth), speed: Math.round(Math.hypot(q.vx, q.vz)), police: near(d.policeForce.slots.filter((s) => s.inDuty).map((s) => s.phys)), traffic: near(d.traffic.agents.filter((a) => !a.away)), beast: near(d.wildlife?.animals ?? []), next: beside(d, q), sinceOver: Math.round((t - (log.overAt ?? t)) / 1000) });
      }
      if (log.healthOf && log.healthOf !== d) log.overAt = t;
      log.health = d.carHealth;
      log.healthOf = d;
    }
    if (mend && q) log.health = q.damage.health = q.damage.maxHealth;
    if (!d?.playerPhys || !d.crossing || d.crossing.phase !== 'roam') return;
    const h = here();
    if (!h || h.off > 30) return;
    // Out on the way there; in once over.
    const out = window.curbsidePage.map === goal && d.crossing !== start ? -1 : 1;
    // The lane ahead clear: this is about the road, not about rear-ending whoever is slow on it.
    for (const a of d.traffic.agents) {
      if (a.away) continue;
      const ax = a.x - d.playerPhys.x, az = a.z - d.playerPhys.z;
      const ahead = ax * h.ox * out + az * h.oz * out;
      if (ahead > -4 && ahead < 45 && Math.abs(-ax * h.oz * out + az * h.ox * out) < 3) d.traffic.recycleAgentNear(a, d.playerPhys.x, d.playerPhys.z, 220, 900);
    }
    // Held on its lane as on a rail (a slow machine's frames are too far apart to steer by); its speed is its own.
    const p = d.playerPhys;
    const ox = h.ox * out, oz = h.oz * out;
    const v = Math.hypot(p.vx, p.vz);
    d.car.position.x = p.x = h.x - oz * lane;
    d.car.position.z = p.z = h.z + ox * lane;
    d.car.yaw = p.heading = Math.atan2(ox, oz);
    p.vx = ox * v;
    p.vz = oz * v;
  };
  return true;
}

const state = (page) => page.evaluate(() => {
  const d = window.curbsideDemo;
  const v = d.playerPhys;
  const mem = d.pipeline.renderer.info.memory;
  return {
    map: window.curbsidePage.map, x: v.x, z: v.z, speed: Math.hypot(v.vx, v.vz), heading: v.heading, car: v.archetype, health: Math.round(d.carHealth),
    onFoot: d.onFoot, ended: d.ended, stars: d.wantedDirector.stars, hour: d.clock.hour, throttle: d.controls.throttle ?? null,
    police: d.policeForce.slots.filter((s) => s.inDuty).length, traffic: d.traffic.agents.filter((a) => !a.away && Math.hypot(a.x - v.x, a.z - v.z) < 170).length,
    inPlay: d.pipeline.perf.warm ? d.pipeline.perf.sinceWarm().pipelines : null,
    compiled: d.pipeline.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).slice(-3).map((c) => c.label),
    gpu: { geometries: mem.geometries, textures: mem.textures, mb: Math.round((mem.total ?? 0) / 1048576), kinds: Object.fromEntries(Object.entries(mem).filter(([k, v]) => k !== 'total' && v).map(([k, v]) => [k, k.endsWith('Size') ? +(v / 1048576).toFixed(1) : v])), pipelines: d.pipeline.renderer._pipelines?.caches?.size ?? null },
    nodes: document.getElementsByTagName('*').length,
    // What the picture's level comes to in this place, whoever made it ready.
    look: JSON.stringify({
      tier: d.pipeline.tier, shadowMap: [d.sky.sun.shadow.mapSize.x, d.sky.shadowAhead], flares: d.flares.lens.lights, movers: !!d.pipeline.postNodes.movers,
      ...Object.fromEntries(['shadows', 'renderScale', 'upscaler', 'aa', 'ssr', 'motionBlur', 'bloom'].map((k) => [k, d.pipeline.settings[k]])),
      target: d.pipeline.governor.targetMs, governed: d.pipeline.governor.enabled,
    }),
    // The song on the radio, once there is sound.
    radio: d.audio.context?.state === 'running' ? { station: d.radio.getStationLabel(), song: d.radio.playing.radio, arrivals: d.radio.stings.crossing ?? 0 } : null,
  };
});
/** Runs in the page: how much of the road in is left before the car, m (Infinity: not on one). */
const roadLeft = () => {
  const d = window.curbsideDemo;
  let left = Infinity;
  let off = 12;
  for (const r of d.crossing.roads) {
    for (let k = 0; k < r.xs.length; k++) {
      const o = Math.hypot(r.xs[k] - d.playerPhys.x, r.zs[k] - d.playerPhys.z);
      if (o < off) [off, left] = [o, r.ds[r.ds.length - 1] - r.ds[k]];
    }
  }
  return left;
};
/**
 * Runs in the page: where the time went between `from` and `to` (its clock). `downloads`: something was on its way;
 * `pictures`: a second, while the way there covered the screen, and `stood`: the longest without one, where, and `all` over 400 ms; `bar`: the
 * longest its bar stood still, and where.
 */
const spentOn = ([from, to]) => {
  const loads = performance.getEntriesByType('resource').map((e) => [Math.max(from, e.startTime), Math.min(to, e.responseEnd)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let downloads = 0, until = from;
  for (const [a, b] of loads) {
    downloads += Math.max(0, b - Math.max(a, until));
    until = Math.max(until, b);
  }
  const frames = window.__travel.frames.filter(([t]) => t >= from && t <= to);
  const stood = { ms: 0, at: 0, all: [] };
  const bar = { ms: 0, at: 0 };
  let at = 0, since = from;
  for (const [i, [t, , busy, , , far]] of frames.entries()) {
    const gap = i ? t - frames[i - 1][0] : 0;
    if (gap > stood.ms) Object.assign(stood, { ms: gap, at: far });
    if (gap > 400) stood.all.push([Math.round(t - from), Math.round(gap), far]);
    if (!busy) continue;
    if (t - since > bar.ms) Object.assign(bar, { ms: t - since, at });
    if (far > at + 0.002) [at, since] = [far, t];
  }
  return { ms: to - from, downloads, pictures: (1000 * frames.length) / (to - from), stood, bar };
};
const median = (a) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN);

const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
const out = [];
const held = [];
const problems = [];
const errors = [];
let tab = null;
let waits = null;
const t0 = Date.now();
const say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s]`, ...a);
if (args.shots) mkdirSync(args.shots, { recursive: true });
try {
  const [w, h] = (args.size ?? '640x360').split('x').map(Number);
  // (A service worker would answer from its cache.)
  const page = await browser.newPage({ viewport: { width: w, height: h }, ...(args.shaky && { serviceWorkers: 'block' }) });
  page.on('pageerror', (e) => (errors.push(e.message), console.error('[page error]', e.stack?.slice(0, 700) ?? e.message)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !(args.shaky && / 503 /.test(m.text()))) errors.push(m.text());
    // (Whatever a model can't be had for, the game says and goes on without.)
    if (args.shaky && /load failed|unavailable/.test(m.text())) errors.push(m.text());
    if (m.type() === 'error' || m.type() === 'warning' || args.verbose) console.error(`[console ${m.type()}]`, m.text().slice(0, 500));
  });
  tab = page;
  // The next place's code may have just run, with its own page in place of the one on screen till the task after it.
  const evaluate = page.evaluate.bind(page);
  page.evaluate = (fn, arg) => typeof fn !== 'function' ? evaluate(fn, arg) : evaluate(async ([fn, arg]) => {
    while (!document.body?.isConnected) await new Promise((r) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => (port1.close(), r()); port2.postMessage(null); });
    return (0, eval)(`(${fn})`)(arg);
  }, [String(fn), arg]);
  await page.addInitScript(watch);
  if (args.own) await page.addInitScript(ownTimeOnly);
  // (As the player's own choice, which the address would overrule.)
  if (args.quality) await page.addInitScript((choice) => localStorage.setItem('curbside.quality', JSON.stringify({ choice })), args.quality);
  const q = new URLSearchParams({ map: route[0], play: '1', ...(args.quality ? {} : { tier: args.tier ?? 'phone' }), ...(backend === 'webgl' ? { backend: 'webgl' } : {}), ...Object.fromEntries(new URLSearchParams(args.query ?? '')) });
  if (args.throttle) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(args.throttle) });
  await page.goto(`${base}?${q}`, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: TIMEOUT, polling: 250 });
  const firstMs = await page.evaluate(() => Object.values(window.__travel.upAt)[0] ?? performance.now());
  say(`${route[0]} up, ${(firstMs / 1000).toFixed(1)} s after the page began`);
  await sleep(1500);
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576);
  };
  let shot = 0;
  // (A slow machine's picture can be late: the leg goes on without it.)
  const snap = async (name) => args.shots && page.screenshot({ path: `${args.shots}/${String(shot++).padStart(2, '0')}-${name}.png` }).catch((e) => console.error(`[no picture] ${name}: ${e.message.split('\n')[0]}`));
  const lastBoot = () => page.evaluate(() => {
    const b = window.curbsideBootTimings?.at(-1);
    return b && { map: b.map, how: b.how, total: Math.round(b.total), notes: b.notes, steps: b.steps.map((x) => [x.step, Math.round(x.ms), x.parallel ? 1 : 0]) };
  });
  const printBoot = (b) => {
    if (!b) return;
    console.log(`  ${b.map} (${b.how}): ${JSON.stringify(b.notes)}`);
    for (const [step, ms, beside] of b.steps) if (ms > 30) console.log(`    ${beside ? '|' : ' '} ${step.padEnd(40)} ${ms} ms`);
  };
  /** What the next place's build spent its time on: the pieces that took longest at a time. */
  const printWork = (work) => {
    const pieces = Object.entries(work ?? {}).sort((a, b) => b[1].most - a[1].most);
    for (const [what, w] of pieces.slice(0, Number(args.pieces ?? 8))) console.log(`      ${String(Math.round(w.most)).padStart(5)} ms at most  ${what}${w.times > 1 ? ` (${w.times} times, ${Math.round(w.ms)} ms)` : ''}`);
  };
  const snapshot = async (file) => {
    const parts = [];
    const take = ({ chunk }) => parts.push(chunk);
    cdp.on('HeapProfiler.addHeapSnapshotChunk', take);
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
    cdp.off('HeapProfiler.addHeapSnapshotChunk', take);
    mkdirSync(args.heap, { recursive: true });
    // (Together they can be longer than a string may be.)
    const out = openSync(`${args.heap}/${file}.heapsnapshot`, 'w');
    for (const p of parts) writeSync(out, p);
    closeSync(out);
  };
  let onRoute = 0;
  const begun = await state(page);
  let { look } = begun, chosen = args.settings?.split(',');
  let inPlay = begun.inPlay ?? 0;
  console.log(`  the picture: ${look}`);
  for (let lap = 0; lap < laps; lap++) {
    for (const to of route.slice(1)) {
      const from = (await state(page)).map;
      const leg = `${from} to ${to}`;
      const before = await page.evaluate(() => (window.__travel.frames.length = 0, window.__travel.goAt = performance.now(), window.curbsidePage.crossings.length));
      let was;
      if (args.profile) await cdp.send('Profiler.enable').then(() => cdp.send('Profiler.setSamplingInterval', { interval: 1000 })).then(() => cdp.send('Profiler.start'));
      if (args.menu || args.old) {
        if (args.picked) {
          const [far, road = to] = args.picked.split('@');
          await page.evaluate(driveTo, { to: road, from: 200, mend: true });
          await page.keyboard.down('KeyW');
          await page.waitForFunction(([m, p]) => window.curbsidePage.next?.map === m && window.curbsidePage.next.progress >= p, [road, Number(far)], { timeout: TIMEOUT, polling: 100 });
          await page.keyboard.up('KeyW');
          await page.evaluate(() => (window.__travel.drive = null, window.__travel.frames.length = 0, window.__travel.goAt = performance.now()));
          say(`${leg}: ${road} ${await page.evaluate(() => window.curbsidePage.next?.progress.toFixed(2))} of the way, and picked on the map`);
        }
        if (args.shaky) {
          Object.assign(weak, { on: true, failed: 0, silent: 0 });
          if (!(await page.evaluate(driveTo, { to, from: 200, mend: true }))) problems.push(`${leg}: no road there`);
          for (const until = Date.now() + TIMEOUT; weak.failed < 2 || !weak.silent; await sleep(20)) if (Date.now() > until) throw new Error(`${leg}: nothing was asked for on the way (${JSON.stringify(weak)})`);
          weak.on = false;
          await page.evaluate(() => (window.curbsidePage.letGo(), (window.__travel.drive = null)));
          say(`${leg}: turned back with ${weak.failed} requests failed and ${weak.silent} not answered`);
        }
        if (chosen) await page.evaluate((levels) => {
          const old = window.curbsideDemo, { root } = old.frontDoorSettingsSheet;
          for (const level of levels) {
            [...root.querySelectorAll('[data-setting="quality"] button')].find((b) => b.textContent.trim().toLowerCase() === level).click();
            [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Done').click();
          }
          // (Once the way there covers the town, it stops.)
          window.__ranOn = 0;
          setTimeout(() => setInterval(() => (window.__ranOn += old.loop.isRunning ? 1 : 0), 50), 1500);
        }, chosen);
        await page.evaluate(([m, old]) => void (old ? window.curbsidePage.replace(m) : window.curbsidePage.switchMap(m)), [to, !!args.old]);
        await sleep(700);
        await snap(`${from}-${to}-way`);
        was = null;
      } else {
        const onFoot = await page.evaluate(() => window.curbsideDemo.onFoot);
        if (onFoot) problems.push(`${leg}: set out on foot`);
        for (const far of args.turnback ? args.turnback.split(',').map(Number) : []) {
          await page.evaluate(driveTo, { to, from: 200, mend: !!args.stars });
          // (Driven there: standing on the road they came in by, nobody is on the way back, and nothing is begun.)
          await page.keyboard.down('KeyW');
          await page.waitForFunction(([m, p]) => window.curbsidePage.next?.map === m && window.curbsidePage.next.progress >= p, [to, far], { timeout: TIMEOUT, polling: 100 });
          await page.keyboard.up('KeyW');
          const at = await page.evaluate(() => [window.curbsidePage.next.progress, window.curbsidePage.letGo()][0]);
          say(`${leg}: turned back at ${at.toFixed(2)}`);
          // Whatever still listened to the frames would keep that place in memory, and go on writing down its own session.
          const ears = await page.evaluate(() => window.curbsideDemo.pipeline.perf.frameListeners.length);
          if (ears !== 1) problems.push(`${leg}: ${ears} listen to the frames after turning back at ${at.toFixed(2)}, not 1`);
        }
        if (!(await page.evaluate(driveTo, { to, from: Number(args.from ?? 330), mend: !!args.stars }))) {
          problems.push(`${leg}: no road there`);
          break;
        }
        if (args.stars) await page.evaluate((n) => window.curbsideDemo.setHeat(n), Number(args.stars));
        await page.keyboard.down('KeyW');
        was = await state(page);
      }
      const started = Date.now();
      // The next place has read the save by a third of the way: what is earned after that must be there all the same.
      // (Watched from in the page: a slow machine may cross between two looks from out here.)
      const earning = args.save && page.waitForFunction(([a, b, midnight]) => {
        const { map, next } = window.curbsidePage;
        if (map !== a || next?.map !== b || next.progress < 0.33) return null;
        const d = window.curbsideDemo;
        d.earnSome();
        // (Three seconds of play before midnight.)
        if (midnight) d.clock.set(23.9);
        return { ...d.progress, hour: d.clock.hour };
      }, [from, to, !!args.midnight], { polling: 50, timeout: TIMEOUT }).then((h) => h.jsonValue()).catch(() => null);
      let shots = 0;
      let last = was;
      let boot = null;
      let work = null;
      let ahead = null;
      const history = [];
      for (;;) {
        await sleep(args.shots ? 900 : 300);
        const s = await page.evaluate(() => ({ map: window.curbsidePage.map, busy: window.curbsidePage.switching, next: window.curbsidePage.next })).catch(() => null);
        ahead = s?.next ?? ahead;
        if (Date.now() - started > history.length * 15_000) history.push(s?.next ? `${s.next.map} ${s.next.state} ${s.next.progress.toFixed(2)} (${s.next.stats.steps} steps, ${Math.round(s.next.stats.totalMs)} ms)` : 'none');
        if (!boot && s?.next?.state === 'ready') {
          printBoot((boot = await lastBoot()));
          printWork((work = s.next.work));
        }
        if (s && s.map === to && !s.busy) break;
        if (!args.menu && !args.old && s?.map === from && !s.busy) {
          // (They may have gone over since `s` was read: then this is the other side already.)
          const here = await state(page);
          if (here.map === from) last = here;
        }
        if (!args.menu && !args.old && (last.health <= 0 || last.onFoot || last.ended)) {
          throw new Error(`${leg}: the car was lost on the way (health ${last.health}, ${last.onFoot ? 'on foot' : 'in it'}); what hit it: ${JSON.stringify(await page.evaluate(() => window.__travel.hits.slice(-12)))}`);
        }
        if (args.shots && shots++ % 6 === 5) await snap(`${from}-${to}-on-the-way`);
        if (Date.now() - started > TIMEOUT) throw new Error(`${leg}: not there after ${TIMEOUT / 1000} s (${JSON.stringify(s)}, ${JSON.stringify(await state(page))}); every 15 s: ${history.join(', ')}`);
      }
      if (args.profile) writeFileSync(args.profile.replace('%', `${from}-${to}`), JSON.stringify((await cdp.send('Profiler.stop')).profile));
      await snap(`${from}-${to}-over`);
      await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning, null, { timeout: TIMEOUT });
      const now = await state(page);
      if (chosen) {
        const level = chosen.at(-1), tier = JSON.parse(now.look).tier, ranOn = await page.evaluate(() => window.__ranOn);
        say(`${leg}: ${chosen.join(', then ')} chosen just before; came up on ${tier}`);
        if (tier !== level) problems.push(`${leg}: ${level} was chosen before it, and it came up on ${tier}`);
        if (ranOn) problems.push(`${leg}: the town left ran on behind the way there (${ranOn} looks of 50 ms)`);
        // From here on every place has this one's picture.
        if (tier !== JSON.parse(look).tier) look = now.look;
        chosen = null;
      }
      if (now.look !== look) problems.push(`${leg}: another picture there than ${route[0]} began with (${look} to ${now.look})`);
      if (args.save) {
        const earned = await Promise.race([earning, sleep(1000)]);
        const { hour, ...there } = await page.evaluate(() => ({ hour: window.curbsideDemo.clock.hour, is: window.curbsideDemo.progress, stored: (window.curbsideDemo.flushStorySave(), window.curbsideDemo.progress) }));
        if (!earned) problems.push(`${leg}: nothing could be earned on the way`);
        else {
          // A day is twelve minutes long: midnight on the way is one more, no matter which of the two places saw it.
          // (A place picked in the menu begins at an hour of its own, so there an earlier one is no midnight.)
          const midnight = !args.menu && hour < earned.hour;
          if (midnight) earned.day++;
          if (args.midnight && !midnight) problems.push(`${leg}: midnight didn't come (${earned.hour.toFixed(2)} to ${hour.toFixed(2)})`);
          say(`${leg}: from ${earned.hour.toFixed(2)} to ${hour.toFixed(2)} o'clock${midnight ? ', past midnight' : ''}`);
          delete earned.hour;
        }
        // (On the way they may still earn a little: never less than there was.)
        for (const [when, got] of Object.entries(there)) for (const [k, was] of Object.entries(earned ?? {})) {
          if (['cash', 'bestCred'].includes(k) ? got[k] < was : JSON.stringify(got[k]) !== JSON.stringify(was)) problems.push(`${leg}: ${k} ${when === 'is' ? 'over there' : 'after saving there'} is ${JSON.stringify(got[k])}, was ${JSON.stringify(was)}`);
        }
        say(`${leg}: ${earned ? `$${earned.cash} and day ${earned.day}, there $${there.is.cash} and day ${there.is.day}` : 'nothing earned'}`);
      }
      // On into the town, but not off the end of the road.
      const onward = async (ms) => {
        for (const until = Date.now() + ms; Date.now() < until && (args.menu || args.old || (await page.evaluate(roadLeft)) > 90); ) await sleep(150);
      };
      await onward(3500);
      await snap(`${from}-${to}-in`);
      await onward(args.shots ? 3500 : 1500);
      // One session report for all the places, and none in it that was never on screen.
      const report = await page.evaluate(() => window.curbsideDemo.debugDiag.session.report());
      if (!report.events.some((e) => e.kind === 'map' && e.detail === `${from} → ${to}`)) problems.push(`${leg}: not in the session report`);
      const unseen = report.spots.filter((s) => !s.draws);
      if (unseen.length) problems.push(`${leg}: the session report has slow places that were never on screen: ${unseen.map((s) => `${s.map} ${s.x},${s.z}`).join('; ')}`);
      const later = await state(page);
      if (!args.menu && !args.old) {
        // There it waits for the next leg, and nobody is after it (a wanted car standing still is an arrest).
        await page.evaluate(() => window.curbsideDemo.setHeat(0));
        await page.evaluate(() => (window.__travel.drive = () => {
          const p = window.curbsideDemo.playerPhys;
          p.vx = p.vz = 0;
        }));
      }
      await snap(`${from}-${to}-later`);
      if (!args.menu && !args.old) await page.keyboard.up('KeyW');
      const { frames, hits, jump, crossing } = await page.evaluate((n) => ({ jump: window.__travel.jump ?? 0, frames: window.__travel.frames.slice(), hits: window.__travel.hits ?? [], crossing: window.curbsidePage.crossings.slice(n)[0] ?? null }), before);
      let still = 0;
      // The same for the way there, while the next place got ready, and from the hand-over on.
      const longest = { way: 0, over: 0 };
      // What the page did in each of those: the frames it had and why they weren't the game's.
      const during = { way: '', over: '' };
      let idle = [];
      let since = frames[0]?.[0] ?? 0;
      const gaps = { free: [], busy: [] };
      for (let i = 1; i < frames.length; i++) {
        const [t, live, busy, map, why, done] = frames[i];
        if (live) {
          still = Math.max(still, t - since);
          const part = map === from ? 'way' : 'over';
          if (t - since > longest[part]) {
            longest[part] = t - since;
            during[part] = (idle.length ? idle.join(', ') : 'no frame at all') + (busy ? ` (the next place ${Math.round(done * 100)}% ready)` : '');
          }
          since = t;
          idle = [];
        }
        if (why) idle.push(`${why} at ${Math.round(t - since)}`);
        (busy ? gaps.busy : gaps.free).push(t - frames[i - 1][0]);
      }
      const r = {
        leg, seamless: !!crossing, stillMs: Math.round(still), stillOnTheWayMs: Math.round(longest.way), stillGoingOverMs: Math.round(longest.over), stillDuring: during, taskMs: Math.round(crossing?.taskMs ?? NaN), longestStepMs: Math.round(crossing?.longestStepMs ?? NaN),
        workMs: Math.round((boot ?? (await lastBoot()))?.notes.work ?? NaN),
        readyInS: Math.round((crossing?.readyInMs ?? NaN) / 1000), frameMs: Math.round(median(gaps.free)), frameWhilePreparingMs: Math.round(median(gaps.busy)), speedBefore: last && +last.speed.toFixed(1), speedAfter: +now.speed.toFixed(1), now, later,
      };
      r.boot = boot ?? (await lastBoot());
      const [goAt, upAt] = await page.evaluate((m) => [window.__travel.goAt, window.__travel.upAt[m] ?? performance.now()], to);
      r.times = await page.evaluate(spentOn, [goAt, upAt]);
      r.firstMs = firstMs;
      r.hits = hits;
      r.work = work ?? ahead?.work;
      out.push(r);
      say(`${leg}: ${r.seamless ? 'on the road' : 'ONE AFTER THE OTHER'}; still ${r.stillMs} ms (${r.stillOnTheWayMs} on the way, ${r.stillGoingOverMs} going over), task ${r.taskMs} ms, slice ${r.longestStepMs} ms (${(100 * r.longestStepMs / r.workMs).toFixed(1)}% of ${r.workMs}), ready in ${r.readyInS} s, frames ${r.frameMs} / ${r.frameWhilePreparingMs} ms, speed ${r.speedBefore} to ${r.speedAfter}, cars near ${now.traffic}, police ${now.police}, compiled in play ${later.inPlay}`);
      if (args.menu || args.old) {
        const s = (ms) => `${((ms ?? NaN) / 1000).toFixed(1)} s`;
        const { ms, downloads, pictures, stood, bar } = r.times, { notes, steps } = r.boot;
        const step = (name) => steps.filter(([n]) => n.trim() === name).reduce((n, [, took]) => n + took, 0);
        console.log(`  there after ${s(ms)}, ${(ms / firstMs).toFixed(2)} of the first start: work ${s(notes.work)}, waiting for a turn ${s(notes['waited for turns'])}, for compiles ${s(step('prewarm: compile wait'))}, warm-up ${s(step('prewarm'))}, first draws ${s(step('rehearsal'))}, downloads under way ${s(downloads)}`);
        console.log(`  the picture on the way: ${pictures.toFixed(0)} a second, at most ${Math.round(stood.ms)} ms without one (at ${Math.round(100 * stood.at)}%); its bar stood at ${Math.round(100 * bar.at)}% for ${s(bar.ms)} (${Math.round((100 * bar.ms) / ms)}% of the wait)`);
        if (args.first && ms > firstMs * Number(args.first)) problems.push(`${leg}: ${s(ms)}, more than ${args.first} times the first start's ${s(firstMs)}`);
        if (args.bar && bar.ms > ms * Number(args.bar)) problems.push(`${leg}: the bar stood at ${Math.round(100 * bar.at)}% for ${s(bar.ms)} of ${s(ms)}`);
      }
      if (hits.length) console.log(`  the car lost ${hits.reduce((n, h) => n + h.lost, 0)} health in ${hits.length} frames: ${JSON.stringify(hits.slice(0, 6))}`);
      if (still > 500) console.log(`  the page in the longest still time, ms into it: on the way ${during.way.slice(0, 300)}; going over ${during.over.slice(0, 300)}`);
      if (!boot) {
        printBoot(r.boot);
        printWork(work = ahead?.work);
      }
      // (Counted since the first place was warm, whichever they are in.)
      if (later.inPlay > inPlay) {
        const which = later.compiled.slice(inPlay - later.inPlay).join(', ') || 'no longer in the log';
        problems.push(`${leg}: ${later.inPlay - inPlay} pipelines compiled in play: ${which}`);
      }
      inPlay = later.inPlay ?? inPlay;
      if (was && !r.seamless) console.log(`  last seen of the next place: ${JSON.stringify(ahead)}; the car: ${JSON.stringify(last)}`);
      if (was) {
        if (!r.seamless) problems.push(`${leg}: went through the solid mist`);
        if (args.share && !(r.longestStepMs <= r.workMs * Number(args.share))) problems.push(`${leg}: one step of getting it ready took ${r.longestStepMs} ms of ${r.workMs}, more than ${100 * Number(args.share)}%: ${Object.entries(r.work ?? {}).sort((a, b) => b[1].most - a[1].most).slice(0, 4).map(([what, w]) => `${what} ${Math.round(w.most)}`).join(', ')}`);
        if (jump > 30) problems.push(`${leg}: the car was ${Math.round(jump)} m out of the picture for a frame`);
        if (now.car !== was.car) problems.push(`${leg}: another car (${was.car}, ${now.car})`);
        // (On the way they may cool down by themselves: what counts is the last frame here and the first there.)
        if (now.stars < last.stars) problems.push(`${leg}: the stars went (${last.stars} to ${now.stars})`);
        if (args.stars && last.police && !now.police) problems.push(`${leg}: the ${last.police} police cars behind them stayed there`);
        if (last.onFoot || now.onFoot || later.onFoot) problems.push(`${leg}: out of the car (${[last, now, later].map((s) => s.onFoot)})`);
        if (r.speedAfter < r.speedBefore * 0.6) problems.push(`${leg}: lost speed (${r.speedBefore} to ${r.speedAfter} m/s)`);
        if (later.speed < 4) problems.push(`${leg}: the held key was forgotten (${later.speed.toFixed(1)} m/s)`);
        if (Math.min(Math.abs(now.hour - last.hour), 24 - Math.abs(now.hour - last.hour)) > 0.5) problems.push(`${leg}: the hour jumped`);
        // (A song may have ended just then: another of the same station's is as good.)
        if (last.radio?.song && (last.radio.station !== now.radio?.station || !now.radio.song)) problems.push(`${leg}: the radio didn't play on (${JSON.stringify(last.radio)} to ${JSON.stringify(now.radio)})`);
        if (last.radio?.song && now.radio && now.radio.arrivals !== last.radio.arrivals + 1) problems.push(`${leg}: ${now.radio.arrivals - last.radio.arrivals} stings on arriving, not one`);
        console.log(`  the radio: ${last.radio?.song ?? 'silent'}, then ${now.radio?.song ?? 'silent'}`);
      }
      onRoute++;
    }
    if (laps > 1) {
      // Not while the next place is on its way.
      await page.evaluate(() => (window.curbsideDemo.teleport(0, 0), window.curbsidePage.letGo()));
      // Nor while the last one is still being let go, a little a frame.
      await page.waitForFunction(() => !window.curbsidePage.going, null, { timeout: TIMEOUT, polling: 250 });
      await sleep(4000);
      const s = await state(page);
      held.push({ crossings: onRoute, heapMB: await heap(), ...s.gpu, nodes: s.nodes });
      say(`after ${onRoute} crossings:`, JSON.stringify(held.at(-1)));
      if (args.heap && (lap === 0 || lap === laps - 1)) await snapshot(`after-${onRoute}`);
    }
  }
  if (args.own) waits = await page.evaluate(() => { const w = window.__gpuWaits; return { ms: Math.round(w.ms), times: w.times, by: Object.fromEntries(Object.entries(w.by).map(([k, v]) => [k, Math.round(v)])) }; });
  if (args.lose) {
    // Standing still, so that nothing but the loss moves the car.
    await page.evaluate(() => { const p = window.curbsideDemo.playerPhys; p.vx = p.vz = 0; });
    const was = await state(page);
    const seen = errors.length;
    await page.evaluate(`window.__before = true; (${loseGpu})(window.curbsideDemo.pipeline.renderer)`);
    await page.waitForFunction(() => !window.__before && window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: TIMEOUT, polling: 250 });
    await sleep(1500);
    const now = await state(page);
    errors.splice(seen, Infinity, ...errors.slice(seen).filter((e) => !/lost|destroy/i.test(e)));
    say(`the GPU lost in ${was.map}: back in ${now.map}, ${Math.round(Math.hypot(now.x - was.x, now.z - was.z))} m away, health ${was.health} to ${now.health}`);
    if (now.map !== was.map || Math.hypot(now.x - was.x, now.z - was.z) > 40 || now.onFoot !== was.onFoot || now.car !== was.car) problems.push(`the GPU lost: ${JSON.stringify(was)} came back as ${JSON.stringify(now)}`);
  }
} catch (e) {
  problems.push(e.message);
} finally {
  if (args.trace) writeFileSync(args.trace, JSON.stringify(await tab?.evaluate(() => window.__travel.trace).catch(() => null)));
  await browser.close();
  server?.close();
}
if (held.length > 1) {
  const [a, b] = [held[0], held.at(-1)];
  for (const k of ['geometries', 'textures', 'mb', 'pipelines', 'nodes']) if (b[k] > a[k] * 1.1 + 8) problems.push(`${k} grew from ${a[k]} to ${b[k]} over ${b.crossings - a.crossings} crossings`);
  if (b.heapMB > a.heapMB * 1.25 + 20) problems.push(`the page's memory grew from ${a.heapMB} to ${b.heapMB} MB over ${b.crossings - a.crossings} crossings`);
}
if (args.own) console.log(`  waits for the GPU left out: ${JSON.stringify(waits)}`);
if (errors.length) problems.push(`${errors.length} errors in the page: ${errors[0].slice(0, 200)}`);
if (args.json) writeFileSync(args.json, JSON.stringify({ backend, tier: args.tier ?? 'phone', legs: out, held, problems }, null, 2));
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(args.menu || args.old ? '\nEvery leg arrived.' : '\nEvery leg went by road, still driving.');
