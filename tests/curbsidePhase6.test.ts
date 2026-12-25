/**
 * Curbside Phase 6 in the game (`examples/curbside-city/curbsidePhase6.ts`): the original's weather cycle drives the
 * rain / snow meshes and the wet streets, snow only on Northridge, the rain's light, the see-through picks the
 * buildings (and Northridge's crowns), night-only effects cost nothing by day, and the water field's body caps.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  CAR_REACH,
  CurbsidePhase6World,
  CurbsideWeather,
  SteamVents,
  STEAM_EVERY,
  aimSeeThrough,
  applySeeThrough,
  canopyUniform,
  rainAfterSky,
  rainBeforeSky,
  rainLight,
  seeThroughOn,
  seeThroughUniforms,
  snowShareFor,
  sprayLight,
  waterBodyCap,
  type SoftEmit,
} from '../examples/curbside-city/curbsidePhase6';
import { createSkyState, sampleSky, SNOW_SHARE, WATER_DISTURBER_CAPS, WeatherSystem } from '../src/index';
import { planSteamVents } from '../src/kits/urban/index';
import { fx } from '../src/webgpu/core/shaderfx';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { coastDistance } from '../examples/curbside-city/island/islandField';
import { waterAt as islandWaterAt } from '../examples/curbside-city/island/islandBuoys';
import { islandWake } from '../examples/curbside-city/island/ubTsl';

/** A seeded stream (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(w: CurbsideWeather, seconds: number, dt = 0.1): void {
  for (let t = 0; t < seconds; t += dt) w.step(dt);
}

class CountingFx implements SoftEmit {
  n = 0;
  last: Parameters<SoftEmit['emit']>[0] | null = null;
  emit(o: Parameters<SoftEmit['emit']>[0]): void {
    this.n++;
    this.last = o;
  }
}

/** A saloon at (x, z) heading `yaw` at `speed` m/s. */
const car = (w: CurbsidePhase6World, id: string, x: number, z: number, yaw: number, speed: number): boolean =>
  w.addCar(id, x, z, yaw, Math.sin(yaw) * speed, Math.cos(yaw) * speed, 4.6, 1.9, 1.35, 0.78);

describe('CurbsideWeather: the original cycle runs by itself', () => {
  it('starts dry, rains within the first dry spell (110–210 s), eases in over 7 s and wets the streets behind it', () => {
    const w = new CurbsideWeather('city', seeded(1));
    expect(w.rain).toBe(0);
    expect(w.wetness).toBe(0);
    run(w, 105);
    expect(w.rain).toBe(0);
    let t = 105;
    while (!w.cycle.isRaining && t < 215) {
      w.step(0.1);
      t += 0.1;
    }
    expect(w.cycle.isRaining).toBe(true);
    expect(t).toBeGreaterThanOrEqual(110);
    expect(t).toBeLessThanOrEqual(210.1);
    run(w, 3);
    // Linear ramp in: 3 s of a 7 s ramp.
    expect(w.rain).toBeGreaterThan(0.3);
    expect(w.rain).toBeLessThan(0.5);
    const wet0 = w.wetness;
    run(w, 10);
    expect(w.wetness).toBeGreaterThan(wet0);
    expect(w.snow).toBe(0);
  });

  it('drives the rain / snow meshes from the cycle (WeatherSystem.drive)', () => {
    const w = new CurbsideWeather('city', seeded(2));
    const sys = new WeatherSystem(new THREE.Scene(), 40, 20);
    w.force('rain', true);
    w.drive(sys);
    expect(sys.rainIntensity).toBe(w.rain);
    expect(sys.wetness).toBe(w.wetness);
    expect(sys.mode).toBe('rain');
    sys.update(1 / 60, new THREE.Vector3(0, 30, 0), 3.5, 2, { ground: { minX: -20, maxX: 20, minZ: -10, maxZ: 10 }, night: 1 });
    expect(sys.rainMesh.visible).toBe(true);
    // The intensities stay the cycle's (no easing toward the mode's own targets).
    expect(sys.rainIntensity).toBe(w.rain);
    w.force('clear', true);
    w.drive(sys);
    sys.update(1 / 60, new THREE.Vector3(0, 30, 0));
    expect(sys.rainMesh.visible).toBe(false);
    expect(sys.snowMesh.visible).toBe(false);
    expect(sys.mode).toBe('clear');
    sys.dispose();
  });

  it('dries the streets at 1/70 per second once the rain has stopped', () => {
    const w = new CurbsideWeather('city', seeded(3));
    w.force('storm', true);
    expect(w.wetness).toBe(1);
    w.force('clear');
    // The rain eases out over 12 s; wetness holds while it is still falling (> 0.05).
    run(w, 12);
    const wet = w.wetness;
    expect(w.rain).toBeLessThanOrEqual(0.05);
    run(w, 14);
    expect(wet - w.wetness).toBeCloseTo(14 / 70, 1);
    run(w, 200);
    expect(w.wetness).toBe(0);
  });

  it('holds a forced mode until released; auto lets the cycle run on', () => {
    const w = new CurbsideWeather('city', seeded(4));
    w.force('rain', true);
    run(w, 600);
    expect(w.cycle.isRaining).toBe(true);
    w.force('auto');
    run(w, 100);
    expect(w.cycle.isRaining).toBe(false);
  });

  it('snows only on Northridge (35 % of its showers), and lying snow melts into damp roads', () => {
    expect(snowShareFor('northridge')).toBe(SNOW_SHARE);
    for (const map of ['city', 'lowkey', 'testlake']) expect(snowShareFor(map)).toBe(0);
    // Many showers on the City: never snow.
    const city = new CurbsideWeather('city', seeded(5));
    let snowed = false;
    for (let i = 0; i < 40; i++) {
      city.cycle.set(true, 60);
      run(city, 5, 0.5);
      if (city.snow > 0) snowed = true;
      city.cycle.set(false, 10);
    }
    expect(snowed).toBe(false);
    // Northridge: about a third of showers snow.
    const ridge = new CurbsideWeather('northridge', seeded(6));
    let snowy = 0;
    for (let i = 0; i < 400; i++) {
      ridge.cycle.set(true, 60);
      if (ridge.cycle.isSnowing) snowy++;
    }
    expect(snowy / 400).toBeGreaterThan(0.25);
    expect(snowy / 400).toBeLessThan(0.45);
    // Snow lies, then melts, leaving the road damp.
    ridge.force('snow', true);
    expect(ridge.cover).toBeGreaterThan(0.5);
    expect(ridge.snow).toBeGreaterThan(0.5);
    ridge.force('clear');
    run(ridge, 30);
    expect(ridge.cover).toBeLessThan(1);
    expect(ridge.wetness).toBeGreaterThan(0);
    // A snowy state carried to the City turns to rain (no snow lies there).
    const fromRidge = new CurbsideWeather('northridge', seeded(7));
    fromRidge.force('snow', true);
    const toCity = new CurbsideWeather('city', seeded(8));
    toCity.restore(fromRidge.save());
    expect(toCity.snow).toBe(0);
    expect(toCity.cover).toBe(0);
    expect(toCity.rain).toBeGreaterThan(0.5);
    expect(toCity.wetness).toBeGreaterThan(0);
  });
});

describe('Rain light (the original SceneLighting)', () => {
  it('cuts the sun, raises the fill, lightens the shadows', () => {
    expect(rainLight(0)).toEqual({ sun: 1, fill: 1, shadow: 1 });
    const l = rainLight(1);
    expect(l.sun).toBeCloseTo(0.45, 9);
    expect(l.fill).toBeCloseTo(1.2, 9);
    expect(l.shadow).toBeCloseTo(0.35, 9);
    const sky = { sunIntensity: 1, hemiIntensity: 1, shadowStrength: 0.9, sun: { shadow: { intensity: 1 } } };
    rainBeforeSky(sky, 0.5);
    expect(sky.sunIntensity).toBeCloseTo(1 - 0.55 * 0.5, 9);
    expect(sky.hemiIntensity).toBeCloseTo(1.1, 9);
    rainAfterSky(sky, 0.5);
    expect(sky.sun.shadow.intensity).toBeCloseTo(0.9 * (1 - 0.65 * 0.5), 9);
  });
});

describe('See-through: the right occluders', () => {
  const mesh = (h: number, y = 0, mat: THREE.Material = new THREE.MeshStandardNodeMaterial()): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(10, h, 10), mat);
    m.position.y = y + h / 2;
    return m;
  };

  it('cuts the City\'s tall opaque meshes only (buildings, roofs, lamps), and Northridge\'s crowns on every map', () => {
    const root = new THREE.Group();
    const building = mesh(24);
    const roof = mesh(0.5, 24);
    const ground = mesh(0.2, -0.2);
    const kerb = mesh(0.3);
    const glass = mesh(30, 0, new THREE.MeshStandardNodeMaterial({ transparent: true }));
    const forestMat = new THREE.MeshStandardNodeMaterial();
    forestMat.name = 'curbside-forest';
    const tree = mesh(9, 0, forestMat);
    root.add(building, roof, ground, kerb, glass, tree);
    expect(applySeeThrough('city', [root])).toBe(3);
    const has = (m: THREE.Mesh, id: string) => fx(m.material as THREE.NodeMaterial).has(id);
    expect(has(building, 'see-through')).toBe(true);
    expect(has(roof, 'see-through')).toBe(true);
    expect(has(ground, 'see-through')).toBe(false);
    expect(has(kerb, 'see-through')).toBe(false);
    expect(has(glass, 'see-through')).toBe(false);
    expect(has(tree, 'canopy-cut')).toBe(true);
    // Low Key and Northridge: no building cut (the original cuts only the City's), the crowns still open.
    const other = new THREE.Group();
    const house = mesh(12);
    const tree2 = mesh(9, 0, (() => { const m = new THREE.MeshStandardNodeMaterial(); m.name = 'curbside-forest'; return m; })());
    other.add(house, tree2);
    expect(applySeeThrough('northridge', [other])).toBe(1);
    expect(fx(house.material as THREE.NodeMaterial).has('see-through')).toBe(false);
    expect(fx(tree2.material as THREE.NodeMaterial).has('canopy-cut')).toBe(true);
  });

  it('opens in the tilt and chase views (never first person); radius as the original\'s', () => {
    expect(seeThroughOn({ angled: true, chase: false, firstPerson: false })).toBe(true);
    expect(seeThroughOn({ angled: false, chase: true, firstPerson: false })).toBe(true);
    expect(seeThroughOn({ angled: false, chase: false, firstPerson: false })).toBe(false);
    expect(seeThroughOn({ angled: true, chase: true, firstPerson: true })).toBe(false);
    const eye = new THREE.Vector3(0, 40, 40);
    aimSeeThrough({ on: true, alive: true, x: 0, z: 0, driving: false, speed: 0, eye, forest: false });
    const u = seeThroughUniforms.uSeeThrough.value;
    expect(u.y).toBe(1);
    // 0.16 per metre of eye distance, 5..14 m.
    expect(u.w).toBeCloseTo(Math.min(14, Math.hypot(39, 40) * 0.16), 6);
    aimSeeThrough({ on: true, alive: true, x: 0, z: 0, driving: true, speed: 30, eye: new THREE.Vector3(0, 20, 10), forest: true });
    expect(u.y).toBe(0.9);
    expect(u.w).toBeCloseTo(Math.min(14, Math.max(5, Math.hypot(20 - 0.9, 10) * 0.16) + (CAR_REACH - 2) * 0.5), 6);
    expect(canopyUniform.value.z).toBe(14);
    aimSeeThrough({ on: false, alive: true, x: 0, z: 0, driving: false, speed: 0, eye, forest: false });
    expect(u.w).toBe(0);
    expect(canopyUniform.value.z).toBe(0);
  });
});

describe('Night-only and water-only effects cost nothing otherwise', () => {
  const view = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };

  it('steam: the original\'s planned vents (on every map, as it plans them), none by day, district tints at night', () => {
    expect(SteamVents.forMap('lowkey', 4711).vents.length).toBe(planSteamVents(4711).length);
    // None in the sea, wherever the lattice falls.
    const wet = (x: number): boolean => x > 0;
    expect(SteamVents.forMap('palmera', 4711, wet).vents).toEqual(planSteamVents(4711).filter((v) => v.x <= 0));
    const steam = SteamVents.forMap('city', 1337);
    expect(steam.vents.length).toBe(planSteamVents(1337).length);
    const fxs = new CountingFx();
    // By day (night < 0.1): nothing, whatever the dt.
    for (let i = 0; i < 100; i++) steam.update(0.1, view, 0.05, 1, fxs, 1, 0);
    expect(fxs.n).toBe(0);
    // At night: on average dt / 0.18 per vent in view.
    const r = seeded(9);
    let n = 0;
    for (let i = 0; i < 200; i++) n += steam.update(0.02, view, 1, 1, fxs, 1, 0, r);
    const inView = steam.vents.filter((v) => Math.abs(v.x) < 206 && Math.abs(v.z) < 206).length;
    expect(n / (200 * inView)).toBeCloseTo(0.02 / STEAM_EVERY, 1);
    expect(fxs.last!.vy).toBeGreaterThanOrEqual(0.7);
    expect(fxs.last!.sizeEnd).toBeGreaterThanOrEqual(4.2);
  });

  it('the world effects add no meshes of their own; foam and spray only with bodies on the water', () => {
    const fxs = new CountingFx();
    const world = new CurbsidePhase6World({ mapId: 'city', seed: 1337, tier: 'phone', particles: fxs, waterAt: null });
    expect(world.meshes.length).toBe(0);
    world.beginBodies();
    expect(world.addSwimmer('player', 0, 0, 0, 1)).toBe(false);
    world.frame({ dt: 0.016, time: 1, night: 0, tier: 'phone', particleScale: 0.5, view, focusX: 0, focusZ: 0, windX: 1, windZ: 0 });
    expect(fxs.n).toBe(0);
    expect(world.wakes).toBe(null);
  });

  it('the rain and snow meshes are hidden when dry', () => {
    const sys = new WeatherSystem(new THREE.Scene(), 40, 20);
    sys.drive({ rain: 0, snow: 0, wetness: 0.4, cover: 0 });
    sys.update(1 / 60, new THREE.Vector3(0, 30, 0), 3.5, 2, { ground: { minX: -20, maxX: 20, minZ: -10, maxZ: 10 } });
    expect(sys.rainMesh.visible).toBe(false);
    expect(sys.snowMesh.visible).toBe(false);
    sys.dispose();
  });
});

describe('Bodies on the water', () => {
  const view = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
  const sea = (x: number) => x > 10;

  it('tracks at most the tier\'s cap (phone 4 … ultra 24)', () => {
    for (const tier of ['phone', 'low', 'medium', 'high', 'ultra'] as const) {
      expect(waterBodyCap(tier)).toBe(WATER_DISTURBER_CAPS[tier]);
      const world = new CurbsidePhase6World({ mapId: 'lowkey', seed: 1, tier, particles: new CountingFx(), waterAt: (x) => sea(x) });
      world.beginBodies();
      for (let i = 0; i < 40; i++) car(world, `b${i}`, 12 + (i % 8), Math.floor(i / 8) * 3, 0, 0);
      expect(car(world, 'dry', 0, 0, 0, 0)).toBe(false);
      world.frame({ dt: 1 / 60, time: 0, night: 0, tier, particleScale: 1, view, focusX: 15, focusZ: 5, windX: 0, windZ: 0 });
      world.frame({ dt: 1 / 60, time: 0, night: 0, tier, particleScale: 1, view, focusX: 15, focusZ: 5, windX: 0, windZ: 0 });
      expect(world.water!.activeBodyCount).toBe(WATER_DISTURBER_CAPS[tier]);
      world.dispose();
    }
  });

  it('white water is as bright as the hour: near white at noon, dim and blue at night, warm at sunset', () => {
    const at = (hour: number) => {
      const k = sampleSky(hour, createSkyState());
      return sprayLight(k.skyColor, k.hemiIntensity, k.lightColor, k.lightIntensity, { r: 0, g: 0, b: 0 });
    };
    const noon = at(12.5), night = at(0), sunset = at(18.8);
    expect(Math.min(noon.r, noon.g, noon.b)).toBeGreaterThan(0.7);
    expect(night.g).toBeLessThan(0.2);
    expect(night.b).toBeGreaterThan(night.r * 2);
    expect(sunset.r).toBeGreaterThan(sunset.b);
  });

  it('a car ploughing through the sea disturbs the field and throws wake spray', () => {
    const fxs = new CountingFx();
    const world = new CurbsidePhase6World({ mapId: 'lowkey', seed: 1, tier: 'high', particles: fxs, waterAt: (x) => sea(x) });
    for (let i = 0; i < 40; i++) {
      world.beginBodies();
      car(world, 'car', 12 + i * 0.3, 0, Math.PI / 2, 18);
      world.frame({ dt: 1 / 60, time: i / 60, night: 0, tier: 'high', particleScale: 1, view, focusX: 15, focusZ: 0, windX: 0, windZ: 0 });
    }
    expect(world.splashes).toBeGreaterThan(0);
    expect(fxs.n).toBeGreaterThan(0);
    expect(Math.max(...[16, 17, 18, 19, 20].map((x) => world.wakes!.field.at(x, 0)))).toBeGreaterThan(0.2);
    expect(islandWake.foamOn.value).toBe(1);
    world.dispose();
  });

  it('the water shows the wakes of the place being played, not of the next one built behind it', () => {
    const at = { mapId: 'lowkey', seed: 1, tier: 'phone', particles: new CountingFx(), waterAt: (x: number) => sea(x) } as const;
    const frame = (w: CurbsidePhase6World): void => w.frame({ dt: 1 / 60, time: 1, night: 0, tier: 'phone', particleScale: 1, view, focusX: 15, focusZ: 0, windX: 0, windZ: 0 });
    const here = new CurbsidePhase6World(at);
    frame(here);
    const next = new CurbsidePhase6World(at);
    frame(here);
    expect([islandWake.tex.value, islandWake.foam.value]).toEqual([here.water!.texture, here.wakes!.field.texture]);
    // They turned back: it is let go of, and the water stays theirs.
    next.dispose();
    frame(here);
    expect(islandWake.foam.value).toBe(here.wakes!.field.texture);
    here.dispose();
  });
});

describe('Bodies on a bridge are on the road, not in the water (6.14.1)', () => {
  const load = (id: string): CityMapFile =>
    JSON.parse(readFileSync(resolve(__dirname, '..', `examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
  for (const id of ['city', 'lowkey'] as const) {
    it(`${id}: every car on a causeway over the sea gets no wake; one beside it in the sea does`, () => {
      const map = load(id);
      const g = graphFromMap(map);
      const f = bakeMapField(map, g);
      const wet = islandWaterAt(g, f, (map.piers ?? []) as unknown as Parameters<typeof islandWaterAt>[2]);
      const world = new CurbsidePhase6World({ mapId: id, seed: 1, tier: 'ultra', particles: new CountingFx(), waterAt: wet });
      const P = { x: 0, z: 0, tx: 0, tz: 1 };
      let overSea = 0;
      let beside = 0;
      for (let e = 0; e < g.edges.length; e++) {
        const E = g.edges[e];
        if (E.kind !== 'causeway') continue;
        for (let s = 0; s <= E.length; s += 4) {
          g.centre(e, s, P);
          if (coastDistance(f, P.x, P.z) > -2) continue;
          overSea++;
          world.beginBodies();
          // Down the middle and in either lane (the cars' 1.45 m bulk to the kerb).
          for (const lat of [0, E.width / 2 - 1.45, -(E.width / 2 - 1.45)]) {
            expect(car(world, 'car', P.x - P.tz * lat, P.z + P.tx * lat, 0, 0), `${id} edge ${e} s=${s} lateral ${lat}`).toBe(false);
          }
          expect(world.bodies.length).toBe(0);
          // Off the side, out in the sea: in the water.
          const off = E.width / 2 + 10;
          const x = P.x - P.tz * off, z = P.z + P.tx * off;
          if (coastDistance(f, x, z) < -2 && wet(x, z)) {
            beside++;
            expect(world.addSwimmer('swimmer', x, z, 0, 1)).toBe(true);
          }
        }
      }
      expect(overSea).toBeGreaterThan(20);
      expect(beside).toBeGreaterThan(10);
      world.dispose();
    });
  }

  it('a car on the deck leaves no wake or foam in the ground\'s water; one in the sea does', () => {
    const map = load('city');
    const g = graphFromMap(map);
    const f = bakeMapField(map, g);
    const wet = islandWaterAt(g, f, []);
    const e = g.edges.findIndex((E) => E.kind === 'causeway');
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    const E = g.edges[e];
    let s = E.length / 2;
    g.centre(e, s, P);
    const view = { minX: P.x - 60, maxX: P.x + 60, minZ: P.z - 60, maxZ: P.z + 60 };
    const dice = vi.spyOn(Math, 'random').mockImplementation(seeded(5));
    const run = (lat: number) => {
      const world = new CurbsidePhase6World({ mapId: 'city', seed: 1, tier: 'high', particles: new CountingFx(), waterAt: wet });
      let x = 0, z = 0;
      for (let i = 0; i < 40; i++) {
        g.centre(e, s + i * 0.3, P);
        x = P.x - P.tz * lat;
        z = P.z + P.tx * lat;
        world.beginBodies();
        car(world, 'car', x, z, Math.atan2(P.tx, P.tz), 18);
        world.frame({ dt: 1 / 60, time: i / 60, night: 1, tier: 'high', particleScale: 1, view, focusX: x, focusZ: z, windX: 0, windZ: 0 });
      }
      let foam = 0;
      for (let d = -6; d <= 6; d += 1) foam += world.wakes!.field.at(x - P.tx * d, z - P.tz * d);
      const out = { drops: world.drops, splashes: world.splashes, foam, active: world.water!.activeBodyCount };
      world.dispose();
      return out;
    };
    s = E.length / 2;
    const deck = run(0);
    expect(deck).toEqual({ drops: 0, splashes: 0, foam: 0, active: 0 });
    s = E.length / 2;
    const sea = run(E.width / 2 + 12);
    expect(sea.drops).toBeGreaterThan(20);
    expect(sea.active).toBe(1);
    expect(sea.splashes).toBeGreaterThan(0);
    // White along the hull and just behind it, not on every metre.
    expect(sea.foam).toBeGreaterThan(0.5);
    dice.mockRestore();
  });
});
