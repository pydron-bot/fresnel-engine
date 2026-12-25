// node play.mjs --backend=webgpu --tier=high --what=mission,night,wake --out=DIR [--map=city]
import { mkdirSync } from 'node:fs';
import { serve } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/run.mjs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { held, holdStill, reseed } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/still.mjs';
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
function png(file, { data, width: w, height: h }) {
  const src = Buffer.from(data, 'base64'), raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0, o = 0; y < h; y++) { raw[o++] = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; raw[o++] = src[i]; raw[o++] = src[i + 1]; raw[o++] = src[i + 2]; } }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const a = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
const backend = a.backend ?? 'webgpu', tier = a.tier ?? 'high', map = a.map ?? 'city', out = a.out, what = (a.what ?? 'mission').split(',');
mkdirSync(out, { recursive: true });
const phone = tier === 'phone';
const W = phone ? 780 : 560, H = phone ? 360 : 315;
const srv = await serve('/home/runner/work/fresnel-engine/fresnel-engine/dist-demo');
const browser = await launchGpuBrowser();
const t0 = Date.now(), log = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...x);
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, serviceWorkers: 'block', ...(phone ? { hasTouch: true } : {}) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => log('PAGEERROR', e.message.slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /TSL|shader|WebGPU|valid/i.test(m.text()))) log(m.type(), m.text().slice(0, 300)); });
  await holdStill(page, { ready: () => window.__fresnel?.stats?.().frames >= 1 });
  await page.goto(`${srv.url}curbside-city/index.html?map=${map}&tier=${tier}&play=1${what.includes('mission') || what.includes('leave') ? '&mission=lightsout' : ''}${backend === 'webgl' ? '&backend=webgl&webgl' : ''}${a.query ? '&' + a.query : ''}`);
  await held(page);
  await reseed(page);
  log('ready', JSON.stringify(await page.evaluate(() => window.__fresnel.stats())).slice(0, 200));
  const step = async (n, ms = 50) => { for (let l = n; l > 0; l -= 10) await page.evaluate(([k, t]) => window.__still.step(k, t), [Math.min(10, l), ms]); };
  const compiled = () => page.evaluate(() => window.curbsideDemo.pipeline.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).length);
  const c0 = await compiled();
  let nc = c0;
  const shot = async (name) => {
    const p = await page.evaluate(([w]) => window.__still.step(1, 16, w), [W]);
    png(`${out}/${name}.png`, p);
    if (a.hud) await page.screenshot({ path: `${out}/${name}-hud.png` }).catch((e) => log('noshot', e.message.slice(0, 80)));
    const s = await page.evaluate(() => {
      const g = window.curbsideDemo, st = g.pipeline.stats, l = g.lightsOut, h = g.headlights;
      return { be: g.pipeline.backendName, draws: st.draws, tris: st.triangles, hour: +g.clock.hour.toFixed(2), glow: +g.worldLight.cityGlow.value.toFixed(2), phase: l?.phase, goal: l?.snapshot().goal, t: l?.snapshot().timeLeft && Math.round(l.snapshot().timeLeft), slots: h?.slots.slots.filter((x) => x.strength * x.weight > 0.01).length, high: h?.high };
    });
    const c = await compiled();
    log(name, JSON.stringify(s), c > nc ? 'COMPILED ' + (c - nc) + ' ' + JSON.stringify(await page.evaluate((n) => window.curbsideDemo.pipeline.perf.compileLog.filter((c) => c.kind === 'render' && !c.async).slice(-n).map((c) => c.label), c - nc)) : '');
    nc = c;
  };
  const pose = (o) => page.evaluate(({ x, z, heading, hour, weather, cam }) => {
    const g = window.curbsideDemo;
    g.setHeat(0);
    if (weather) g.setWeather(weather);
    if (hour !== undefined) g.setTime(hour);
    if (g.onFoot) g.toggleOnFoot();
    g.setCameraMode(cam ?? 'chase');
    if (x !== undefined) { g.teleport(x, z, heading); g.setLook(heading + Math.PI, 0.1); g.camRig.snap(); }
  }, o);
  if (what.includes('night')) {
    await pose({ x: -4, z: 48, heading: Math.PI, hour: 22, weather: 'clear' }); await step(20); await shot('night-street');
    await page.evaluate(() => window.curbsideDemo.setAutoDemo(true)); await step(60); await shot('night-drive');
    await pose({ x: -4, z: 48, heading: Math.PI, hour: 21, weather: 'rain' }); await step(60); await shot('night-wet');
    await page.evaluate(() => window.curbsideDemo.setAutoDemo(false));
    await pose({ x: -4, z: 48, heading: Math.PI, hour: 14, weather: 'clear' }); await step(20); await shot('day');
  }
  const ff = (sec) => page.evaluate((sec) => { const g = window.curbsideDemo; for (let t = 0; t < sec; t += 0.1) { g.powerGrid.step(0.1); g.lightsOut.step(0.1, g.playerPhys.x, g.playerPhys.z); } }, sec);
  const F = phone ? 1 : 0.4, st = (n, ms) => step(Math.max(2, Math.round(n * F)), ms);
  if (what.includes('mission')) {
    await st(20); await pose({ x: -4, z: 48, heading: Math.PI, weather: 'clear' }); await st(10); await page.evaluate(() => window.curbsideDemo.clock.slewTo(23.25, 0.1)); await st(6); await shot('m01-failing');
    await ff(5); await st(4); await shot('m02-failing2'); await ff(8); await st(4); await shot('m03-dark-street');
    await page.evaluate(() => { const g = window.curbsideDemo; while (g.lightsOut.phase === 'failing') g.lightsOut.step(0.1, g.playerPhys.x, g.playerPhys.z); });
    await st(6); await shot('m04-chase');
    for (let i = 0; i < 2; i++) {
      const v = await page.evaluate(() => { const v = window.curbsideDemo.crewVan.car; return v && { x: v.x, z: v.z, yaw: v.yaw, speed: v.speed, kind: v.archetype, hp: v.hp }; });
      log('van', JSON.stringify(v));
      if (!v) break;
      await pose({ x: v.x - Math.sin(v.yaw) * 13, z: v.z - Math.cos(v.yaw) * 13, heading: v.yaw });
      await st(5); await shot('m05-van' + i); await st(40);
    }
    await page.evaluate(() => { const v = window.curbsideDemo.crewVan.car; if (v) v.hp = v.maxHp * 0.3; });
    await st(5); await shot('m06-stopped');
    await pose({ x: -4, z: 20, heading: Math.PI }); await page.evaluate(() => window.curbsideDemo.setAutoDemo(true)); await st(40); await shot('m07-dark-drive'); await st(20); await shot('m07-dark-drive2'); await page.evaluate(() => window.curbsideDemo.setAutoDemo(false));
    await pose({ cam: 'overhead' }); await st(20); await shot('m08-dark-overhead'); await pose({ cam: 'chase' });
    await page.evaluate(() => window.curbsideDemo.toggleOnFoot()); await st(10); await shot('m08-on-foot'); await pose({});
    for (let i = 0; i < 6; i++) {
      const t = await page.evaluate(() => window.curbsideDemo.lightsOut.snapshot().target);
      if (!t) break;
      const at = await page.evaluate(() => { const g = window.curbsideDemo, t = g.lightsOut.snapshot().target; let b = null; for (const n of g.graph.nodes) { const d = Math.hypot(n.x - t.x, n.z - t.z); if (!b || d < b.d) b = { d, x: n.x, z: n.z }; } return b; });
      log('substation', i, JSON.stringify(t), 'nearest junction', JSON.stringify(at), 'on road', await page.evaluate((t) => window.curbsideDemo.graph.onRoad?.(t.x, t.z), t));
      await pose({ x: at.x, z: at.z, heading: Math.atan2(t.x - at.x, t.z - at.z) || 0 }); await st(3); await shot('m09-sub' + i + '-near');
      await pose({ x: t.x, z: t.z, heading: Math.atan2(t.x - at.x, t.z - at.z) || 0 }); await st(3); await shot('m10-sub' + i + '-on'); if (i < 4) await ff(1);
    }
    await ff(2); await st(4); await shot('m11-finale'); await page.evaluate(() => { const g = window.curbsideDemo; for (let i = 0; i < 60; i++) g.powerGrid.step(0.1); }); await st(10); await shot('m12-finale2'); await st(120); await shot('m13-over'); await st(60); await shot('m14-after');
    log('end', JSON.stringify(await page.evaluate(() => { const g = window.curbsideDemo; return { phase: g.lightsOut.phase, exit: g.lightsOut.lastExit, dark: g.powerGrid.isBlackout, dialog: document.body.innerText.includes('MISSION PASSED') || document.body.innerText.includes('Mission passed') }; })));
  }
  if (what.includes('leave')) {
    // In the middle of the job, off to another place by the menu; and back. Real time: loading has its own.
    await step(10); await page.evaluate(() => { const g = window.curbsideDemo; for (let i = 0; i < 260; i++) { g.powerGrid.step(0.1); g.lightsOut.step(0.1, g.playerPhys.x, g.playerPhys.z); } });
    await step(6); await shot('leave0');
    for (const to of ['lowkey', 'city', 'palmera']) {
      const was = await page.evaluate(() => { const g = window.curbsideDemo; if (g.lightsOut && !g.lightsOut.active) g.lightsOut.start(); return { phase: g.lightsOut?.phase, glow: g.worldLight.cityGlow.value }; });
      await page.evaluate((to) => { void window.curbsidePage.switchMap(to); }, to);
      for (let n = 0; n < 4000; n++) { await step(1); if (await page.evaluate((to) => window.curbsidePage.map === to && window.curbsideDemo.pipeline.stats.draws > 0 && !document.querySelector('.curbside-fatal') && window.__fresnel.stats().frames > 3, to)) break; }
      await page.evaluate(() => window.curbsideDemo.setTime(23)); await step(10); await shot('leave-' + to);
      const now = await page.evaluate(() => { const g = window.curbsideDemo; return { map: window.curbsidePage.map, glow: g.worldLight.cityGlow.value, grid: g.worldLight.powerGridOn.value, phase: g.lightsOut?.phase ?? 'none', env: g.scene.environmentIntensity, speed: g.clock.speed }; });
      log('was', JSON.stringify(was), 'now', JSON.stringify(now), now.glow === 1 && now.grid === 0 ? 'OK' : 'WRONG');
      nc = await compiled();
    }
  }
  if (what.includes('wake')) {
    const shore = await page.evaluate(() => {
      const g = window.curbsideDemo, q = g.waterQuery, b = g.city.bounds; let best = null;
      const grad = (x, z) => { const e = 2, gx = q.shore(x + e, z) - q.shore(x - e, z), gz = q.shore(x, z + e) - q.shore(x, z - e), l = Math.hypot(gx, gz) || 1; return [gx / l, gz / l]; };
      // The longest stretch of open beach: walk along the waterline from many points.
      for (let x = b.minX - 60; x <= b.maxX + 60; x += 20) for (let z = b.minZ - 60; z <= b.maxZ + 60; z += 20) {
        const s = q.shore(x, z); if (s > 0 || s < -5) continue;
        let px = x, pz = z, n = 0;
        for (; n < 60; n++) { const [gx, gz] = grad(px, pz); px += -gz * 2 + gx * (-1.2 - q.shore(px, pz)) * 0.2; pz += gx * 2 + gz * (-1.2 - q.shore(px, pz)) * 0.2; if (Math.abs(q.shore(px, pz) + 1.2) > 2 || g.collision?.blocked?.(px, pz, 2)) break; }
        if (!best || n > best.n) { const [gx, gz] = grad(x, z); best = { n, x, z, heading: Math.atan2(-gz, gx) }; }
      }
      return best;
    });
    log('shore', JSON.stringify(shore));
    const hold = (kmh, along) => page.evaluate(([v, along]) => { const g = window.curbsideDemo, q = g.waterQuery; window.__still.redraw = v === null ? null : () => { const p = g.playerPhys; if (along) { const e = 2, gx = q.shore(p.x + e, p.z) - q.shore(p.x - e, p.z), gz = q.shore(p.x, p.z + e) - q.shore(p.x, p.z - e), l = Math.hypot(gx, gz) || 1, off = Math.max(-0.4, Math.min(0.4, (-1.6 - q.shore(p.x, p.z)) * 0.15)); p.heading = Math.atan2(-gz / l + gx / l * off, gx / l + gz / l * off); g.setLook(p.heading + Math.PI + 0.35, 0.22); } p.speed = v / 3.6; p.vx = Math.sin(p.heading) * v / 3.6; p.vz = Math.cos(p.heading) * v / 3.6; }; }, [kmh, along]);
    for (const [name, hour] of [['day', 13.5], ['night', 23]]) {
      await pose({ x: shore.x, z: shore.z, heading: shore.heading, hour, weather: 'clear' });
      await hold(10, true); await step(phone ? 30 : 10, 33); await shot(name + '-walk');
      await hold(60, true); await step(phone ? 45 : 22, 33); await shot(name + '-60a'); await step(8, 33); await shot(name + '-60b');
      await hold(null); await step(10, 33); await shot(name + '-after');
    }
  }
  if (what.includes('puddle')) {
    for (const [name, hour] of [['day', 13.5], ['night', 23]]) {
      await pose({ x: -4, z: 200, heading: Math.PI, hour, weather: 'rain' }); await step(phone ? 90 : 30, 50);
      await pose({ x: -4, z: 200, heading: Math.PI });
      await page.evaluate(() => { const p = window.curbsideDemo.playerPhys; window.__still.redraw = () => { p.speed = 15; p.vx = Math.sin(p.heading) * 15; p.vz = Math.cos(p.heading) * 15; }; });
      for (let i = 0; i < 3; i++) { await step(12, 33); await shot('puddle-' + name + i); }
      await page.evaluate(() => { window.__still.redraw = null; });
    }
  }
  log('compiled in play', (await compiled()) - c0);
} finally { await browser.close(); await srv.close(); }
