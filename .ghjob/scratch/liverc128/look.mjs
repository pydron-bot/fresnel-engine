import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { createServer } from 'node:http'; import { execFile } from 'node:child_process';
const which = process.argv[2], cache = new Map(), bad = new Set(), errs = [];
const get = (u) => new Promise((ok) => execFile('curl', ['-sL', '-w', '\n%{http_code} %{content_type}', 'https://deeek.org' + u], { maxBuffer: 2e8, encoding: 'buffer' }, (e, o) => { const i = o.lastIndexOf(10); const [c, ...t] = o.subarray(i + 1).toString().split(' '); ok({ code: +c || 502, type: t.join(' '), body: o.subarray(0, Math.max(0, i)) }); }));
const sv = createServer(async (q, r) => { const u = q.url; if (!cache.has(u)) cache.set(u, get(u)); const a = await cache.get(u); if (a.code >= 400) bad.add(a.code + ' ' + u); r.writeHead(a.code, { 'content-type': a.type }).end(a.body); });
await new Promise((d) => sv.listen(0, '127.0.0.1', d));
const b = await launchGpuBrowser('vulkan'), c = await b.newContext({ viewport: { width: 852, height: 393 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), page = await c.newPage();
page.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); page.on('console', (m) => (m.type() === 'error' || /keeping procedural|load failed/.test(m.text())) && errs.push(m.text().slice(0, 200)));
const B = `http://127.0.0.1:${sv.address().port}/fresnel-engine/`, t0 = Date.now(), at = () => Math.round((Date.now() - t0) / 1000) + 's';
if (which === 'curbside') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=city', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length, null, { timeout: 240000 }); console.log('booted', at());
  await page.evaluate(() => { window.curbsideDemo.setAutoDemo?.(true); }); const p0 = await page.evaluate(() => ({ x: curbsideDemo.car?.x, z: curbsideDemo.car?.z })); await page.waitForTimeout(8000);
  console.log(at(), JSON.stringify(p0), JSON.stringify(await page.evaluate(() => { const p = curbsideDemo.pipeline; return { x: curbsideDemo.car?.x, z: curbsideDemo.car?.z, draws: p.stats.draws, tris: p.stats.triangles, compiledInPlay: p.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length }; })));
} else if (which === 'beside') {
  const workers = []; page.on('worker', (w) => workers.push(w.url().split('/').pop()));
  await page.goto(B + 'curbside/?tier=phone&play=1&map=sterling&shaderWorkers=sure', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 300000 }); console.log('booted', at(), workers.join(' '));
  await page.waitForTimeout(4000); const shot = (await page.screenshot({ type: 'png', path: '/tmp/beside.png' })).toString('base64');
  console.log('picture', JSON.stringify(await page.evaluate(async (t) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + t)).blob()), c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let dark = 0, sum = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; sum += v; if (v < 24) dark++; } return { mean: Math.round(sum / (d.length / 4) / 3), darkShare: +(dark / (d.length / 4)).toFixed(2), webgpu: !!curbsideDemo.pipeline.isWebGPU }; }, shot)));
} else if (which === 'visit') {
  await page.goto(B + 'curbside-city/index.html?tier=phone&backend=webgl&play=1&map=sterling&visit=1', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideDemo?.scene?.getObjectByName('visitors'), null, { timeout: 380000 }); console.log('visitors there', at());
  const spot = () => page.evaluate(() => curbsideDemo.scene.getObjectByName('visitors').children.map((g) => g.position.toArray().map((v) => +v.toFixed(2))));
  console.log(JSON.stringify(await spot())); await page.waitForTimeout(6000); console.log(JSON.stringify(await spot()));
} else if (which === 'worker') {
  await page.goto(B + 'curbside-city/index.html?tier=phone&backend=webgl&play=1&map=sterling&visit=1&me=worker', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideDemo?.scene?.getObjectByName('visitors') && document.body.dataset.scene === 'play', null, { timeout: 380000 }); console.log('worker page there', at());
  console.log(await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /visitors\//.test(r.name)).map((r) => r.name.split('/').pop()).join(' ')));
} else if (which === 'ultra') {
  await page.goto(B + 'curbside/?play=1&map=city&tier=high', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 300000 }); console.log('booted on high', at());
  console.log('to ultra', JSON.stringify(await page.evaluate(async () => { await curbsideDemo.applyTier('ultra'); return { tier: curbsideDemo.pipeline.tier, webgpu: curbsideDemo.pipeline.isWebGPU, steps: Object.fromEntries(Object.entries(curbsideDemo.tierStepMs).map(([k, v]) => [k, Math.round(v)])) }; })), at());
} else if (which === 'skyway') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=palmera&view=chase&smoke', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 300000 }); console.log('palmera booted', at());
  await page.evaluate(async () => { const d = curbsideDemo; d.setTime(13); d.teleport(14, -542, Math.PI / 2); d.setLook(Math.PI * 1.5, 0.14); d.camRig.snap(); await new Promise((r) => setTimeout(r, 6000)); });
  const shares = []; for (let i = 0; i < 4; i++) { const shot = (await page.screenshot({ type: 'png' })).toString('base64');
    shares.push(await page.evaluate(async (t) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + t)).blob()), k = im.width / innerWidth, c = new OffscreenCanvas(70, 27), g = c.getContext('2d'); g.drawImage(im, 300 * k, 195 * k, 70 * k, 27 * k, 0, 0, 70, 27); const d = g.getImageData(0, 0, 70, 27).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] - d[i] > 25) n++; return +(n / 1890).toFixed(2); }, shot)); await page.waitForTimeout(1500); }
  console.log('sea seen through the road, share of the patch ahead (1 with the hole):', shares.join(' '));
} else if (which === 'quality') {
  await page.goto(B + 'curbside/?play=1&map=city&backend=webgl&tier=high&hour=21', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 380000 }); console.log('booted on high', at());
  await page.waitForTimeout(6000);
  console.log(JSON.stringify(await page.evaluate(() => { const p = curbsideDemo.pipeline; return { tier: p.tier, draws: p.stats.draws, tris: p.stats.triangles, flares: !!curbsideDemo.scene.getObjectByProperty('isLensFlares', true) || [...(function* w(o) { yield o; for (const c of o.children) yield* w(c); })(curbsideDemo.scene)].filter((o) => /flare/i.test(o.name)).map((o) => o.name) }; })));
} else if (which === 'door') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=city&smoke', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 240000 }); console.log('booted', at());
  await page.evaluate(() => curbsideDemo.curbsideAssetsReady);
  for (const what of ['first', 'second', 'third', 'fourth']) {
    const was = await page.evaluate(() => curbsideDemo.onFoot);
    await page.keyboard.press('KeyE');
    console.log(what, was ? 'gets in' : 'gets out', JSON.stringify(await page.evaluate(async () => { const steps = new Set(); let door = 0, n = 0; const t = performance.now(); while (performance.now() - t < 9000) { await new Promise(requestAnimationFrame); n++; const c = curbsideDemo.playerBody.cars; steps.add(c.step); if (c.door.mesh.visible) door++; } return { frames: n, doorSeen: door, steps: [...steps], onFoot: curbsideDemo.onFoot, doorNow: curbsideDemo.playerBody.cars.door.mesh.visible }; })), at());
  }
  console.log('draws', await page.evaluate(() => { const p = curbsideDemo.pipeline; return JSON.stringify({ draws: p.stats.draws, tris: p.stats.triangles, compiled: p.perf.warm ? p.perf.sinceWarm().pipelines : null }); }));
} else if (which === 'bridges') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=palmera', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 300000 }); console.log('palmera booted', at());
  for (const [name, x, z, h] of [['bay', 230, 236, Math.PI], ['bay2', 214.5, 0, 0], ['canal', 116, -52, Math.PI / 2], ['canal2', 110, 51.5, -Math.PI / 2]])
    console.log(name, JSON.stringify(await page.evaluate(async ([x, z, h]) => { const d = window.curbsideDemo; d.teleport(x, z, h); let sank = null; for (let i = 0; i < 45; i++) { await new Promise(requestAnimationFrame); if (sank === null && [...document.querySelectorAll('body *')].some((e) => !e.children.length && /is sinking/.test(e.textContent))) sank = i; } return { sank, x: d.car?.x, z: d.car?.z }; }, [x, z, h])), at());
} else if (which === 'pick') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=city', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 240000 }); console.log('city booted', at()); const t = Date.now();
  await page.evaluate(() => void window.curbsidePage.switchMap('palmera'));
  await page.waitForFunction(() => window.curbsidePage?.map === 'palmera' && !window.curbsidePage.switching && window.curbsideDemo?.loop?.isRunning, null, { timeout: 200000, polling: 250 }); console.log('palmera from the map after', Math.round((Date.now() - t) / 1000) + 's, compiled in play', await page.evaluate(() => { const p = curbsideDemo.pipeline.perf; return p.warm ? p.sinceWarm().pipelines : null; }));
} else if (which === 'break') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=palmera&view=chase&hour=15&rain=0', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 300000 }); console.log('palmera booted', at());
  await page.waitForFunction(() => curbsideDemo.streetDamage.d.own?.(), null, { timeout: 60000 }).catch(() => console.log('no pieces prepared'));
  const target = await page.evaluate(async () => {
    const d = curbsideDemo, m = await (await fetch('./assets/curbside/maps/palmera.json')).json(), all = (d.city.map.props ?? m.props).map((p, id) => ({ id, kind: p.kind, x: p.x, z: p.z }));
    for (const p of all) if (p.kind === 'beach_lounger' && d.city.props.isGlbProp(p.id)) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a); let ok = true;
      for (let q = -22; ok && q <= 6; q += 0.8) { const x = p.x + sx * q, z = p.z + cz * q; ok = !d.collision.resolveCircle(x, z, 1.25, ['!ped-only']).hit && !d.waterAt(x, z); }
      if (ok) { if (d.onFoot) d.toggleOnFoot(); d.teleport(p.x - sx * 20, p.z - cz * 20, a); return p; } } return null; });
  console.log('drives at', JSON.stringify(target)); await page.keyboard.down('KeyW');
  const hit = await page.waitForFunction((id) => curbsideDemo.city.props.isHidden(id), target.id, { timeout: 100000, polling: 50 }).then(() => 1, () => 0); await page.waitForTimeout(1200); await page.keyboard.up('KeyW');
  console.log('hit', hit, at(), JSON.stringify(await page.evaluate(() => { const s = curbsideDemo.streetDamage.d.own?.()?.pieces.stats, p = curbsideDemo.pipeline; return { things: s?.objects, pieces: s?.pieces, draws: p.stats.draws, tris: p.stats.triangles, compiled: p.perf.warm ? p.perf.sinceWarm().pipelines : null }; })));
} else if (which === 'level') {
  await page.goto(B + 'curbside/?tier=phone&backend=webgl&play=1&map=city', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 240000 }); console.log('city booted', at());
  await page.evaluate(() => void window.curbsidePage.switchMap('palmera'));
  await page.waitForFunction(() => window.curbsidePage?.map === 'palmera' && !window.curbsidePage.switching && window.curbsideDemo?.loop?.isRunning, null, { timeout: 200000, polling: 250 }); console.log('in palmera', at());
  const t = Date.now(); await page.evaluate(() => { window.levelDone = 0; Promise.resolve(curbsideDemo.applyTier('low')).then(() => (window.levelDone = 1)); });
  const ok = await page.waitForFunction(() => window.levelDone && curbsideDemo.loop.isRunning && curbsideDemo.pipeline.tier === 'low', null, { timeout: 160000, polling: 250 }).then(() => 1, () => 0);
  const f = () => page.evaluate(() => curbsideDemo.pipeline.renderer.info.frame), f0 = await f(); await page.waitForTimeout(4000); console.log('low after travelling:', ok ? 'done' : 'STUCK', Math.round((Date.now() - t) / 1000) + 's, frames in 4 s', (await f()) - f0);
} else if (which === 'fracture') {
  await page.goto(B + 'features/fracture/index.html?tier=phone&backend=webgl', { waitUntil: 'load', timeout: 90000 }); await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 8, null, { timeout: 90000 });
  await page.keyboard.press('KeyB'); await page.waitForTimeout(6000); console.log(at(), JSON.stringify(await page.evaluate(() => window.__fresnel.stats())).slice(0, 500));
} else if (/^(features\/(planet|scans|flocks|fur|faces|baked-light|liquids|open-water|buildings|ground-tracks|lens-light)|first-game)/.test(which)) {
  await page.goto(B + which, { waitUntil: 'commit', timeout: 60000 });
  const ok = await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 4, null, { timeout: 120000, polling: 500 }).then(() => 'draws', () => 'DOES NOT DRAW');
  console.log(at(), which, ok, JSON.stringify(await page.evaluate(() => window.__fresnel?.stats?.() ?? null)).slice(0, 500));
} else if (which === 'night') {
  await page.goto(B + 'night-drive/index.html?view=chase&backend=webgl', { waitUntil: 'commit' });
  await page.waitForFunction(() => (globalThis.__nightDriveFrames ?? 0) >= 5, null, { timeout: 240000 }); console.log('driving', at());
  const say = () => page.evaluate(() => document.getElementById('mph').textContent + ' | ' + document.getElementById('exitline').textContent + ' | ' + document.getElementById('stats').textContent + ' | ' + 'menu ' + (document.getElementById('menu').hidden ? 'folded' : 'open') + ' | vehicles ' + globalThis.__nightDriveTelemetry.activeVehicles);
  console.log(await say()); await page.evaluate(() => document.getElementById('menuBtn').click()); console.log(await say()); await page.evaluate(() => globalThis.__nightDriveJump(250000)); await page.waitForTimeout(8000); console.log(at(), await say());
  console.log('exit 84', await page.evaluate(() => globalThis.__nightDriveEnterLot('84-wb', false))); await page.waitForTimeout(5000); console.log(await say());
} else { await page.goto(B + which, { waitUntil: 'load', timeout: 60000 }); await page.waitForTimeout(5000); console.log(at(), await page.title(), '|', (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 400)); }
await page.screenshot({ path: which.replace(/\W+/g, '_') + '.png', timeout: 60000 }); console.log(which, 'errors', errs, 'missing', [...bad]); await b.close(); process.exit(0);
