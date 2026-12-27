mkdir -p /tmp/x; cd /tmp/x
cat > h.mjs <<'EOFEOF'
// Shared by the wet-street checks: a dev server of the checkout, a browser, and a count of what the GPU is asked for.
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
export { sleep };
export const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : '1']; }));
const t0 = Date.now();
export const say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
export async function start({ root = args.root ?? '.', w = 480, h = 270, touch = false, dsf = 1 } = {}) {
  const { createServer } = await import(resolve('node_modules/vite/dist/node/index.js'));
  const server = await createServer({ configFile: resolve(root, 'vite.config.ts'), root: resolve(root, 'examples'), cacheDir: args.cache ? resolve(args.cache) : undefined, logLevel: 'error', server: { port: 0, strictPort: false, host: '127.0.0.1', hmr: false, watch: null } });
  await server.listen();
  const base = server.resolvedUrls.local[0];
  const { launchGpuBrowser } = await import(resolve(root, 'scripts/headless-gpu.mjs'));
  const browser = await launchGpuBrowser('vulkan');
  const problems = [];
  async function open(query, { size = [w, h], frames = 6 } = {}) {
    const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: dsf, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(900_000);
    page.on('pageerror', (e) => { problems.push(e.message); say('PAGEERROR', e.stack?.slice(0, 600)); });
    page.on('console', (m) => { const t = m.text(); if (/prewarm \(/.test(t)) say(t.slice(0, 200)); if (m.type() === 'error' || (m.type() === 'warning' && /valid|usage|destroyed|GPU/i.test(t))) { problems.push(t.slice(0, 2400)); say('CONSOLE', m.type(), t.slice(0, 2400)); } });
    if (args.label) await page.addInitScript(() => { window.LABEL = true; });
    await page.addInitScript(hook);
    await page.goto(`${base}curbside-city/index.html?${query}`);
    await page.waitForFunction((n) => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map && window.__fresnel?.stats?.().frames > n, frames, { polling: 500 });
    page.count = () => page.evaluate(() => { const c = window.GPUC; return { sync: c.sync, async: c.async, shaders: c.shaders, tex: c.tex.size, texMB: +(([...c.tex.values()].reduce((a, b) => a + b, 0)) / 1048576).toFixed(1), buf: c.buf.size, bufMB: +(([...c.buf.values()].reduce((a, b) => a + b, 0)) / 1048576).toFixed(1) }; });
    page.frames = async (n) => { await page.evaluate((n) => new Promise((r) => { const f0 = window.__fresnel.stats().frames; const go = () => (window.__fresnel.stats().frames >= f0 + n ? r() : setTimeout(go, 30)); go(); }), n); };
    return page;
  }
  return { base, browser, open, problems, stop: async () => { await browser.close().catch(() => {}); await server.close().catch(() => {}); } };
}
function hook() {
  const c = (window.GPUC = { sync: 0, async: 0, shaders: 0, tex: new Map(), buf: new Map(), codes: [], keep: false, syncs: [], errors: [] });
  window.addEventListener('error', () => {});
  const ss = WebGL2RenderingContext.prototype.shaderSource; window.GLC = []; WebGL2RenderingContext.prototype.shaderSource = function (s, c) { window.GLC.push(c); return ss.call(this, s, c); };
  if (!window.GPUDevice) return;
  const P = GPUDevice.prototype, wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { return f.call(this, o, a); }; };
  wrap('createShaderModule', function (o, a) { c.shaders++; c.codes.push(a[0].code); return o.apply(this, a); });
  wrap('createRenderPipeline', function (o, a) { c.sync++; c.syncs.push([a[0].label, (a[0].fragment?.targets ?? []).map((t) => t?.format).join(','), new Error().stack.split('\n').slice(2, 14).map((l) => l.trim().replace(/https?:[^ ]*\//, '')).join(' < ')]); return o.apply(this, a); });
  wrap('createRenderPipelineAsync', function (o, a) { c.async++; return o.apply(this, a); });
  const B = { rgba8unorm: 4, 'rgba8unorm-srgb': 4, bgra8unorm: 4, rgba16float: 8, rgba32float: 16, r8unorm: 1, rg8unorm: 2, r16float: 2, rg16float: 4, r32float: 4, depth24plus: 4, depth32float: 4, 'depth24plus-stencil8': 4, rgb10a2unorm: 4, rg11b10ufloat: 4 };
  let nth = 0;
  wrap('createTexture', function (o, a) { if (window.LABEL) a[0] = { ...a[0], label: `${a[0].label || '-'}#${++nth} ` + new Error().stack.split('\n').slice(2, 18).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:[^ ]*\//, '(').replace(/\?[^:]*:/, ':')).join('<').slice(0, 700) }; const t = o.apply(this, a), d = a[0], s = d.size, W = s.width ?? s[0], H = s.height ?? s[1] ?? 1, L = s.depthOrArrayLayers ?? s[2] ?? 1; let b = 0; for (let m = 0; m < (d.mipLevelCount ?? 1); m++) b += Math.max(1, W >> m) * Math.max(1, H >> m) * L * (B[d.format] ?? 1); c.tex.set(t, b); t.__made = `${W}x${H}x${L} ${d.format} usage ${d.usage} label ${d.label}`; t.__stack = new Error().stack.split('\n').slice(2, 16).map((l) => l.trim().replace(/https?:[^ ]*\//, '')).join(' < '); return t; });
  wrap('createBuffer', function (o, a) { const b = o.apply(this, a); c.buf.set(b, a[0].size); return b; });
  const td = GPUTexture.prototype.destroy; GPUTexture.prototype.destroy = function () { c.tex.delete(this); return td.call(this); };
  const bd = GPUBuffer.prototype.destroy; GPUBuffer.prototype.destroy = function () { c.buf.delete(this); return bd.call(this); };
}
/** Go to another town over the map. */
export async function travel(page, to) {
  await page.evaluate((t) => void window.curbsidePage.switchMap(t), to);
  const till = Date.now() + 1_500_000;
  for (;;) { await sleep(1000); if (await page.evaluate((t) => window.curbsidePage.map === t && !window.curbsidePage.switching && !!window.curbsideDemo?.loop?.isRunning, to).catch(() => false)) break; if (Date.now() > till) throw new Error('never came to ' + to); }
}
EOFEOF
cat > shaders.mjs <<'EOFEOF'
// Every shader a level makes from the start to a rainy night, for comparing two checkouts.
import { args, say, start } from './h.mjs';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { map = 'city', tier = 'phone', backend = 'webgpu', out, seed = '5', hour = '22', rain = '1' } = args;
const s = await start();
const p = await s.open(`map=${map}&tier=${tier}&play=1&hour=${hour}&rain=${rain}&seed=${seed}${backend === 'webgl' ? '&backend=webgl' : ''}`);
await p.frames(12);
const codes = await p.evaluate(() => window.GPUC.codes.concat(window.GLC ?? []));
const norm = (c) => c.replace(/_?\d+\b/g, (m) => m).replace(/\b(nodeVar|nodeVarying|nodeUniform|NodeBuffer_|node|bufferAttribute|instance|StorageBuffer_|UniformBuffer_)\d+/g, '$1#').replace(/fe_[a-z0-9]+/g, 'fe#');
const count = new Map(); for (const c of codes) { const h = createHash('sha1').update(norm(c)).digest('hex').slice(0, 12); count.set(h, { n: (count.get(h)?.n ?? 0) + 1, c }); }
const st = await p.evaluate(() => { const d = window.curbsideDemo, i = d.pipeline.renderer.info; return { tier: d.pipeline.tier, gpu: d.pipeline.backendName, draws: d.pipeline.stats.draws, tris: d.pipeline.stats.triangles, tex: i.memory.textures, geo: i.memory.geometries }; });
say(`${tier} ${backend} ${map}`, JSON.stringify({ ...st, ...(await p.count()), codes: codes.length, kinds: count.size }));
writeFileSync(out, JSON.stringify([...count].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([h, v]) => [h, v.n, v.c])));
await s.stop(); process.exit(s.problems.length ? 1 : 0);
EOFEOF
cat > cmp.mjs <<'EOFEOF'
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f)));
const A = new Map(a.map((x) => [x[0], x])), B = new Map(b.map((x) => [x[0], x]));
const only = (P, Q) => [...P.values()].filter((x) => !Q.has(x[0]));
const oa = only(A, B), ob = only(B, A);
console.log(`SHADERS main ${A.size}, here ${B.size}; only on main ${oa.length}, only here ${ob.length}`);
for (const [n, l, o] of [['main', oa, ob], ['here', ob, oa]]) for (const x of l.slice(0, 12)) {
  const L = x[2].split('\n'); let best = null; for (const y of o) { const Y = new Set(y[2].split('\n')); const d = L.filter((q) => !Y.has(q)); if (!best || d.length < best.length) best = d; }
  console.log(`  only ${n} (${L.length} lines):`, (best ?? L).slice(0, 5).join(' // ').slice(0, 500));
}
process.exit(oa.length || ob.length ? 1 : 0);
EOFEOF
cat > ui.mjs <<'EOFEOF'
// The level picked in Settings, by clicks: quickly to and fro, while tracks fade, in rain and dry; then rain in play.
import { args, say, start, sleep, travel } from './h.mjs';
const { map = 'sterling', picks = 'ultra,low,high,ultra', gap = '0', seed = '23', then = '', w0 = 'rain' } = args;
const s = await start(); let bad = 0;
try {
  const p = await s.open(`map=${map}&play=1&hour=22&rain=${w0 === 'rain' ? 1 : 0}&seed=${seed}`);
  await p.evaluate((w) => { const g = window.curbsideDemo; g.setCameraMode('chase'); g.setWeather(w); }, w0);
  await p.keyboard.down('KeyW'); await p.frames(25); await p.keyboard.up('KeyW');
  say('up', await p.evaluate(() => window.curbsideDemo.pipeline.tier), JSON.stringify(await p.count()));
  const pick = async (label) => {
    await p.evaluate(() => { if (!document.querySelector('[data-setting="quality"]')?.offsetParent) window.curbsideDemo.frontDoor.openPause(); });
    await p.locator('#paused button', { hasText: 'Settings' }).click({ timeout: 300000 });
    await p.locator('[data-setting="quality"] button', { hasText: new RegExp('^' + label + '$', 'i') }).first().click({ timeout: 300000 });
    const note = await p.evaluate(() => document.querySelector('[data-setting="quality"]').textContent);
    await p.locator('.ui-sheet-close:visible').first().click({ timeout: 300000 });
    say('picked', label, '|', note.slice(0, 260));
  };
  const calm = async () => { for (let i = 0; i < 900; i++) { await sleep(700); if (await p.evaluate(() => { const g = window.curbsideDemo; const e = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /resume|drive on|continue/i.test(b.textContent)); if (e) e.click(); return g.loop.isRunning && !g.pipeline.applying && !document.querySelector('[data-setting="quality"]')?.offsetParent; })) { const a = await p.count(); await p.frames(6); const b = await p.count(); if (a.async === b.async && a.shaders === b.shaders) return; } } throw new Error('never calm'); };
  const list = picks.split(','); const before = await p.count(); await p.evaluate(() => { window.GPUC.syncs.length = 0; });
  for (const l of list) { await pick(l); if (+gap) await sleep(+gap); else await calm(); say('now', await p.evaluate(() => window.curbsideDemo.pipeline.tier), JSON.stringify(await p.count()), 'errors', s.problems.length); }
  await calm();
  for (const x of await p.evaluate(() => window.GPUC.syncs)) { bad++; console.log('   sync', x.join(' | ').slice(0, 1200)); }
  say('sync pipelines over the changes', (await p.count()).sync - before.sync);
  const want = list.at(-1); const got = await p.evaluate(() => window.curbsideDemo.pipeline.tier); if (got !== want) { bad++; say('WRONG LEVEL', got, want); }
  const turn = async (name) => { for (const [h, w] of [[12, 'clear'], [12, 'rain'], [21, 'rain'], [23, 'clear'], [6, 'snow'], [18, 'rain'], [15, 'storm'], [1, 'rain']]) {
    const a = await p.count(); await p.evaluate(([h, w]) => { window.GPUC.syncs.length = 0; const g = window.curbsideDemo; g.setTime(h); g.setWeather(w); g.setLook(g.camRig.yaw + 1.3, 0.15); }, [h, w]); await p.frames(7);
    const b = await p.count(), st = await p.evaluate(() => { const g = window.curbsideDemo; return { ssr: g.pipeline.ssrStrength, on: g.pipeline.settings.ssr, wet: +g.weather.wetness.toFixed(2), snow: g.weather.snowCover, map: window.curbsidePage.map, l: window.GPUC.syncs.map((x) => x.join(' | ').slice(0, 700)) }; });
    if (b.sync !== a.sync || b.async !== a.async) bad++;
    say(name, h, w, JSON.stringify({ ...st, l: undefined, sync: b.sync - a.sync, async: b.async - a.async, errors: s.problems.length })); for (const x of st.l) console.log('   sync', x); } };
  await turn(map);
  for (const to of then.split(',').filter(Boolean)) { await travel(p, to); await calm(); say('there', to, JSON.stringify(await p.count())); await turn(to); }
  // The governor's own ladder, walked down and up by the times it is told.
  if (args.gov) {
    const g0 = await p.evaluate(() => { const g = window.curbsideDemo; g.setTime(22); g.setWeather('rain'); g.setCameraMode('chase'); return g.pipeline.governor.enabled; });
    await p.frames(6); say('governor on', g0);
    const st = () => p.evaluate(() => { const g = window.curbsideDemo, v = g.pipeline.governor, n = g.pipeline.post?.nodes ?? g.pipeline.chain?.nodes; return { level: v.level, scale: v.budget.ssrScale, game: g.pipeline.ssrStrength, fed: g.pipeline.frame?.ssrStrength, draws: g.pipeline.stats.draws, idle: n?.ssr?.idle }; });
    say('gov start', JSON.stringify(await st()));
    for (const [ms, n] of [[40, 95], [40, 95], [40, 95], [5, 600], [5, 600], [5, 600], [5, 600]]) {
      const a = await p.count();
      await p.evaluate(([ms, n]) => { const v = window.curbsideDemo.pipeline.governor; for (let i = 0; i < n; i++) v.sample({ frameMs: 16.7, gpuMs: ms }); }, [ms, n]); await p.frames(4);
      const b = await p.count(); if (b.sync !== a.sync || b.async !== a.async) bad++;
      say('told', ms, 'ms', JSON.stringify({ ...await st(), sync: b.sync - a.sync, async: b.async - a.async }));
    }
  }
} catch (e) { say('STOPPED', e.stack); s.problems.push('stopped'); }
say('PROBLEMS', s.problems.length, 'BAD', bad); await s.stop(); process.exit(s.problems.length || bad ? 1 : 0);
EOFEOF
cat > trips.mjs <<'EOFEOF'
// Memory over journeys in another order, on Ultra in the rain; settled each time.
import { args, say, start, travel } from './h.mjs';
const s = await start();
const p = await s.open('map=palmera&tier=ultra&play=1&hour=22&rain=1&seed=77');
const settle = async (n) => { await p.evaluate(() => { const d = window.curbsideDemo; d.setCameraMode('chase'); d.setTime(22); d.setWeather('rain'); }); let q = null, c; for (let i = 0; i < 14; i++) { await p.frames(30); c = await p.count(); if (q && q.tex === c.tex && q.buf === c.buf) break; q = c; } say(n, JSON.stringify(c), JSON.stringify(await p.evaluate(() => { const m = window.curbsideDemo.pipeline.renderer.info.memory, k = {}; for (const t of window.GPUC.tex.keys()) k[t.format] = (k[t.format] ?? 0) + 1; return { t: m.textures, g: m.geometries, heap: Math.round(performance.memory?.usedJSHeapSize / 1048576), k }; }))); };
try { await settle('palmera'); for (const to of (args.to ?? 'city,northridge,palmera').split(',')) { await travel(p, to); await settle(to); } } catch (e) { say('STOPPED', e.stack); s.problems.push('x'); }
say('PROBLEMS', s.problems.length); await s.stop(); process.exit(s.problems.length ? 1 : 0);
EOFEOF
cd "$OLDPWD"
git fetch -q origin main; git worktree add -q /tmp/mainsrc FETCH_HEAD; ln -s $PWD/node_modules /tmp/mainsrc/node_modules
(cd /tmp/mainsrc && node /tmp/x/shaders.mjs --cache=/tmp/vc1 --tier=phone --map=sterling --seed=12 --backend=webgl --hour=19 --out=/tmp/a.js1) || exit 3
node /tmp/x/shaders.mjs --cache=/tmp/vc2 --tier=phone --map=sterling --seed=12 --backend=webgl --hour=19 --out=/tmp/b.js1 || exit 4
node /tmp/x/cmp.mjs /tmp/a.js1 /tmp/b.js1
