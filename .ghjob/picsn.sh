mkdir -p /tmp/scratch /tmp/r; export BASE=5aeab92372cb6ee47062f3360a80397323a67ba7
cat > scripts/jprobe.mjs <<'EOF_FILE'
// Copied into scripts/ of the checkout: node scripts/rprobe.mjs <mode> <webgpu|webgl>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
const [mode, backend = 'webgpu'] = process.argv.slice(2);
const FROM = process.env.FROM ?? 'lowkey', TO = process.env.TO ?? 'palmera';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const root = resolve(process.env.DIST ?? 'dist-demo');
const server = createServer(async (q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { const b = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404).end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/curbside-city/index.html`;
const t0 = Date.now(), say = (...a) => console.log(`[${mode} ${backend} ${((Date.now() - t0) / 1000) | 0}s]`, ...a);
const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
const page = await browser.newPage({ viewport: process.env.SMALL ? { width: 240, height: 136 } : { width: 640, height: 360 } });
page.on('pageerror', (e) => say('PAGEERROR', e.message.slice(0, 200)));
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /\[Curbside\]/.test(t)) say(m.type(), t.slice(0, 260)); });
if (mode === 'quality2') await page.addInitScript(() => localStorage.setItem('curbside.quality', JSON.stringify({ choice: 'low' })));
await page.addInitScript(() => {
  const st = window.setTimeout.bind(window), info = console.info;
  window.__lose = (r) => { const d = r.backend.device; if (d) d.destroy(); else r.domElement.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); };
  console.info = function (...a) { info.apply(console, a); if (window.__loseAt && window.__loseAt.test(String(a[0]))) { window.__loseAt = null; st(() => { info.call(console, '[Curbside] PROBE: the GPU is taken now'); window.__lose(window.__r); }, 0); } };
});
// Never while the standby page is in place.
const ev = (fn, arg) => page.evaluate(async ([f, a]) => { while (!document.body?.isConnected) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); }); return (0, eval)(`(${f})`)(a); }, [String(fn), arg]);
const until = async (fn, arg, s = 420, what = '') => { for (const end = Date.now() + s * 1000; Date.now() < end; await sleep(200)) { const v = await ev(fn, arg).catch(() => null); if (v) return v; } say('TIMED OUT waiting for', what || String(fn).slice(0, 120)); return null; };
const up = () => until(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage && !window.curbsidePage.switching, null, 420, 'the game to run');
const store = () => ev(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k); if (/fresnel-curbside-v5$/.test(k)) { const d = JSON.parse(v).data; o.v5 = { cash: d.cash, day: d.day, sfxVol: d.settings?.sfxVol }; } if (/curbside\.player$/.test(k)) o.wallet = JSON.parse(v).cash; } return o; });
const place = (d) => ev(([to, d]) => { const D = window.curbsideDemo, r = D.crossing.roads.find((q) => q.to === to); let k = 0; while (k + 2 < r.xs.length && d > r.ds[k + 1]) k++; const l = r.ds[k + 1] - r.ds[k], f = (d - r.ds[k]) / l; const x = r.xs[k] + (r.xs[k + 1] - r.xs[k]) * f, z = r.zs[k] + (r.zs[k + 1] - r.zs[k]) * f, ox = (r.xs[k] - r.xs[k + 1]) / l, oz = (r.zs[k] - r.zs[k + 1]) / l; D.teleport(x - oz * 3.2, z + ox * 3.2, Math.atan2(ox, oz)); return [x, z]; }, [TO, d]);
const ready = () => until(() => window.curbsidePage.next?.state === 'ready', null, 420, 'the next place to be ready');
const over = () => until((to) => window.curbsidePage.map === to && !window.curbsidePage.switching, TO, 300, 'to be over');
const look = () => ev(() => { const D = window.curbsideDemo, P = window.curbsidePage, c = D?.pipeline?.renderer?.domElement; return { map: P?.map, switching: P?.switching, before: !!window.__before, loop: D?.loop?.isRunning, failed: D?.pipeline?.failed ?? null, frame: D?.pipeline?.renderer?.info?.frame, mist: document.getElementById('crossing-mist')?.className, passage: !!document.getElementById('passage'), loader: document.getElementById('cs-loader')?.className ?? null, lost: !!document.getElementById('curbside-gpu-lost'), canvas: c && [c.width, c.height], aspect: D?.camera?.aspect, url: location.search }; });
const extra = mode === 'lock' ? '&view=chase' : '';
await page.goto(`${base}?map=${FROM}&play=1${mode === 'quality2' ? '' : '&tier=phone'}${backend === 'webgl' ? '&backend=webgl' : ''}${extra}`, { waitUntil: 'load', timeout: 120000 });
await up(); await ev((t) => { [window.__from, window.__to] = t; }, [FROM, TO]); say(FROM, 'up', JSON.stringify(await store()));
await ev(() => { window.__before = true; window.__r = window.curbsideDemo.pipeline.renderer; });
const pay = () => ev(() => { window.curbsideDemo.events.world.hooks.pay(777, 'review'); });
if (mode === 'late') {
  await ev(() => { window.__raf = 0; const t = () => { window.__raf++; requestAnimationFrame(t); }; requestAnimationFrame(t); });
  for (let i = 0; i < 3; i++) {
    await sleep(1500); await place(120);
    await until(() => window.curbsidePage.next, null, 60, 'begun');
    const a = await ev(() => [window.__raf, performance.now(), window.curbsideDemo.pipeline.renderer.info.frame]);
    await ready();
    const b = await ev(() => { const n = window.curbsidePage.next, w = Object.entries(n.work), tw = w.filter(([k]) => k.startsWith('instances for the distance')); return { at: [window.__raf, performance.now()], steps: n.stats.steps, work: Math.round(n.stats.totalMs), waited: Math.round(n.stats.waitedMs), longest: Math.round(n.stats.longestMs), twins: tw.reduce((s, [, x]) => s + x.times, 0), twinMs: Math.round(tw.reduce((s, [, x]) => s + x.ms, 0)), twinMost: +Math.max(0, ...tw.map(([, x]) => x.most)).toFixed(1), pictures: w.filter(([k]) => /its pictures, to the GPU$/.test(k)).map(([, x]) => [x.times, Math.round(x.most), Math.round(x.ms)]), prewarm: Object.fromEntries((window.curbsideBootTimings.at(-1).steps).filter((s) => /^prewarm$|^rehearsal$|wait for assets/.test(s.step)).map((s) => [s.step, Math.round(s.ms)])) }; });
    say('RESULT ready after', b.at[0] - a[0], 'frames', ((b.at[1] - a[1]) / 1000).toFixed(1), 's', JSON.stringify(b));
    await ev(() => window.curbsidePage.letGo()); await until(() => !window.curbsidePage.next, null, 30); await sleep(4000);
  }
} else if (['life', 'map', 'quality', 'quality2', 'digest', 'pics'].includes(mode)) {
  // Every frame the played town draws must find the played town's page.
  const guard = () => ev(() => { const D = window.curbsideDemo, p = D.pipeline, r = p.render; if (p.__g) return; p.__g = 1; window.__bad ??= []; window.__drawn ??= 0;
    p.render = function (...a) { window.__drawn++; const why = !document.body?.isConnected ? 'its body is out of the document' : window.curbsideDemo !== D ? 'another town on the window' : p.scene !== D.scene ? 'another scene' : ''; if (why && window.__bad.length < 20) window.__bad.push(why); return r.apply(this, a); }; });
  const nx = () => ev(() => { const n = window.curbsidePage.next; return n && `${n.map} ${n.state} ${n.progress.toFixed(2)}${n.aside ? ' aside' : ''}`; });
  const at = (p) => until((q) => (window.curbsidePage.next?.progress ?? 0) >= q, p, 420, `progress ${p}`);
  const st = () => ev(() => { const D = window.curbsideDemo, P = window.curbsidePage; return { map: P.map, loop: D.loop.isRunning, onFoot: D.onFoot, ended: D.ended, health: D.playerHealth.health, tier: D.pipeline.tier, inPlay: D.pipeline.perf.warm ? D.pipeline.perf.sinceWarm().pipelines : null, draws: D.pipeline.stats.draws, drawn: window.__drawn, bad: window.__bad, canvases: document.querySelectorAll('canvas').length, bodies: document.querySelectorAll('body').length, mapOpen: D.worldMap.open, stopped: D.pipeline.failed ?? null }; });
  const arrive = async (what) => { if (!(await ready())) return say('RESULT', what, 'NOT READY', await nx()); await guard(); await place(-30); await over(); await guard(); await sleep(6000); say('RESULT', what, JSON.stringify(await st()), JSON.stringify(await look())); };
  const back = async () => { await ev(() => { if (window.curbsideDemo.onFoot) { window.curbsideDemo.teleport(window.curbsideDemo.player.position.x, window.curbsideDemo.player.position.z); window.curbsideDemo.toggleOnFoot(); } }); await sleep(500); };
  await guard();
  if (mode === 'life') {
    for (const [p, how] of [[0.08, 'triggerWasted'], [0.2, 'triggerBusted'], [0.32, 'triggerWasted'], [0.6, 'triggerBusted'], [0.99, 'triggerWasted']]) {
      await place(120); await at(p); const was = await nx();
      await ev((h) => window.curbsideDemo[h](), how); await sleep(1500);
      const dead = await st();
      await until(() => !window.curbsideDemo.ended, null, 90, 'the new life'); await sleep(2500);
      say(how, 'at', was, 'ended', dead.ended, '; new life:', JSON.stringify(await st()), 'next', await nx());
      await back(); await sleep(500); const s = await st(); if (s.onFoot) say('still on foot');
    }
    await place(120); await arrive('after five lives');
  } else if (mode === 'map') {
    await place(120);
    for (const p of [0.1, 0.25, 0.5]) { await at(p); await ev(() => window.curbsideDemo.worldMap.show(true)); await sleep(1000); const a = await nx(), s = await st(); await sleep(15000); const b = await nx(); await ev(() => { while (window.curbsideDemo.worldMap.open) window.curbsideDemo.worldMap.back(); }); await sleep(1500); say('map open:', s.mapOpen, a, '15 s later', b, 'closed:', JSON.stringify(await st())); }
    if (await ready()) { await ev(() => window.curbsideDemo.worldMap.show(true)); await sleep(3000); await place(-30); await sleep(4000); say('open past the cut', JSON.stringify(await st())); await ev(() => { while (window.curbsideDemo.worldMap.open) window.curbsideDemo.worldMap.back(); }); }
    await over(); await guard(); await sleep(5000); say('RESULT map', JSON.stringify(await st()));
    // And another town picked on the map while one is on its way.
    await ev(() => window.curbsideDemo.playerPhys && 0);
  } else if (mode === 'quality2') {
    say('begins on', JSON.stringify(await st()));
    for (const [p, t] of [[0.12, 'medium'], [0.25, 'low']]) {
      await place(120); await at(p); const was = await nx();
      await ev((t) => { const { root } = window.curbsideDemo.frontDoorSettingsSheet; [...root.querySelectorAll('[data-setting="quality"] button')].find((b) => b.textContent.trim().toLowerCase() === t).click(); [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Done').click(); }, t);
      await until((t) => window.curbsideDemo.pipeline.tier === t, t, 300, 'tier ' + t); await sleep(8000);
      say('to', t, 'at', was, 'now', JSON.stringify(await st()), 'next', await nx());
    }
    await place(120); if (!(await until(() => window.curbsidePage.next?.state === 'ready', null, 1500, 'ready'))) say('NOT READY', await nx()); else await arrive('after two changes of quality');
  } else if (mode === 'quality') {
    for (const [p, t] of [[0.1, 'medium'], [0.3, 'low'], [0.6, 'medium'], [0.99, 'low']]) {
      await place(120); await at(p); const was = await nx();
      await ev(async (t) => { await window.curbsideDemo.applyTier(t); }, t); await sleep(1500);
      say('to', t, 'at', was, 'now', JSON.stringify(await st()), 'next', await nx());
    }
    await place(120); await arrive('after four changes of quality');
  } else {
    // What stands in the town after arrival by road.
    await place(120); await arrive('by road');
    const list = await ev(async () => {
      const D = window.curbsideDemo, out = [], hash = (a) => { let h = 2166136261; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return (h >>> 0).toString(36); };
      D.scene.traverse((o) => { const g = o.geometry; if (!g) return; const path = []; for (let p = o; p && p !== D.scene; p = p.parent) path.push(p.name || p.type); let parts = ''; for (const [k, a] of Object.entries(g.attributes)) parts += `${k}:${a.array ? `${a.array.length}/${hash(a.array)}` : '?'} `; out.push(`${path.reverse().join('/')} | ${o.isInstancedMesh ? 'x' + o.instanceMatrix.count : ''} ${o.castShadow ? 'c' : ''}${o.receiveShadow ? 'r' : ''} | ${[o.material].flat().map((m) => m?.name || m?.type).join('+')} | ${parts}${g.index ? `index:${g.index.count}/${hash(g.index.array)}` : ''}`); });
      return out.sort(); });
    say('RESULT', list.length, 'things drawn'); (await import('node:fs')).writeFileSync(process.env.OUT, list.join('\n'));
    const shots = [];
    const N = await ev(() => window.curbsideDemo.graph.nodes.length);
    for (let i = 0; i < 6; i++) {
      await ev(([i, N]) => { const D = window.curbsideDemo, n = D.graph.nodes[Math.floor((i + 0.5) * N / 6)]; D.setTime(12); D.setWeather('clear'); D.setCameraMode(i % 2 ? 'overhead' : 'chase'); D.teleport(n.x, n.z, 0); D.camRig.yaw = Math.PI; D.camRig.pitch = 0.2; D.camRig.snap(); window.curbsidePage.letGo(); }, [i, N]);
      await sleep(9000);
      const png = (await page.screenshot()).toString('base64');
      shots.push(await ev(async (b) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob()), c = new OffscreenCanvas(32, 18), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, 32, 18); return [...x.getImageData(0, 0, 32, 18).data].filter((_, k) => k % 4 < 3); }, png));
      const m = shots.at(-1); say('picture', i, 'mean', (m.reduce((a, b) => a + b, 0) / m.length).toFixed(1), JSON.stringify(await ev(() => window.curbsideDemo.pipeline.stats)));
    }
    (await import('node:fs')).writeFileSync(process.env.OUT + '.pics', JSON.stringify(shots));
    say('RESULT end', JSON.stringify(await st()));
  }
} else if (mode === 'menu' || mode === 'menu-fresh') {
  if (mode === 'menu') { await place(120); await ready(); say('low key ready on the road; earning 777, turning the effects down to 0.2'); }
  await pay(); await ev(() => window.curbsideDemo.applyCurbsideSettingsPatch({ sfxVol: 0.2 }));
  await sleep(2500); say('before the menu', JSON.stringify(await store()));
  await ev(() => { window.curbsideDemo.flushStorySave(); void window.curbsidePage.switchMap(window.__to); });
  await over(); await sleep(2500);
  say('in low key: in the session', await ev(() => window.curbsideDemo.storySave.cash), 'stored', JSON.stringify(await store()));
  await ev(() => window.curbsideDemo.flushStorySave()); say('RESULT after its first save', JSON.stringify(await store()));
} else if (mode === 'road') {
  await place(120); await ready(); await pay();
  await ev(() => window.curbsideDemo.setTime(23.95));
  await until(() => window.curbsideDemo.clock.hour < 2, null, 200, 'midnight'); await sleep(1500);
  say('after midnight in the city', JSON.stringify(await store()), 'day of the town', await ev(() => window.curbsideDemo.citizenRoster.day));
  await page.setViewportSize({ width: 360, height: 640 }); await sleep(1500); say('turned upright', JSON.stringify(await look()));
  await place(-30); await over(); await sleep(3000);
  say('RESULT in low key', JSON.stringify(await store()), 'day of the town', await ev(() => window.curbsideDemo.citizenRoster.day), JSON.stringify(await look()));
} else if (mode === 'lock') {
  await place(120); await ready();
  await ev(() => window.curbsideDemo.setCameraMode('chase')); await sleep(1500);
  await page.mouse.click(420, 120); await sleep(1500);
  const l = () => ev(() => ({ locked: document.pointerLockElement?.tagName ?? null, at: document.elementFromPoint(420, 120)?.tagName }));
  say('clicked in the chase view', JSON.stringify(await l()));
  await sleep(2000); await place(-30); await over(); await sleep(2500); say('RESULT after going over by road', JSON.stringify(await l()));
} else if (mode === 'lose-old') {
  await ev(() => { window.__loseAt = /^\[Curbside\] to \w+ in this page/; const P = window.curbsidePage; void (P.replace ? P.replace(window.__to) : P.switchMap(window.__to, 'switch')); });
  let back = null;
  for (let i = 0; i < 24; i++) { await sleep(10000); const s = await look().catch((e) => ({ err: e.message.slice(0, 80) })); if (i % 3 === 2 || !s.before) say(JSON.stringify(s)); if (s.before === false && s.loop) { back = s; break; } }
  say('RESULT', back ? 'came back by itself' : 'NEVER CAME BACK', JSON.stringify(await look()));
} else if (mode.startsWith('leak')) {
  const cdp = await page.context().newCDPSession(page);
  const gc = async () => { for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await sleep(400); } return +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(1); };
  const snap = async () => { const parts = []; const f = ({ chunk }) => parts.push(chunk); cdp.on('HeapProfiler.addHeapSnapshotChunk', f); await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }); cdp.off('HeapProfiler.addHeapSnapshotChunk', f); return JSON.parse(parts.join('')); };
  const home = await ev(() => { const p = window.curbsideDemo.playerPhys; return [p.x, p.z, p.heading]; });
  const far = Number(mode.slice(4)) / 100;
  say('start heap', await gc());
  let maxId = 0;
  for (let i = 1; i <= 4; i++) {
    await place(120);
    await until((f) => { const n = window.curbsidePage.next; return f >= 1 ? n?.state === 'ready' : n?.progress >= f; }, far, 420, 'progress');
    await ev(([x, z, h]) => { window.curbsideDemo.teleport(x, z, h); }, home);
    const at = await ev(() => { const p = window.curbsidePage.next?.progress ?? null; window.curbsidePage.letGo(); return p; });
    await sleep(8000);
    say('RESULT turned back', i, 'at', at, 'next is now', await ev(() => window.curbsidePage.next?.map ?? null), 'heap', await gc(), 'MB');
    if (i === 2 && !process.env.NOSNAP) { const s = await snap(); const nf = s.snapshot.meta.node_fields, w = nf.length, d = nf.indexOf('id'); for (let k = d; k < s.nodes.length; k += w) maxId = Math.max(maxId, s.nodes[k]); }
    if (i === 3 && !process.env.NOSNAP) {
      const s = await snap(), m = s.snapshot.meta, nf = m.node_fields, ef = m.edge_fields, W = nf.length, E = ef.length, N = s.nodes, G = s.edges, T = s.strings;
      const iT = nf.indexOf('type'), iN = nf.indexOf('name'), iI = nf.indexOf('id'), iS = nf.indexOf('self_size'), iC = nf.indexOf('edge_count'), eT = ef.indexOf('type'), eN = ef.indexOf('name_or_index'), eTo = ef.indexOf('to_node');
      const n = N.length / W, start = new Uint32Array(n + 1); for (let k = 0; k < n; k++) start[k + 1] = start[k] + N[k * W + iC];
      const types = m.edge_types[eT], ntypes = m.node_types[iT];
      const par = new Int32Array(n).fill(-1), via = new Int32Array(n), q = new Uint32Array(n); let h = 0, t = 1; par[0] = 0;
      while (h < t) { const k = q[h++]; for (let e = start[k]; e < start[k + 1]; e++) { const ty = types[G[e * E + eT]]; if (ty === 'weak') continue; const to = G[e * E + eTo] / W; if (par[to] >= 0) continue; const nm = G[e * E + eN]; if (ty === 'internal' && /part of key .* WeakMap|weak/i.test(T[nm] ?? '')) continue; par[to] = k; via[to] = e; q[t++] = to; } }
      const size = new Float64Array(n); for (let k = 0; k < n; k++) size[k] = N[k * W + iS];
      const isNew = (k) => N[k * W + iI] > maxId; const top = [];
      for (let k = t - 1; k > 0; k--) { const x = q[k]; if (isNew(x) && !isNew(par[x])) top.push(x); else size[par[x]] += size[x]; }
      const name = (k) => `${ntypes[N[k * W + iT]]}:${T[N[k * W + iN]].slice(0, 50)}`, edge = (e) => { const ty = types[G[e * E + eT]]; const v = G[e * E + eN]; return ty === 'element' || ty === 'hidden' ? `[${v}]` : `.${T[v]}`; };
      top.sort((a, b) => size[b] - size[a]);
      say('new since the last time and reached from old things,', (top.reduce((a, k) => a + size[k], 0) / 1048576).toFixed(1), 'MB');
      for (const k of top.slice(0, 14)) { const path = []; for (let x = k; x > 0 && path.length < 26; x = par[x]) path.push(`${edge(via[x])} ${name(x)}`); say('LEAK', (size[k] / 1048576).toFixed(2), 'MB', path.reverse().join(' > ')); }
    }
  }
} else if (mode.startsWith('fail')) {
  let hit = 0; const always = mode.includes('always');
  await page.route((u) => new RegExp(process.env.FILES ?? TO, 'i').test(u.pathname), (r) => { hit++; say('refused', new URL(r.request().url()).pathname); return r.abort(); });
  if (mode.includes('menu')) await ev(() => { void window.curbsidePage.switchMap(window.__to); }); else await place(120);
  await until(() => window.curbsidePage.next === null && !window.__waited ? (window.__waited = 0, false) : false, null, 12, 'nothing (settling)');
  await sleep(15000); say('after the refusal', hit, JSON.stringify(await look()), 'next', JSON.stringify(await ev(() => window.curbsidePage.next && window.curbsidePage.next.state)));
  if (!always) await page.unroute((u) => true).catch(() => {}), await page.unrouteAll({ behavior: 'ignoreErrors' });
  if (!mode.includes('menu')) await place(-30);
  for (let i = 0; i < 9; i++) { await sleep(10000); const s = await look().catch((e) => e.message.slice(0, 90)); say(JSON.stringify(s), 'RESULT shown', await ev(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)).catch(() => '')); if (s.map === TO && s.loop && !s.switching) break; }
} else if (mode === 'meddle') {
  await ev(() => { void window.curbsidePage.switchMap(window.__to); });
  await sleep(4000); await ev(() => { void window.curbsidePage.switchMap('northridge'); }); await sleep(2000);
  await page.setViewportSize({ width: 360, height: 640 }); await page.keyboard.press('Escape'); await page.keyboard.press('KeyP');
  await ev(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(5000);
  await ev(() => { delete document.visibilityState; delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await until(() => !window.curbsidePage.switching && window.curbsidePage.map !== window.__from, null, 300, 'arrival'); await sleep(4000);
  const a = await ev(() => window.curbsideDemo.pipeline.renderer.info.frame); await sleep(3000);
  say('RESULT', JSON.stringify(await look()), 'frames in 3 s', (await ev(() => window.curbsideDemo.pipeline.renderer.info.frame)) - a, 'shown', await ev(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)));
} else if (mode.startsWith('lose-')) {
  await place(120);
  if (mode === 'lose-preparing') { await until(() => (window.curbsidePage.next?.progress ?? 0) > 0.5, null, 420, 'half way'); await ev(() => window.__lose(window.__r)); }
  if (mode === 'lose-ready') { await ready(); await ev(() => window.__lose(window.__r)); }
  if (mode === 'lose-over') { await ready(); await ev(() => { const n = window.curbsidePage.crossings.length; const t = setInterval(() => { if (window.curbsidePage.crossings.length > n) { window.__lose(window.__r); clearInterval(t); } }, 1); window.__loseAt = / left:|never/; }); await place(-30); }
  if (mode === 'lose-passage') { await ev(() => { void window.curbsidePage.switchMap(window.__to); }); await sleep(6000); await ev(() => window.__lose(window.__r)); }
  const s = await until(() => !window.__before && window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, 300, 'play to come back');
  say('RESULT', s ? `came back in ${s}` : 'NEVER CAME BACK', JSON.stringify(await look()));
}
await browser.close(); server.close(); process.exit(0);

EOF_FILE
build() { npx vite build > /tmp/r/build.out 2>&1 || { tail -30 /tmp/r/build.out; exit 1; }; echo "built $PWD"; }
git fetch -q --depth 1 origin $BASE; git worktree add -q /tmp/main $BASE && ln -s $PWD/node_modules /tmp/main/node_modules && cp scripts/jprobe.mjs /tmp/main/scripts/
build; (cd /tmp/main && build); N=$PWD/dist-demo; M=/tmp/main/dist-demo
for w in new old old2; do D=$M; [ $w = new ] && D=$N; OUT=/tmp/r/$w FROM=northridge TO=northpass DIST=$D timeout 800 node scripts/jprobe.mjs digest webgpu > /tmp/r/$w.out 2>&1 || echo "FAILED $w"; echo "## $w"; grep -E "RESULT|PAGEERROR|picture|TIMED" /tmp/r/$w.out | cut -c1-500; done
cmp2() { echo "== $1 to $2"; diff /tmp/r/$1 /tmp/r/$2 > /tmp/r/d; echo "$(grep -c '^[<>]' /tmp/r/d) lines differ"; grep '^[<>]' /tmp/r/d | cut -c1-120 | sort | uniq -c | head -40
node -e 'const [a,b]=process.argv.slice(1).map(f=>JSON.parse(require("fs").readFileSync(f+".pics")));a.forEach((x,i)=>{const d=x.map((v,k)=>Math.abs(v-b[i][k]));console.log("picture",i,"mean difference",(d.reduce((p,q)=>p+q,0)/d.length).toFixed(2),"most",Math.max(...d))})' /tmp/r/$1 /tmp/r/$2; }
cmp2 old old2; cmp2 old new; cmp2 old2 new
