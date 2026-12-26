// Review: what a phone's frame costs, on a real phone's own start (an iPhone's user agent, no ?tier).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const R = process.env.ROOT ?? process.cwd();
const { preview } = await import(pathToFileURL(`${R}/node_modules/vite/dist/node/index.js`));
const { devices } = await import(pathToFileURL(`${R}/node_modules/playwright/index.mjs`));
const { launchGpuBrowser } = await import(pathToFileURL(`${R}/scripts/headless-gpu.mjs`));
const a = Object.fromEntries(process.argv.slice(2).map((x) => { const [k, ...v] = x.replace(/^--/, '').split('='); return [k, v.join('=') || '1']; }));
const { dist, label = dist, map = 'city', backend = 'webgl', scenes = 'cost' } = a;
const server = await preview({ root: resolve(dist, '..'), configFile: false, build: { outDir: resolve(dist) }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const say = (n, v) => console.log(`${label} ${map} ${backend} | ${n} | ${typeof v === 'string' ? v : JSON.stringify(v)}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const small = scenes === 'leak';
  const ctx = await browser.newContext({ userAgent: devices['iPhone 15 Pro'].userAgent, viewport: small ? { width: 426, height: 196 } : { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: small ? 1 : 3, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => say('ERROR', e.message.slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ReadPixels/.test(m.text())) say('console', m.text().slice(0, 300)); });
  const got = [];
  page.on('response', async (r) => { const u = new URL(r.url()); if (!/^http/.test(u.protocol)) return; const b = await r.body().catch(() => null); got.push([u.pathname.replace(/-[\w-]{8}(?=\.\w+$)/, ''), b?.length ?? 0]); });
  await page.addInitScript(() => {
    let state = 1;
    Math.random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    window.__seed = (n) => { state = Math.imul(n, 2654435761) | 0; };
    window.__drop = false; window.__raw = { draws: 0 };
    const drop = (p, names) => { for (const n of names) if (p?.[n]) { const f = p[n]; p[n] = function (...x) { window.__raw.draws++; if (!window.__drop) return f.apply(this, x); }; } };
    drop(window.WebGL2RenderingContext?.prototype, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']);
    drop(window.GPURenderPassEncoder?.prototype, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']);
    window.__stored = []; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { const t = performance.now(); set.call(this, k, v); window.__stored.push([k, Math.round(t), v.length]); };
  });
  const t0 = Date.now();
  await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?play=1&view=chase&seed=17&hour=${a.hour ?? 22}&rain=0&pace=fixed&map=${map}&backend=${backend}`, { timeout: 180000 });
  await page.waitForFunction(() => window.curbsideDemo?.glbModelsLoaded, null, { timeout: 500000 });
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  await page.waitForFunction(() => window.curbsideDemo.loop.isRunning && window.__fresnel.stats().frames > 5, null, { timeout: 500000 });
  const ev = (f, x) => page.evaluate(f, x), cdp = await ctx.newCDPSession(page);
  say('start', await ev(() => { const { pipeline: p } = window.curbsideDemo, c = p.renderer.domElement; return { tier: p.tier, canvas: [c.width, c.height], governor: p.governor.enabled, target: p.governor.targetMs, timestamps: !!p.renderer.backend.trackTimestamp, shadow: [window.curbsideDemo.sky.sun.shadow.mapSize.x, window.curbsideDemo.sky.shadowAhead ?? 0], motionBlur: p.settings.motionBlur, movers: !!p.postNodes?.movers, bloom: p.settings.bloom, compiledPrograms: p.perf.totals.programs, pipelines: p.perf.totals.pipelines, nodeBuilds: p.perf.totals.nodeBuilds, inPlay: p.perf.sinceWarm?.pipelines ?? null, mem: Object.fromEntries(Object.entries(p.renderer.info.memory).map(([k, v]) => [k, v])) }; }));
  const js = got.filter(([u]) => /\.(js|css)$/.test(u));
  say('downloads', { files: got.length, kb: Math.round(got.reduce((s, [, n]) => s + n, 0) / 1024), jsKb: +(js.reduce((s, [, n]) => s + n, 0) / 1024).toFixed(1) });
  if (a.list) say('files', got.map(([u, n]) => `${u} ${n}`).sort().join('\n'));

  const setUp = () => ev(() => {
    const d = window.curbsideDemo; d.loop.stop(); d.playerHealth.invulnerable = true;
    const p = d.pipeline, S = window.S = { t: performance.now() + 50, log: [] };
    let passes = 0; const be = p.renderer.backend, begin = be.beginRender.bind(be); be.beginRender = (c) => { passes++; return begin(c); };
    let up = 0; const upd = be.updateAttribute.bind(be); be.updateAttribute = (at) => { up += at.array?.byteLength ?? 0; return upd(at); };
    const render = p.render.bind(p); let drawMs = 0;
    p.render = (...x) => { const t = performance.now(); render(...x); drawMs = performance.now() - t; };
    const T = p.perf.totals;
    S.late = () => d.curbsideFx.system.active;
    S.frames = 0; S.step = (keep, tag) => { S.frames++;
      p.renderer._nodes.nodeFrame.update(); passes = up = 0; const pipes = T.pipelines, t = performance.now(), r0 = window.__raw.draws;
      d.loop.step((S.t += 1000 / 60));
      const ms = performance.now() - t, s = p.stats, f = d.flares?.lens;
      if (keep) S.log.push({ tag, ms, drawMs, draws: s.draws, tris: s.triangles, raw: window.__raw.draws - r0, passes, up, late: S.late() ? 1 : 0, on: f?.active ? 1 : 0, quads: f?.drawn ?? 0, cover: f?.coverage ?? 0, pipes: T.pipelines - pipes });
    };
    S.tell = () => { const L = S.log.splice(0); const q = (k, x) => { const v = L.map((l) => l[k]).sort((m, n) => m - n); return v[Math.floor(x * (v.length - 1))]; }, m = (k) => L.reduce((s, l) => s + l[k], 0) / Math.max(1, L.length);
      return { n: L.length, jsMed: +q('ms', 0.5).toFixed(2), jsMean: +m('ms').toFixed(3), js95: +q('ms', 0.95).toFixed(2), drawJs: +m('drawMs').toFixed(3), draws: +m('draws').toFixed(1), drawsMax: q('draws', 1), trisK: +(m('tris') / 1000).toFixed(1), trisMaxK: +(q('tris', 1) / 1000).toFixed(1), raw: +m('raw').toFixed(1), rawMax: q('raw', 1), passes: +m('passes').toFixed(2), upKb: +(m('up') / 1024).toFixed(1), lateShare: +m('late').toFixed(3), flareShare: +m('on').toFixed(3), quads: +m('quads').toFixed(1), quadsMax: q('quads', 1), coverMax: +q('cover', 1).toFixed(3), pipes: L.reduce((s, l) => s + l.pipes, 0) }; };
  });
  const HOURS = [['noon', 12.5, 'clear'], ['lowsun', 18.3, 'clear'], ['night', 22, 'clear'], ['rainnight', 22, 'rain']];
  if (scenes.includes('cost')) {
    await setUp();
    await ev(() => { window.__drop = true; });
    for (const [name, hour, weather] of HOURS) {
      const n = await ev(async ([hour, weather]) => {
        const d = window.curbsideDemo, S = window.S; window.__seed(5);
        d.setCameraMode('chase'); d.setTime(hour); d.setWeather(weather); if (weather === 'rain') d.weather.wetness = 1;
        for (let i = 0; i < 60; i++) S.step(false);
        const cars = d.traffic.agents.filter((c) => c.occupied && !c.parked && !c.wrecked && !c.away).map((c) => { const q = c.sim ?? c, y = q.yaw ?? q.heading; return [q.x + Math.sin(y) * 26 + Math.cos(y) * 3.2, q.z + Math.cos(y) * 26 - Math.sin(y) * 3.2, y + Math.PI]; });
        const spots = []; for (let i = 0; i < 12 && cars.length; i++) spots.push(cars[Math.floor((i * cars.length) / 12)]);
        let k = 0; S.spots = spots;
        for (const s of spots) { d.teleport(...s); d.camRig.snap?.(); for (let i = 0; i < 8; i++) S.step(false); for (let i = 0; i < 45; i++) { S.step(true, name); if (k++ % 20 === 0) await new Promise((r) => setTimeout(r)); } }
        return spots.length;
      }, [hour, weather]);
      say(`cost ${name} (${n} spots)`, await ev(() => window.S.tell()));
      // The same frames with the flares off and on, in blocks of 20, so that everything else is alike.
      if (!a.noab && await ev(() => !!window.curbsideDemo.flares)) {
        for (const on of [1, 0]) await ev((on) => { window.S['ab' + on] = []; }, on);
        await ev(async () => { const d = window.curbsideDemo, S = window.S; for (let r = 0; r < 16; r++) for (const on of r % 2 ? [1, 0] : [0, 1]) { d.teleport(...S.spots[(r >> 1) % S.spots.length]); d.flares.strength = on; for (let i = 0; i < 4; i++) S.step(false); for (let i = 0; i < 20; i++) S.step(true); S['ab' + on].push(...S.log.splice(0)); await new Promise((q) => setTimeout(q)); } d.flares.strength = 1; });
        for (const on of [1, 0]) say(`ab ${name} flares ${on}`, await ev((on) => { window.S.log = window.S['ab' + on]; return window.S.tell(); }, on));
        // The flares' own sums, a frame.
        say(`own ${name}`, await ev(() => { const d = window.curbsideDemo, S = window.S, f = d.flares, l = f.lens; const spent = {}; const undo = []; const w = (o, k, n) => { const had = Object.hasOwn(o, k), g = o[k]; o[k] = function (...x) { const t = performance.now(); const r = g.apply(this, x); spent[n] = (spent[n] ?? 0) + performance.now() - t; return r; }; undo.push(() => { if (had) o[k] = g; else delete o[k]; }); };
          w(f, 'car', 'car'); w(f, 'siren', 'siren'); w(f, 'street', 'street'); w(f, 'boat', 'boat'); w(l, 'update', 'update'); w(l, 'beforeDraw', 'strip');
          let n = 0; for (const s of S.spots.slice(0, 6)) { d.teleport(...s); for (let i = 0; i < 60; i++, n++) S.step(false); } undo.forEach((u) => u());
          return Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, `${(v / n * 1000).toFixed(1)} us`])); }));
      }
    }
    say('stored in play', await ev(() => { const q = window.__stored.filter(([k]) => /quality/.test(k)); return { frames: window.S.frames, writes: q.length, last: localStorage.getItem('curbside.quality') }; }));
  }
  if (scenes.includes('fill')) {
    if (!(await ev(() => !!window.S))) await setUp();
    for (const [name, hour, weather] of HOURS.slice(1)) {
      say(`fill ${name}`, await ev(async ([hour, weather]) => {
        const d = window.curbsideDemo, S = window.S, p = d.pipeline, r = p.renderer; window.__drop = true; window.__seed(5);
        d.setCameraMode('chase'); d.setTime(hour); d.setWeather(weather); if (weather === 'rain') d.weather.wetness = 1; for (let i = 0; i < 60; i++) S.step(false);
        const cars = d.traffic.agents.filter((c) => c.occupied && !c.parked && !c.wrecked && !c.away);
        // Where the most of the picture is covered.
        let best = { cover: -1 };
        const tries = hour < 20 ? Array.from({ length: 10 }, (_, i) => { const l = d.sky.skyState.lightDir, c = cars[Math.floor((i * cars.length) / 10)], q = c.sim ?? c; return [q.x + 4, q.z + 4, Math.atan2(l[0], l[2])]; }) : cars.slice(0, 14).map((c) => { const q = c.sim ?? c, y = q.yaw ?? q.heading; return [q.x + Math.sin(y) * 14 + Math.cos(y) * 3.2, q.z + Math.cos(y) * 14 - Math.sin(y) * 3.2, y + Math.PI]; });
        for (const s of tries) { d.teleport(...s); d.camRig.snap?.(); for (let i = 0; i < 12; i++) { S.step(false); const c = d.flares?.lens.coverage ?? 0; if (c > best.cover) best = { cover: c, at: s, i }; } }
        d.teleport(...best.at); d.camRig.snap?.(); for (let i = 0; i <= best.i; i++) S.step(false);
        window.__drop = false;
        const done = async () => { if (r.backend.device) await r.backend.device.queue.onSubmittedWorkDone(); else { const g = r.backend.gl; g.finish(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); } };
        const time = async () => { r._nodes.nodeFrame.update(); const t = performance.now(); p.render(0); await done(); return performance.now() - t; };
        const med = (v) => +v.sort((m, n) => m - n)[v.length >> 1].toFixed(1);
        const lens = d.flares?.lens, out = { cover: lens && +lens.coverage.toFixed(3), quads: lens?.drawn, late: S.late() };
        const on = [], off = []; const n = lens?.count, g = lens?.geometry.instanceCount;
        for (let i = 0; i < 3; i++) await time();
        for (let i = 0; i < 14; i++) { if (lens) { lens.count = n; lens.geometry.instanceCount = g; lens.mesh.visible = n > 0; } on.push(await time()); if (lens) { lens.count = 0; lens.geometry.instanceCount = 0; lens.mesh.visible = false; } off.push(await time()); }
        return { ...out, frameMs: med(on), withoutMs: med(off), lateWithout: S.late() };
      }, [hour, weather]));
    }
  }
  if (scenes === 'leak') {
    const look = async (what) => { for (let i = 0; i < 4; i++) { await cdp.send('HeapProfiler.collectGarbage'); await wait(400); } const mb = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576); say(what, { heapMB: mb, held: await ev(() => Object.fromEntries((window.__old ?? []).map(([n, r]) => [n, !!r.deref()]))), flaresOn: await ev(() => window.curbsideDemo.flares?.lens.active ?? null), mem: await ev(() => { const m = window.curbsideDemo.pipeline.renderer.info.memory; return { g: m.geometries, t: m.textures, mb: Math.round((m.total ?? 0) / 1048576) }; }) }); };
    await ev(() => { window.__drop = true; window.__ahead = () => { const d = window.curbsideDemo, f = d.flares; if (!f) return; const c = d.camera, v = c.position.clone(), sun = Object.getPrototypeOf(f).sun; f.sun = function () { c.getWorldDirection(v); sun.call(this, [v.x, v.y, v.z], { r: 1, g: 1, b: 1 }, 0, 0); }; }; });
    await wait(8000); await look('city, night');
    const go = async (to, quiet) => {
      await ev(() => { const d = window.curbsideDemo; window.__old ??= []; const n = window.curbsidePage.map; window.__old.push([`${n} scene`, new WeakRef(d.scene)], [`${n} sky`, new WeakRef(d.sky)]); });
      // Always something glaring in the picture that is left: a light straight ahead.
      await ev(() => window.__ahead());
      await wait(3000); say(`leaving ${await ev(() => window.curbsidePage.map)}`, { flares: await ev(() => window.curbsideDemo.flares?.lens.active ?? null) });
      await ev((to) => void window.curbsidePage.switchMap(to), to);
      const tick = setInterval(() => void ev(() => ({ map: window.curbsidePage?.map, sw: window.curbsidePage?.switching, run: window.curbsideDemo?.loop?.isRunning, next: window.curbsidePage?.next && { s: window.curbsidePage.next.state, p: window.curbsidePage.next.progress } })).then((v) => a.tick && say('tick', v)).catch(() => {}), 15000);
      await page.waitForFunction((to) => window.curbsidePage.map === to && !window.curbsidePage.switching && window.curbsideDemo.loop.isRunning, to, { timeout: 600000, polling: 20 }).finally(() => clearInterval(tick));
      if (quiet) await ev(() => { const d = window.curbsideDemo; d.setCameraMode('overhead'); if (d.flares) d.flares.strength = 0; });
      await wait(25000);
    };
    await go('lowkey', true); await look('lowkey, from above (no flare drawn yet)');
    await wait(20000); await look('the same, 20 s on');
    await ev(() => { const d = window.curbsideDemo; if (d.flares) d.flares.strength = 1; d.setCameraMode('chase'); window.__ahead(); });
    await wait(6000); await look('lowkey, a flare drawn');
  }
  if (scenes.includes('hold')) {
    // Another level chosen on the phone, with the thumb on the picture meanwhile.
    await ev(() => { const H = window.H = { log: [], most: 0, touches: [], black: 0 }; const see = () => { const n = document.querySelectorAll('[data-curbside-hold],[data-fresnel-hold]').length; if (n !== H.now) H.log.push([Math.round(performance.now()), H.now = n]); requestAnimationFrame(see); }; see(); for (const t of ['pointerdown', 'pointerup']) window.addEventListener(t, (e) => H.touches.push([t, e.target.id || e.target.className || e.target.tagName]), true); });
    const under = () => ev(() => { const at = (x, y) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}#${e.id}.${String(e.className).slice(0, 40)}` : null; }; const w = innerWidth, h = innerHeight, out = []; for (const x of [0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95]) for (const y of [0.1, 0.35, 0.6, 0.85]) out.push(at(x * w, y * h)); return out; });
    const before = await under();
    for (const t of ['low', 'phone']) {
      const doing = ev((t) => { const s = performance.now(); return window.curbsideDemo.applyTier(t).then(() => Math.round(performance.now() - s)); }, t);
      await page.waitForFunction(() => window.H.now > 0, null, { timeout: 60000 }).catch(() => say('hold', 'never seen'));
      const during = await under(); const n0 = await ev(() => window.H.touches.length);
      await page.touchscreen.tap(126, 235); await page.touchscreen.tap(720, 235);
      say(`hold to ${t}`, { sameUnderFinger: during.every((x, i) => x === before[i]), differs: during.map((x, i) => x === before[i] ? null : `${before[i]} -> ${x}`).filter(Boolean).slice(0, 5), touches: await ev((n) => window.H.touches.slice(n), n0), tookMs: await doing });
      await wait(3000); say(`after ${t}`, await ev(() => ({ holds: document.querySelectorAll('[data-curbside-hold],[data-fresnel-hold]').length, log: window.H.log, tier: window.curbsideDemo.pipeline.tier, governor: window.curbsideDemo.pipeline.governor.enabled, scale: window.curbsideDemo.pipeline.governor.budget.renderScale, mem: window.curbsideDemo.pipeline.renderer.info.memory.textures })));
    }
  }
  say('took', `${Math.round((Date.now() - t0) / 1000)} s`);
} catch (e) { say('FAILED', String(e.stack ?? e).slice(0, 900)); process.exitCode = 1; } finally { await browser.close(); await server.close(); }
