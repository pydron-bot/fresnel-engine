import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import {
  RoadGraph,
  SidewalkCrowdSim,
  TrafficSystem,
  WeatherSystem,
  PerfProbe,
  bakeInstancedModel,
  createHorizonBackdrop,
  edgeRadius,
  bakeKitPiece,
  mergeBackdrop,
  scatterOnRing,
  holdHalf,
  ringHeight,
  createShadowBox,
  fitShadowBox,
  SHADOW_SIZE_STEP,
  GLOW,
  LIGHTS_LINGER,
  createCarLightTrack,
  createSkyState,
  drawCarLights,
  lampsOn,
  sampleSky,
  trackCarLights,
  type GlowSprites,
  type CityMapFile,
} from '../src/index';
import { guardTimerQueries, timerQueryMayBegin } from '../src/webgpu/core/timing';
import { SHADOW_DIR_STEP } from '../src/webgpu/game/gameSky';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { LOAD_SIZES, loadSizesOf } from '../examples/curbside-city/tierSizes';
import { BACKDROP_KIT_FILES, BACKDROP_STYLES } from '../examples/curbside-city/backdrop';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * 6.6.2 (an external tester's real-GPU report): tier switches resize the load-sized pools, the WebGL timer-query
 * guard, the warm-up mark, the traffic draw range, the baked bird flock, the shadow fit's held size and the
 * horizon backdrop.
 */

function cityGraph(): { graph: RoadGraph; spawn: { x: number; z: number } } {
  const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8')) as CityMapFile;
  return { graph: RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges), spawn: map.places.spawn };
}

const inWorld = (t: TrafficSystem, parked: boolean) => t.agents.filter((a) => !a.away && !a.home && a.parked === parked).length;

describe('tier switch resizes the load-sized pools (both ways)', () => {
  it('Curbside sizes: phone 48 + 14 cars and 72 people, every other tier 96 + 26 and 120', () => {
    expect(loadSizesOf('phone')).toEqual(LOAD_SIZES.phone);
    for (const t of ['low', 'medium', 'high', 'ultra'] as const) expect(loadSizesOf(t)).toEqual(LOAD_SIZES.full);
    expect(LOAD_SIZES.phone.moving + LOAD_SIZES.phone.parked).toBe(62);
    expect(LOAD_SIZES.full.moving + LOAD_SIZES.full.parked).toBe(122);
  });

  it('traffic: High → Phone puts cars away, Phone → High brings them back, spread over the map', () => {
    const { graph, spawn } = cityGraph();
    const t = new TrafficSystem(new THREE.Scene(), graph, LOAD_SIZES.full.moving, () => 0, { profile: CURBSIDE_CITY_TRAFFIC, parkedCount: LOAD_SIZES.full.parked, seed: 1337 });
    const player = new THREE.Vector3(spawn.x, 0, spawn.z);
    t.update(1 / 60, 0, player);
    expect(t.movingCapacity).toBe(96);
    expect(t.parkedCapacity).toBe(26);
    const movingAtHigh = t.agents.filter((a) => !a.away && !a.parked).length;

    t.setDensity(48, 14, spawn.x, spawn.z);
    expect(t.density).toEqual({ moving: 48, parked: 14 });
    expect(t.agents.filter((a) => !a.away).length).toBe(62 + t.agents.filter((a) => a.home).length);
    expect(inWorld(t, true)).toBe(14);
    // Away cars are out of the world: far off, never simulated.
    for (const a of t.agents) if (a.away) expect(Math.abs(a.x)).toBeGreaterThan(1e5);
    for (let i = 0; i < 120; i++) t.update(1 / 60, i / 60, player);
    expect(t.agents.filter((a) => !a.away).length).toBe(62);
    for (const a of t.agents) if (a.away) expect(a.x).toBe(1e6);
    // Every other slot: the kept cars span the whole pool, not its first half.
    const kept = t.agents.filter((a) => !a.away && a.id < 96).map((a) => a.id);
    expect(Math.max(...kept)).toBeGreaterThan(90);

    t.setDensity(96, 26, spawn.x, spawn.z);
    expect(t.agents.filter((a) => !a.away).length).toBe(122);
    expect(t.agents.filter((a) => !a.away && !a.parked).length).toBe(movingAtHigh);
    // Brought back out of the way of the player (70–260 m), not at 1e6.
    for (const a of t.agents) expect(Math.abs(a.x)).toBeLessThan(1e5);
  });

  it('traffic draw range packs the cars in range into each batch, an empty batch draws nothing', () => {
    const { graph, spawn } = cityGraph();
    const t = new TrafficSystem(new THREE.Scene(), graph, 40, () => 0, { profile: CURBSIDE_CITY_TRAFFIC, parkedCount: 6, seed: 5 });
    const geos = new Map<string, THREE.BufferGeometry>();
    for (const a of t.agents) if (!geos.has(a.archetype)) geos.set(a.archetype, new THREE.BoxGeometry(2, 1.4, 4.4));
    t.attachVehicleArchetypes(geos);
    const batches = (t as unknown as { archetypeBatches: { mesh: THREE.InstancedMesh; agentIndices: number[] }[] }).archetypeBatches;
    t.refreshVisuals();
    expect(batches.reduce((n, b) => n + b.mesh.count, 0)).toBe(46);
    t.setDrawRange(spawn.x, spawn.z, 120);
    t.refreshVisuals();
    const near = t.agents.filter((a) => Math.hypot(a.x - spawn.x, a.z - spawn.z) <= 120).length;
    expect(batches.reduce((n, b) => n + b.mesh.count, 0)).toBe(near);
    for (const b of batches) expect(b.mesh.visible).toBe(b.mesh.count > 0);
    // A slot carries its own car's paint and place.
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (const b of batches) {
      for (let k = 0; k < b.mesh.count; k++) {
        b.mesh.getMatrixAt(k, m);
        const p = new THREE.Vector3().setFromMatrixPosition(m);
        const a = t.agents.find((x) => Math.abs(x.x - p.x) < 1e-3 && Math.abs(x.z - p.z) < 1e-3)!;
        expect(a).toBeTruthy();
        b.mesh.getColorAt(k, c);
        expect(c.getHex()).toBe(new THREE.Color(a.paintHex).getHex());
      }
    }
    // Put away cars take no slot.
    t.setDrawRange(0, 0, 0);
    t.setDensity(20, 3);
    t.refreshVisuals();
    expect(batches.reduce((n, b) => n + b.mesh.count, 0)).toBe(23);
  });

  it('crowd: Phone puts walkers away (held, far off), High lets them back for the recycling to place', () => {
    const { graph, spawn } = cityGraph();
    const sim = new SidewalkCrowdSim(graph, 120, { seed: 3 });
    sim.seedAround(spawn.x, spawn.z);
    sim.setDensity(72);
    expect(sim.density).toBe(72);
    const away = sim.pedestrians.filter((p) => p.dormant);
    expect(away.length).toBe(48);
    for (const p of away) {
      expect(p.sceneLocked).toBe(true);
      expect(p.x).toBe(1e6);
    }
    sim.setDensity(120);
    expect(sim.density).toBe(120);
    expect(sim.pedestrians.some((p) => p.sceneLocked)).toBe(false);
    // A walker a scene holds stays in the world.
    sim.pedestrians[5].sceneLocked = true;
    sim.setDensity(0);
    expect(sim.pedestrians[5].dormant).toBeFalsy();
  });

  it('weather: rain and snow draw the tier share of their pools', () => {
    const w = new WeatherSystem(new THREE.Scene() as never, 560, 280);
    w.setDensity(LOAD_SIZES.phone.weather);
    expect(w.rainMesh.count).toBe(Math.round(560 * 0.32));
    expect(w.snowMesh.count).toBe(Math.round(280 * 0.32));
    w.setDensity(1);
    expect(w.rainMesh.count).toBe(560);
    expect(w.snowMesh.count).toBe(280);
  });
});

describe('WebGL timer queries: one at a time (v6.6.2)', () => {
  /** three r186's WebGL timestamp pool, reduced: one GL TIME_ELAPSED query for the context, a pool per type. */
  function fakeBackend(maxQueries = 8) {
    const gl = { active: null as string | null, warnings: 0 };
    const pool = () => ({ activeQuery: null as number | null, currentQueryIndex: 0, maxQueries, offsets: new Map<string, number>() });
    const pools: Record<string, ReturnType<typeof pool>> = {};
    const backend = {
      isWebGPUBackend: false,
      timestampQueryPool: pools as Record<string, ReturnType<typeof pool> | undefined>,
      initTimestampQuery(type: string, uid: string) {
        const p = (pools[type] ??= pool());
        if (p.currentQueryIndex + 2 > p.maxQueries) {
          // three: resolve and reset, forgetting a query that may still be running.
          p.currentQueryIndex = 0;
          p.offsets.clear();
          p.activeQuery = null;
        }
        const off = p.currentQueryIndex;
        p.currentQueryIndex += 2;
        p.offsets.set(uid, off);
        if (p.activeQuery !== null) return;
        if (gl.active !== null) gl.warnings++; // "beginQuery: a query is already active"
        else gl.active = uid;
        p.activeQuery = off;
      },
      prepareTimestampBuffer(type: string, uid: string) {
        const p = pools[type]!;
        const off = p.offsets.get(uid);
        if (off === undefined || p.activeQuery !== off) return;
        if (gl.active === uid) gl.active = null;
        p.activeQuery = null;
      },
    };
    return { backend, gl };
  }

  /** A frame: a scene pass with a nested shadow pass and a compute dispatch inside it. */
  function frame(b: ReturnType<typeof fakeBackend>['backend'], f: number) {
    b.initTimestampQuery('render', `scene:f${f}`);
    b.initTimestampQuery('render', `shadow:f${f}`);
    b.prepareTimestampBuffer('render', `shadow:f${f}`);
    b.initTimestampQuery('compute', `particles:f${f}`);
    b.prepareTimestampBuffer('compute', `particles:f${f}`);
    b.prepareTimestampBuffer('render', `scene:f${f}`);
  }

  it('unguarded, a compute pass inside a render pass and a pool wrapping mid-pass start a second query', () => {
    const { backend, gl } = fakeBackend();
    for (let f = 0; f < 40; f++) frame(backend, f);
    expect(gl.warnings).toBeGreaterThan(30);
  });

  it('guarded, never', () => {
    const { backend, gl } = fakeBackend();
    expect(guardTimerQueries(backend)).toBe(true);
    expect(guardTimerQueries(backend)).toBe(false);
    for (let f = 0; f < 400; f++) frame(backend, f);
    expect(gl.warnings).toBe(0);
    expect(gl.active).toBe(null);
  });

  it('may begin only with no query running in any pool; WebGPU is left alone', () => {
    expect(timerQueryMayBegin({})).toBe(true);
    expect(timerQueryMayBegin({ render: { activeQuery: null }, compute: { activeQuery: null } })).toBe(true);
    expect(timerQueryMayBegin({ render: { activeQuery: 4 }, compute: { activeQuery: null } })).toBe(false);
    expect(guardTimerQueries({ isWebGPUBackend: true, initTimestampQuery() {}, prepareTimestampBuffer() {} })).toBe(false);
  });
});

describe('warm-up mark (v6.6.2)', () => {
  it('the frame interval open at markWarm (loading, the GPU drain) is no hitch after warm-up', () => {
    const fake = { backend: {}, _nodes: {} } as unknown as Parameters<typeof PerfProbe.attach>[0];
    const probe = PerfProbe.attach(fake, { autoWarmFrames: 1e9 });
    let t = 1000;
    for (let i = 0; i < 5; i++) probe.beginFrame((t += 16));
    probe.markWarm();
    // The first game frame starts 2.6 s after the last warm-up frame (the WebGL freeze behind the loading screen).
    probe.beginFrame((t += 2600));
    for (let i = 0; i < 5; i++) probe.beginFrame((t += 16));
    expect(probe.sinceWarm().hitches.over50).toBe(0);
    expect(probe.sinceWarm().frames).toBe(5);
    // A real freeze in play still counts.
    probe.beginFrame((t += 400));
    expect(probe.sinceWarm().hitches.over50).toBe(1);
    probe.detach();
  });
});

describe('low-view draw savings and shadows (v6.6.2)', () => {
  it('bakes an untextured multi-part model into one instanced draw', () => {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.3 }));
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 0.5), new THREE.MeshStandardMaterial({ color: 0x556677, roughness: 0.5, side: THREE.DoubleSide }));
    wing.position.set(0, 0.5, 0);
    root.add(body, wing);
    const inst = bakeInstancedModel(root, 14, 'birds')!;
    expect(inst.isInstancedMesh).toBe(true);
    expect(inst.count).toBe(0);
    expect(inst.geometry.attributes.position.count).toBe(72);
    expect(inst.geometry.attributes.color).toBeTruthy();
    expect((inst.material as THREE.MeshStandardMaterial).roughness).toBeCloseTo(0.4);
    expect((inst.material as THREE.Material).side).toBe(THREE.DoubleSide);
    // The wing's offset is baked in.
    inst.geometry.computeBoundingBox();
    expect(inst.geometry.boundingBox!.max.y).toBeCloseTo(0.55);
    // Textured parts are not baked.
    const tex = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
    expect(bakeInstancedModel(tex, 4)).toBe(null);
  });

  it('shadow box size holds between steps (no flip at a step boundary), and the light turns in 0.2° steps', () => {
    expect(holdHalf(36, 36)).toBe(36);
    expect(holdHalf(36, 30)).toBe(36);
    expect(holdHalf(36, 24)).toBe(24);
    expect(holdHalf(36, 42)).toBe(42);
    const box = createShadowBox();
    const toLight = new THREE.Vector3(0.4, 0.7, 0.3).normalize();
    // Find a view width where the box steps up, then hover about it (a lead camera at speed).
    const sizeAt = (w: number) => fitShadowBox({ minX: -w, minZ: -12, maxX: w, maxZ: 12 }, toLight, 1024, createShadowBox()).halfWidth;
    let edge = 20;
    while (sizeAt(edge + 0.05) === sizeAt(edge)) edge += 0.05;
    const sizes: number[] = [];
    for (let i = 0; i < 200; i++) {
      const w = edge + Math.sin(i * 0.7) * 0.5;
      fitShadowBox({ minX: -w, minZ: -12, maxX: w, maxZ: 12 }, toLight, 1024, box, true);
      sizes.push(box.halfWidth);
    }
    let flips = 0;
    for (let i = 1; i < sizes.length; i++) if (sizes[i] !== sizes[i - 1]) flips++;
    expect(flips).toBeLessThanOrEqual(1);
    const fresh = createShadowBox();
    let freeFlips = 0;
    let last = 0;
    for (let i = 0; i < 200; i++) {
      const w = edge + Math.sin(i * 0.7) * 0.5;
      fitShadowBox({ minX: -w, minZ: -12, maxX: w, maxZ: 12 }, toLight, 1024, fresh);
      if (i > 0 && fresh.halfWidth !== last) freeFlips++;
      last = fresh.halfWidth;
    }
    expect(freeFlips).toBeGreaterThan(20);
    expect(SHADOW_SIZE_STEP).toBe(6);
    expect(SHADOW_DIR_STEP).toBeCloseTo((0.2 * Math.PI) / 180);
  });

  it('horizon backdrop: one mesh of rolling hills rising from the foot, easing down outward, facing up', () => {
    expect(ringHeight(1, 0, 80)).toBe(0);
    let top = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.05) for (let t = 0; t <= 1; t += 0.05) top = Math.max(top, ringHeight(a, t, 80));
    expect(top).toBeLessThanOrEqual(80);
    expect(top).toBeGreaterThan(55);
    expect(ringHeight(1, 1, 80)).toBeLessThan(ringHeight(1, 0.5, 80));
    const mesh = createHorizonBackdrop({ cx: 10, cz: -20, gap: 500, width: 1000, height: 80, low: 0x445533, high: 0x667744, peak: 0xffffff, peakFrom: 70 });
    expect(mesh.castShadow).toBe(false);
    const n = mesh.geometry.attributes.normal;
    let up = 0;
    for (let i = 0; i < n.count; i++) if (n.getY(i) > 0) up++;
    expect(up / n.count).toBeGreaterThan(0.95);
    mesh.geometry.computeBoundingSphere();
    expect(mesh.geometry.boundingSphere!.center.x).toBeCloseTo(10, 0);
    // A long map: the ring follows its edge (300 m past a 1000 × 400 m map's long and short sides alike).
    expect(edgeRadius(0, 1000, 400)).toBeCloseTo(1000);
    expect(edgeRadius(Math.PI / 2, 1000, 400)).toBeCloseTo(400);
    const long = createHorizonBackdrop({ cx: 0, cz: 0, halfX: 1000, halfZ: 400, gap: 300, width: 900, height: 60, low: 0, high: 0 });
    const p = long.geometry.attributes.position;
    let nearestZ = Infinity;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 5) nearestZ = Math.min(nearestZ, Math.abs(p.getZ(i)));
    expect(nearestZ).toBeCloseTo(700, -1);
  });
});

describe('Low Key: no kerbside parking over the props (v6.6.2)', () => {
  it("the traffic's own kerbside spots skip palms, lamps and bins (16 did on Low Key, 2 on Northridge)", () => {
    for (const id of ['lowkey', 'northridge']) {
      const m = JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')) as CityMapFile & { parking: { x: number; z: number; heading: number }[]; props: { kind: string; x: number; z: number }[] };
      const graph = RoadGraph.fromNetwork(m.roads.nodes, m.roads.edges);
      const inSpot = (s: { x: number; z: number; heading: number }, p: { x: number; z: number }, pad: number) => {
        const dx = p.x - s.x, dz = p.z - s.z;
        const sn = Math.sin(s.heading), cs = Math.cos(s.heading);
        return Math.abs(dx * sn + dz * cs) < 2.6 + pad && Math.abs(dx * cs - dz * sn) < 1.05 + pad;
      };
      const blocked = (x: number, z: number, heading: number) => m.props.some((p) => inSpot({ x, z, heading }, p, 0.45));
      const spotsOf = (t: TrafficSystem) => (t as unknown as { parkingSpots: { x: number; z: number; heading: number }[] }).parkingSpots;
      const before = spotsOf(new TrafficSystem(new THREE.Scene(), graph, 4, () => 0, { parkedCount: 2, parkingSpots: m.parking }));
      const after = spotsOf(new TrafficSystem(new THREE.Scene(), graph, 4, () => 0, { parkedCount: 2, parkingSpots: m.parking, parkingBlocked: blocked }));
      const bad = (spots: { x: number; z: number; heading: number }[]) => spots.filter((s) => m.props.some((p) => inSpot(s, p, 0.35))).length;
      expect(bad(before)).toBeGreaterThan(0);
      expect(bad(after)).toBe(0);
      // The map's own spots all stay.
      expect(after.length).toBeGreaterThanOrEqual(m.parking.length);
    }
  });
});

describe('headlights at dusk and at night (v6.6.2)', () => {
  const dims = { halfWidth: 0.93, front: 2.25, rear: 2.18, height: 1.42, lampX: 0.66 };
  /** Headlight cones drawn for a car whose lamps are `on`, at `hour`. */
  const cones = (hour: number, on: number): number => {
    const night = sampleSky(hour, createSkyState()).night;
    let n = 0;
    const glows = {
      addFlat: (...a: number[]) => { if (a[9] === GLOW.cone && a[6] > 0) n++; },
      addFacing: () => undefined,
      faceAmount: () => 0,
      addUpright: () => undefined,
    } as unknown as GlowSprites;
    drawCarLights(glows, { dims, x: 0, z: 0, sin: 0, cos: 1, heading: 0, floor: 0, beams: night * on, brake: 0, speed: 0, siren: false }, 0, night);
    return n;
  };
  const stoodStill = (seconds: number) => {
    const rec = createCarLightTrack();
    trackCarLights(rec, 0, 0, 0, 1, 1 / 60);
    for (let t = 0; t < 2; t += 1 / 60) trackCarLights(rec, 0, t * 10, 0, 1, 1 / 60);
    for (let t = 0; t < seconds; t += 1 / 60) trackCarLights(rec, 0, 20, 0, 1, 1 / 60);
    return rec;
  };

  it('a car waiting in a queue with its driver keeps its beams at 19:48, 22:00 and 00:00 (it went dark after 20 s)', () => {
    const queued = stoodStill(45);
    expect(lampsOn(queued, false)).toBe(0); // the original's rule alone: dark after LIGHTS_LINGER
    expect(LIGHTS_LINGER).toBe(20);
    for (const h of [19.8, 22, 0, 3]) expect(cones(h, lampsOn(queued, false, true))).toBe(1);
    // Nobody at the wheel (parked), or burnt out: dark, as the original.
    expect(lampsOn(queued, false, false)).toBe(0);
    expect(lampsOn(queued, true, true)).toBe(0);
    // Moving: on whether driven or not (the original's rule), at dusk and at night; never by day.
    const moving = stoodStill(5);
    expect(lampsOn(moving, false)).toBe(1);
    for (const h of [19.8, 22, 0]) expect(cones(h, lampsOn(moving, false))).toBe(1);
    expect(cones(13, lampsOn(moving, false, true))).toBe(0);
  });

  it('night is the original keyframes: 0.62 at sunset 19:48, 1 from 22:00 through midnight', () => {
    const s = createSkyState();
    expect(sampleSky(19.8, s).night).toBeCloseTo(0.62);
    expect(sampleSky(22, s).night).toBe(1);
    expect(sampleSky(0, s).night).toBe(1);
    // 22:00 and 00:00 are the same key (exposure, light, fill): a 1:1 port.
    const a = { ...sampleSky(22, createSkyState()) };
    const b = { ...sampleSky(0, createSkyState()) };
    expect(a.exposure).toBe(b.exposure);
    expect(a.lightIntensity).toBeCloseTo(b.lightIntensity);
    expect(a.hemiIntensity).toBeCloseTo(b.hemiIntensity);
  });
});

describe('kit-built backdrop (Kenney Nature Kit, v6.6.2)', () => {
  const load = (f: string) =>
    new Promise<THREE.Object3D>((res, rej) => {
      const buf = readFileSync(resolve(__dirname, `../examples/public/assets/curbside/backdrop/kenney-nature/${f}.glb`));
      new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', (g) => res(g.scene), rej);
    });

  it('bakes a kit model to vertex colours through the map palette, and everything into one geometry', async () => {
    const pine = await load('tree_pineTallA');
    const g = bakeKitPiece(pine, BACKDROP_STYLES.northridge.palette)!;
    expect(g.index).toBe(null);
    const col = g.attributes.color;
    const seen = new Set<number>();
    for (let i = 0; i < col.count; i++) seen.add(new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHex());
    // Frosted needles and dark bark, not the kit's own teal and orange.
    expect(seen).toEqual(new Set([BACKDROP_STYLES.northridge.palette.leafsDark, BACKDROP_STYLES.northridge.palette.woodBarkDark]));
    const ring = { cx: 0, cz: 0, halfX: 500, halfZ: 300, gap: 200, width: 800, height: 100, seed: 3, base: 0 };
    const spots = scatterOnRing(ring, 50, { tFrom: 0.05, tTo: 0.4, scale: [18, 30], seed: 9 });
    expect(spots).toEqual(scatterOnRing(ring, 50, { tFrom: 0.05, tTo: 0.4, scale: [18, 30], seed: 9 }));
    for (const s of spots) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThan(300 + 200 - 1);
      expect(s.y).toBeCloseTo(ringHeight(s.a, s.t, 100, 3));
    }
    const hills = createHorizonBackdrop({ cx: 0, cz: 0, halfX: 500, halfZ: 300, gap: 200, width: 800, height: 100, low: 0x445533, high: 0x667744, seed: 3 }).geometry;
    const merged = mergeBackdrop(hills, [{ geometry: g, spots }]);
    expect(merged.attributes.position.count).toBe((hills.index ? hills.index.count : hills.attributes.position.count) + g.attributes.position.count * 50);
    expect(Object.keys(merged.attributes).sort()).toEqual(['color', 'normal', 'position']);
    // The hills plus 50 pines: one geometry, one draw.
    expect(merged.attributes.position.count / 3).toBeLessThan(40000);
  });

  it('each map has its style: green treelines, snowy pines, cliffs and palms on the coasts', () => {
    expect(BACKDROP_STYLES.city.pieces.flatMap((p) => p.files)).toContain('tree_oak');
    expect(BACKDROP_STYLES.northridge.pieces.flatMap((p) => p.files).every((f) => f.startsWith('tree_pine'))).toBe(true);
    for (const m of ['lowkey', 'testlake'] as const) {
      const files = BACKDROP_STYLES[m].pieces.flatMap((p) => p.files);
      expect(files).toContain('cliff_large_rock');
      expect(files.some((f) => f.startsWith('tree_palm'))).toBe(true);
    }
    const used = new Set(Object.values(BACKDROP_STYLES).flatMap((s) => s.pieces.flatMap((p) => p.files)));
    expect([...used].sort()).toEqual([...BACKDROP_KIT_FILES].sort());
  });
});
