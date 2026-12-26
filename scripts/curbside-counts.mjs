#!/usr/bin/env node
/**
 * What Curbside's frames make and send, counted instead of timed: the same on a busy machine as on an idle one. Run it
 * on a build whose names are kept:
 *
 *   npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts"
 *   node scripts/curbside-counts.mjs --dir=dist-counts [--scenes=beach,sterling] [--ways=drive,chase,still]
 *     [--backend=webgpu|webgl] [--tier=phone] [--seconds=60] [--warm=20] [--list=14] [--json=FILE] [--budget]
 *
 * For a minute along the City's seafront (`beach`) and round Port Sterling (`sterling`), driving, with the police behind
 * the car, and standing still, each after 20 s of the same to warm up:
 *
 *   memory      made per frame, from the browser's own sampling of allocations, what was collected again included; by
 *               the function that makes it; and how often it was collected. Boxed numbers apart (BOXED)
 *   sent        bytes and calls to the GPU's buffers and pictures a frame, by the thing they are for; the largest one
 *   made        pipelines, shaders, buffers, pictures and bind groups in play
 *   the page    styles and layouts worked out again, and writes to the page's elements that changed nothing
 *
 * The page's clock goes on by a 60th of a second a frame whatever the work takes, randomness is seeded and the car is
 * held on its way, so two runs drive the same minute. No other town is got ready meanwhile. Draws are counted, not sent.
 * What still comes when it likes (sounds decoded, a model unpacked, the GPU's answers) makes two runs differ a little:
 * `node scripts/curbside-counts.mjs --twice` runs everything a second time and marks what differs by over a tenth.
 *
 * `--budget` exits 1 when a figure is over its limit in LIMITS (`npm run test:curbside:counts`; build first, not minified:
 * `npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts"`).
 */
import { writeFile } from 'node:fs/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { drive, ROUTES, serve, takeOver, TOURS } from './curbside-drive.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const tier = args.tier ?? 'phone', backend = args.backend ?? 'webgpu', seconds = Number(args.seconds ?? 60), warm = Number(args.warm ?? 20), LIST = Number(args.list ?? 14);
const SCENES = { beach: { map: 'city', tour: ROUTES.beach.pts }, sterling: { map: 'sterling', tour: TOURS.sterling } };
const WAYS = { drive: [], chase: [{ at: 0, for: 1e9, what: 'police' }], still: [{ at: 0, for: 1e9, what: 'stop' }] };
/**
 * On average one allocation in this many bytes is looked at. Of each the browser says how many bytes it stands for:
 * its size, times how many like it there are for each one seen. At this rate no other size gives what a boxed number does.
 */
const SAMPLE = 4032;
const standsFor = (size) => size * Math.floor(1 / (1 - Math.exp(-size / SAMPLE)) + 0.5);
/**
 * A fraction handed from one function to another or kept in a closure is a small object of its own in Chrome's engine
 * (12 bytes), and only there: Safari's keeps it in the value itself. Counted apart, as nothing a phone's Safari collects.
 */
const BOXED = standsFor(12);

/** In the page: name what three sends to the GPU, and count the page's writes that change nothing. */
function nameUploads() {
  const { pipeline, scene } = window.curbsideDemo, { backend } = pipeline.renderer, B = window.__beach;
  // Nothing of another town in these counts.
  Object.defineProperty(pipeline, 'canFork', { get: () => false });
  const sent = (window.__sent = { by: new Map(), idle: new Map(), now: '' });
  const names = new WeakMap();
  const look = () => {
    const seen = new Set();
    (scene ?? pipeline.scene).traverse((o) => {
      const of = [o.material].flat().map((m) => m?.name).filter(Boolean)[0], who = `${o.name || o.type}${of ? ` (${of})` : ''}`;
      const put = (a, key) => { if (!a) return; const it = a.isInterleavedBufferAttribute ? a.data : a; if (!names.has(it)) names.set(it, `${who} ${key}`); };
      if (o.geometry && !seen.has(o.geometry)) {
        seen.add(o.geometry);
        for (const [k, a] of Object.entries(o.geometry.attributes)) put(a, k);
        put(o.geometry.index, 'index');
      }
      put(o.instanceMatrix, 'instanceMatrix');
      put(o.instanceColor, 'instanceColor');
      for (const k of ['_matricesTexture', '_indirectTexture', '_colorsTexture', 'morphTexture', 'boneTexture']) if (o[k]) names.set(o[k], `${who} ${k}`);
      if (o.skeleton?.boneTexture) names.set(o.skeleton.boneTexture, `${who} bones`);
    });
  };
  look();
  let looked = 0;
  const nameOf = (x) => {
    const it = x.isInterleavedBufferAttribute ? x.data : x;
    if (!names.has(it)) {
      if (looked++ < 200) look();
      if (!names.has(it)) {
        const { image, array } = it, size = image ? `${image.width}x${image.height}${image.depth > 1 ? `x${image.depth}` : ''}` : `${array?.constructor.name ?? ''} ${array?.length ?? ''}`;
        names.set(it, `${it.name || it.constructor.name} ${size}`);
      }
    }
    return names.get(it);
  };
  const wrap = (method, name) => {
    const f = backend[method];
    if (typeof f !== 'function') return;
    backend[method] = function (...a) {
      const was = sent.now;
      sent.now = name(a[0]);
      try { return f.apply(this, a); } finally { sent.now = was; }
    };
  };
  for (const m of ['createIndexAttribute', 'createAttribute', 'createStorageAttribute']) wrap(m, (x) => `NEW ${nameOf(x)}`);
  // (three r186 sends what is marked DynamicDrawUsage again whenever its object is looked at, changed or not.)
  const versions = new WeakMap();
  wrap('updateAttribute', (x) => {
    const it = x.isInterleavedBufferAttribute ? x.data : x, again = versions.get(it) === it.version;
    versions.set(it, it.version);
    return `${again ? 'UNCHANGED ' : ''}${nameOf(x)}`;
  });
  wrap('createTexture', (x) => `NEW picture ${nameOf(x)}`);
  wrap('updateTexture', (x) => `picture ${nameOf(x)}`);
  wrap('updateBinding', (x) => `uniforms: ${x.name}`);
  B.sent = (bytes, kind) => {
    const k = sent.now || `not three's: ${kind}`, e = sent.by.get(k) ?? sent.by.set(k, { bytes: 0, times: 0, most: 0 }).get(k);
    e.bytes += bytes;
    e.times++;
    e.most = Math.max(e.most, bytes);
  };
  // Whatever is changed on the page, by the element (the browser works its styles out again for each frame with one).
  const touched = (sent.touched = new Map());
  new MutationObserver((list) => {
    for (const m of list) {
      const e = m.target.nodeType === 1 ? m.target : m.target.parentElement, near = e?.id ? e : e?.closest('[id]');
      const k = `${near ? `#${near.id}` : ''}${near !== e && e ? ` ${e.localName}.${[...e.classList].join('.')}` : ''} ${m.type === 'attributes' ? m.attributeName : 'text'}`;
      touched.set(k, (touched.get(k) ?? 0) + 1);
    }
  }).observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
  const same = (proto, key, now) => {
    const d = Object.getOwnPropertyDescriptor(proto, key);
    if (d?.set) Object.defineProperty(proto, key, { ...d, set(v) { if (now(this, d) === String(v)) sent.idle.set(key, (sent.idle.get(key) ?? 0) + 1); d.set.call(this, v); } });
  };
  same(Node.prototype, 'textContent', (e, d) => d.get.call(e));
  same(HTMLElement.prototype, 'innerText', (e) => e.textContent);
  same(Element.prototype, 'innerHTML', (e, d) => d.get.call(e));
  same(Element.prototype, 'className', (e, d) => d.get.call(e));
  const { setAttribute } = Element.prototype, { setProperty } = CSSStyleDeclaration.prototype;
  Element.prototype.setAttribute = function (k, v) { if (this.getAttribute(k) === String(v)) sent.idle.set(`attribute ${k}`, (sent.idle.get(`attribute ${k}`) ?? 0) + 1); return setAttribute.call(this, k, v); };
  CSSStyleDeclaration.prototype.setProperty = function (k, v, ...r) { if (this.getPropertyValue(k) === String(v)) sent.idle.set(`style ${k}`, (sent.idle.get(`style ${k}`) ?? 0) + 1); return setProperty.call(this, k, v, ...r); };
}

/** Bytes by the function and line that made them, and by every function above it. */
function readSamples({ head, samples }, frames) {
  const made = new Map();
  let boxed = 0;
  for (const { nodeId, size } of samples) {
    if (size === BOXED) boxed += size;
    else made.set(nodeId, (made.get(nodeId) ?? 0) + size);
  }
  const self = new Map(), total = new Map();
  let all = 0;
  const walk = (node, above) => {
    // What the browser's own functions make (`push`, `sort`, an iterator's `next`) is said with who called them, and what
    // this script's own hooks make is not counted: they have a line, but no script's file.
    const { functionName, lineNumber, url } = node.callFrame, name = functionName || '(anonymous)', own = !/\.m?js$/.test(url) && lineNumber >= 0;
    const at = url || own || !above.length ? `${name}  ${url.split('/').pop()}:${lineNumber + 1}` : `${name} < ${above.at(-1)}`;
    const mine = above.includes(at) ? above : [...above, at], bytes = own ? 0 : made.get(node.id);
    if (bytes) {
      all += bytes;
      self.set(at, (self.get(at) ?? 0) + bytes);
      for (const a of mine) total.set(a, (total.get(a) ?? 0) + bytes);
    }
    for (const c of node.children) walk(c, mine);
  };
  walk(head, []);
  const rows = (m) => [...m].map(([what, b]) => ({ what, bytes: b / frames })).sort((a, b) => b.bytes - a.bytes);
  return { bytes: all / frames, boxed: boxed / frames, self: rows(self), total: rows(total) };
}

async function run(origin, sceneName, way) {
  const scene = SCENES[sceneName];
  const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
  try {
    const context = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: Number(args.dpr ?? 1), serviceWorkers: 'block' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log(`pageerror: ${(e.stack ?? e.message).slice(0, 400)}`));
    await page.addInitScript(takeOver);
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined }));
    // From the first frame of the game on: otherwise the town has lived for as long as the machine took.
    await page.addInitScript(() => (window.__holdWhen = () => !!window.curbsideDemo?.loop?.isRunning && !!window.curbsidePage?.map));
    const params = new URLSearchParams({ map: scene.map, play: '1', tier, hour: '14', rain: args.rain ? '1' : '0', view: 'chase', seed: '7', ...(backend === 'webgl' ? { backend: 'webgl' } : {}), ...Object.fromEntries(new URLSearchParams(args.query ?? '')) });
    await page.goto(`${origin}${args.page ?? '/index.html'}?${params}`, { waitUntil: 'load', timeout: 120_000 });
    await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600_000, polling: 500 });
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForTimeout(3000);
    await page.evaluate(async () => { await window.__beach.held; window.curbsideDemo.setCameraMode('chase'); });
    await page.evaluate(nameUploads);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    let before = null;
    await page.exposeFunction('__countFromHere', async () => {
      before = await metrics();
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: SAMPLE, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    });
    const first = warm * 60;
    await page.evaluate((first) => {
      window.__beach.each = (f) => {
        if (f.i !== first - 1) return;
        window.__sent.by.clear();
        window.__sent.idle.clear();
        window.__sent.touched.clear();
        return window.__countFromHere();
      };
    }, first);
    // (By the page's clock; half a frame less, so that rounding doesn't make it one more.)
    const r = await page.evaluate(drive, { speed: 19, tour: scene.tour, doings: WAYS[way], seconds: warm + seconds - 0.008 });
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const after = await metrics();
    const { by, idle, places, touched } = await page.evaluate(() => ({ by: [...window.__sent.by], idle: [...window.__sent.idle], touched: [...window.__sent.touched], places: window.curbsidePage.next?.map ?? null }));
    if (places) console.log(`  (${places} was being got ready: not a clean count)`);
    const frames = r.frames.slice(first), n = frames.length, sum = (k) => frames.reduce((s, f) => s + f[k], 0), most = (k) => Math.max(...frames.map((f) => f[k]));
    const memory = readSamples(profile, n);
    const rows = by.map(([what, e]) => ({ what, bytes: e.bytes / n, times: e.times / n, most: e.most })).sort((a, b) => b.bytes - a.bytes);
    const pictures = rows.filter((e) => /picture/.test(e.what));
    return {
      frames: n,
      figures: {
        'objects made, KB a frame': memory.bytes / 1024,
        'boxed numbers (Chrome only), KB': memory.boxed / 1024,
        'collected, times': frames.filter((f) => f.heap < -262144).length,
        'sent, KB a frame': rows.reduce((s, e) => s + e.bytes, 0) / 1024,
        'of that unchanged, KB': rows.filter((e) => e.what.startsWith('UNCHANGED')).reduce((s, e) => s + e.bytes, 0) / 1024,
        'buffer writes a frame': sum('writes') / n,
        'pictures, KB a frame': pictures.reduce((s, e) => s + e.bytes, 0) / 1024,
        'pictures a frame': sum('pictures') / n,
        'largest sent, KB': Math.max(0, ...rows.map((e) => e.most)) / 1024,
        'most in a frame, KB': most('bytes') / 1024,
        pipelines: sum('pipelines'), shaders: sum('shaders'), 'new buffers': sum('buffers'), 'new pictures': sum('textures'), 'bind groups': sum('binds'),
        'styles a frame': (after.RecalcStyleCount - before.RecalcStyleCount) / n, 'layouts a frame': (after.LayoutCount - before.LayoutCount) / n,
        'writes that changed nothing a frame': idle.reduce((s, [, k]) => s + k, 0) / n,
        'draws, most': most('draws'), 'triangles, most': most('tris'),
      },
      memory, rows, touched: touched.map(([what, k]) => ({ what, times: k / n })).sort((a, b) => b.times - a.times), idle: idle.map(([what, k]) => ({ what, times: k / n })).sort((a, b) => b.times - a.times),
    };
  } finally {
    await browser.close();
  }
}

const limit = (made, sent, most) => ({ 'objects made, KB a frame': made, 'sent, KB a frame': sent, 'largest sent, KB': most, pipelines: 0, shaders: 0 });
/** What Job 18 gained, with room (a sixth or so): a figure over its limit is something new that every frame makes or sends. */
const LIMITS = tier !== 'phone' || backend !== 'webgpu' ? {} : {
  'beach drive': limit(130, 110, 180), 'beach chase': limit(155, 160, 200), 'beach still': limit(130, 140, 180),
  'sterling drive': limit(130, 95, 64), 'sterling chase': limit(155, 125, 200), 'sterling still': limit(130, 165, 64),
};

const show = (x) => (x >= 100 ? x.toFixed(0) : x.toFixed(x < 1 ? 3 : 1));
const { server, origin } = await serve(args.dir ?? 'dist-counts');
const result = { backend, tier, seconds, scenes: {} };
let failed = 0;
try {
  for (const scene of (args.scenes ?? 'beach,sterling').split(',')) for (const way of (args.ways ?? 'drive,chase,still').split(',')) {
    const name = `${scene} ${way}`, r = await run(origin, scene, way), again = args.twice ? await run(origin, scene, way) : null;
    result.scenes[name] = args.json ? { ...r, again: again?.figures } : undefined;
    console.log(`\n== ${name} · ${tier}/${backend}: ${r.frames} frames`);
    for (const [k, v] of Object.entries(r.figures)) {
      const w = again?.figures[k], off = again && Math.abs(v - w) > 0.1 * Math.max(v, w), most = LIMITS[name]?.[k];
      if (args.budget && v > most) failed++;
      console.log(`  ${k.padEnd(38)} ${show(v).padStart(9)}${again ? ` ${show(w).padStart(9)}${off ? '  differs' : ''}` : ''}${v > most ? `  OVER ${most}` : ''}`);
    }
    console.log('  objects by the function that makes them, bytes a frame:');
    for (const e of r.memory.self.slice(0, LIST)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.what}`);
    console.log('  ...and with all it calls:');
    for (const e of r.memory.total.slice(0, LIST * 3)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.what}`);
    console.log('  sent, bytes a frame, times a frame, the largest:');
    for (const e of r.rows.slice(0, LIST * 2)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.times.toFixed(2).padStart(6)}  ${String(e.most).padStart(8)}  ${e.what}`);
    console.log(`  changed on the page, times a frame: ${r.touched.slice(0, 14).map((e) => `${e.what} ${e.times.toFixed(2)}`).join(', ')}`);
    if (r.idle.length) console.log(`  written though it was the same, times a frame: ${r.idle.slice(0, 10).map((e) => `${e.what} ${e.times.toFixed(2)}`).join(', ')}`);
  }
  if (args.json) await writeFile(args.json, JSON.stringify(result, null, 1));
} finally {
  server.close();
}
if (failed) { console.log(`\n${failed} over their limits.`); process.exit(1); }
