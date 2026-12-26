// node drive.mjs --dist=DIR --backend=webgpu|webgl --tier=phone|high --map=city|palmera [--parts=single,near,row,far,restart,tier,travel]
// Drives the player's car with the throttle key into benches, tables and loungers, and notes every drawn frame.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const { launchGpuBrowser } = await import(resolve('scripts/headless-gpu.mjs'));
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const { dist = 'dist-curbside', backend = 'webgpu', tier = 'phone', map = 'city', out = '.' } = args;
const parts = (args.parts ?? 'single,near,row,far,restart,tier,travel').split(',');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' };
const server = createServer(async (q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { const b = await readFile(join(resolve(dist), p.endsWith('/') ? p + 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404).end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
mkdirSync(out, { recursive: true });
const t0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a), errors = [], bad = [];
const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, serviceWorkers: 'block' });
page.setDefaultTimeout(400_000);
page.on('pageerror', (e) => { errors.push(e.message); say('PAGEERROR', e.stack?.slice(0, 500)); });
page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /GPU|valid|fract|piece/i.test(m.text()))) { errors.push(m.text().slice(0, 300)); say('CONSOLE', m.type(), m.text().slice(0, 300)); } });
let shotN = 0;
const shot = async (name) => { try { const b = await page.screenshot({ type: 'jpeg', quality: 50, timeout: 120_000 }); writeFileSync(`${out}/${String(shotN++).padStart(2, '0')}-${name}.jpg.txt`, b.toString('base64').replace(/.{900}/g, '$&\n') + '\n'); } catch (e) { say('no picture', name, e.message.split('\n')[0]); } };
await page.goto(`http://127.0.0.1:${server.address().port}/index.html?play=1&view=chase&tier=${tier}&seed=17&hour=15&rain=0&map=${map}&backend=${backend}`);
await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map && window.__fresnel?.stats?.().frames > 8);
const boot = await page.evaluate(() => { const b = window.curbsideBootTimings?.[0]; return b && { total: Math.round(b.total), notes: b.notes, props: b.steps.filter((s) => /props|piece/i.test(s.step)).map((s) => [s.step, Math.round(s.ms)]) }; });
say('up', JSON.stringify(boot));
await page.addStyleTag({ content: 'body > *:not(canvas) { visibility: hidden !important } body > *:not(canvas) * { visibility: hidden !important }' });
await page.evaluate(() => {
  const H = (window.H = { rec: [], on: false, drops: [], freeze: [], frozen: false, id: -1 });
  H.d = () => window.curbsideDemo; H.sd = () => H.d().streetDamage; H.own = () => H.sd().d.own?.() ?? null;
  H.sync = () => H.d().pipeline.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length;
  H.all = () => H.d().pipeline.perf.compileLog.length;
  // Everything drawn, and what the pieces and the whole are at that frame.
  H.sample = () => { const d = H.d(), o = H.own(), p = d.playerPhys, s = o?.pieces.stats, slots = o?.pieces.slots ?? [];
    let high = 0; for (const q of slots) if (q) for (const b of q.bodies.bodies) high = Math.max(high, b.position.y);
    return { t: Math.round(performance.now()), f: d.pipeline.renderer.info.frame, draws: d.pipeline.stats.draws, tris: d.pipeline.stats.triangles, v: +Math.hypot(p.vx, p.vz).toFixed(1), hid: H.id >= 0 ? d.city.props.isHidden(H.id) : null, vis: o?.pieces.mesh.visible, obj: s?.objects, pcs: s?.pieces, awake: s?.awake, ptri: s?.triangles, high: +high.toFixed(1), flyers: H.sd().knockFx?.flyers.length, knocked: H.sd().knockedTotal, age: slots.filter(Boolean).map((q) => +q.age.toFixed(2)) }; };
  H.watchDrops = () => { const o = H.own(); if (!o || o.pieces.__w) return; o.pieces.__w = 1; const drop = o.pieces.drop.bind(o.pieces); o.pieces.drop = (i) => { const q = o.pieces.slots[i]; if (q) { const b = q.bodies.bodies[0].position, c = H.d().car.position; H.drops.push({ age: +q.age.toFixed(2), far: +Math.hypot(b.x - c.x, b.z - c.z).toFixed(1), t: Math.round(performance.now()) }); } drop(i); }; };
  let last = -1; const raf = window.requestAnimationFrame.bind(window);
  const tick = () => { raf(tick); const d = H.d(); const f = d?.pipeline?.renderer?.info?.frame; if (f === undefined || f === last || !H.on) return; last = f; const s = H.sample(); if (H.rec.length < 4000) H.rec.push(s);
    H.keep?.();
    if (H.freeze.length && s.age.length && Math.max(...s.age.slice(0, 9)) >= H.freeze[0]) { H.freeze.shift(); d.loop.stop(); H.frozen = true; } };
  raf(tick);
  // A clear way in to a prop: from `back` m before it to 6 m past it, nothing solid to a car.
  H.way = (x, z, back = 24, past = 6) => { const d = H.d(); for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a); let ok = true; for (let q = -back; ok && q <= past; q += 0.8) { const px = x + sx * q, pz = z + cz * q, r = d.collision.resolveCircle(px, pz, 1.25, ['!ped-only']); ok = !r.hit && !d.waterAt(px, pz) && d.groundAt(px, pz) === 0; if (ok && Math.abs(q) > 4) ok = !H.others.some((o) => !/beach|umbrella|cooler/.test(o.kind) && Math.hypot(o.x - px, o.z - pz) < 2); } if (ok) return { a, sx, cz }; } return null; };
  H.go = (x, z, w, back) => { const d = H.d(); if (d.onFoot) d.toggleOnFoot(); d.teleport(x - w.sx * back, z - w.cz * back, w.a); d.playerPhys.damage && (d.carDamage.health = d.carDamage.maxHealth);
    H.keep = () => { const d = H.d(), p = d.playerPhys; d.carDamage.health = d.carDamage.maxHealth; d.playerHealth && d.playerHealth.heal?.(999); for (const a of d.traffic.agents) if (!a.away && Math.hypot(a.x - p.x, a.z - p.z) < 30) d.traffic.recycleAgentNear(a, p.x, p.z, 220, 900); }; };
});
const release = () => page.evaluate(() => { H.frozen = false; H.d().loop.start(); });
const setup = async () => { const n = await page.evaluate(async () => { const m = await (await fetch(`./assets/curbside/maps/${window.curbsidePage.map}.json`)).json(); const props = H.d().city.map.props ?? m.props; H.all3 = props.map((p, i) => ({ id: i, kind: p.kind, x: p.x, z: p.z })).filter((p) => ['bench', 'cafe_table', 'beach_lounger'].includes(p.kind) && H.d().city.props.isGlbProp(p.id)); H.others = props.filter((p) => !['bench', 'cafe_table', 'beach_lounger'].includes(p.kind)); H.watchDrops(); const n = {}; H.all3.forEach((p) => (n[p.kind] = (n[p.kind] ?? 0) + 1)); return { n, limits: H.own()?.pieces.limits, placed: H.all3.length }; }); say('breakable here', JSON.stringify(n)); };
const show = (r) => `f${r.f} v${r.v} draws ${r.draws} tris ${r.tris} hidden ${r.hid} pieces ${r.vis}/${r.obj}/${r.pcs} awake ${r.awake} ptri ${r.ptri} high ${r.high} flyers ${r.flyers} age ${r.age}`;
async function hit(kind, skip, { label, freeze = [0.01, 0.35, 0.9, 2], view = 'chase', back = 24, keep = false } = {}) {
  const w = await page.evaluate(([kind, skip, back, view]) => { H.on = false; H.rec.length = 0; const d = H.d(); let n = 0; for (const p of H.all3) { if (p.kind !== kind || H.d().city.props.isHidden(p.id)) continue; if (H.all3.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < (kind === 'beach_lounger' ? 2 : 5))) continue; const w = H.way(p.x, p.z, back); if (!w || n++ < skip) continue; H.id = p.id; H.go(p.x, p.z, w, back); d.setCameraMode(view); return { ...p, a: w.a, own: !!H.own() }; } return null; }, [kind, skip, back, view]);
  if (!w) { say(`${label}: no ${kind} with a clear way`); return null; }
  await page.waitForTimeout(1500);
  await shot(`${label}-before`);
  await page.evaluate((f) => { H.freeze = f; H.frozen = false; H.c0 = [H.sync(), H.all(), H.d().pipeline.perf.sinceWarm?.().pipelines]; H.k0 = H.sd().knockedTotal; H.on = true; }, freeze);
  await page.keyboard.down('KeyW');
  for (const at of freeze) {
    const ok = await page.waitForFunction(() => H.frozen, null, { timeout: 90_000, polling: 30 }).then(() => 1, () => 0);
    if (!ok) { say(`${label}: nothing broke`, await page.evaluate(() => { const p = H.d().playerPhys; return JSON.stringify([p.x, p.z, p.vx, p.vz, H.id, H.sample()]); })); await shot(`${label}-nothing`); break; }
    await shot(`${label}-at${at}`);
    if (at >= 0.3) await page.keyboard.up('KeyW');
    await release();
  }
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(keep ? 200 : 6000);
  const r = await page.evaluate(() => { H.freeze = []; H.on = false; return { rec: H.rec.slice(), c: [H.sync() - H.c0[0], H.all() - H.c0[1], (H.d().pipeline.perf.sinceWarm?.().pipelines ?? 0) - (H.c0[2] ?? 0)], labels: H.d().pipeline.perf.compileLog.slice(H.c0[1]).map((c) => c.label ?? c.kind).slice(0, 6) }; });
  const i = r.rec.findIndex((x) => x.hid), pre = r.rec.slice(0, i), post = r.rec.slice(i), max = (l, k) => Math.max(0, ...l.map((x) => x[k]));
  say(`${label} ${kind} #${w.id} (${view}): frames ${r.rec.length}; knock at ${r.rec[i - 1]?.v} m/s; draws max before ${max(pre, 'draws')} after ${max(post, 'draws')}; triangles max before ${max(pre, 'tris')} after ${max(post, 'tris')}; highest piece ${max(post, 'high')} m; compiled in play sync/all/warm ${r.c} ${r.labels}`);
  for (const x of r.rec.slice(Math.max(0, i - 1), i + 3)) console.log('   ', show(x));
  const both = r.rec.filter((x) => x.hid && x.obj === 0 && x.t < (r.rec[i]?.t ?? 0) + 1000).length, twice = r.rec.filter((x) => !x.hid && x.obj > 0 && x.age.includes(0)).length;
  if (i < 0) bad.push(`${label}: not hidden`); if (both) bad.push(`${label}: hidden without pieces in ${both} frames`); if (twice) bad.push(`${label}: whole and pieces in ${twice} frames`); if (r.rec[i]?.flyers) bad.push(`${label}: a whole copy flies too (${r.rec[i].flyers})`);
  if (r.c[0] || r.c[2]) bad.push(`${label}: compiled in play ${r.c} ${r.labels}`);
  if (tier === 'phone' && (max(post, 'draws') > 165 || max(post, 'tris') > 310000)) bad.push(`${label}: over the phone's budget`);
  return w;
}
const kinds = map === 'palmera' ? ['beach_lounger', 'cafe_table'] : ['bench', 'cafe_table'];
try {
  await setup();
  if (parts.includes('single')) for (const k of kinds) await hit(k, 0, { label: `single-${k}` });
  if (parts.includes('near')) { await hit(kinds[0], 1, { label: 'firstperson', view: 'firstPerson', freeze: [0.01, 0.2, 0.5] }); await hit(kinds[1], 1, { label: 'overhead', view: 'overhead', freeze: [0.1, 0.8] }); await page.evaluate(() => H.d().setCameraMode('chase')); }
  if (parts.includes('row')) {
    // The way that meets the most of them in 45 m.
    const w = await page.evaluate(() => { let best = null; for (const p of H.all3.filter((p, i, l) => l.filter((q) => Math.hypot(p.x - q.x, p.z - q.z) < 40).length > 4).slice(0, 400)) for (let k = 0; k < 36; k++) { const a = (k / 36) * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a); const l = H.all3.map((q) => ({ q, at: (q.x - p.x) * sx + (q.z - p.z) * cz, off: Math.abs((q.x - p.x) * cz - (q.z - p.z) * sx) })).filter((o) => o.at >= -0.1 && o.at < 45 && o.off < 1.2); if (l.length <= (best?.n ?? 2)) continue; let ok = true; for (let q = -18; ok && q < 40; q += 1) { const r = H.d().collision.resolveCircle(p.x + sx * q, p.z + cz * q, 1.2, ['!ped-only']); ok = !r.hit && !H.d().waterAt(p.x + sx * q, p.z + cz * q); } if (ok) best = { n: l.length, x: p.x, z: p.z, a, sx, cz, id: p.id, at: l.map((o) => +o.at.toFixed(1)).sort((a, b) => a - b) }; } if (best) { H.id = best.id; H.rec.length = 0; H.drops.length = 0; H.go(best.x, best.z, best, 18); H.d().setCameraMode('chase'); H.freeze = [0.4]; H.frozen = false; H.c0 = [H.sync(), H.all()]; H.t0 = performance.now(); H.k0 = H.sd().knockedTotal; } return best; });
    if (!w) say('row: none'); else {
      await page.waitForTimeout(1200); await page.evaluate(() => (H.on = true)); await page.keyboard.down('KeyW');
      await page.waitForFunction(() => H.frozen, null, { timeout: 90_000, polling: 30 }).catch(() => say('row: nothing broke'));
      await shot('row-1'); await release(); await page.waitForTimeout(400);
      await page.waitForFunction(() => H.sd().knockedTotal - H.k0 >= 4, null, { timeout: 60_000, polling: 30 }).catch(() => {});
      await page.evaluate(() => { H.d().loop.stop(); }); await shot('row-2'); await release(); await page.waitForTimeout(5000); await page.keyboard.up('KeyW');
      const r = await page.evaluate(() => { H.on = false; return { n: H.sd().knockedTotal - H.k0, drops: H.drops, max: [Math.max(...H.rec.map((x) => x.draws)), Math.max(...H.rec.map((x) => x.tris)), Math.max(...H.rec.map((x) => x.obj))], v: H.rec.map((x) => [x.t - Math.round(H.t0), x.v, x.knocked - H.k0, x.obj, x.age]).filter((x, i, l) => !i || x[2] !== l[i - 1][2]), c: [H.sync() - H.c0[0], H.all() - H.c0[1]] }; });
      say(`row: ${w.n} in line at ${w.at} m; knocked ${r.n}; draws/tris/things max ${r.max}; compiled ${r.c}`); console.log('    knocks [ms, m/s, knocked, things lying, ages]', JSON.stringify(r.v)); console.log('    pieces taken away [age s, m from the car]', JSON.stringify(r.drops.map((d) => [d.age, d.far])));
    }
  }
  if (parts.includes('far')) {
    // The player's own heap, and a car far away that breaks two more.
    await hit(kinds[0], 2, { label: 'mine', freeze: [0.5], keep: true });
    say('far', JSON.stringify(await page.evaluate(() => { const o = H.own(), p = H.d().playerPhys, before = o.pieces.stats, n = o.pieces.limits.objects; H.drops.length = 0; const far = H.all3.filter((q) => !H.d().city.props.isHidden(q.id) && Math.hypot(q.x - p.x, q.z - p.z) > 200).slice(0, n); for (const q of far) H.sd().car({ ...p, x: q.x, z: q.z, vx: 0, vz: 9, y: 0, airborne: false }, { hurt() {}, canSnap: false, mine: false }); return { limit: n, before, farBroken: far.length, after: o.pieces.stats, taken: H.drops.slice() }; })));
    await page.waitForTimeout(700); await shot('far-after');
  }
  if (parts.includes('others')) {
    // Nobody drives by hand: the demo's driver with the police behind it. Who breaks what, and how far from the player?
    await page.evaluate(() => { const d = H.d(), o = H.own(); H.hits = []; H.d().setCameraMode('chase'); const real = o.hit.bind(o); o.hit = (props, id, kind, car) => { const lying = o.pieces.stats.objects, oldest = Math.max(-1, ...o.pieces.slots.filter(Boolean).map((s) => s.age)), did = real(props, id, kind, car), p = H.d().playerPhys; H.hits.push({ kind, mine: car === p, far: Math.round(Math.hypot(car.x - p.x, car.z - p.z)), v: Math.round(Math.hypot(car.vx, car.vz)), did, lying, oldest: +oldest.toFixed(1) }); return did; }; d.setAutoDemo(true); H.keep = () => { const d = H.d(); d.carDamage.health = d.carDamage.maxHealth; d.playerHealth?.heal?.(999); }; H.drops.length = 0; H.c0 = [H.sync(), H.all()]; H.rec.length = 0; H.on = true; });
    for (let i = 0; i < 20; i++) { await page.evaluate(() => { H.d().setHeat(5); if (H.d().ended) H.d().respawnRun('WASTED'); }); await sleep(8000); }
    const r = await page.evaluate(() => { H.on = false; H.d().setAutoDemo(false); H.d().setHeat(0); return { hits: H.hits, frames: H.rec.length, knocked: H.sd().knockedTotal, max: [Math.max(...H.rec.map((x) => x.draws)), Math.max(...H.rec.map((x) => x.tris))], c: [H.sync() - H.c0[0], H.all() - H.c0[1]], drops: H.drops }; });
    say(`others: 160 s chased by five stars, ${r.frames} frames; ${r.hits.length} broken, ${r.hits.filter((h) => !h.mine).length} not by the player; draws/tris max ${r.max}; compiled ${r.c}`); console.log('   ', JSON.stringify(r.hits)); console.log('    taken away', JSON.stringify(r.drops.map((d) => [d.age, d.far])));
  }
  if (parts.includes('restart')) {
    const w = await hit(kinds[0], 3, { label: 'restart', freeze: [0.5], keep: true });
    const a = await page.evaluate(() => ({ hid: H.d().city.props.isHidden(H.id), s: H.own().pieces.stats, away: H.sd().away.size }));
    await page.evaluate(() => { H.keep = null; H.d().triggerWasted(); }); await page.waitForTimeout(2500); await page.evaluate(() => H.d().ended && H.d().respawnRun('WASTED')); await page.waitForTimeout(2500);
    const b = await page.evaluate(() => ({ hid: H.d().city.props.isHidden(H.id), s: H.own().pieces.stats, away: H.sd().away.size, ended: H.d().ended, visible: H.own().pieces.mesh.visible }));
    say('restart', w?.id, JSON.stringify(a), '->', JSON.stringify(b)); if (b.hid || b.s.objects) bad.push('restart: not whole again'); await shot('restart-after');
  }
  if (parts.includes('tier')) {
    const to = tier === 'phone' ? 'high' : 'low';
    await hit(kinds[0], 4, { label: 'pretier', freeze: [0.5], keep: true });
    await page.evaluate(() => (H.keep = null));
    const r = await page.evaluate(async (to) => { const a = { ...H.own().pieces.limits, tier: H.d().pipeline.tier }; await H.d().applyTier(to); return { a, b: { ...H.own().pieces.limits, tier: H.d().pipeline.tier } }; }, to);
    say('tier', JSON.stringify(r)); await page.waitForTimeout(3000);
    await hit(kinds[0], 5, { label: `after-${to}`, freeze: [0.35, 4] });
  }
  if (parts.includes('traveltier')) {
    // Another picture level, picked in a town they have travelled to.
    const other = map === 'city' ? 'lowkey' : 'city', to = tier === 'phone' ? 'low' : 'medium';
    await page.evaluate((t) => void window.curbsidePage.switchMap(t), other);
    const till = Date.now() + 400_000; for (;;) { await sleep(500); const s = await page.evaluate((t) => window.curbsidePage.map === t && !window.curbsidePage.switching && !!window.curbsideDemo?.loop?.isRunning, other).catch(() => false); if (s) break; if (Date.now() > till) throw new Error('never came to ' + other); }
    await sleep(3000);
    const r = await page.evaluate(async (t) => { const t0 = performance.now(), d = H.d(), done = await Promise.race([d.applyTier(t).then(() => 'done'), new Promise((r) => setTimeout(() => r('STILL WAITING'), 240000))]); return { done, ms: Math.round(performance.now() - t0), tier: d.pipeline.tier, limits: H.own()?.pieces.limits, running: d.loop.isRunning }; }, to);
    say('level after travel', JSON.stringify(r)); if (r.done !== 'done' || !r.running) bad.push('level after travel: ' + JSON.stringify(r)); await shot('level-after-travel');
  }
  if (parts.includes('travel')) {
    const w = await hit(kinds[0], 6, { label: 'pretravel', freeze: [0.5], keep: true });
    const other = map === 'city' ? 'lowkey' : 'city';
    const mem = () => page.evaluate(() => { const m = H.d().pipeline.renderer.info.memory; return { map: window.curbsidePage.map, geometries: m.geometries, textures: m.textures, mb: Math.round((m.total ?? 0) / 1048576), attrMB: +((m.attributesSize ?? 0) / 1048576).toFixed(1) }; });
    const m = [await mem()];
    await page.evaluate(() => { H.keep = null; H.on = false; H.oldMesh = H.own().pieces.mesh; H.gone = 0; H.oldMesh.geometry.addEventListener('dispose', () => H.gone++); H.oldMesh.material.addEventListener('dispose', () => (H.gone += 10)); });
    for (const to of [other, map]) {
      await page.evaluate((to) => void window.curbsidePage.switchMap(to), to);
      const till = Date.now() + 400_000; for (;;) { await sleep(500); const s = await page.evaluate((to) => window.curbsidePage.map === to && !window.curbsidePage.switching && !!window.curbsideDemo?.loop?.isRunning, to).catch(() => false); if (s) break; if (Date.now() > till) throw new Error('never came to ' + to); } await sleep(4000); say('there:', to);
      m.push(await mem());
      if (to === other) { const g = await page.evaluate(() => ({ disposed: H.gone, parent: !!H.oldMesh.parent, here: H.own()?.pieces.stats, kinds: [...(H.own()?.kinds.keys() ?? [])] })); say('left', JSON.stringify(g)); if (g.disposed < 11 || g.parent) bad.push('travel: the old pieces were not freed'); await page.evaluate(() => (H.oldMesh = null)); }
    }
    const back = await page.evaluate((id) => ({ hid: H.d().city.props.isHidden(id), s: H.own().pieces.stats, limits: H.own().pieces.limits }), w?.id ?? 0);
    say('travel and back', JSON.stringify(m), JSON.stringify(back)); if (back.hid) bad.push('travel: still gone after coming back');
    await setup(); await hit(kinds[0], 6, { label: 'back-again', freeze: [0.35] });
  }
} catch (e) { bad.push(`stopped: ${e.stack?.slice(0, 600)}`); await shot('stopped'); }
say(`DONE ${backend} ${tier} ${map}: errors ${errors.length} ${JSON.stringify([...new Set(errors)].slice(0, 8))}`); console.log('PROBLEMS', bad.length, bad.join('\n  '));
await browser.close(); server.close(); process.exit(0);
