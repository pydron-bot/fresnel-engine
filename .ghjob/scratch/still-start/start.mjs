// The start of Curbside from the title to play: what the GPU is given for the first time, frame by frame, and what the main thread does between frames.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { launchGpuBrowser } = await import(pathToFileURL(resolve('scripts/headless-gpu.mjs')));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || 'true']; }));
const mode = args.mode ?? 'tap', out = args.out ?? '/tmp/scratch/still-start/' + mode;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const root = resolve(args.dir);
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try { const b = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? (p.endsWith('/') ? 'text/html' : 'application/octet-stream') }); res.end(b); } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html?map=city&tier=phone`;

function hook({ block, premade }) {
  const now = performance.now.bind(performance);
  const S = (window.__s = { frames: [], cur: null, tasks: [], pipes: new Map(), texs: new Map(), bufs: new Map(), views: new WeakMap(), groups: new WeakMap(), audio: [], stage: 'load', async: 0, sync: 0 });
  const fresh = (t) => ({ t, stage: S.stage, first: [], again: 0, draws: 0, tex: [], made: [], bufBytes: 0, bufN: 0, pics: 0, picBytes: 0, picNames: {}, wbytes: 0, writes: 0, maps: [], submits: 0, submitMs: 0, passes: [], sync: [], async: 0, js: 0, between: [] });
  S.cur = fresh(0);
  const wrap = (proto, name, f) => { const o = proto?.[name]; if (o) proto[name] = function (...a) { return f.call(this, o, a); }; };
  const D = window.GPUDevice?.prototype;
  wrap(D, 'createRenderPipeline', function (o, a) { const t = now(), p = o.apply(this, a); S.sync++; S.pipes.set(p, { label: a[0].label || '?', at: now(), how: 'sync', n: 0 }); S.cur.sync.push([a[0].label || '?', +(now() - t).toFixed(1)]); return p; });
  wrap(D, 'createRenderPipelineAsync', function (o, a) { S.async++; S.cur.async++; return o.apply(this, a).then((p) => (S.pipes.set(p, { label: a[0].label || '?', at: now(), how: 'async', n: 0 }), p)); });
  wrap(D, 'createTexture', function (o, a) { const x = o.apply(this, a), d = a[0], s = d.size, w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, l = s.depthOrArrayLayers ?? s[2] ?? 1; const i = { label: d.label || '?', w, h, l, mips: d.mipLevelCount ?? 1, f: d.format, used: 0 }; S.texs.set(x, i); S.cur.made.push(`${i.label} ${w}x${h}x${l} m${i.mips} ${i.f}`); return x; });
  wrap(window.GPUTexture?.prototype, 'createView', function (o, a) { const v = o.apply(this, a); S.views.set(v, this); return v; });
  wrap(D, 'createBindGroup', function (o, a) { const g = o.apply(this, a); const t = []; for (const e of a[0].entries) { const x = S.views.get(e.resource) ?? (S.texs.has(e.resource) ? e.resource : null); if (x) t.push(x); } if (t.length) S.groups.set(g, t); return g; });
  wrap(D, 'createBuffer', function (o, a) { const b = o.apply(this, a); S.bufs.set(b, { size: a[0].size, used: 0, label: a[0].label }); return b; });
  const sees = (tex, how) => { const i = S.texs.get(tex); if (i && !i[how]) { i[how] = 1; if (how === 'used') S.cur.tex.push(`${i.label} ${i.w}x${i.h}x${i.l} m${i.mips} ${i.f}`); } };
  const P = window.GPURenderPassEncoder?.prototype;
  wrap(P, 'setPipeline', function (o, a) { this.__p = S.pipes.get(a[0]); return o.apply(this, a); });
  for (const Q of [P, window.GPUComputePassEncoder?.prototype]) wrap(Q, 'setBindGroup', function (o, a) { for (const x of S.groups.get(a[1]) ?? []) sees(x, 'used'); return o.apply(this, a); });
  const buf = (b) => { const i = S.bufs.get(b); if (i && !i.used) { i.used = 1; S.cur.bufN++; S.cur.bufBytes += i.size; } };
  wrap(P, 'setVertexBuffer', function (o, a) { buf(a[1]); return o.apply(this, a); });
  wrap(P, 'setIndexBuffer', function (o, a) { buf(a[0]); return o.apply(this, a); });
  for (const k of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']) wrap(P, k, function (o, a) { S.cur.draws++; const p = this.__p; if (p && !p.n++) S.cur.first.push([p.label, p.how, +(now() - p.at).toFixed(0), a[0], a[1], this.__in]); return o.apply(this, a); });
  // (Bundles draw as well: three uses none here, but count them.)
  wrap(window.GPURenderBundleEncoder?.prototype, 'draw', function (o, a) { S.cur.bundle = (S.cur.bundle ?? 0) + 1; return o.apply(this, a); });
  wrap(window.GPUCommandEncoder?.prototype, 'beginRenderPass', function (o, a) {
    const name = (v) => { const t = S.views.get(v) ?? v, i = S.texs.get(t); return i ? `${i.label} ${i.w}x${i.h}` : 'canvas'; };
    const c = [...(a[0].colorAttachments ?? [])][0], d = a[0].depthStencilAttachment;
    const n = c ? name(c.view) : `depth ${name(d.view)}`; S.cur.passes.push(n); const e = o.apply(this, a); e.__in = n; return e; });
  const Q = window.GPUQueue?.prototype;
  wrap(Q, 'submit', function (o, a) { const t = now(); try { return o.apply(this, a); } finally { S.cur.submits++; S.cur.submitMs += now() - t; } });
  wrap(Q, 'writeBuffer', function (o, a) { const [, , d, from, size] = a; S.cur.writes++; S.cur.wbytes += size !== undefined ? size * (d.BYTES_PER_ELEMENT ?? 1) : d.byteLength; return o.apply(this, a); });
  const pic = (dst, bytes) => { const i = S.texs.get(dst.texture), n = i ? `${i.label} ${i.w}x${i.h}x${i.l}` : '?'; S.cur.pics++; S.cur.picBytes += bytes; S.cur.picNames[n] = (S.cur.picNames[n] ?? 0) + bytes; };
  wrap(Q, 'writeTexture', function (o, a) { pic(a[0], a[1].byteLength); return o.apply(this, a); });
  wrap(Q, 'copyExternalImageToTexture', function (o, a) { const s = a[2]; pic(a[1], (s.width ?? s[0]) * (s.height ?? s[1] ?? 1) * 4); return o.apply(this, a); });
  wrap(window.GPUBuffer?.prototype, 'mapAsync', function (o, a) { const t = now(), f = S.cur; const p = o.apply(this, a); p.then(() => f.maps.push(+(now() - t).toFixed(0))).catch(() => {}); return p; });
  // The main thread, by task.
  const time = (kind, f) => typeof f !== 'function' ? f : function (...a) { const t = now(); try { return f.apply(this, a); } finally { const ms = now() - t; if (ms > 1.5) (S.cur.between.push([kind, +ms.toFixed(1)])); } };
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener, map = new WeakMap();
  EventTarget.prototype.addEventListener = function (type, f, o) { if (typeof f !== 'function') return add.call(this, type, f, o); let m = map.get(f); if (!m) map.set(f, (m = {})); m[type] ??= time('event ' + type, f); return add.call(this, type, m[type], o); };
  EventTarget.prototype.removeEventListener = function (type, f, o) { return rem.call(this, type, map.get(f)?.[type] ?? f, o); };
  const st = window.setTimeout, si = window.setInterval; window.setTimeout = (f, ...r) => st(time('timer', f), ...r); window.setInterval = (f, ...r) => si(time('interval', f), ...r);
  const raf = window.requestAnimationFrame.bind(window);
  // One mark a frame, before the game's own.
  window.requestAnimationFrame = (f) => raf((t) => { if (S.at !== t) { S.at = t; S.frames.push(S.cur); S.cur = fresh(+now().toFixed(1)); const d = window.curbsideDemo; S.cur.scene = document.body?.dataset.scene; S.cur.hour = d?.clock?.hour; const w = d?.pipeline?.perf?.totals; if (w) S.cur.tot = [w.textures, w.buffers, w.pipelines, w.resizes, w.frames]; } const a = now(); try { f(t); } finally { S.cur.js += now() - a; } });
  // Audio.
  const AC = window.AudioContext;
  if (AC) { window.AudioContext = class extends AC { constructor(...a) { const t = now(); super(...a); while (now() - t < block); S.audio.push(['new AudioContext', +t.toFixed(0), +(now() - t).toFixed(1)]); } }; if (premade) { const Made = window.AudioContext, one = new Made(); window.AudioContext = function () { return one; }; } }
  for (const [k, o] of [['resume', AC], ['decodeAudioData', AC], ['createBuffer', AC], ['createConvolver', AC], ['createPanner', AC]]) wrap((window.BaseAudioContext?.prototype?.[k] ? window.BaseAudioContext : o)?.prototype, k, function (f, a) { const t = now(); const r = f.apply(this, a); S.audio.push([k + (k === 'decodeAudioData' ? ` ${a[0].byteLength}` : k === 'createBuffer' ? ` ${a[0]}x${a[1]}` : ''), +t.toFixed(0), +(now() - t).toFixed(1)]); return r; });
}
const browser = await launchGpuBrowser('vulkan');
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: Number(args.dpr ?? 0.5), hasTouch: true, isMobile: true });
page.on('pageerror', (e) => console.log('[error]', e.message.slice(0, 300)));
page.on('console', (m) => { if (/Curbside\] (prewarm|boot)/.test(m.text()) || m.type() === 'error') console.log('[page]', m.text().slice(0, 300)); });
await page.addInitScript(hook, { block: Number(args.block ?? 0), premade: args.premade === 'true' });
await page.goto(base, { waitUntil: 'load', timeout: 180_000 });
await page.waitForFunction(() => document.body.dataset.scene === 'title' && window.curbsideDemo?.loop?.isRunning, null, { timeout: 600_000, polling: 50 });
await page.evaluate(() => { const S = window.__s; S.stage = 'title'; S.titleAt = performance.now(); window.curbsideDemo.applyCurbsideSettingsPatch({ cameraStyle: 'chase' }); window.curbsideDemo.storySave.opening = true; });
const cdp = await page.context().newCDPSession(page);
await page.evaluate((w) => { window.__wait = w; }, Number(args.wait ?? 1.5));
const from = await page.evaluate(() => window.curbsideDemo.clock.hour);
// As long after the title as the report's own clock says: 1.5 to 2.0 s of play.
await page.waitForFunction((h) => window.curbsideDemo.clock.hour > h + (window.__wait / 30), from, { timeout: 300_000, polling: 20 });
if (!args.noprofile) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
const box = await page.locator('.title-play').boundingBox();
if (mode !== 'none') {
  await page.evaluate((m) => { window.__s.stage = m === 'tap' ? 'play' : 'sound'; window.__s.tapAt = performance.now(); }, mode);
  if (mode === 'tap') await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  else await page.touchscreen.tap(3, 60);
}
const h1 = await page.evaluate(() => window.__s.frames.length);
await page.waitForFunction(([n, k]) => window.__s.frames.length > n + k, [h1, Number(args.frames ?? 45)], { timeout: 600_000, polling: 100 });
const { profile } = args.noprofile ? { profile: { nodes: [], samples: [], timeDeltas: [] } } : await cdp.send('Profiler.stop');
if (mode === 'sound') { // and only then play: the picture alone
  await page.evaluate(() => { window.__s.stage = 'play'; window.__s.tapAt = performance.now(); });
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const h2 = await page.evaluate(() => window.__s.frames.length);
  await page.waitForFunction(([n, k]) => window.__s.frames.length > n + k, [h2, 20], { timeout: 600_000, polling: 100 });
}
const r = await page.evaluate(() => { const S = window.__s; const d = window.curbsideDemo; return { frames: S.frames, audio: S.audio, titleAt: S.titleAt, tapAt: S.tapAt, sync: S.sync, async: S.async, scene: document.body.dataset.scene, car: d.carPosition, warm: d.pipeline.perf.sinceWarm(), pipes: [...S.pipes.values()].map((p) => [p.label, p.how, p.n]), unusedTex: [...S.texs.values()].filter((t) => !t.used).map((t) => `${t.label} ${t.w}x${t.h}x${t.l} m${t.mips} ${t.f}`), hitches: d.pipeline.perf.hitches.map((h) => [Math.round(h.atMs), Math.round(h.intervalMs), Math.round(h.jsMs), Math.round(h.waitMs), h.textures, h.buffers, h.behindMs ?? 0]), report: (({ spots, slowest, total }) => ({ total, spots, slowest }))(d.debugDiag.session.report()), hour0: 15.2 }; });
const say = [];
const log = (...a) => say.push(a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '));
log(`mode ${mode}: title at ${Math.round(r.titleAt)} ms, tap ${Math.round(r.tapAt ?? 0)}; scene now ${r.scene}, car`, r.car, `pipelines sync ${r.sync} async ${r.async}; after warm`, { p: r.warm.pipelines, nb: r.warm.nodeBuilds, tex: r.warm.textures, buf: r.warm.buffers, re: r.warm.resizes });
const never = r.pipes.filter((p) => !p[2]);
log(`never drawn by the end: ${never.length} of ${r.pipes.length}:`, never.map((p) => p[0]).join(' | ').slice(0, 1800));
log('textures never bound:', r.unusedTex.join(' | ').slice(0, 1500));
const load = r.frames.filter((f) => f.stage === 'load');
log(`while loading: first draws ${load.reduce((n, f) => n + f.first.length, 0)}, sync pipelines`, load.flatMap((f) => f.sync).map((x) => x[0]).join(' | ').slice(0, 1200));
let i = 0;
const tex = {}; for (const f of load) for (const m of f.made) tex[m] = (tex[m] ?? 0) + 1;
for (const [k, f] of r.frames.entries()) {
  if (f.stage === 'load' && k < r.frames.length && r.frames[k + 4]?.stage === 'load') continue;
  const nx = r.frames[k + 1];
  const busy = f.first.length || f.sync.length || f.async || f.tex.length || f.made.length || f.maps.length || f.between.length || f.picBytes > 2e5;
  if (i++ > Number(args.list ?? 140)) break;
  const d = nx?.tot && f.tot ? nx.tot.map((x, j) => x - f.tot[j]) : [];
  log(`#${k} ${f.stage}/${f.scene} t=${Math.round(f.t)} h=${(f.hour ?? 0).toFixed(3)} next+${nx ? Math.round(nx.t - f.t) : '?'} js ${f.js.toFixed(0)} draws ${f.draws} passes ${f.passes.length} submits ${f.submits}(${f.submitMs.toFixed(0)}ms) probe[tex,buf,pipe,resize,frame] ${d} writes ${f.writes}/${(f.wbytes / 1024).toFixed(0)}KB pics ${f.pics}/${(f.picBytes / 1024).toFixed(0)}KB newbuf ${f.bufN}/${(f.bufBytes / 1024).toFixed(0)}KB${f.maps.length ? ` maps ${f.maps}` : ''}`);
  if (!busy) continue;
  if (f.first.length) log(`    FIRST DRAWN ${f.first.length}:`, f.first.map((x) => `${x[0]}[${x[1]} ${x[2]}ms ago, ${x[3]}v x${x[4] ?? 1} into ${x[5]}]`).join(' | ').slice(0, 2500));
  if (f.sync.length) log('    MADE IN THE FRAME:', f.sync);
  if (f.tex.length) log(`    FIRST BOUND ${f.tex.length}:`, f.tex.join(' | ').slice(0, 1200));
  if (f.made.length) log(`    TEXTURES MADE ${f.made.length}:`, f.made.join(' | ').slice(0, 1200));
  if (f.pics) log('    PICTURES SENT:', Object.entries(f.picNames).map(([n, b]) => `${n} ${(b / 1024).toFixed(0)}KB`).join(' | ').slice(0, 900));
  if (f.between.length) log('    TASKS:', f.between.sort((a, b) => b[1] - a[1]).slice(0, 14).map((b) => b.join(' ')).join(' | '));
}
const passesOf = (f) => { const c = {}; for (const p of f.passes) c[p] = (c[p] ?? 0) + 1; return Object.entries(c).map(([k, n]) => n > 1 ? `${k} x${n}` : k).join(' > '); };
const lastTitle = r.frames.findLast((f) => f.stage === 'title'), lastPlay = r.frames.at(-1);
log('passes, title:', lastTitle ? passesOf(lastTitle) : '-'); log('passes, end:', passesOf(lastPlay));
log('HITCHES in the probe [at, ms, js, wait, tex, buf]:', r.hitches.filter((h) => h[1] > (r.hitches.map((x) => x[1]).sort((a, b) => a - b)[r.hitches.length >> 1] ?? 0) * 1.6).map((h) => h.join(',')).join(' | '));
log('THE REPORT:', r.report.total); for (const x of (r.report.slowest ?? []).slice(0, 6)) log('   ', x); for (const x of r.report.spots ?? []) log('    spot', x);
{ const live = r.frames.map((f, k) => ({ ...f, k, next: (r.frames[k + 1]?.t ?? NaN) - f.t })).filter((f) => f.stage !== 'load' && f.next > 0), of = (w) => w.map((f) => f.next).sort((a, b) => a - b), mid = (a) => a[a.length >> 1];
  const sky = live.filter((f) => f.passes.some((p) => /PMREM/.test(p)) || f.passes.filter((p) => /1024/.test(p) && !/Shadow/.test(p)).length || f.maps.length);
  log(`frames ${live.length}, median interval ${Math.round(mid(of(live)))}; with a step of the sky's light ${sky.length}, median ${Math.round(mid(of(sky)) ?? 0)}:`, sky.map((f) => `#${f.k} h${f.hour.toFixed(3)} +${Math.round(f.next)} js${Math.round(f.js)} [${f.passes.filter((p) => !/^(canvas|output|ShadowMap|FXAA)/.test(p)).join(',')}]${f.maps.length ? ' maps ' + f.maps : ''}`).join(' | ').slice(0, 5000)); }
log('audio:', r.audio.length, 'calls, over 1 ms or first 12:', r.audio.filter((a, k) => a[2] > 1 || k < 12).slice(0, 60).map((a) => a.join(' ')).join(' | '));
// Main thread by function, from the tap on.
const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const incl = new Map(); let tt = 0;
profile.samples.forEach((id, k) => { const ms = (profile.timeDeltas[k + 1] ?? 0) / 1000; const nm = (n) => `${n.callFrame.functionName || '(anonymous)'}:${n.callFrame.lineNumber + 1}`; const n = byId.get(id); if (/^\((idle|program|root)/.test(n.callFrame.functionName)) return; tt += ms; self.set(nm(n), (self.get(nm(n)) ?? 0) + ms); const seen = new Set(); for (let q = id; q; q = parent.get(q)) { const m = nm(byId.get(q)); if (!seen.has(m)) { seen.add(m); incl.set(m, (incl.get(m) ?? 0) + ms); } } });
log(`profile: ${tt.toFixed(0)} ms busy; self:`, [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' | '));
log('with what they call:', [...incl].filter(([k]) => /activate|ensure|toggle|startGame|leaveTitle|hide|play|step|load|decode|snap|Patch|sync|onRender|render:/i.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 45).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' | '));
console.log(say.join('\n'));
await browser.close(); server.close();
