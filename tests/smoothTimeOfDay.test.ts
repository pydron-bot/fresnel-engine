/**
 * Curbside Phase 4 (v6.5.0): the smooth time of day, the light-space shadow fit, the lamp table and the world's
 * analytic night light, against Original Curbside run headlessly (`tests/fixtures/curbsideTimeOfDay1to1.json`:
 * `render/timeOfDay.ts` `sampleSky` / `sunDirection` / `morningMist` / `TimeOfDay`, `render/sceneLighting.ts`
 * `lateness`, `world/lampField.ts` `buildLampField` / `fieldLampsNear`, `render/sunShadow.ts` `fitShadowBox`, bundled
 * with esbuild), plus continuity over the whole day, the GameSky wiring and the node materials on both backends.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  CYCLE_SECONDS, KEYS, MIN_LIGHT_ELEVATION, SKY_SUN_DEPTH, START_HOUR, SUN_PEAK, SUNRISE, SUNSET, TimeOfDay, createSkyState, isDaylight,
  lateness, morningMist, sampleSky, skySunDirection, sunDirection, type SkyState,
} from '../src/world/timeOfDay';
import { buildLampField, fieldLampsNear, lampHeads, lampLightAt, LAMP_ARM, LAMP_FAR, LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, LAMP_HEIGHT, LAMP_REACH2 } from '../src/world/lampField';
import { createShadowBox, fitShadowBox, SHADOW_MAX_HEIGHT } from '../src/world/sunShadow';
import { addLivingWindows, addMorningMist, addWorldLight, addWorldLightTo, BlastFlashes, SirenSlots, useLampField, worldLight, WORLD_LIGHT_FEATURE } from '../src/world/worldLight';
import { fx } from '../src/webgpu/core/shaderfx';
import { compileNodeMaterial } from './fixtures/nodeShaders';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REF: any = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/curbsideTimeOfDay1to1.json'), 'utf8'));

const flat = (s: SkyState): number[] => [
  s.hour, ...s.lightDir, ...s.lightColor, s.lightIntensity, ...s.skyColor, ...s.groundColor, s.hemiIntensity, ...s.fogColor, s.fogNear, s.fogFar,
  s.exposure, s.night, s.envIntensity, s.shadowStrength,
];
const close = (a: number[], b: number[], eps = 1e-8) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i]), `#${i}: ${a[i]} vs ${b[i]}`).toBeLessThan(eps);
};

describe('the 12 keyframes (1:1 render/timeOfDay.ts)', () => {
  it('ports the constants and every key verbatim', () => {
    const c = REF.consts;
    expect([SUNRISE, SUNSET, CYCLE_SECONDS, START_HOUR]).toEqual([c.SUNRISE, c.SUNSET, c.CYCLE_SECONDS, c.START_HOUR]);
    expect(KEYS.length).toBe(12);
    expect(JSON.parse(JSON.stringify(KEYS))).toEqual(REF.keys);
    expect(SUN_PEAK).toBeCloseTo((62 * Math.PI) / 180, 12);
    expect(MIN_LIGHT_ELEVATION).toBeCloseTo((24 * Math.PI) / 180, 12);
  });

  it('samples the sky, the sun, the mist, the lateness and daylight as the original at 519 hours', () => {
    const s = createSkyState();
    for (const row of REF.sky) close(flat(sampleSky(row[0], s)), row.slice(1));
    for (const row of REF.sun) close(sunDirection(row[0]), row.slice(1));
    for (const [h, m] of REF.mist) expect(morningMist(h)).toBeCloseTo(m, 8);
    for (const [h, l] of REF.late) expect(lateness(h)).toBeCloseTo(l, 8);
    for (const [h, d] of REF.daylight) expect(isDaylight(h) ? 1 : 0).toBe(d);
  });

  it('the clock runs a day in 12 minutes, wraps, and freezes at speed 0, as the original', () => {
    const t = new TimeOfDay();
    const got: number[] = [t.hour];
    for (let i = 0; i < 200; i++) {
      t.update(i % 7 === 0 ? 0.5 : 1 / 60);
      got.push(t.hour);
    }
    t.set(-3);
    got.push(t.hour);
    t.speed = 0;
    t.update(10);
    got.push(t.hour);
    close(got, REF.clock, 1e-8);
  });

  it('every value is continuous (C¹) round the clock, the 24 h wrap included', () => {
    const a = createSkyState();
    const b = createSkyState();
    const dh = 1e-4;
    let maxStep = 0;
    let maxSlopeJump = 0;
    for (let i = 0; i < 24 * 400; i++) {
      const h = i / 400;
      const v0 = flat(sampleSky(h - dh, a)).slice(1);
      const v1 = flat(sampleSky(h, b)).slice(1);
      const v2 = flat(sampleSky(h + dh, createSkyState())).slice(1);
      // Everything but the light direction (which swaps where the light is 0) and the shadow strength (a min()).
      for (const k of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]) {
        maxStep = Math.max(maxStep, Math.abs(v1[k] - v0[k]), Math.abs(v2[k] - v1[k]));
        maxSlopeJump = Math.max(maxSlopeJump, Math.abs((v2[k] - v1[k]) - (v1[k] - v0[k])) / dh);
      }
    }
    // No jumps: a step of 1e-4 h moves nothing by more than ~1e-3 (fog distances in m: 0.03).
    expect(maxStep).toBeLessThan(0.03);
    // No kinks: the slope changes by no more than a smooth curve's second derivative allows.
    expect(maxSlopeJump).toBeLessThan(60);
  });

  it('the light is exactly 0 at sunrise and sunset, where the sun and moon swap: no shadow teleport', () => {
    const s = createSkyState();
    for (const h of [SUNRISE, SUNSET]) {
      sampleSky(h, s);
      // (wrapHour(5.6) is 5.600000000000001, as in the original: a hair past the key.)
      expect(s.lightIntensity).toBeLessThan(1e-12);
      expect(s.shadowStrength).toBeLessThan(1e-12);
    }
    // The fill is strongest there (blue hour no darker than the night after it).
    expect(sampleSky(SUNRISE, s).hemiIntensity).toBe(2.5);
    expect(sampleSky(SUNSET, s).hemiIntensity).toBe(2.8);
    // Either side of each swap the light (and its shadows) fade to 0 smoothly: the direction jumps only in the dark.
    for (const h of [SUNRISE, SUNSET]) {
      for (const d of [1e-3, 1e-2]) {
        const before = sampleSky(h - d, createSkyState());
        const after = sampleSky(h + d, createSkyState());
        expect(before.lightIntensity * before.shadowStrength).toBeLessThan(d * 2);
        expect(after.lightIntensity * after.shadowStrength).toBeLessThan(d * 2);
      }
    }
    // A shadow's visible strength (light × shadow) never jumps anywhere in the day.
    let prev = -1;
    let maxJump = 0;
    for (let i = 0; i <= 24 * 2000; i++) {
      const st = sampleSky(i / 2000, s);
      const v = st.lightIntensity * st.shadowStrength;
      if (prev >= 0) maxJump = Math.max(maxJump, Math.abs(v - prev));
      prev = v;
    }
    expect(maxJump).toBeLessThan(0.01);
  });

  it('exposure: 1.0 by day, 1.14 at golden hour, 1.38 at dusk and through the night; IBL 0.25 night → 1.0 day', () => {
    const s = createSkyState();
    expect(sampleSky(12.5, s).exposure).toBe(1);
    expect(sampleSky(18.2, s).exposure).toBe(1.14);
    expect(sampleSky(SUNSET, s).exposure).toBe(1.38);
    expect(sampleSky(0, s).exposure).toBe(1.38);
    expect(sampleSky(3, s).exposure).toBe(1.38);
    expect(sampleSky(0, s).envIntensity).toBe(0.25);
    expect(sampleSky(12, s).envIntensity).toBe(1);
    for (let h = 0; h < 24; h += 0.01) {
      const e = sampleSky(h, s).exposure;
      expect(e).toBeGreaterThanOrEqual(1);
      expect(e).toBeLessThanOrEqual(1.38);
    }
  });

  it('the sky dome\'s sun (Fresnel): the light\'s path by day without the clamp, below the horizon at night, C¹ at the horizon', () => {
    const o: [number, number, number] = [0, 0, 0];
    expect(skySunDirection(12.7, o)[1]).toBeCloseTo(Math.sin(SUN_PEAK), 9);
    for (const h of [SUNRISE, SUNSET]) expect(Math.abs(skySunDirection(h, o)[1])).toBeLessThan(1e-9);
    const mid = (SUNSET + 24 + SUNRISE) / 2 - 24;
    expect(skySunDirection(mid, o)[1]).toBeCloseTo(-Math.sin(SKY_SUN_DEPTH), 9);
    for (let h = 0; h < 24; h += 0.25) {
      const d = skySunDirection(h, o);
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 9);
      if (isDaylight(h)) {
        const l = sunDirection(h);
        // Same azimuth as the light; the light only ever sits higher (the 24° clamp).
        expect(Math.atan2(d[2], d[0])).toBeCloseTo(Math.atan2(l[2], l[0]), 9);
        expect(l[1]).toBeGreaterThanOrEqual(d[1] - 1e-12);
      } else expect(d[1]).toBeLessThanOrEqual(1e-12);
    }
    // The elevation's slope matches either side of sunrise and sunset.
    const el = (h: number) => Math.asin(skySunDirection(h, o)[1]);
    for (const h of [SUNRISE, SUNSET]) {
      const left = (el(h) - el(h - 1e-4)) / 1e-4;
      const right = (el(h + 1e-4) - el(h)) / 1e-4;
      expect(Math.abs(left - right)).toBeLessThan(1e-3);
    }
  });

  it('presets glide (Fresnel): eased, the short way round, pausing the clock, and a set() snaps', () => {
    const t = new TimeOfDay(21.8);
    t.slewTo(13.5, 1.5);
    expect(t.slewing).toBe(true);
    expect(t.bound).toBeCloseTo(13.5, 6);
    expect(t.hour).toBeCloseTo(21.8, 6);
    const hours: number[] = [];
    for (let i = 0; i < 100; i++) {
      t.update(1 / 60);
      hours.push(t.hour);
    }
    expect(t.slewing).toBe(false);
    expect(Math.abs(t.hour - 13.5)).toBeLessThan(0.01);
    // Backwards the short way (8.3 h), never a jump bigger than a frame's share.
    for (let i = 1; i < 90; i++) expect(Math.abs(hours[i] - hours[i - 1])).toBeLessThan(0.2);
    expect(Math.min(...hours.slice(0, 90))).toBeGreaterThan(13.4);
    // Across midnight: 23 → 1 goes forward 2 h.
    const u = new TimeOfDay(23);
    u.slewTo(1, 1);
    u.update(0.5);
    expect(u.hour).toBeCloseTo(0, 6);
    expect(u.bound).toBeCloseTo(1, 6);
    u.set(7);
    expect(u.slewing).toBe(false);
    expect(u.hour).toBe(7);
    expect(u.bound).toBe(7);
  });
});

describe('the lamp table (1:1 world/lampField.ts)', () => {
  it('constants: 8 heads per 12 m cell, 5.87 m heads on 1.85 m arms, 11.5 m reach', () => {
    const c = REF.consts;
    expect([LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, LAMP_FAR, LAMP_HEIGHT, LAMP_ARM, LAMP_REACH2]).toEqual([
      c.LAMP_FIELD_CELL, c.LAMP_FIELD_SLOTS, c.LAMP_FAR, c.LAMP_HEIGHT, c.LAMP_ARM, c.LAMP_REACH2,
    ]);
  });

  it('packs the same table as the original (nearest heads first, far slots empty) and finds the same lamps', () => {
    const r = REF.lampField;
    const f = buildLampField(r.heads, -80, -80, 85, 80);
    expect([f.minX, f.minZ, f.cols, f.rows]).toEqual([r.minX, r.minZ, r.cols, r.rows]);
    expect(Array.from(f.slots)).toEqual(r.slots);
    const buf = new Float32Array(16);
    for (const row of REF.lampsNear) {
      const n = fieldLampsNear(f, row[0], row[1], row[2], buf, 0, 4);
      expect(n).toBe(row[3]);
      expect(Array.from(buf.slice(0, Math.min(n, 4) * 2))).toEqual(row.slice(4));
    }
  });

  it('heads sit out along the arm; the texture is RGBA float, 4 texels (8 heads) per cell', () => {
    const h = lampHeads([{ x: 10, z: 5, heading: Math.PI / 2 }, { x: 0, z: 0 }]);
    expect(h[0]).toBeCloseTo(10 + LAMP_ARM, 6);
    expect(h[1]).toBeCloseTo(5, 6);
    expect([h[2], h[3]]).toEqual([0, Math.fround(LAMP_ARM)]);
    const f = buildLampField(h, -20, -20, 40, 30);
    const tex = useLampField(f);
    expect([tex.image.width, tex.image.height]).toEqual([f.cols * 4, f.rows]);
    expect(tex.type).toBe(THREE.FloatType);
    expect(tex.format).toBe(THREE.RGBAFormat);
    expect(worldLight.lampGrid.value).toBe(tex);
    expect(worldLight.lampGridInfo.value.toArray()).toEqual([-20, -20, f.cols, f.rows]);
  });

  it('midnight: the lamps are on (the old `1 − |h − 17.6| / 3` pools went dark from 00:00 to ~06:05)', () => {
    const s = createSkyState();
    const f = buildLampField(lampHeads([{ x: 0, z: 0, heading: 0 }]), -30, -30, 30, 30);
    // Ground under the head, lit by the lamp × uNight.
    const under = lampLightAt(f, 0, 0, LAMP_ARM, 0, 1, 0);
    expect(under).toBeGreaterThan(0.5);
    for (const h of [20, 21, 22, 23, 0, 1, 2, 3, 4, 5]) {
      expect(sampleSky(h, s).night * under, `${h}:00`).toBeGreaterThan(0.5 * under);
      const old = Math.max(0, sampleSky(h, s).night * 0.34 + (1 - Math.abs(h - 17.6) / 3.0) * 0.12);
      if (h <= 4) expect(old).toBe(0);
    }
    expect(sampleSky(12, s).night).toBe(0);
    // Out of reach: nothing.
    expect(lampLightAt(f, 14, 0, 14, 0, 1, 0)).toBe(0);
  });
});

describe('light-space shadow fit (1:1 render/sunShadow.ts)', () => {
  it('fits the same boxes as the original over a day, three views and two map sizes', () => {
    expect(SHADOW_MAX_HEIGHT).toBe(REF.consts.SHADOW_MAX_HEIGHT);
    const box = createShadowBox();
    const v = new THREE.Vector3();
    for (const row of REF.fits) {
      const view = row[0] < 0 ? { minX: -20, minZ: -10, maxX: 20, maxZ: 10 } : { minX: row[1], minZ: row[2], maxX: row[3], maxZ: row[4] };
      fitShadowBox(view, v.set(row[6], row[7], row[8]), row[5], box);
      close([box.target.x, box.target.y, box.target.z, box.position.x, box.position.y, box.position.z, box.halfWidth, box.halfHeight, box.near, box.far, box.texelX, box.texelY], row.slice(9), 1e-6);
    }
  });

  it('sizes step by 6 m and the centre sits on whole light-space texels', () => {
    const box = createShadowBox();
    const toLight = new THREE.Vector3(0.4, 0.7, 0.3).normalize();
    const az = toLight.clone();
    const ax = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), az).normalize();
    const ay = new THREE.Vector3().crossVectors(az, ax);
    const sizes = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const x = i * 0.137;
      fitShadowBox({ minX: x - 20, minZ: -12, maxX: x + 20 + i * 0.05, maxZ: 12 }, toLight, 1024, box);
      expect(box.halfWidth % 6).toBe(0);
      expect(box.halfHeight % 6).toBe(0);
      sizes.add(box.halfWidth);
      const cx = box.target.dot(ax) / box.texelX;
      const cy = box.target.dot(ay) / box.texelY;
      expect(Math.abs(cx - Math.round(cx))).toBeLessThan(1e-6);
      expect(Math.abs(cy - Math.round(cy))).toBeLessThan(1e-6);
    }
    // A slowly growing view resizes the box only a few times, in steps.
    expect(sizes.size).toBeLessThan(6);
  });
});

describe('the world light (shaderLib ubStreetLight / ubSirenWash / ubBlastFlash, cityMesh living windows, ubMist)', () => {
  it('living windows: each lit on its own threshold, out as the night wears on (20:00–04:00), none by day', () => {
    // The original's rule over uniform hashes: lit share = (0.1 + 0.32·night)·(1 − 0.85·late).
    const share = (night: number, late: number) => {
      let n = 0;
      const N = 20000;
      for (let i = 0; i < N; i++) {
        const h = (i + 0.5) / N;
        const f57 = (h * 57) % 1;
        if (h <= 0.1 + 0.32 * night && f57 >= late * 0.85) n++;
      }
      return n / N;
    };
    const s = createSkyState();
    const at = (h: number) => share(sampleSky(h, s).night, lateness(h));
    expect(at(20.6)).toBeGreaterThan(at(23.5));
    expect(at(23.5)).toBeGreaterThan(at(3.5));
    const n21 = sampleSky(21, s).night;
    expect(at(21)).toBeCloseTo((0.1 + 0.32 * n21) * (1 - 0.85 * lateness(21)), 2);
    expect(lateness(19.9)).toBe(0);
    expect(lateness(4)).toBe(1);
    expect(lateness(6)).toBe(0);
    // Mist: 05:00–08:15, thickest 05:51–06:51.
    expect(morningMist(4.99)).toBe(0);
    expect(morningMist(6.2)).toBe(1);
    expect(morningMist(8.25)).toBe(0);
    expect(morningMist(7.5)).toBeGreaterThan(0);
  });

  it('light bars: the 4 nearest the view\'s middle wash, slot 0 first, empty slots cleared', () => {
    const slots = new SirenSlots();
    slots.begin({ minX: -20, minZ: -20, maxX: 20, maxZ: 20 });
    slots.offer(30, 0);
    slots.offer(5, 0);
    slots.offer(500, 0); // out of reach
    slots.end();
    const v = worldLight.sirenValues;
    expect(v[0].toArray()).toEqual([30, 0, 1, 0]);
    expect(v[1].toArray()).toEqual([5, 0, 1, 0]);
    expect([v[2].z, v[3].z]).toEqual([0, 0]);
    slots.begin({ minX: -20, minZ: -20, maxX: 20, maxZ: 20 });
    for (const x of [1, 2, 3, 4, 5, 6]) slots.offer(x * 4, 0);
    slots.end();
    expect(v.map((s) => s.x).sort((a, b) => a - b)).toEqual([4, 8, 12, 16]);
  });

  it('blasts: the dimmest slot, a chain dimmer (1 / booms), gone in a fifth of a second', () => {
    const b = new BlastFlashes();
    b.flash(1, 2);
    b.step(0);
    expect(worldLight.blastValues[0].toArray()).toEqual([1, 2, 1, 0]);
    b.flash(3, 4);
    expect(b.strength(1)).toBeCloseTo(0.5, 9);
    b.step(0.2);
    expect(worldLight.blastValues[0].z).toBeCloseTo(Math.exp(-1), 9);
    for (let i = 0; i < 60; i++) b.step(1 / 60);
    expect(worldLight.blastValues[0].z).toBe(0);
    expect(worldLight.blastValues[1].z).toBe(0);
  });

  it('lamp, siren and blast light, living windows and mist compile on both backends (one feature, no extra draws)', () => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    scene.add(sun, sun.target, new THREE.HemisphereLight(0x8899aa, 0x332211, 0.6));
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 900);
    camera.position.set(0, 20, 30);
    camera.lookAt(0, 0, 0);
    useLampField(buildLampField(lampHeads([{ x: 0, z: 0, heading: 0 }, { x: 20, z: 4, heading: 1 }]), -40, -40, 40, 40));

    const wallMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveMap: new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1), emissiveIntensity: 1.07 });
    addLivingWindows(wallMat);
    addMorningMist(wallMat, 1);
    addWorldLight(wallMat, { sirens: true, blasts: true });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 12, 10), wallMat);
    scene.add(wall);
    for (const backend of ['glsl', 'wgsl'] as const) {
      const out = compileNodeMaterial(wall, scene, camera, backend);
      expect(out.fragment.length).toBeGreaterThan(500);
      expect(out.fragment).toMatch(backend === 'wgsl' ? /textureLoad/ : /texelFetch/);
      expect(out.fragment).toMatch(/feLampTerm/);
    }
    // Idempotent per material; the traversal skips what has it and unlit materials.
    addWorldLight(wallMat);
    expect(fx(wallMat).ids()).toEqual(['living-windows', 'morning-mist', WORLD_LIGHT_FEATURE]);
    const root = new THREE.Group();
    const lit = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial());
    const unlit = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicNodeMaterial());
    root.add(lit, unlit, new THREE.Mesh(new THREE.BoxGeometry(), wallMat));
    expect(addWorldLightTo(root)).toBe(1);
    expect(addWorldLightTo(root)).toBe(0);
    // A clone keeps the light (composed nodes) and isn't lit twice.
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), (lit.material as THREE.Material).clone()));
    expect(addWorldLightTo(root)).toBe(0);
    for (const backend of ['glsl', 'wgsl'] as const) {
      const f = compileNodeMaterial(lit, scene, camera, backend).fragment;
      // Regression: the shared normal is built before the night-only branch, never inside it (else the sun lights
      // nothing by day: `normalView` would only be set on the paths that run the lamp loop).
      const main = f.slice(f.search(/(fn|void) main\(/));
      const nw = main.indexOf('normalWorld =');
      const sl = main.indexOf('feStreetLight(');
      expect(nw).toBeGreaterThan(0);
      expect(nw).toBeLessThan(sl);
      // Verify `normalWorld =` is at top-level brace depth inside `main()` (never inside a night-only `if` branch).
      const before = main.slice(main.indexOf('{') + 1, nw);
      const depth = (before.match(/\{/g)?.length ?? 0) - (before.match(/\}/g)?.length ?? 0);
      expect(depth).toBe(0);
    }

    // Instanced, lamp light only.
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial({ color: 0x808080 }), 4);
    addWorldLight(inst.material as THREE.NodeMaterial);
    scene.add(inst);
    for (const backend of ['glsl', 'wgsl'] as const) compileNodeMaterial(inst, scene, camera, backend);
  });
});
