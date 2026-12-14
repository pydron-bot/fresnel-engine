#!/usr/bin/env node
/**
 * Curbside: does every hostile kind hurt the player? (v6.6.1; run after `npm run build:demo`)
 *
 *   node scripts/hostiles.mjs [--port=4201] [--only=gang,police]
 *
 * Opens Curbside City headless (SwiftShader WebGPU), holds the drawn frames (`curbsideDemo.loop.stop()`) and runs the
 * fixed-step sim directly (`curbsideDemo.fastForward`, SwiftShader draws far too slowly to play in real time). The
 * player is in god mode (hits still land through `PlayerHealth.hurt`, which is counted). For each hostile kind it
 * provokes them the way play does and fails unless the player is hit (a mugger: three times) within the time allowed:
 *  - a sidewalk fighter and an armed civilian punched by the player (fists),
 *  - a gang hangout turned hostile (respect below the line), approached on foot,
 *  - a mugger with a temper, punched mid-run,
 *  - a road-rager catching the player stopped in the car (dragged out) and on foot,
 *  - police officers on foot at 2★, the helicopter's door gunner at 5★.
 * Exit code 1 on any failure.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? 'true']; }));
const port = Number(args.port ?? 4201);
const only = args.only ? String(args.only).split(',') : null;

/** Each scenario: set up in the page (returns a note), then hit within `within` s of sim time. */
const SCENARIOS = [
  {
    name: 'sidewalk fighter (punched)',
    within: 8,
    setup: (temper) => {
      const d = globalThis.curbsideDemo;
      if (!d.onFoot) d.toggleOnFoot();
      d.fastForward(0.5);
      const pp = d.player.position;
      let best = null;
      let bd = Infinity;
      for (const p of d.crowd.pedestrians) {
        if (p.mode !== 'walk' || p.sceneLocked || p.gangId || p.hp < 100 || globalThis.__used?.has(p.id)) continue;
        const dd = Math.hypot(p.x - pp.x, p.z - pp.z);
        if (dd < bd) { bd = dd; best = p; }
      }
      (globalThis.__used ??= new Set()).add(best.id);
      best.temper = temper;
      // Walk up behind them and punch.
      const px = best.x - Math.sin(best.yaw) * 1.0;
      const pz = best.z - Math.cos(best.yaw) * 1.0;
      d.player.position.set(px, 0, pz);
      d.player.yaw = Math.atan2(best.x - px, best.z - pz);
      d.player.resetInterpolation();
      d.selectWeaponSlot(0);
      d.fireOnce();
      d.fastForward(0.1);
      return `ped ${best.id} ${bd.toFixed(1)} m off, then ${best.mode}`;
    },
    arg: 'fighter',
  },
  { name: 'armed civilian (punched)', within: 8, arg: 'armed', setupFrom: 'sidewalk fighter (punched)' },
  {
    name: 'gang hangout (hostile)',
    within: 8,
    setup: () => {
      const d = globalThis.curbsideDemo;
      if (!d.onFoot) d.toggleOnFoot();
      const h = d.gangDirector.hangouts[0];
      d.teleport(h.x + 30, h.z);
      d.fastForward(0.5);
      d.gangDirector.respect.set(h.gang.id, -60);
      d.teleport(h.x + 14, h.z);
      return h.id;
    },
    cleanup: () => {
      const d = globalThis.curbsideDemo;
      for (const g of d.gangDirector.gangs) d.gangDirector.respect.set(g.id, 0);
      d.teleport(d.spawn.x, d.spawn.z);
    },
  },
  {
    name: 'mugger with a temper (punched mid-run)',
    within: 8,
    // They stand and fight (a punch every second), not one punch while the scene still runs them off.
    hits: 3,
    setup: () => {
      const d = globalThis.curbsideDemo;
      if (!d.onFoot) d.toggleOnFoot();
      const lc = d.livingCity;
      const rand = lc.rand.bind(lc);
      let sc = null;
      // A mugging now (the scene picks a pavement 16-40 m off: try a few spots along the way).
      for (let tries = 0; tries < 12 && !sc; tries++) {
        lc.activeScenes.length = 0;
        lc.nextAmbientTimer = 0;
        let n = 0;
        lc.rand = () => (n++ === 1 ? 0.1 : rand());
        d.fastForward(0.05);
        lc.rand = rand;
        sc = lc.activeScenes.find((s) => s.kind === 'mugging') ?? null;
        if (!sc) d.teleport(d.player.position.x + 25, d.player.position.z);
      }
      if (!sc) return 'no mugging started';
      const m = d.crowd.pedestrians[sc.pedIds[0]];
      m.temper = 'fighter';
      d.fastForward(0.5);
      // Catch up with them: right behind, facing them.
      const px = m.x - Math.sin(m.yaw) * 0.9;
      const pz = m.z - Math.cos(m.yaw) * 0.9;
      d.player.position.set(px, 0, pz);
      d.player.yaw = m.yaw;
      d.player.resetInterpolation();
      d.selectWeaponSlot(0);
      d.fireOnce();
      return `mugger ${m.id}`;
    },
  },
  {
    name: 'road-rager (player stopped in the car)',
    within: 25,
    arg: false,
    setup: (onFoot) => {
      const d = globalThis.curbsideDemo;
      if (d.onFoot) d.toggleOnFoot();
      d.fastForward(0.5);
      if (onFoot) { d.toggleOnFoot(); d.fastForward(0.3); }
      const at = onFoot ? d.player.position : d.car.position;
      let best = null;
      let bd = Infinity;
      for (const a of d.traffic.agents) {
        if (a.isPolice || a.parked || !a.occupied || a.wrecked || /bike|scooter/.test(a.archetype)) continue;
        const dd = Math.hypot(a.x - at.x, a.z - at.z);
        if (dd > 20 && dd < bd) { bd = dd; best = a; }
      }
      best.trait = 'hothead';
      best.rageTimer = 12;
      // The rager's rolls: goes for the door, and fights (the original's odds for a hothead: 90%, 80%).
      d.rageDoor.rand = () => 0.05;
      return `${best.archetype} ${bd.toFixed(0)} m off`;
    },
  },
  { name: 'road-rager (player on foot)', within: 25, arg: true, setupFrom: 'road-rager (player stopped in the car)' },
  {
    name: 'police on foot (2★)',
    within: 30,
    setup: () => {
      const d = globalThis.curbsideDemo;
      if (!d.onFoot) d.toggleOnFoot();
      // 2★ orders (1:1 original): officers shoot an armed or running suspect, and cuff an unarmed one standing still.
      for (let i = 0; i < 8 && d.weapons.current.id !== 'pistol'; i++) d.selectWeaponSlot(i);
      d.setHeat(2.5);
      return `heat 2.5, holding ${d.weapons.current.id}`;
    },
  },
  {
    name: 'helicopter door gunner (5★)',
    within: 30,
    // Officers on foot shoot too: keep them off so only the gunner can land a hit (and nobody busts the player).
    each: () => { for (const o of globalThis.curbsideDemo.policeForce.officers) o.active = false; },
    setup: () => {
      const d = globalThis.curbsideDemo;
      if (!d.onFoot) d.toggleOnFoot();
      d.setHeat(5.5);
      return 'heat 5.5';
    },
  },
].filter((s) => !only || only.some((o) => s.name.includes(o)));

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
const stopPreview = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
}
if (!ready) {
  console.error('vite preview did not start (run `npm run build:demo` first)');
  stopPreview();
  process.exit(1);
}

let failures = 0;
const b = await launchGpuBrowser('vulkan');
try {
  const page = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  await page.goto(`http://localhost:${port}/curbside-city/index.html?map=city&tier=phone&hour=12&rain=0`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => (globalThis.__fresnel?.stats?.().frames ?? 0) >= 2, null, { timeout: 240000, polling: 1000 });
  await page.evaluate(() => globalThis.curbsideDemo.curbsideAssetsReady);
  await page.mouse.click(320, 200);
  await page.evaluate(() => {
    const d = globalThis.curbsideDemo;
    d.setAutoDemo(false);
    d.loop.stop();
    d.playerHealth.invulnerable = true;
    // Nobody gets busted mid-run (a punch is assault: heat, police, an arrest that would end the run).
    d.curbsideBustMeter.step = () => false;
    const h = d.playerHealth;
    const hurt = h.hurt.bind(h);
    globalThis.__hits = 0;
    h.hurt = (a) => { globalThis.__hits++; return hurt(a); };
  });
  for (const sc of SCENARIOS) {
    const from = sc.setupFrom ? SCENARIOS.find((s) => s.name === sc.setupFrom) ?? null : sc;
    const setup = sc.setup ?? from?.setup;
    // A clean slate: nobody hostile, no heat, no officers, no rager on the way.
    await page.evaluate(() => {
      const d = globalThis.curbsideDemo;
      d.setHeat(0);
      for (const p of d.crowd.pedestrians) if (p.mode === 'fight' || p.mode === 'shoot') d.crowd.resumeWalking(p);
      d.rageDoor.run = null;
      d.rageDoor.rand = Math.random;
      d.fastForward(0.2);
      globalThis.__hits = 0;
    });
    const note = await page.evaluate(`(${setup.toString()})(${JSON.stringify(sc.arg ?? null)})`);
    let t = 0;
    let hits = 0;
    const need = sc.hits ?? 1;
    while (t < sc.within && hits < need) {
      hits = await page.evaluate(`(() => { const d = globalThis.curbsideDemo; for (let i = 0; i < 4; i++) { (${(sc.each ?? (() => {})).toString()})(); d.fastForward(0.25); } return globalThis.__hits; })()`);
      t += 1;
    }
    if (sc.cleanup) await page.evaluate(`(${sc.cleanup.toString()})()`);
    const ok = hits >= need;
    if (!ok) failures++;
    const state = await page.evaluate(() => { const d = globalThis.curbsideDemo; return { ended: d.ended, onFoot: d.onFoot, stars: d.wantedDirector.stars, hostile: d.crowd.pedestrians.filter((p) => p.mode === 'fight' || p.mode === 'shoot').length, officers: d.policeForce.officers.filter((o) => o.active).map((o) => o.mode).join(','), heli: d.policeForce.heli.active }; });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${sc.name}: ${hits} hit(s) in ${t} s (${note}) ${ok ? '' : JSON.stringify(state)}`);
  }
  if (errors.length) {
    failures++;
    console.log('page errors:', errors.slice(0, 5));
  }
} finally {
  await b.close();
  stopPreview();
}
console.log(failures ? `${failures} failure(s)` : 'every hostile kind hurts the player');
process.exit(failures ? 1 : 0);
