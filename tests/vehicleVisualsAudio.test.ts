/**
 * Curbside Phase 3 (v6.4.0) against the original run headlessly (`tests/fixtures/curbsideCarVisualsAudio1to1.json`,
 * from `render/fxMotion.ts`, `fxCarBody.ts`, `fxDriving.ts`, `carNeon.ts`, `vehicleBatch.ts`, `trafficLook.ts`,
 * `northridgeLook.ts`, `audio/carSound.ts` and `systems/score.ts` bundled and stepped through the same scripts):
 * springs, the body (accel lean, impacts, blasts, landing, teleport), all 25 engines' gearboxes, squeal / road /
 * wind, underglow rolls and odds, light trails, skid amounts, drift tints, the stitched skid ribbon, drift points,
 * render-side light tracking, every lit quad (headlight cones, flares, tails, trails, smears, light bars, underglow,
 * indicators, hazards, the plough's beacon). And the new node materials (glow batch, ground ribbons, steered wheel
 * normals) compile on both backends.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Spring, CarBodyMotion, applyCarBody, carBodyPose } from '../src/vfx/carBody';
import { EngineModel, squealAmount, roadAmount, windAmount, GEARS, SHIFT_TIME, CRANK_TIME, crunchAmount, describeCarSound, createCarSound } from '../src/audio/carSound';
import { skidAmount, driftTint, SkidTrail, DriftMeter, crashScuff, sprayRate, tyreSmokeRate } from '../src/vfx/drivingFx';
import {
  carDimsOf,
  createCarLightTrack,
  drawCarLights,
  drawHazards,
  drawIndicator,
  drawPloughBeacon,
  drawUnderglow,
  hazardsLit,
  indicatorLit,
  alarmLit,
  pickUnderglow,
  trackCarLights,
  trailLength,
  UNDERGLOW_COLOURS,
} from '../src/vfx/carLights';
import { GlowSprites, GLOW } from '../src/vfx/glowSprites';
import { GroundRibbons, RIBBON, type RibbonSink } from '../src/vfx/groundRibbons';
import { buildTaggedArchetypeGeometry, VehicleGlbLibrary } from '../src/assets/vehicleGlb';
import { CarPartMaterial, steerNormal } from '../src/assets/carShading';
import { ENGINE_PROFILES, createEngine } from '../examples/curbside-city/engineProfiles';
import { UNDERGLOW_ODDS, WHEELS } from '../examples/curbside-city/carFx';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { buildNodeMaterial } from './fixtures/nodeShaders';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REF: any = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/curbsideCarVisualsAudio1to1.json'), 'utf8'));
const r9 = (v: number) => Math.round(v * 1e9) / 1e9;
const close = (a: number, b: number, eps = 1e-7) => expect(Math.abs(a - b)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(b)));

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A recorder with GlowSprites' addFlat (v6.6.1: and addFacing, recorded the same: with no camera set a facing glow is
 * the flat quad, the original's top-down look, which is what the fixtures hold).
 */
function recorder(): { glows: GlowSprites; quads: number[][] } {
  const quads: number[][] = [];
  const glows = {
    addFlat: (...a: number[]) => quads.push(a.map(r9)),
    addFacing: (...a: (number | string)[]) => quads.push((a.slice(0, 10) as number[]).map(r9)),
    faceAmount: () => 0, lampFacing: () => 1, nearness: () => 0,
    addUpright: () => undefined,
  } as unknown as GlowSprites;
  return { glows, quads };
}

function sameQuads(got: number[][], want: number[][]): void {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i++) for (let k = 0; k < want[i].length; k++) close(got[i][k], want[i][k]);
}

describe('springs and the car body (1:1 fxMotion Spring + fxCarBody)', () => {
  it('springs step like the original at 60, 30 and 10 Hz (sub-stepped past 1/50 s), kicked', () => {
    for (const row of REF.springs as number[][]) {
      const [k, d, dt] = row;
      const s = new Spring(k, d);
      s.target = 0.08;
      for (let i = 0; i < 40; i++) {
        if (i === 10) s.kick(-2.2);
        s.step(dt);
        close(s.value, row[3 + i * 2]);
        close(s.velocity, row[4 + i * 2]);
      }
    }
  });

  it('pitch 95 / 9.5, roll 95 / 9.5, squash 260 / 11: underdamped', () => {
    const b = new CarBodyMotion();
    expect([b.pitch.stiffness, b.pitch.damping, b.roll.stiffness, b.roll.damping, b.squash.stiffness, b.squash.damping]).toEqual([95, 9.5, 95, 9.5, 260, 11]);
    for (const s of [b.pitch, b.roll, b.squash]) expect(s.damping).toBeLessThan(2 * Math.sqrt(s.stiffness));
  });

  it('a drive (launch, brake, corner), an impact, two blasts, a landing and a teleport: pose for pose', () => {
    const saved = Math.random;
    Math.random = rng(77);
    try {
      const body = new CarBodyMotion();
      const sim = { x: 0, z: 0, heading: 0.3, vx: 0, vz: 0 };
      const root = { position: { y: 0 }, rotation: { x: 0, z: 0, order: 'XYZ' }, scale: { x: 1, y: 1, z: 1, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } } };
      for (const row of REF.body as number[][]) {
        const i = row[0];
        const dt = row[1];
        const t = i / 60;
        const spd = t < 2 ? t * 12 : t < 3 ? 24 - (t - 2) * 20 : t < 6 ? 4 + (t - 3) * 6 : 22;
        if (t > 6) sim.heading += 0.9 * dt;
        sim.vx = Math.sin(sim.heading) * spd;
        sim.vz = Math.cos(sim.heading) * spd;
        sim.x += sim.vx * dt;
        sim.z += sim.vz * dt;
        if (i === 120) body.impact(sim, sim.x + 1.2, sim.z - 0.4, 14);
        if (i === 200) body.blast(sim, sim.x + 3, sim.z + 2, 0.7);
        if (i === 300) body.blast(sim, sim.x, sim.z, 1);
        if (i === 420) body.land(11);
        if (i === 500) sim.x += 40;
        body.step(sim, dt);
        root.position.y = 0;
        applyCarBody(root, body);
        const pose = carBodyPose(body);
        const got = [body.pitch.value, body.roll.value, body.squash.value, body.hop, body.hopVelocity, root.rotation.x, root.rotation.z, root.position.y, root.scale.x, root.scale.y];
        for (let k = 0; k < got.length; k++) close(got[k], row[7 + k], 1e-6);
        close(pose.pitch, root.rotation.x);
        close(pose.lift, root.position.y);
        close(pose.sy, root.scale.y);
      }
    } finally {
      Math.random = saved;
    }
  });
});

describe('engine audio (1:1 carSound.ts)', () => {
  it('ports all 25 engine profiles verbatim', () => {
    expect(Object.keys(ENGINE_PROFILES).sort()).toEqual(Object.keys(REF.profiles).sort());
    expect(Object.keys(ENGINE_PROFILES)).toHaveLength(25);
    for (const k of Object.keys(REF.profiles)) expect(ENGINE_PROFILES[k as VehicleArchetype]).toEqual(REF.profiles[k]);
    expect({ GEARS, SHIFT_TIME, CRANK_TIME }).toEqual(REF.engineConsts);
  });

  it('every engine: starter crank, launch through the slipping clutch, 5 upshifts, wheelspin flare, overrun, kickdown, braking downshifts, reverse and a warm blip, step for step', () => {
    for (const arch of Object.keys(ENGINE_PROFILES) as VehicleArchetype[]) {
      const m = createEngine(arch);
      const ref = REF.engine[arch] as number[][];
      const top = m.maxSpeed;
      let v = 0;
      let r = 0;
      m.start();
      let gears = 0;
      for (let i = 0; i < 900; i++) {
        const dt = i % 5 === 2 ? 1 / 30 : 1 / 60;
        const t = i / 60;
        const thr = t < 0.3 ? 0 : t < 6 ? 1 : t < 7 ? 0 : t < 8 ? 0.95 : t < 10 ? -1 : t < 11 ? -0.6 : t < 13 ? 0.5 : 0;
        if (t >= 0.3 && t < 6) v = Math.min(top, v + top * 0.18 * dt);
        else if (t >= 8 && t < 10) v = Math.max(0, v - 18 * dt);
        else if (t >= 10 && t < 11) v = Math.max(-6, v - 6 * dt);
        else if (t >= 11 && t < 13) v = Math.min(top * 0.6, v + 5 * dt);
        else v *= Math.exp(-0.3 * dt);
        const slip = t > 4 && t < 5 ? 6 : 0;
        if (i === 650) m.warm();
        m.step(dt, v, thr, slip);
        gears = Math.max(gears, m.gear);
        if (!(i % 3 === 0 || m.shifted !== 0 || m.overrun)) continue;
        const row = ref[r++];
        expect(row[0]).toBe(i);
        close(m.rpm, row[3], 1e-6);
        expect(m.gear).toBe(row[4]);
        close(m.load, row[5], 1e-6);
        expect([m.cranking ? 1 : 0, m.shifted, m.overrun ? 1 : 0, m.shifting ? 1 : 0]).toEqual([row[6], row[7], row[8], row[11]]);
        close(m.rpmNorm, row[9], 1e-6);
        close(m.hz, row[10], 1e-6);
      }
      expect(r).toBe(ref.length);
      expect(gears).toBe(GEARS);
    }
  });

  it('squeal, road roar and wind as the original; gravel crunch only on loose ground', () => {
    for (const row of REF.squeal as number[][]) {
      const c = { archetype: 'sedan', speed: row[0], forwardSpeed: row[1], throttle: row[2], slip: row[3], handbrake: row[4] === 1, loose: 0 };
      close(squealAmount(c), row[5]);
      close(roadAmount(c.speed), row[6]);
      close(windAmount(c.speed), row[7]);
    }
    const c = { ...createCarSound(), speed: 14, slip: 4, loose: 1 };
    expect(crunchAmount(c)).toBeCloseTo(1, 9);
    expect(crunchAmount({ ...c, loose: 0 })).toBe(0);
    const out = describeCarSound(createCarSound(), { vx: 3, vz: 4, heading: Math.PI / 2 }, { throttle: 0.5, handbrake: true }, 'van', 0.4);
    expect([r9(out.speed), r9(out.forwardSpeed), r9(out.slip), out.archetype, out.loose]).toEqual([5, 3, 4, 'van', 0.4]);
  });
});

describe('neon, trails and light timing (1:1 carNeon.ts, vehicleBatch.ts, trafficLook.ts)', () => {
  it('underglow odds and colours: sports 100%, muscle 30%, limo 20%, scooter 15%, compact 12%, pickup 8%, sedan 5%', () => {
    expect(UNDERGLOW_ODDS).toEqual({ sports: 1, muscle: 0.3, compact: 0.12, limo: 0.2, scooter: 0.15, pickup: 0.08, sedan: 0.05 });
    expect(UNDERGLOW_COLOURS).toEqual(REF.colours);
    for (const [arch, a, b, want] of REF.underglow as [VehicleArchetype, number, number, number][]) expect(pickUnderglow(UNDERGLOW_ODDS[arch] ?? 0, a, b)).toBe(want);
    for (const [s, want] of REF.trail as number[][]) close(trailLength(s), want);
  });

  it('the looks roll on the original hashed counter', async () => {
    const { CurbsideCarFx } = await import('../examples/curbside-city/carFx');
    const fx = Object.create(CurbsideCarFx.prototype) as { rolls: number; roll(): number };
    fx.rolls = 0;
    for (const want of REF.rolls as number[]) expect(fx.roll()).toBe(want);
  });

  it('brake lights and the 20 s headlight linger follow the car\'s motion like the original', () => {
    const rec = createCarLightTrack();
    for (const row of REF.track as number[][]) {
      const [, dt, x, z, speed, brake, idle] = row;
      trackCarLights(rec, x, z, Math.sin(0.7), Math.cos(0.7), dt);
      close(rec.speed, speed, 1e-6);
      close(rec.brake, brake, 1e-6);
      close(rec.idle, idle, 1e-6);
    }
  });

  it('13 m headlight cones, lamp flares, tail / brake lights, trails, wet smears and light bars: quad for quad', () => {
    const dims = { halfWidth: 0.93, front: 2.25, rear: 2.18, height: 1.42, lampX: 0.66 };
    const h = 0.7;
    for (const c of REF.lights) {
      const { glows, quads } = recorder();
      drawCarLights(glows, { dims: { ...dims, halfWidth: c.hw }, x: 10, z: 20, sin: Math.sin(h), cos: Math.cos(h), heading: h, floor: 0.5, beams: c.beams, brake: c.brake, speed: c.speed, siren: c.siren }, c.time, 0.8);
      sameQuads(quads, c.quads);
    }
    // The cone is 13 m long.
    const { glows, quads } = recorder();
    drawCarLights(glows, { dims, x: 0, z: 0, sin: 0, cos: 1, heading: 0, floor: 0, beams: 1, brake: 0, speed: 0, siren: false }, 0, 1);
    expect(quads[0][5]).toBe(13);
    expect(quads[0][9]).toBe(GLOW.cone);
  });

  it('underglow pools, indicators, hazards and the plough beacon: quad for quad', () => {
    const dims = { halfWidth: 0.93, front: 2.25, rear: 2.18, height: 1.42, lampX: 0.66 };
    const h = 0.7;
    for (const c of REF.underglowQuads) {
      const { glows, quads } = recorder();
      drawUnderglow(glows, c.hex, dims, 10, 20, Math.sin(h), Math.cos(h), h, 0.2, c.night, c.time);
      sameQuads(quads, c.quads);
    }
    for (const c of REF.indicators) {
      const { glows, quads } = recorder();
      if (c.sig === 'hazards') drawHazards(glows, 5, 6, 1.1, 2.36, 0.98);
      else drawIndicator(glows, 5, 6, 1.1, c.sig, 2.36, 0.98);
      sameQuads(quads, c.quads);
    }
    for (const c of REF.beacon) {
      const { glows, quads } = recorder();
      drawPloughBeacon(glows, 4, 0.3, -2, 2.2, c.t, 0.6);
      sameQuads(quads, c.quads);
    }
  });

  it('indicators blink on 0.4 s / off 0.35 s, hazards 0.45 / 0.35, alarms at 2 Hz', () => {
    expect([indicatorLit(0.39), indicatorLit(0.41), indicatorLit(0.74), indicatorLit(0.76)]).toEqual([true, false, false, true]);
    expect([hazardsLit(0.44), hazardsLit(0.46), hazardsLit(0.79), hazardsLit(0.81)]).toEqual([true, false, false, true]);
    expect([alarmLit(0.2), alarmLit(0.3), alarmLit(0.5)]).toEqual([true, false, true]);
  });

  it('a model\'s dims and lamps from its tagged geometry (the headlights\' mean |x|)', () => {
    const pos = [-0.9, 0, -2.1, 0.9, 1.4, 2.3, 0.6, 0.6, 2.2, -0.7, 0.6, 2.2];
    const d = carDimsOf(pos, [0, 0, 2, 2]);
    expect({ ...d, lampX: r9(d.lampX) }).toEqual({ halfWidth: 0.9, front: 2.3, rear: 2.1, height: 1.4, lampX: 0.65 });
    expect(carDimsOf(pos).lampX).toBeCloseTo(0.9 * 0.62, 12);
  });
});

describe('skids, smoke and the stitched ribbon (1:1 fxDriving.ts)', () => {
  it('skid amounts and drift tints (grey → gold past 150 → hot pink past 600)', () => {
    for (const row of REF.skid as number[][]) {
      const s = { slip: row[0], speed: row[1], forward: row[2], accel: row[3], handbrake: row[4] === 1, throttle: row[5] };
      close(skidAmount(s), row[6]);
    }
    const o = { r: 0, g: 0, b: 0 };
    for (const [p, r, g, b] of REF.driftTint as number[][]) {
      driftTint(p, o);
      close(o.r, r);
      close(o.g, g);
      close(o.b, b);
    }
  });

  it('a wheel\'s ribbon: 0.4 m segments sharing their edges, a new ribbon after a lift-off or a > 5 m jump, ruts by kind', () => {
    const segs: number[][] = [];
    const sink: RibbonSink = { segment: (...a: (number | undefined)[]) => void segs.push(a.map((v) => r9(v ?? 0))) };
    const trail = new SkidTrail();
    let x = 0, z = 0;
    for (let i = 0; i < 200; i++) {
      x += Math.sin(i * 0.05) * 0.23;
      z += Math.cos(i * 0.05) * 0.23;
      if (i === 120) x += 8;
      const amount = i < 30 ? 0.6 : i < 40 ? 0 : i < 160 ? 0.3 + 0.002 * i : 0.01;
      trail.step(x, z, amount, sink, i > 100 ? RIBBON.rut : RIBBON.skid);
    }
    sameQuads(segs, REF.trail2);
    // Stitched: within a ribbon each segment starts on the edges the one before it ended (a = previous d, b = previous
    // c); only the three ribbon starts (the first, after the lift-off, after the jump) don't.
    let fresh = 0;
    for (let i = 1; i < segs.length; i++) {
      const p = segs[i - 1];
      const q = segs[i];
      if (q[0] === p[6] && q[1] === p[7] && q[2] === p[4] && q[3] === p[5]) continue;
      fresh++;
    }
    expect(fresh).toBe(2);
    expect(segs.length).toBeGreaterThan(50);
  });

  it('drift points pile up as the original score\'s counter (slip × 12 / s, gone 0.35 s out of the slide)', () => {
    const m = new DriftMeter();
    for (const [i, want] of REF.driftPoints as number[][]) {
      const slip = i < 100 ? 5 : i < 110 ? 2 : i < 200 ? 6 : 0;
      m.step(slip, 15, 1 / 60);
      close(m.points, want, 1e-6);
    }
  });

  it('rates: smoke 10 + 22·amount + 14·heat, spray from 6 m/s and 0.15 wetness (≤ 26/s), crash scrapes over 4 m/s', () => {
    expect(tyreSmokeRate(0.5, 1)).toBeCloseTo(35, 12);
    expect(sprayRate(20, 0.1)).toBe(0);
    expect(sprayRate(5, 1)).toBe(0);
    expect(sprayRate(40, 0.5)).toBeCloseTo(13, 12);
    const segs: number[][] = [];
    const rec: RibbonSink = { segment: (...a: (number | undefined)[]) => void segs.push(a.map((v) => v ?? 0)) };
    crashScuff(rec, 0, 0, 3, 0);
    expect(segs).toHaveLength(0);
    crashScuff(rec, 0, 0, 10, 0);
    expect(segs[0].slice(8)).toEqual([0, 2 * (0.6 + 0.8), 0.55, 14, RIBBON.scuff]);
    expect(WHEELS.bus).toEqual({ rear: 3.6, track: 1.08 });
    expect(Object.keys(WHEELS)).toHaveLength(25);
  });
});

describe('Phase 3 node materials', () => {
  function litScene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    scene.add(sun, sun.target);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 900);
    camera.position.set(0, 20, 30);
    camera.lookAt(0, 0, 0);
    return { scene, camera };
  }
  // Lit by the scene's own lights, as a render would find them: unlit, three (from r188) leaves the normal out.
  const both = (o: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera) => {
    const lights = scene.children.filter((c): c is THREE.Light => (c as THREE.Light).isLight);
    const glsl = buildNodeMaterial(o, scene, camera, 'glsl', { lights });
    expect(glsl.fragment.length).toBeGreaterThan(100);
    return buildNodeMaterial(o, scene, camera, 'wgsl', { lights });
  };

  it('the glow batch (one additive instanced draw of seven analytic shapes) and the ground ribbons compile on both backends', () => {
    const { scene, camera } = litScene();
    const glows = new GlowSprites(64);
    glows.begin();
    glows.addFlat(0, 0.1, 0, 0.3, 5, 13, 1, 0.8, 0.6, GLOW.cone);
    glows.end();
    expect(glows.mesh.count).toBe(1);
    expect(glows.mesh.visible).toBe(true);
    scene.add(glows.mesh);
    const g = both(glows.mesh, scene, camera);
    expect(g.fragment).toMatch(/pow/);
    const ribbons = new GroundRibbons(32);
    ribbons.segment(0, 0, 0.3, 0, 0.3, 0.4, 0, 0.4, 0, 0.4, 0.6, 22, RIBBON.skid);
    ribbons.update(0.016);
    expect(ribbons.mesh.visible).toBe(true);
    expect(ribbons.alive).toBe(1);
    scene.add(ribbons.mesh);
    both(ribbons.mesh, scene, camera);
    // Expired marks: the layer stops drawing.
    ribbons.update(30);
    ribbons.update(0.016);
    expect(ribbons.mesh.visible).toBe(false);
    glows.dispose();
    ribbons.dispose();
  });

  it('steered wheels turn their normals too (traffic batches and single-draw cars)', () => {
    const { scene, camera } = litScene();
    const root = new THREE.Group();
    root.name = 'coupe';
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 4.2), Object.assign(new THREE.MeshStandardMaterial(), { name: 'paint' }));
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 8), Object.assign(new THREE.MeshStandardMaterial(), { name: 'tyre' }));
    wheel.name = 'coupe_wheel_FL';
    wheel.position.set(0.8, 0.35, 1.3);
    root.add(body, wheel);
    const geo = buildTaggedArchetypeGeometry(root)!;
    const lib = new VehicleGlbLibrary();
    (lib as unknown as { roots: Map<string, THREE.Object3D> }).roots.set('coupe', new THREE.Group());
    lib.instancedGeometries.set('coupe', geo);
    const inst = lib.createInstance('coupe', 0xffffff)!;
    const mesh = inst.root.children[0] as THREE.Mesh;
    expect((mesh.material as CarPartMaterial).steerNormalNode).toBeTruthy();
    scene.add(inst.root);
    const wgsl = both(mesh, scene, camera);
    // The normal goes through the same cos/sin turn as the position.
    expect((wgsl.vertex.match(/cos\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
    const m = new CarPartMaterial();
    m.steerNode = uniform(0.3);
    const im = new THREE.InstancedMesh(geo, m, 2);
    scene.add(im);
    both(im, scene, camera);
    expect(steerNormal).toBeTypeOf('function');
    inst.dispose();
    lib.dispose();
  });
});

describe('EngineModel basics', () => {
  it('gears reach the redline at 1.08 × top speed in fifth, ÷ 1.38 per gear below', () => {
    const m = new EngineModel(ENGINE_PROFILES.sedan, 33);
    close(m.gearTopSpeed(5), 33 * 1.08);
    close(m.gearTopSpeed(4), (33 * 1.08) / 1.38);
    close(m.wheelRpm(5, 33 * 1.08), ENGINE_PROFILES.sedan.redlineRpm);
  });
});
