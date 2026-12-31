/**
 * Regression tests for verified AI / assets / audio / animation bugs (see commit message for the list).
 * Each `describe` block pins one fix so it cannot silently regress.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AnimationStateMachine,
  AssetLibrary,
  AudioBus,
  ProceduralMusicEngine,
  SeededRandom,
  SpatialHash2D,
  type MusicDef,
} from '../src';
import {
  CrowdSystem,
  DogPackSystem,
  OffshorePredatorSystem,
  RoadGraph,
  SeagullFlockSystem,
  SidewalkCrowdSim,
  TrafficSystem,
  WildlifeHerdSystem,
  type RoadEdge,
  type TrafficAgent,
} from '../src/kits/urban';
import {
  VehicleGlbLibrary,
  VehicleGlbLoadError,
} from '../src/kits/vehicles';
import {
  CharacterBatch,
  CharacterBodies,
} from '../src/kits/characters';
import {
  FormantVoice,
} from '../src/kits/stylized';
import { holdParamAt } from '../src/audio/formantVoice';
import { EXO_MUSIC_PRESETS } from '../examples/exogenesis/musicPresets';
import { TEST_SPECIES, TEST_TRAFFIC_PROFILE } from './fixtures/engineFixtures';

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function placeCar(g: RoadGraph, a: TrafficAgent, e: RoadEdge, t: number, trait: TrafficAgent['trait'], maxSpeed: number): void {
  const p = g.lanePosition(e, t, 2.6);
  Object.assign(a, {
    edge: e, t, x: p.x, z: p.z, yaw: Math.atan2(e.dx, e.dz), trait, maxSpeed, speed: maxSpeed,
    nextEdge: null, inTurn: false, laneOffset: 2.6, overtaking: false, parked: false, occupied: true,
    emergency: false, isPolice: false, reactTimer: 0,
  });
}

function parkFarAway(a: TrafficAgent, k: number): void {
  a.parked = true;
  a.occupied = false;
  a.x = 5000 + k * 20;
  a.z = 5000;
}

function minMovingPairDistance(agents: readonly TrafficAgent[]): number {
  let m = Infinity;
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      if (agents[i].parked || agents[j].parked) continue;
      m = Math.min(m, Math.hypot(agents[i].x - agents[j].x, agents[i].z - agents[j].z));
    }
  }
  return m;
}

/** Counts 'dispose' events fired by every InstancedMesh currently in `root`. */
function watchInstancedDispose(root: THREE.Object3D, known: THREE.InstancedMesh[] = []): { meshes: THREE.InstancedMesh[]; count: () => number } {
  const meshes: THREE.InstancedMesh[] = [];
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && !known.includes(o as THREE.InstancedMesh)) {
      const m = o as THREE.InstancedMesh;
      meshes.push(m);
      m.addEventListener('dispose', () => n++);
    }
  });
  return { meshes, count: () => n };
}

/** Minimal Web Audio stand-in: records every scheduled `start()` and AudioParam automation call. */
function fakeAudioContext() {
  const starts: { t: number; now: number }[] = [];
  const paramCalls: string[] = [];
  let buffers = 0;
  const ctx: Record<string, unknown> & { currentTime: number } = { currentTime: 0, sampleRate: 4000, state: 'running' };
  const PARAMS = new Set(['gain', 'frequency', 'Q', 'detune', 'delayTime', 'pan', 'playbackRate', 'offset']);
  const mkParam = () => {
    const p: Record<string, unknown> = { value: 0 };
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) {
      p[m] = () => {
        paramCalls.push(m);
        return p;
      };
    }
    return p;
  };
  const mkNode = (): unknown =>
    new Proxy({} as Record<string | symbol, unknown>, {
      get(o, k) {
        if (k in o) return o[k];
        if (typeof k !== 'string' || k === 'then') return undefined;
        if (PARAMS.has(k)) return (o[k] = mkParam());
        if (k === 'connect') return (d: unknown) => d;
        if (k === 'start') return (t?: number) => starts.push({ t: t ?? ctx.currentTime, now: ctx.currentTime });
        return () => undefined;
      },
      set(o, k, v) {
        o[k] = v;
        return true;
      },
    });
  ctx.destination = mkNode();
  ctx.createBuffer = (ch: number, len: number, sr: number) => {
    buffers++;
    const data = Array.from({ length: ch }, () => new Float32Array(len));
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (c: number) => data[c] };
  };
  const proxy = new Proxy(ctx, {
    get(o, k) {
      if (k in o) return o[k as string];
      if (typeof k === 'string' && k.startsWith('create')) return () => mkNode();
      if (k === 'close' || k === 'resume') return () => Promise.resolve();
      return undefined;
    },
  });
  return { ctx: proxy as unknown as BaseAudioContext & { currentTime: number }, raw: ctx, starts, paramCalls, buffers: () => buffers };
}

// ---------------------------------------------------------------------------------------------
// 1. Speeders: no head-on overtakes
// ---------------------------------------------------------------------------------------------
describe('traffic overtaking (speeders) is judged against lane geometry', () => {
  function straightRoad(): RoadGraph {
    const g = new RoadGraph();
    for (let k = 0; k < 6; k++) g.addNode(0, k * 220, false);
    for (let k = 0; k < 5; k++) g.addBidirectional(k, k + 1, 13.5, 11);
    return g;
  }

  it('never drives head-on into oncoming traffic, completes the pass and merges back', () => {
    const g = straightRoad();
    const traffic = new TrafficSystem(new THREE.Scene(), g, 10, () => 0, { seed: 7, profile: TEST_TRAFFIC_PROFILE });
    const A = traffic.agents;
    const fwd = (k: number) => g.edges.find((e) => e.from === k && e.to === k + 1)!;
    const back = (k: number) => g.edges.find((e) => e.from === k + 1 && e.to === k)!;
    placeCar(g, A[0], fwd(0), 0.05, 'speeder', 17);
    placeCar(g, A[1], fwd(0), 0.16, 'normal', 7);
    // Oncoming stream, including cars that slowed down (they used to become "overtake targets").
    const oncoming = [[0, 0.5, 3], [1, 0.2, 12], [1, 0.5, 2], [2, 0.3, 12], [2, 0.9, 12], [3, 0.5, 12]] as const;
    oncoming.forEach(([k, t, v], q) => placeCar(g, A[2 + q], back(k), t, 'normal', v));
    for (let q = 8; q < A.length; q++) parkFarAway(A[q], q);

    let minOncoming = Infinity;
    let wrongLaneMetres = 0;
    let overtook = false;
    for (let k = 0; k < 20 * 60; k++) {
      traffic.update(0.05, k * 0.05);
      const s = A[0];
      if (s.overtaking) overtook = true;
      if (s.laneOffset < 0) wrongLaneMetres += s.speed * 0.05;
      for (let q = 2; q < 8; q++) minOncoming = Math.min(minOncoming, Math.hypot(A[q].x - s.x, A[q].z - s.z));
    }
    expect(minOncoming).toBeGreaterThan(3.0); // was 0.20 m at 16 m/s
    expect(wrongLaneMetres).toBeLessThan(120); // was ~370 m in the wrong lane
    expect(overtook).toBe(true);
    expect(A[0].laneOffset).toBeGreaterThan(2.0); // merged back
  });

  it('refuses to start an overtake while an oncoming car is within the time-to-collision window', () => {
    const g = straightRoad();
    const traffic = new TrafficSystem(new THREE.Scene(), g, 10, () => 0, { seed: 3, profile: TEST_TRAFFIC_PROFILE });
    const A = traffic.agents;
    const fwd0 = g.edges.find((e) => e.from === 0 && e.to === 1)!;
    const back0 = g.edges.find((e) => e.from === 1 && e.to === 0)!;
    placeCar(g, A[0], fwd0, 0.05, 'speeder', 17);
    placeCar(g, A[1], fwd0, 0.15, 'normal', 7);
    placeCar(g, A[2], back0, 0.45, 'normal', 12); // ~95 m ahead, closing at ~29 m/s
    for (let q = 3; q < A.length; q++) parkFarAway(A[q], q);
    let minDist = Infinity;
    for (let k = 0; k < 20 * 6; k++) {
      traffic.update(0.05, k * 0.05);
      minDist = Math.min(minDist, Math.hypot(A[2].x - A[0].x, A[2].z - A[0].z));
      if (Math.hypot(A[2].x - A[0].x, A[2].z - A[0].z) < 60 && A[2].z > A[0].z) expect(A[0].laneOffset).toBeGreaterThan(0.5);
    }
    expect(minDist).toBeGreaterThan(3.0);
  });
});

// ---------------------------------------------------------------------------------------------
// 2. Junction right-of-way + pedestrian separation
// ---------------------------------------------------------------------------------------------
describe('junction arbitration', () => {
  function plusJunction(): RoadGraph {
    const g = new RoadGraph();
    const c = g.addNode(0, 0, false).id;
    const arms = [[-70, 0], [70, 0], [0, -70], [0, 70]].map(([x, z]) => g.addNode(x, z, false).id);
    for (const a of arms) g.addBidirectional(a, c, 13.5, 11);
    return g;
  }

  it('two perpendicular cars at an unsignalised junction never overlap (was 0.33 m)', () => {
    const g = plusJunction();
    const traffic = new TrafficSystem(new THREE.Scene(), g, 8, () => 0, { seed: 11 });
    const A = traffic.agents;
    const westIn = g.edges.find((e) => e.from === 1 && e.to === 0)!;
    const southIn = g.edges.find((e) => e.from === 3 && e.to === 0)!;
    placeCar(g, A[0], westIn, 0.4, 'normal', 12);
    placeCar(g, A[1], southIn, 0.4, 'normal', 12);
    for (let q = 2; q < A.length; q++) parkFarAway(A[q], q);
    let minD = Infinity;
    let sawHolder = false;
    const through = [false, false];
    for (let k = 0; k < 20 * 20 && !(through[0] && through[1]); k++) {
      traffic.update(0.05, k * 0.05);
      minD = Math.min(minD, Math.hypot(A[0].x - A[1].x, A[0].z - A[1].z));
      const holders = traffic.junctionHolders(0);
      if (holders.length > 0) sawHolder = true;
      expect(holders.length).toBeLessThanOrEqual(1); // perpendicular approaches never share the box
      for (const q of [0, 1]) if (A[q].edge.from === 0 && !A[q].inTurn) through[q] = true;
    }
    expect(sawHolder).toBe(true);
    expect(minD).toBeGreaterThan(3.0);
    expect(through).toEqual([true, true]); // both got through: no deadlock
  });

  it('keeps every pair of cars apart on a grid with signalised and unsignalised junctions, without gridlock', () => {
    for (const seed of [1, 3, 4, 9]) {
      const g = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60 });
      const traffic = new TrafficSystem(new THREE.Scene(), g, 12, () => 0, { seed, profile: TEST_TRAFFIC_PROFILE });
      const still = new Array(traffic.agents.length).fill(0);
      let maxStill = 0;
      let minD = Infinity;
      for (let k = 0; k < 20 * 150; k++) {
        traffic.update(0.05, k * 0.05);
        minD = Math.min(minD, minMovingPairDistance(traffic.agents));
        traffic.agents.forEach((a, q) => {
          still[q] = a.speed < 0.1 ? still[q] + 0.05 : 0;
          maxStill = Math.max(maxStill, still[q]);
        });
      }
      expect(minD, `seed ${seed}`).toBeGreaterThan(3.5);
      expect(maxStill, `seed ${seed}`).toBeLessThan(35);
    }
  });

  it('SpatialHash2D queries match brute force', () => {
    const rng = new SeededRandom(5);
    const pts = Array.from({ length: 400 }, () => ({ x: rng.range(-50, 50), z: rng.range(-50, 50) }));
    const grid = new SpatialHash2D(2.0);
    grid.rebuild(pts);
    const out: { x: number; z: number }[] = [];
    for (let q = 0; q < 50; q++) {
      const x = rng.range(-50, 50), z = rng.range(-50, 50);
      grid.queryInto(x, z, 2.0, out);
      const brute = pts.filter((p) => Math.hypot(p.x - x, p.z - z) <= 2.0);
      expect(new Set(out)).toEqual(new Set(brute));
    }
  });

  it('CrowdSystem pedestrians keep personal space (separation applied)', () => {
    const run = (sep: boolean) => {
      const g = RoadGraph.createGrid({ cols: 2, rows: 2, spacing: 80 });
      const crowd = new CrowdSystem(new THREE.Scene(), g, 24);
      crowd.separationEnabled = sep;
      const e = g.edges[0];
      const rng = new SeededRandom(2);
      for (const p of crowd.pedestrians) {
        const base = g.lanePosition(e, 0.4, e.roadWidth * 0.5 + 1.55);
        p.edge = e;
        p.side = 1;
        p.t = 0.4;
        p.x = base.x + rng.range(-0.6, 0.6);
        p.z = base.z + rng.range(-0.6, 0.6);
        p.baseSpeed = 1.3;
      }
      for (let k = 0; k < 40; k++) crowd.update(0.05, k * 0.05);
      let m = Infinity;
      const P = crowd.pedestrians;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) m = Math.min(m, Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z));
      return m;
    };
    const withSep = run(true);
    const withoutSep = run(false);
    expect(withSep).toBeGreaterThan(withoutSep * 2);
    expect(withSep).toBeGreaterThan(0.25);
  });

  it('SidewalkCrowdSim pedestrians spread out of a tight clump', () => {
    const run = (sep: boolean) => {
      const g = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60 });
      const sim = new SidewalkCrowdSim(g, 20, { seed: 4 });
      sim.separationEnabled = sep;
      const rng = new SeededRandom(9);
      const anchor = sim.pedestrians[0];
      for (const p of sim.pedestrians) {
        p.x = anchor.x + rng.range(-0.5, 0.5);
        p.z = anchor.z + rng.range(-0.5, 0.5);
        p.walk = { ...anchor.walk };
        p.pauseTimer = 5; // standing around: only separation can move them apart
      }
      const target = { x: anchor.x, z: anchor.z, inCar: false, alive: true };
      for (let k = 0; k < 30; k++) sim.update(0.05, k * 0.05, 12, 0, target, [], null);
      let m = Infinity;
      const P = sim.pedestrians;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) m = Math.min(m, Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z));
      return m;
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Music scheduler stall burst
// ---------------------------------------------------------------------------------------------
describe('ProceduralMusicEngine', () => {
  const mood = (): MusicDef => {
    const withDrums = Object.values(EXO_MUSIC_PRESETS).find((m) => (m.drumTracks?.length ?? 0) > 0 && !m.score);
    return (withDrums ?? Object.values(EXO_MUSIC_PRESETS)[0]) as MusicDef;
  };

  it('re-syncs after a main-thread stall instead of scheduling a burst in the past', () => {
    const fake = fakeAudioContext();
    const m = mood();
    const eng = new ProceduralMusicEngine(fake.ctx, fake.ctx.destination as AudioNode, () => m, 1, 0.1, false);
    for (let k = 0; k < 40; k++) {
      fake.raw.currentTime += 0.2;
      eng.tick();
    }
    fake.starts.length = 0;
    fake.raw.currentTime += 0.2;
    eng.tick();
    const normalTick = fake.starts.length;

    fake.starts.length = 0;
    fake.raw.currentTime += 4.0; // 4 s main-thread stall
    eng.tick();
    const inPast = fake.starts.filter((s) => s.t < s.now - 1e-6).length;
    expect(inPast).toBe(0); // was 101 of 165
    // At most one lookahead window's worth of events (plus the normal per-tick share), not the 4 s backlog.
    expect(fake.starts.length).toBeLessThanOrEqual(Math.max(30, normalTick * 10));
    eng.dispose();
  });

  it('tracks audible sixteenths and blank bars without advancing a score on skip', () => {
    const fake = fakeAudioContext();
    const m: MusicDef = { ...mood(), score: [{ name: 'A', bars: [{}, {}] }], pulseRate: 120, form: 'A', barSteps: 16 };
    const eng = new ProceduralMusicEngine(fake.ctx, fake.ctx.destination as AudioNode, () => m, 1, 0.1, false);
    expect(eng.stepAt(-1)).toBe(-1);
    fake.raw.currentTime = 0.4;
    eng.tick();
    const first = eng.stepAt(0.4);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(eng.stepAt(0.65)).toBe(first + 2);
    expect(eng.played.chord).toBe(0);
    const count = eng.played.chords;
    eng.skipChord();
    expect(eng.played.chords).toBe(count);
    eng.dispose();
  });

  it('can advance a free mood during preview without double-counting a pending chord', () => {
    const fake = fakeAudioContext();
    const m: MusicDef = { ...mood(), order: 'cycle', chordMin: 5, chordMax: 5 };
    const eng = new ProceduralMusicEngine(fake.ctx, fake.ctx.destination as AudioNode, () => m, 1, 0.1, false);
    fake.raw.currentTime = 0.4;
    eng.tick();
    eng.skipChord();
    eng.skipChord();
    fake.raw.currentTime = 0.6;
    eng.tick();
    expect(eng.played.chords).toBe(2);
    expect(eng.played.chord).toBe(1);
    eng.dispose();
  });

  it('caches parsed drum patterns and disposes idempotently', () => {
    const fake = fakeAudioContext();
    const m = mood();
    const eng = new ProceduralMusicEngine(fake.ctx, fake.ctx.destination as AudioNode, () => m, 1, 0.1, false);
    const parsed = (eng as unknown as { parsedSteps: (s: string) => number[] }).parsedSteps;
    expect(parsed.call(eng, 'x.o.x...')).toBe(parsed.call(eng, 'x.o.x...'));
    eng.dispose();
    eng.dispose();
    const before = fake.starts.length;
    fake.raw.currentTime += 1;
    eng.tick();
    expect(fake.starts.length).toBe(before);
    expect((eng as unknown as { nodes: unknown[] }).nodes.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// 4. Animation events
// ---------------------------------------------------------------------------------------------
describe('AnimationStateMachine clip events', () => {
  const clip = (name: string) => new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('.position', [0, 1], [0, 0, 0, 1, 0, 0])]);

  it('fires looping events exactly once per crossing, including at = 0 and across the wrap', () => {
    const fsm = new AnimationStateMachine(new THREE.Object3D());
    fsm.registerClip('walk', clip('walk'), { loop: true });
    const fired: string[] = [];
    fsm.addEvent('walk', 0, 'start', (_s, e) => fired.push(e));
    fsm.addEvent('walk', 0.5, 'mid', (_s, e) => fired.push(e));
    fsm.fadeTo('walk', { fadeSec: 0 });
    fsm.update(0);
    expect(fired).toEqual(['start']);
    for (let k = 0; k < 5; k++) fsm.update(0); // dt = 0 frames never re-fire
    expect(fired).toEqual(['start']);
    fsm.update(0.3);
    fsm.update(0.3); // crosses 0.5
    expect(fired).toEqual(['start', 'mid']);
    fsm.update(0.5); // 0.6 -> 0.1 (wrap): fires at=0 once
    expect(fired).toEqual(['start', 'mid', 'start']);
  });

  it('does not re-fire on a clamped one-shot', () => {
    const fsm = new AnimationStateMachine(new THREE.Object3D());
    fsm.registerClip('punch', clip('punch'), { loop: false });
    let hits = 0;
    fsm.addEvent('punch', 1, 'end', () => hits++);
    fsm.fadeTo('punch', { fadeSec: 0 });
    fsm.update(0.4);
    fsm.update(0.8);
    for (let k = 0; k < 10; k++) fsm.update(0.1);
    expect(hits).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// 5. Rim patch survives material clones
// ---------------------------------------------------------------------------------------------
describe('AssetLibrary silhouette rim', () => {
  it('carries the rim onto cloned materials and re-patches plain Material.clone() copies', () => {
    const lib = new AssetLibrary();
    const mat = new THREE.MeshStandardMaterial({ name: 'body' });
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    lib.register('hero', root);
    AssetLibrary.applySilhouetteRim([mat], 0xff0000, 'red');
    expect(AssetLibrary.hasSilhouetteRim(mat)).toBe(true);

    const clone = lib.clone('hero', { cloneMaterials: true })!;
    const cloned = AssetLibrary.findMaterials(clone, 'body')[0];
    expect(cloned).not.toBe(mat);
    expect(AssetLibrary.hasSilhouetteRim(cloned)).toBe(true);
    expect((cloned as unknown as { emissiveNode?: unknown }).emissiveNode).toBeTruthy();

    const plain = mat.clone(); // three.js copies userData._feRimPatched but drops the custom emissiveNode
    expect(plain.userData._feRimPatched).toBe(true);
    expect(AssetLibrary.hasSilhouetteRim(plain)).toBe(false);
    AssetLibrary.applySilhouetteRim([plain], 0x00ff00, 'green');
    expect(AssetLibrary.hasSilhouetteRim(plain)).toBe(true);
  });

  it('dispose() frees cached geometry/materials and is idempotent', () => {
    const lib = new AssetLibrary();
    const geo = new THREE.BoxGeometry();
    const mat = new THREE.MeshStandardMaterial();
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geo, mat));
    lib.register('box', root);
    let g = 0, m = 0;
    geo.addEventListener('dispose', () => g++);
    mat.addEventListener('dispose', () => m++);
    lib.dispose();
    lib.dispose();
    expect([g, m]).toEqual([1, 1]);
    expect(lib.has('box')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// 6. GPU / scene leaks
// ---------------------------------------------------------------------------------------------
describe('dispose() frees instanced GL buffers and cancels async continuations', () => {
  it('TrafficSystem & CrowdSystem dispose every InstancedMesh exactly once', () => {
    const scene = new THREE.Scene();
    const g = RoadGraph.createGrid({ cols: 3, rows: 3 });
    const traffic = new TrafficSystem(scene, g, 6, () => 0, { parkedCount: 2 });
    // The boxes leave the scene when the cars come, and must be freed all the same.
    const boxes = watchInstancedDispose(scene);
    expect(boxes.meshes.length).toBe(4);
    traffic.attachVehicleArchetypes(new Map([['car', new THREE.BoxGeometry()]]));
    expect(boxes.meshes.every((m) => m.parent === null)).toBe(true);
    const crowd = new CrowdSystem(scene, g, 6);
    const w = watchInstancedDispose(scene, boxes.meshes);
    expect(boxes.meshes.length + w.meshes.length).toBeGreaterThan(8);
    traffic.dispose();
    traffic.dispose();
    crowd.dispose();
    crowd.dispose();
    expect(boxes.count()).toBe(4);
    expect(w.count()).toBe(w.meshes.length);
    expect(scene.children.length).toBe(0);
  });

  it('CharacterBatch growth keeps one max-capacity instanceMatrix (nothing to leak); disposed batches ignore late models', () => {
    const scene = new THREE.Scene();
    const batch = new CharacterBatch('', 'body', 2, 16);
    scene.add(batch.mesh);
    let disposeEvents = 0;
    batch.mesh.addEventListener('dispose', () => disposeEvents++);
    const oldMatrix = batch.mesh.instanceMatrix;
    for (let k = 0; k < 5; k++) scene.add(batch.create().root);
    batch.flush();
    // 6.5.1: the crowd texture grows; the instance matrices were allocated at max capacity and are never swapped
    // (three's motion-blur previous-matrix copy is sized at build time), so no GPU buffer is orphaned either.
    expect(batch.mesh.count).toBe(5);
    expect(batch.mesh.instanceMatrix).toBe(oldMatrix);
    expect(oldMatrix.count).toBe(16);
    expect(disposeEvents).toBe(0);

    batch.dispose();
    batch.dispose();
    const rig = new THREE.Group();
    rig.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    batch.useModel(rig, []);
    expect(batch.loaded).toBe(false);
  });

  it('CharacterBodies dispose frees all batches, held weapons and contact shadows', () => {
    const scene = new THREE.Scene();
    const bodies = new CharacterBodies(scene, '', { bodies: ['a', 'b', 'c'], lazyBodies: ['c'] });
    const w = watchInstancedDispose(scene);
    bodies.dispose();
    bodies.dispose();
    expect(w.count()).toBe(w.meshes.length);
  });

  it('wildlife systems dispose cleanly and a late wildlife GLB never reaches the scene', async () => {
    const scene = new THREE.Scene();
    const g = RoadGraph.createGrid({ cols: 3, rows: 3 });
    const net = new SidewalkCrowdSim(g, 2).network;
    const dogs = new DogPackSystem(scene, net, 4, 1);
    const gulls = new SeagullFlockSystem(scene, 4);
    const shark = new OffshorePredatorSystem(scene, -0.35, true);
    const wild = new WildlifeHerdSystem(scene, g, true, { species: TEST_SPECIES });

    let resolveLoad!: (v: unknown) => void;
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(() => new Promise((r) => (resolveLoad = r)) as never);
    const pending = wild.upgradeFromGlb('wildlife.glb');
    const w = watchInstancedDispose(scene);
    for (const sys of [dogs, gulls, shark, wild]) {
      sys.dispose();
      sys.dispose();
    }
    expect(w.count()).toBe(w.meshes.length);
    expect(scene.children.length).toBe(0);

    const fake = new THREE.Group();
    for (const name of ['grazer', 'grazer_stride', 'grazer_graze', 'flier', 'flier_fly', 'extra']) {
      const node = new THREE.Group();
      node.name = name;
      node.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      fake.add(node);
    }
    resolveLoad({ scene: fake, animations: [] });
    await pending;
    expect(scene.children.length).toBe(0);
  });

  it('VehicleGlbLibrary instance handles free their per-car proxies (the shared node material goes with the library); dispose is idempotent', () => {
    const lib = new VehicleGlbLibrary();
    const geo = new THREE.BoxGeometry();
    lib.instancedGeometries.set('sedan', geo);
    lib.roots.set('sedan', new THREE.Group());
    const parent = new THREE.Group();
    const inst = lib.createInstance('sedan', 0xff0000)!;
    parent.add(inst.root);
    const mats = new Set<THREE.Material>([...inst.paintMats, ...inst.headMats, ...inst.tailMats, ...inst.sirenBlueMats, ...inst.sirenRedMats]);
    inst.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) mats.add(m.material as THREE.Material);
    });
    expect(mats.size).toBe(6);
    let disposed = 0;
    for (const m of mats) m.addEventListener('dispose', () => disposed++);
    inst.dispose();
    inst.dispose();
    // 6.5.1: the five proxies are per car; the node material is shared by every single-draw car.
    expect(disposed).toBe(5);
    expect(inst.root.parent).toBeNull();

    let geoDisposed = 0;
    geo.addEventListener('dispose', () => geoDisposed++);
    lib.dispose();
    lib.dispose();
    expect(disposed).toBe(6);
    expect(geoDisposed).toBe(1);
    expect(lib.createInstance('sedan')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// 7. Audio allocation / click fixes
// ---------------------------------------------------------------------------------------------
describe('audio fixes', () => {
  it('AudioBus gunshots reuse the shared noise buffer (no AudioBuffer per shot)', () => {
    const fake = fakeAudioContext();
    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = { AudioContext: function FakeAC() { return fake.ctx; } };
    try {
      const bus = new AudioBus();
      bus.toggle();
      const afterInit = fake.buffers();
      bus.playWeaponSfx('pistol');
      const afterFirst = fake.buffers();
      for (let k = 0; k < 10; k++) bus.playWeaponSfx(k % 2 ? 'smg' : 'shotgun');
      expect(afterFirst - afterInit).toBeLessThanOrEqual(1); // the one shared noise buffer
      expect(fake.buffers()).toBe(afterFirst);
      bus.dispose();
    } finally {
      g.window = prevWindow;
    }
  });

  it('FormantVoice cuts an in-flight envelope with cancelAndHoldAtTime (and falls back without it)', () => {
    const fake = fakeAudioContext();
    const voice = new FormantVoice(fake.ctx, fake.ctx.destination as AudioNode, () => 0.5);
    voice.say(0, 'dale', 'shout');
    fake.paramCalls.length = 0;
    voice.say(0, 'dale', 'pain');
    expect(fake.paramCalls).toContain('cancelAndHoldAtTime');
    expect(fake.paramCalls).not.toContain('cancelScheduledValues');
    voice.dispose();
    voice.dispose();

    const calls: string[] = [];
    const legacy = {
      value: 0.3,
      cancelScheduledValues: () => calls.push('cancel'),
      setValueAtTime: (v: number) => calls.push(`set:${v}`),
    } as unknown as AudioParam;
    holdParamAt(legacy, 1);
    expect(calls).toEqual(['cancel', 'set:0.3']);
  });
});

// ---------------------------------------------------------------------------------------------
// 8. A* binary heap & nearestNode grid
// ---------------------------------------------------------------------------------------------
describe('RoadGraph routing', () => {
  /** The original linear-scan A* (reference implementation). */
  function findPathLinear(g: RoadGraph, startId: number, goalId: number): number[] {
    if (startId === goalId) return [startId];
    const goal = g.nodes[goalId];
    if (!g.nodes[startId] || !goal) return [];
    const open = new Set<number>([startId]);
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[startId, 0]]);
    const fScore = new Map<number, number>([[startId, Math.hypot(goal.x - g.nodes[startId].x, goal.z - g.nodes[startId].z)]]);
    while (open.size > 0) {
      let current = -1;
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = id;
        }
      }
      if (current === goalId) {
        const path = [current];
        let cur = current;
        while (cameFrom.has(cur)) {
          cur = cameFrom.get(cur)!;
          path.push(cur);
        }
        return path.reverse();
      }
      open.delete(current);
      const curG = gScore.get(current) ?? Infinity;
      for (const edge of g.outgoing.get(current) ?? []) {
        const tentative = curG + edge.length;
        if (tentative < (gScore.get(edge.to) ?? Infinity)) {
          cameFrom.set(edge.to, current);
          gScore.set(edge.to, tentative);
          const n = g.nodes[edge.to];
          fScore.set(edge.to, tentative + Math.hypot(goal.x - n.x, goal.z - n.z));
          open.add(edge.to);
        }
      }
    }
    return [];
  }

  it('heap A* returns exactly the same paths as the linear-scan version on random grids', () => {
    const rng = new SeededRandom(1234);
    for (let trial = 0; trial < 12; trial++) {
      const cols = 4 + rng.int(8);
      const rows = 4 + rng.int(8);
      const jitter = trial % 2 === 0 ? 0 : 6; // exact grids produce many f-score ties
      const g = new RoadGraph();
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) g.addNode(c * 30 + rng.range(-jitter, jitter), r * 30 + rng.range(-jitter, jitter), false);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const id = r * cols + c;
          if (c + 1 < cols && rng.next() < 0.85) {
            if (rng.next() < 0.8) g.addBidirectional(id, id + 1);
            else g.addEdge(id, id + 1);
          }
          if (r + 1 < rows && rng.next() < 0.85) {
            if (rng.next() < 0.8) g.addBidirectional(id, id + cols);
            else g.addEdge(id + cols, id);
          }
        }
      }
      for (let q = 0; q < 40; q++) {
        const s = rng.int(g.nodes.length);
        const t = rng.int(g.nodes.length);
        expect(g.findPath(s, t)).toEqual(findPathLinear(g, s, t));
      }
    }
  });

  it('nearestNode grid search matches a linear scan (including queries outside the bounds)', () => {
    const rng = new SeededRandom(99);
    const g = new RoadGraph();
    for (let k = 0; k < 300; k++) g.addNode(rng.range(-400, 400), rng.range(-250, 250), false);
    g.addNode(0, 0, false);
    g.addNode(0, 0, false); // duplicate position: lowest id must win, like the linear scan
    for (let q = 0; q < 300; q++) {
      const x = rng.range(-900, 900), z = rng.range(-900, 900);
      let best = -1, bestD = Infinity;
      for (const n of g.nodes) {
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = n.id;
        }
      }
      expect(g.nearestNode(x, z)!.id).toBe(best);
    }
    expect(g.nearestNode(0, 0)!.id).toBe(300);
    expect(new RoadGraph().nearestNode(0, 0)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// 9. Edge cases
// ---------------------------------------------------------------------------------------------
describe('edge cases', () => {
  it('a car at a dead end never teleports back along the same edge', () => {
    const g = new RoadGraph();
    g.addNode(0, 0, false);
    g.addNode(0, 120, false);
    g.addEdge(0, 1); // one-way into a node with no outgoing edges
    g.addNode(200, 0, false);
    g.addNode(200, 150, false);
    g.addBidirectional(2, 3); // somewhere to respawn
    const traffic = new TrafficSystem(new THREE.Scene(), g, 3, () => 0, { seed: 5 });
    const car = traffic.agents[0];
    placeCar(g, car, g.edges[0], 0.5, 'normal', 12);
    for (let q = 1; q < traffic.agents.length; q++) parkFarAway(traffic.agents[q], q);
    let prevT = car.t;
    let prevEdge = car.edge;
    let leftDeadEnd = false;
    for (let k = 0; k < 20 * 20; k++) {
      traffic.update(0.05, k * 0.05);
      if (car.edge === prevEdge && car.edge.id === 0) expect(car.t).toBeGreaterThanOrEqual(prevT - 1e-9);
      if (car.edge.id !== 0) leftDeadEnd = true;
      prevT = car.t;
      prevEdge = car.edge;
      expect(Number.isFinite(car.x) && Number.isFinite(car.z)).toBe(true);
    }
    expect(leftDeadEnd).toBe(true); // despawned & respawned on the other road
  });

  it('TrafficSystem and CrowdSystem tolerate a graph with no edges', () => {
    const scene = new THREE.Scene();
    const g = new RoadGraph();
    g.addNode(0, 0);
    expect(() => {
      const traffic = new TrafficSystem(scene, g, 10, () => 0, { parkedCount: 3 });
      const crowd = new CrowdSystem(scene, g, 10);
      traffic.update(0.016, 0, new THREE.Vector3());
      crowd.update(0.016, 0, new THREE.Vector3());
      expect(traffic.agents.length).toBe(0);
      expect(crowd.pedestrians.length).toBe(0);
      traffic.dispose();
      crowd.dispose();
    }).not.toThrow();
    const withSpots = new TrafficSystem(scene, new RoadGraph(), 4, () => 0, {
      parkedCount: 2,
      parkingSpots: [{ x: 1, z: 2, heading: 0 }, { x: 9, z: 2, heading: 0 }],
    });
    expect(withSpots.agents.filter((a) => a.parked).length).toBe(2);
    withSpots.update(0.016, 0);
  });

  it('wildlife respawns ahead of the player heading, not along the origin->player bearing', () => {
    const scene = new THREE.Scene();
    const wild = new WildlifeHerdSystem(scene, RoadGraph.createGrid({ cols: 2, rows: 2 }), true, { species: TEST_SPECIES });
    const player = { x: 1000, z: 0, yaw: Math.PI, speed: 0, inCar: false }; // facing -Z, standing on +X
    wild.update(0.016, 12, 0, player, () => 0);
    for (const a of wild.animals) expect(a.z - player.z).toBeLessThan(0);
    wild.dispose();
  });

  it('wildlife with nowhere to stand waits out of sight behind, not on the road ahead', () => {
    const wild = new WildlifeHerdSystem(new THREE.Scene(), RoadGraph.createGrid({ cols: 2, rows: 2 }), true, { species: TEST_SPECIES, stands: () => false });
    for (const yaw of [0, Math.PI, Math.PI / 2]) {
      const player = { x: 1000, z: 500, yaw, speed: 20, inCar: true };
      for (let i = 0; i < 5; i++) wild.update(0.016, 12, 0, player, () => 0);
      for (const a of wild.animals) expect(Math.hypot(a.x - player.x, a.z - player.z)).toBeGreaterThan(300);
    }
    wild.dispose();
  });

  it('wildlife already where it may not stand can walk off, and does not come back', () => {
    const wild = new WildlifeHerdSystem(new THREE.Scene(), RoadGraph.createGrid({ cols: 2, rows: 2 }), true, { species: TEST_SPECIES, stands: (x) => Math.abs(x) > 6 });
    const a = wild.animals.find((w) => w.y === 0)!;
    Object.assign(a, { x: 0, z: 40, mode: 'flee', timer: 4, awayX: 1, awayZ: 0 });
    const player = { x: -20, z: 0, yaw: 0, speed: 0, inCar: true };
    let left = false;
    for (let i = 0; i < 1200; i++) {
      wild.update(0.05, 12, 0, player, () => 0);
      left ||= Math.abs(a.x) > 6;
      if (left) expect(Math.abs(a.x)).toBeGreaterThan(6);
    }
    expect(left).toBe(true);
    wild.dispose();
  });

  it('VehicleGlbLibrary.load degrades to an empty library on 404 (typed error with strict)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockRejectedValue(new Error('404 Not Found'));
    const lib = await VehicleGlbLibrary.load('missing/vehicles.glb');
    expect(lib.isEmpty).toBe(true);
    expect(lib.loadError).toBeInstanceOf(VehicleGlbLoadError);
    expect(lib.createInstance('sedan')).toBeNull();
    expect(warn).toHaveBeenCalled();
    await expect(VehicleGlbLibrary.load('missing/vehicles.glb', undefined, { strict: true })).rejects.toBeInstanceOf(VehicleGlbLoadError);
  });

  it('injectable RNG makes traffic population deterministic', () => {
    const make = () => {
      const r = new SeededRandom(77);
      return new TrafficSystem(new THREE.Scene(), RoadGraph.createGrid(), 12, () => 0, { rng: () => r.next(), profile: TEST_TRAFFIC_PROFILE }).agents.map(
        (a) => `${a.archetype}/${a.trait}/${a.paintHex}`,
      );
    };
    expect(make()).toEqual(make());
  });
});
