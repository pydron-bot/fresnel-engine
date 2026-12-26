import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const R = process.env.ROOT ?? process.cwd();
const { preview } = await import(pathToFileURL(`${R}/node_modules/vite/dist/node/index.js`));
const { launchGpuBrowser } = await import(pathToFileURL(`${R}/scripts/headless-gpu.mjs`));
const a = Object.fromEntries(process.argv.slice(2).map((x) => x.replace(/^--/, '').split('=')));
const { dist, label = dist, map = 'city', backend = 'webgl', tier = 'phone', scenes = 'js', slow = '4' } = a;
const server = await preview({ root: resolve(dist, '..'), configFile: false, build: { outDir: resolve(dist) }, preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const say = (n, v) => console.log(`${label} ${map} ${backend} ${tier} | ${n} | ${typeof v === 'string' ? v : JSON.stringify(v)}`);
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  page.on('pageerror', (e) => say('ERROR', e.message.slice(0, 400)));
  await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?play=1&smoke&view=chase&tier=${tier}&seed=17&hour=13&rain=0&pace=fixed&map=${map}&backend=${backend}`, { timeout: 180000 });
  await page.waitForFunction(() => window.curbsideDemo?.glbModelsLoaded, null, { timeout: 500000 });
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  await page.waitForFunction(() => window.__fresnel.stats().frames > 5, null, { timeout: 500000 });
  await page.evaluate(() => {
    const d = window.curbsideDemo; d.loop.stop(); d.playerHealth.invulnerable = true;
    const S = window.S = { t: performance.now() + 50, draw: false, log: [], what: '' };
    const draw = d.pipeline.render.bind(d.pipeline), T = d.pipeline.perf.totals;
    d.pipeline.render = (dt, sun) => {
      if (!S.draw) return;
      const t = performance.now(), n = T.nodeBuilds, p = T.pipelines, b = T.buffers, g = T.programs, c = T.compileMs; draw(dt, sun);
      const s = window.__fresnel.stats(); S.drawn.push({ what: S.what, ms: +(performance.now() - t).toFixed(1), nodes: T.nodeBuilds - n, pipes: T.pipelines - p, prog: T.programs - g, compile: +(T.compileMs - c).toFixed(1), draws: s.draws, tris: s.triangles });
    };
    S.drawn = [];
    S.step = (n, what) => { S.what = what; const h = performance.memory; for (let i = 0; i < n; i++) { const m = h.usedJSHeapSize, t = performance.now(); d.loop.step((S.t += 1000 / 60)); S.log.push([performance.now() - t, h.usedJSHeapSize - m, what, i]); } };
    S.tell = () => { const L = S.log.splice(0), v = L.map((x) => x[0]).sort((p, q) => p - q), at = (q) => +v[Math.floor(q * (v.length - 1))].toFixed(2); const g = L.map((x) => x[1]).filter((x) => x >= 0); return { n: L.length, median: at(0.5), p90: at(0.9), p99: at(0.99), mean: +(v.reduce((p, q) => p + q, 0) / v.length).toFixed(2), kbFrame: +(g.reduce((p, q) => p + q, 0) / g.length / 1024).toFixed(1), worst: [...L].sort((p, q) => q[0] - p[0]).slice(0, 6).map((x) => `${x[0].toFixed(1)} ms ${x[2]} #${x[3]}`) }; };
  });
  const ev = (f, x) => page.evaluate(f, x), cdp = await page.context().newCDPSession(page);
  if (slow !== '1') await cdp.send('Emulation.setCPUThrottlingRate', { rate: +slow });
  for (const s of scenes.split(',')) {
    if (s === 'js') for (let round = 0; round < 2; round++) {
      await ev(() => { const d = window.curbsideDemo; if (!d.onFoot) d.toggleOnFoot(); window.S.step(240, 'settle'); window.S.log.length = 0; window.gc?.(); });
      await ev(() => window.S.step(900, 'street')); say(`js ${round} street`, await ev(() => window.S.tell()));
      await ev(() => { const d = window.curbsideDemo, S = window.S; for (const arch of ['sedan', 'van', 'taxi', 'police', 'bus', 'sports']) { if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle(arch); S.step(20, `${arch} sit`); d.toggleOnFoot(true); S.step(70, `${arch} out`); d.toggleOnFoot(true); S.step(90, `${arch} in`); } });
      say(`js ${round} cars`, await ev(() => window.S.tell()));
      const stolen = await ev(() => { const d = window.curbsideDemo, S = window.S; let n = 0, thrown = 0; if (!d.onFoot) d.toggleOnFoot(); S.step(60, 'out'); S.log.length = 0;
        for (let k = 0; k < 14; k++) { const p = d.player.position, list = d.traffic.agents.filter((g) => !g.away && !g.parked && g.occupied && !g.wrecked && !/bike|scooter|atv/.test(g.archetype)); if (!list.length) break;
          list.sort((u, v) => Math.hypot(u.x - p.x, u.z - p.z) - Math.hypot(v.x - p.x, v.z - p.z)); const g = list[0]; d.player.position.set(g.x + Math.cos(g.yaw) * 2.4, 0, g.z - Math.sin(g.yaw) * 2.4); d.player.resetInterpolation(); S.step(12, `beside`); 
          d.toggleOnFoot(true); if (!d.onFoot) n++; S.step(1, `steal ${g.archetype}`); if (d.carExits) thrown += d.walkers.filter((w) => w.way).length; S.step(100, 'stolen'); if (!d.onFoot) d.toggleOnFoot(true); S.step(50, 'out of it'); }
        return { n, thrown }; });
      say(`js ${round} steal`, { ...stolen, ...(await ev(() => window.S.tell())) });
      await ev(() => { const d = window.curbsideDemo; if (!d.onFoot) d.toggleOnFoot(); d.simulateCrossingWanted(3); window.S.step(900, 'chase'); }); say(`js ${round} chase`, { ...(await ev(() => window.S.tell())), officers: await ev(() => window.curbsideDemo.policeForce.officers.filter((o) => o.active).length), ended: await ev(() => window.curbsideDemo.ended) });
      await ev(() => { const d = window.curbsideDemo; if (!d.ended) d.startArrest(); window.S.step(300, 'held'); }); say(`js ${round} held`, await ev(() => window.S.tell()));
      await ev(() => { const d = window.curbsideDemo; if (d.ended) d.respawnRun('BUSTED'); window.S.step(60, 'again'); window.S.log.length = 0; });
    }
    if (s === 'draw') {
      const go = (n, what) => ev(([n, what]) => { const S = window.S; S.draw = true; S.step(n, what); S.draw = false; }, [n, what]);
      const tell = async (what) => { const v = await ev(() => window.S.drawn.splice(0)); const sum = (k) => v.reduce((p, q) => p + q[k], 0); say(`draw ${what}`, { n: v.length, medianMs: v.map((x) => x.ms).sort((p, q) => p - q)[v.length >> 1], worst: Math.max(...v.map((x) => x.ms)), nodes: sum('nodes'), pipes: sum('pipes'), prog: sum('prog'), compileMs: +sum('compile').toFixed(1), draws: Math.max(...v.map((x) => x.draws)), tris: Math.max(...v.map((x) => x.tris)), built: v.filter((x) => x.nodes).map((x) => `${x.what}: ${x.nodes} nodes ${x.pipes} pipes ${x.compile} ms`) }); };
      await go(6, 'settle'); await tell('settle');
      for (const arch of ['sedan', 'van', 'police', 'sports', 'police_suv']) {
        await ev((arch) => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle(arch); }, arch); await go(4, `${arch} sit`); await tell(`${arch} sits`);
        await ev(() => window.curbsideDemo.toggleOnFoot(true)); await go(12, `${arch} out`); await tell(`${arch} door`);
        await ev(() => { window.S.step(60, ''); });
      }
      await ev(() => { const d = window.curbsideDemo; if (!d.onFoot) d.toggleOnFoot(); d.simulateCrossingWanted(3); });
      let seen = 0;
      for (let i = 0; i < 60 && seen < 3; i++) { const open = await ev(() => { window.S.step(10, ''); const d = window.curbsideDemo; return d.crew ? d.crew.officers.filter((o) => o.way).length : d.policeForce.officers.filter((o) => o.active).length; }); if (open) { seen++; await go(6, 'police'); } }
      if (seen) await tell('police get out');
    }
    if (s === 'frames') {
      // Every frame drawn, one a picture; which doors are drawn in it, and what is built for them.
      const go = (n, what) => ev(async ([n, what]) => { const S = window.S, d = window.curbsideDemo; for (let i = 0; i < n; i++) { S.draw = true; const k = S.drawn.length; S.step(1, what); S.draw = false; const r = S.drawn[k]; if (r) { r.doors = 0; d.scene.traverseVisible((o) => { if (o.name === 'car-door') r.doors++; }); } await new Promise((q) => requestAnimationFrame(q)); } }, [n, what]);
      const tell = async (what) => { const v = (await ev(() => window.S.drawn.splice(0))).filter((x) => x.draws > 20), sum = (k) => v.reduce((p, q) => p + q[k], 0), first = v.findIndex((x) => x.doors); say(`frames ${what}`, { full: v.length, withDoor: v.filter((x) => x.doors).length, mostDoors: Math.max(0, ...v.map((x) => x.doors)), medianMs: v.map((x) => x.ms).sort((p, q) => p - q)[v.length >> 1], firstDoorMs: first < 0 ? null : v[first].ms, nodes: sum('nodes'), pipes: sum('pipes'), prog: sum('prog'), draws: Math.max(...v.map((x) => x.draws)), tris: Math.max(...v.map((x) => x.tris)), built: v.filter((x) => x.nodes || x.pipes).map((x) => `${x.what}: ${x.nodes} nodes ${x.pipes} pipes ${x.compile} ms, doors ${x.doors}`) }); };
      await go(10, 'settle'); await tell('settle');
      for (const arch of ['sedan', 'van', 'police', 'sports', 'police_suv', 'bus']) {
        await ev((arch) => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle(arch); }, arch); await go(5, `${arch} sit`); await tell(`${arch} sits`);
        await ev(() => window.curbsideDemo.toggleOnFoot(true)); await go(12, `${arch} out`); await tell(`${arch} door`);
        await ev(() => { window.S.step(60, ''); });
      }
      await ev(() => { const d = window.curbsideDemo; if (!d.onFoot) d.toggleOnFoot(); d.simulateCrossingWanted(3); });
      let seen = 0;
      for (let i = 0; i < 90 && seen < 4; i++) { const open = await ev(() => { window.S.step(6, ''); const d = window.curbsideDemo; return d.crew ? d.crew.officers.filter((o) => o.way).length : d.policeForce.officers.filter((o) => o.active).length; }); if (open) { seen++; await go(8, 'police'); } }
      await tell('police get out');
    }
    if (s === 'alloc') {
      const sample = async (what, frames, before) => {
        if (before) await ev(before);
        await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage');
        await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
        await ev(([n, w]) => window.S.step(n, w), [frames, what]);
        const { profile } = await cdp.send('HeapProfiler.stopSampling');
        const by = new Map(); let all = 0;
        const walk = (n) => { const k = `${n.callFrame.functionName || '?'}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`; by.set(k, (by.get(k) ?? 0) + n.selfSize); all += n.selfSize; for (const c of n.children) walk(c); };
        walk(profile.head);
        say(`alloc ${what}`, { kbFrame: +(all / frames / 1024).toFixed(1), top: [...by].sort((p, q) => q[1] - p[1]).slice(0, 12).map(([k, v]) => `${k} ${(v / frames / 1024).toFixed(2)}`) });
      };
      for (let round = 0; round < 2; round++) {
        await sample('street on foot', 600, () => { const d = window.curbsideDemo; if (!d.onFoot) d.toggleOnFoot(); window.S.step(400, ''); });
        await sample('chase on foot', 600, () => { window.curbsideDemo.simulateCrossingWanted(3); window.S.step(200, ''); });
      }
    }
    if (s === 'bust') for (const inCar of [false, true]) {
      const r = await ev((inCar) => { const d = window.curbsideDemo, S = window.S, out = [];
        for (let k = 0; k < 12; k++) {
          if (d.ended) d.respawnRun('BUSTED'); d.playerHealth.invulnerable = true;
          if (inCar === d.onFoot) d.toggleOnFoot(); S.step(120, ''); d.simulateCrossingWanted(3);
          let n = 0, first = -1; while (n < 1500 && !d.ended) { S.step(1, ''); n++; if (first < 0 && d.policeForce.officers.some((o) => o.active)) first = n; }
          out.push(`${d.ended ? n : '-'}/${first}`); if (!d.ended) { d.startArrest(); } S.step(260, '');
        }
        return out; }, inCar);
      say(`bust ${inCar ? 'in the car' : 'on foot'}: frames until busted / until the first officer is out`, r.join(' '));
    }
    if (s === 'stuck') {
      const see = () => ev(() => { const d = window.curbsideDemo, c = d.playerBody.cars, m = c.door.mesh; return { step: c.step, angle: +c.door.angle.toFixed(2), doorSeen: m.visible && !!m.parent, onPlayersCar: !!m.parent && m.parent === c.at, onFoot: d.onFoot, bodySeen: d.playerBody.model.visible, bodyFromPlayer: +Math.hypot(d.playerBody.character.x - d.player.renderPosition.x, d.playerBody.character.z - d.player.renderPosition.z).toFixed(1) }; });
      await ev(() => { const d = window.curbsideDemo; if (d.onFoot) d.toggleOnFoot(); d.applyArchetypeVehicle('sedan'); window.S.step(30, ''); d.toggleOnFoot(true); window.S.step(8, ''); }); say('stuck: getting out', await see());
      await ev(() => { window.curbsideDemo.setCameraMode('firstPerson'); window.S.step(300, ''); }); say('stuck: 5 s in first person', await see());
      await ev(() => { const d = window.curbsideDemo; d.toggleOnFoot(true); window.S.step(200, ''); }); say('stuck: in the car again, 3 s', await see());
      await ev(() => { const d = window.curbsideDemo; d.setCameraMode('chase'); window.S.step(600, ''); }); say('stuck: chase view, driving 10 s', await see());
      await ev(() => { const d = window.curbsideDemo; d.toggleOnFoot(true); window.S.step(120, ''); }); say('stuck: out again, 2 s', await see());
    }
  }
} catch (e) { say('FAILED', e.message.slice(0, 600)); process.exitCode = 1; } finally { await browser.close(); await server.close(); }
