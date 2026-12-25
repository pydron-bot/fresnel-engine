/**
 * Compares the backends of the common physics interface on the same scenes, in about a minute.
 *
 *   npm run bench:physics              every scene, as tables
 *   npm run bench:physics -- stacks    only scenes whose name contains this
 *   npm run bench:physics -- --write   also put the tables into docs/roadmap/physics-world.md
 *
 * Times are of the machine it runs on. Everything else is the same on every machine: both solvers are deterministic.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { Quaternion, Vector3 } from 'three';
import { RigidFragments } from '../src/experimental/rigidFragments';
import { WheelDynamics } from '../src/experimental/wheelDynamics';
import { ArticulatedHumanoid } from '../src/physics/articulatedBody';
import {
  createPhysicsWorld, createRapierWorld,
  type PhysicsBodyId, type PhysicsBodySpec, type PhysicsJointId, type PhysicsWorld, type PhysicsWorldOptions, type RapierModule,
} from '../src/physics/world';

const args = process.argv.slice(2), only = args.find((a) => !a.startsWith('--'));
const began = performance.now();

const loading = performance.now();
const rapier = (await import('@dimforge/rapier3d-deterministic-compat')) as unknown as RapierModule;
const loaded = performance.now();
(await createRapierWorld(rapier)).dispose();
const ready = performance.now();
type Make = (options?: PhysicsWorldOptions) => Promise<PhysicsWorld>;
const backends: Record<'builtin' | 'rapier', Make> = { builtin: async (o) => createPhysicsWorld(o), rapier: (o) => createRapierWorld(rapier, o) };

// ---- Helpers ----

type V3 = [number, number, number];
const P = new Vector3(), Q = new Quaternion(), V = new Vector3();
const box = (size: V3, position: V3, more: Partial<PhysicsBodySpec> = {}): PhysicsBodySpec => ({ shape: { kind: 'box', size }, position, ...more });
const ground = (w: PhysicsWorld): PhysicsBodyId => w.addBody(box([400, 1, 400], [0, -0.5, 0], { kind: 'static' }));
const at = (w: PhysicsWorld, b: PhysicsBodyId): Vector3 => w.position(b, new Vector3());
const about = (axis: V3, angle: number): [number, number, number, number] => new Quaternion().setFromAxisAngle(new Vector3(...axis), angle).toArray() as [number, number, number, number];
function random(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
const fastest = (w: PhysicsWorld, list: readonly PhysicsBodyId[]): number => list.reduce((m, b) => Math.max(m, w.velocity(b, V).length()), 0);
const deepest = (w: PhysicsWorld): number => Math.max(0, ...w.contacts().map((c) => -c.separation));
/** The most any joint has come apart, m. */
function gap(w: PhysicsWorld, joints: readonly PhysicsJointId[]): number {
  return joints.reduce((m, j) => {
    w.jointAnchors(j, P, V);
    return Math.max(m, P.distanceTo(V));
  }, 0);
}
/** FNV-1a over every body's exact pose and speed. */
function hash(w: PhysicsWorld): string {
  const f = new Float64Array(w.bodies().flatMap((b) => [...w.position(b, P).toArray(), ...w.rotation(b, Q).toArray(), ...w.velocity(b, V).toArray(), ...w.spin(b, V).toArray()]));
  let h = 0x811c9dc5;
  for (const byte of new Uint8Array(f.buffer)) h = Math.imul(h ^ byte, 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
const mm = (m: number): string => (Math.abs(m) < 0.00005 ? '0 mm' : Math.abs(m) >= 1 ? `${m.toFixed(1)} m` : `${(m * 1000).toFixed(m < 0.01 ? 1 : 0)} mm`);
const yes = (ok: boolean): string => (ok ? 'yes' : 'no');

interface Running {
  /** Ticks to run and time. */
  ticks: number;
  /** The numbers this scene is about, once it has run. It may run on, untimed. */
  result(): Record<string, string>;
}
interface Scene {
  name: string;
  about: string;
  options?: PhysicsWorldOptions;
  start(w: PhysicsWorld, make: Make): Running | Promise<Running>;
  /** The engine's own specialised simulation of the same thing, for its time per tick of 1/60 s. */
  today?: { what: string; run(): number };
}
const timed = (ticks: number, tick: () => void): number => {
  const t = performance.now();
  for (let i = 0; i < ticks; i++) tick();
  return (performance.now() - t) / ticks;
};

// ---- Scenes ----

const tower = (n: number, rough: number, options?: PhysicsWorldOptions): Scene => ({
  name: `stacks: ${n} boxes${rough ? ', placed roughly' : ''}${options?.substeps ? `, ${options.substeps} substeps` : ''}`,
  about: rough ? 'A tower of 1 m boxes, each up to 5 cm off, watched for 20 s without sleep.' : 'A straight tower of 1 m boxes, watched for 20 s without sleep.',
  options,
  start(w) {
    ground(w);
    const r = random(7), boxes = Array.from({ length: n }, (_, i) => w.addBody(box([1, 1, 1], [(r() - 0.5) * rough, 0.5 + i * (rough ? 1.001 : 1), (r() - 0.5) * rough], { canSleep: false })));
    const from = boxes.map((b) => at(w, b));
    return {
      ticks: 1200,
      result: () => {
        const moved = Math.max(...boxes.map((b, i) => Math.hypot(at(w, b).x - from[i].x, at(w, b).z - from[i].z)));
        return { stands: yes(moved < 0.5), 'moved sideways': mm(moved), 'pressed together by': mm(n - 0.5 - at(w, boxes[n - 1]).y) };
      },
    };
  },
});

const FIGURE = new ArticulatedHumanoid();
const scenes: Scene[] = [
  tower(10, 0),
  tower(30, 0),
  tower(10, 0.1),
  tower(20, 0.1),
  tower(20, 0.1, { substeps: 12 }),
  {
    name: 'piles: pyramid of 120 boxes',
    about: 'Fifteen rows. Sleeps when it has settled.',
    start(w) {
      ground(w);
      const boxes: PhysicsBodyId[] = [];
      for (let y = 0; y < 15; y++) for (let i = 0; i < 15 - y; i++) boxes.push(w.addBody(box([1, 1, 1], [(i - (14 - y) / 2) * 1.05, 0.5 + y, 0])));
      const top = at(w, boxes[119]).clone();
      let quiet = 0;
      w.on('after', (e) => (quiet ||= boxes.every((b) => w.asleep(b)) ? e.tick : 0));
      return { ticks: 600, result: () => ({ 'top moved': mm(at(w, boxes[119]).distanceTo(top)), 'asleep after': quiet ? `${(quiet / 60).toFixed(1)} s` : 'never' }) };
    },
  },
  {
    name: 'piles: 400 mixed shapes in a pit',
    about: 'Boxes, balls, capsules and octahedra, poured into a walled pit 6 m wide.',
    start(w) {
      ground(w);
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) w.addBody(box([x ? 1 : 8, 12, z ? 1 : 8], [x * 3.5, 6, z * 3.5], { kind: 'static' }));
      const r = random(1), e = 0.4, list = Array.from({ length: 400 }, (_, i) => w.addBody({
        position: [r() * 4.6 - 2.3, 1 + i * 0.08, r() * 4.6 - 2.3], rotation: [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5],
        shape: [
          { kind: 'box', size: [0.8, 0.5, 0.6] } as const, { kind: 'sphere', radius: 0.35 } as const, { kind: 'capsule', radius: 0.25, height: 1 } as const,
          { kind: 'convex', points: [0, e, 0, e, 0, 0, -e, 0, 0, 0, 0, e, 0, 0, -e, 0, -e, 0] } as const,
        ][i % 4],
      }));
      return {
        ticks: 600,
        result: () => {
          const now = { 'deepest overlap': mm(deepest(w)), 'fastest after 10 s': `${fastest(w, list).toFixed(3)} m/s` };
          while (w.tick < 1800 && !list.every((b) => w.asleep(b))) w.advance(6);
          return { ...now, 'all asleep after': w.tick < 1800 ? `${(w.tick / 60).toFixed(0)} s` : 'more than 30 s' };
        },
      };
    },
  },
  {
    name: 'bullets: thin wall',
    about: 'Sixty bullets of 2 to 8 cm (balls, boxes, capsules) at 100 to 390 m/s into a 2 cm wall, half of them against a loose 4 kg plate.',
    options: { gravity: [0, 0, 0] },
    start(w) {
      const r = random(3), shots: { bullet: PhysicsBodyId; plate: PhysicsBodyId; fixed: boolean; p: number }[] = [];
      for (let i = 0; i < 60; i++) {
        const z = i * 3, d = 0.02 + r() * 0.06, speed = 100 + r() * 290, fixed = i % 2 === 0;
        const shape = i % 3 === 0 ? ({ kind: 'sphere', radius: d / 2 } as const) : i % 3 === 1 ? ({ kind: 'box', size: [d * 2, d, d] } as const) : ({ kind: 'capsule', radius: d / 2, height: d * 3 } as const);
        const plate = w.addBody(box([0.02, 1, 1], [5, 0, z], fixed ? { kind: 'static' } : { mass: 4, linearDamping: 0, angularDamping: 0 }));
        const bullet = w.addBody({ shape, position: [r(), r() * 0.4 - 0.2, z + r() * 0.4 - 0.2], velocity: [speed, 0, 0], mass: 0.05, continuous: true, linearDamping: 0, angularDamping: 0 });
        shots.push({ bullet, plate, fixed, p: speed * 0.05 });
      }
      // Through means: from the front of the plate to its back between two ticks, within its edges.
      const through = new Set<PhysicsBodyId>(), was = new Map<PhysicsBodyId, Vector3>();
      w.on('after', () => {
        for (const s of shots) {
          const now = at(w, s.bullet).sub(at(w, s.plate)).applyQuaternion(w.rotation(s.plate, Q).invert()), old = was.get(s.bullet) ?? new Vector3(-1, 0, 0);
          if (old.x < 0 && now.x > 0) {
            const hole = old.lerp(now, old.x / (old.x - now.x));
            if (Math.abs(hole.y) < 0.5 && Math.abs(hole.z) < 0.5) through.add(s.bullet);
          }
          was.set(s.bullet, now);
        }
      });
      return {
        ticks: 60,
        result: () => {
          const loose = shots.filter((s) => !s.fixed);
          const lost = Math.max(...loose.map((s) => Math.abs(w.velocity(s.bullet, V).x * 0.05 + w.velocity(s.plate, P).x * 4 - s.p) / s.p));
          return { 'went through': `${through.size} of 60`, 'momentum lost': `${(lost * 100).toFixed(2)} %` };
        },
      };
    },
  },
  {
    name: 'joints: 1 t on a 12-link chain',
    about: 'A chain of 12 links of 5 kg with 1000 kg at its end, let go sideways: the hardest thing for an iterative solver.',
    start(w) {
      const joints: PhysicsJointId[] = [];
      let last = w.addBody(box([0.2, 0.2, 0.2], [0, 12, 0], { kind: 'static' }));
      for (let i = 0; i < 12; i++) {
        const link = w.addBody({ shape: { kind: 'capsule', radius: 0.08, height: 0.5 }, mass: 5, position: [0.25 + i * 0.5, 12, 0], rotation: about([0, 0, 1], Math.PI / 2) });
        joints.push(w.addJoint({ kind: 'ball', a: last, b: link, anchor: [i * 0.5, 12, 0] }));
        last = link;
      }
      const load = w.addBody({ shape: { kind: 'sphere', radius: 0.5 }, mass: 1000, position: [6.5, 12, 0] });
      joints.push(w.addJoint({ kind: 'ball', a: last, b: load, anchor: [6, 12, 0] }));
      let worst = 0;
      w.on('after', () => (worst = Math.max(worst, gap(w, joints))));
      return { ticks: 900, result: () => ({ 'most a joint opened': mm(worst), 'at the end': mm(gap(w, joints)) }) };
    },
  },
  {
    name: 'joints: plank bridge',
    about: 'Twelve planks on hinges between two banks, with four 200 kg crates on it.',
    start(w) {
      const joints: PhysicsJointId[] = [], planks: PhysicsBodyId[] = [];
      const bank = (x: number): PhysicsBodyId => w.addBody(box([2, 1, 3], [x, 4.5, 0], { kind: 'static' }));
      let last = bank(-7);
      const hinge = (a: PhysicsBodyId, b: PhysicsBodyId, x: number): number => joints.push(w.addJoint({ kind: 'hinge', a, b, anchor: [x, 4.95, 0], axis: [0, 0, 1] }));
      for (let i = 0; i < 12; i++) {
        const p = w.addBody(box([0.96, 0.1, 2], [-5.5 + i, 4.95, 0], { mass: 40, angularDamping: 0.5 }));
        planks.push(p);
        hinge(last, p, -6 + i);
        last = p;
      }
      hinge(last, bank(7), 6);
      const crates = [-3, -1, 1, 3].map((x) => w.addBody(box([0.8, 0.8, 0.8], [x, 5.6, 0], { mass: 200 })));
      let worst = 0;
      w.on('after', () => (worst = Math.max(worst, gap(w, joints))));
      return { ticks: 900, result: () => ({ 'most a joint opened': mm(worst), 'crates still on it': `${crates.filter((c) => at(w, c).y > 3).length} of 4`, 'fastest at the end': `${fastest(w, [...planks, ...crates]).toFixed(3)} m/s` }) };
    },
  },
  {
    name: 'vehicle: bumpy road',
    about: 'A 1270 kg car on four sprung rays, driven at 15 m/s over 5 cm bumps on a height field, for 20 s.',
    async start(w, make) {
      const drive = car(w);
      // The same car at a quarter of the step, as the truth to compare with.
      const fine = await make({ step: 1 / 240 }), truth = car(fine);
      let off = 0, most = 0, n = 0, tilt = 0;
      w.on('after', () => {
        fine.advance(4);
        const d = at(w, drive).y - at(fine, truth).y;
        off += d * d;
        most = Math.max(most, Math.abs(d));
        n++;
        tilt = Math.max(tilt, new Vector3(0, 1, 0).applyQuaternion(w.rotation(drive, Q)).angleTo(new Vector3(0, 1, 0)));
      });
      return {
        ticks: 1200,
        result: () => {
          const r = { 'height off a 4× finer run': `${mm(Math.sqrt(off / n))} (most ${mm(most)})`, 'distance off': mm(Math.abs(at(w, drive).x - at(fine, truth).x)), 'most tilt': `${((tilt * 180) / Math.PI).toFixed(1)}°` };
          fine.dispose();
          return r;
        },
      };
    },
    today: {
      what: '`WheelDynamics` (flat ground plan, tyre slip)',
      run() {
        const car = new WheelDynamics(), s = { x: 0, z: 0, heading: 0, vx: 0, vz: 15, yawRate: 0 };
        return timed(1200, () => {
          for (let i = 0; i < 2; i++) car.tick(s, 0.2, 0, false, (x, z, _wheel, road) => {
            road.grip = 1;
            road.height = bump(z, x);
          });
        });
      },
    },
  },
  {
    name: 'figure: pushed over',
    about: 'The 21 bodies and joints of the engine’s own articulated humanoid, joints held at a tenth of its strength, pushed at the chest.',
    start(w) {
      ground(w);
      const { ids, joints } = figure(w, 0.1);
      w.applyImpulse(ids[2], [60, 0, 90]);
      let worst = 0, rest = 0;
      w.on('after', (e) => {
        worst = Math.max(worst, gap(w, joints));
        if (fastest(w, ids) > 0.1) rest = e.tick;
      });
      return {
        ticks: 900,
        result: () => ({ 'most a joint opened': mm(worst), 'lies still after': rest >= 899 ? 'never' : `${(rest / 60).toFixed(1)} s`, 'deepest overlap': mm(deepest(w)), asleep: yes(ids.every((b) => w.asleep(b))) }),
      };
    },
    today: {
      what: '`ArticulatedHumanoid`',
      run() {
        const body = new ArticulatedHumanoid();
        body.resetStanding(0, 0, 0, 0);
        body.setAllMotorStrength(0.1);
        body.applyImpulseAtBody(2, new Vector3(60, 0, 90));
        return timed(900, () => body.step(1 / 60, { heightAt: () => 0 }));
      },
    },
  },
  {
    name: 'breakables: wall hit by a ball',
    about: 'A brick wall of 84 is hit by a 200 kg ball at 20 m/s. Each brick hit by 150 N·s or more is replaced with 8 pieces.',
    start(w) {
      ground(w);
      const bricks = new Set<PhysicsBodyId>(), pieces: PhysicsBodyId[] = [];
      for (let y = 0; y < 12; y++) for (let i = 0; i < 7; i++) bricks.add(w.addBody(box([0.98, 0.5, 0.5], [i - 3 + (y % 2) * 0.5, 0.25 + y * 0.5, 0], { density: 1200, hitImpulse: 150 })));
      w.addBody({ shape: { kind: 'sphere', radius: 0.5 }, position: [0, 3, -8], velocity: [0, 0, 20], mass: 200 });
      const broken = new Set<PhysicsBodyId>();
      w.on('hit', (e) => {
        for (const b of [e.a, e.b]) if (bricks.has(b)) broken.add(b);
      });
      let after = 0;
      w.on('before', () => {
        for (const b of broken) {
          const p = at(w, b), q = w.rotation(b, new Quaternion()), v = w.velocity(b, new Vector3()), spin = w.spin(b, new Vector3());
          bricks.delete(b);
          w.removeBody(b);
          for (let k = 0; k < 8; k++) {
            const o = new Vector3(k & 1 ? 0.245 : -0.245, k & 2 ? 0.125 : -0.125, k & 4 ? 0.125 : -0.125).applyQuaternion(q);
            pieces.push(w.addBody(box([0.485, 0.245, 0.245], o.clone().add(p).toArray() as V3, { density: 1200, rotation: q, velocity: spin.clone().cross(o).add(v), spin })));
          }
        }
        broken.clear();
      });
      w.on('after', (e) => {
        if (e.tick > 30) after = Math.max(after, fastest(w, pieces));
      });
      return {
        ticks: 600,
        result: () => ({ 'bricks broken': String(84 - bricks.size), 'fastest piece after 0.5 s': `${after.toFixed(1)} m/s`, 'deepest overlap': mm(deepest(w)) }),
      };
    },
    today: {
      what: '`RigidFragments` (at most 64 boxes)',
      run() {
        const f = new RigidFragments(64);
        for (let i = 0; i < 64; i++) f.add({ position: [(i % 4) * 0.5 - 1, 0.2 + Math.floor(i / 16) * 0.3, (Math.floor(i / 4) % 4) * 0.3], size: [0.485, 0.245, 0.245], mass: 35, velocity: [(i % 3) - 1, 1, (i % 5) - 2] });
        return timed(600, () => f.step(1 / 60));
      },
    },
  },
  {
    name: 'water: 100 boxes in waves',
    about: 'Boxes of 200 to 900 kg/m³ in calm water, then waves of half a metre.',
    start(w) {
      let height = 0;
      w.setWater({ heightAt: (x, z, t) => height * Math.sin(x * 0.4 + t * 1.3) * Math.cos(z * 0.3) });
      const list = Array.from({ length: 100 }, (_, i) => ({ density: 200 + i * 7, b: w.addBody(box([1, 0.6, 1.2], [(i % 10) * 2.5, 0.4, Math.floor(i / 10) * 2.5], { density: 200 + i * 7 })) }));
      let off = 0;
      w.on('before', (e) => {
        if (e.tick !== 600) return;
        // Archimedes: it lies as deep as its own density asks.
        off = Math.max(...list.map(({ b, density }) => Math.abs(at(w, b).y - (0.3 - (0.6 * density) / 1000))));
        height = 0.5;
      });
      return { ticks: 1200, result: () => ({ 'most off Archimedes’ depth': mm(off), 'still afloat after 10 s of waves': `${list.filter(({ b }) => at(w, b).y > -1.2).length} of 100` }) };
    },
  },
];

const bump = (x: number, z: number): number => 0.025 * (Math.sin(x * 1.7) + Math.sin(x * 0.63 + z) * Math.cos(z * 1.1));
/** A car on the common interface: a box, four rays, a spring and a grip for each. */
function car(w: PhysicsWorld): PhysicsBodyId {
  const columns = 1201, rows = 25, heights: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) heights.push(bump(c * 0.3, (r - 12) * 0.5));
  w.addBody({ kind: 'static', shape: { kind: 'heightfield', columns, rows, heights, size: [360, 12] }, position: [180, 0, 0] });
  const body = w.addBody({ ...box([4.4, 0.9, 1.8], [5, 0.95, 0], { mass: 1270, velocity: [15, 0, 0] }), canSleep: false });
  const down = new Vector3(), from = new Vector3(), side = new Vector3(), ahead = new Vector3(), q = new Quaternion(), v = new Vector3(), p = new Vector3();
  w.on('before', () => {
    w.position(body, p);
    w.rotation(body, q);
    down.set(0, -1, 0).applyQuaternion(q);
    side.set(0, 0, 1).applyQuaternion(q);
    ahead.set(1, 0, 0).applyQuaternion(q);
    for (const x of [-1.33, 1.33])
      for (const z of [-0.86, 0.86]) {
        from.set(x, -0.2, z).applyQuaternion(q).add(p);
        const hit = w.raycast(from, down, 0.85, { exclude: body });
        if (!hit) continue;
        w.velocityAt(body, from, v);
        const press = Math.max(0, 26000 * (0.85 - hit.distance) + 2600 * v.dot(down)), grip = 0.9 * press;
        const slip = Math.min(grip, Math.max(-grip, -v.dot(side) * 4000)), pull = Math.min(grip, Math.max(-grip, (15 - v.dot(ahead)) * 900));
        w.applyForce(body, down.clone().multiplyScalar(-press).addScaledVector(side, slip).addScaledVector(ahead, pull), from);
      }
  });
  return body;
}

/** The engine's articulated humanoid, built from the same bodies, masses, anchors and limits. */
function figure(w: PhysicsWorld, strength: number): { ids: PhysicsBodyId[]; joints: PhysicsJointId[] } {
  FIGURE.resetStanding(0, 0, 0, 0);
  const ids = FIGURE.bodies.map((b) => w.addBody(box([b.halfSize.x * 2, b.halfSize.y * 2, b.halfSize.z * 2], b.pos.toArray() as V3, { rotation: b.quat, mass: b.mass, friction: 0.85, layer: 1, mask: 1 })));
  const joints = FIGURE.joints.map((j) => {
    const p = FIGURE.bodies[j.parent], anchor = j.localAnchorA.clone().applyQuaternion(p.quat).add(p.pos), force = j.defaultMaxTorque * strength;
    const pair = { a: ids[j.parent], b: ids[j.child], anchor }, hold = { stiffness: force * 4, damping: force * 0.4, force };
    if (j.kind === 'hinge') return w.addJoint({ ...pair, kind: 'hinge', axis: j.axis.clone().applyQuaternion(p.quat), limits: [Math.min(0, j.minAngle), Math.max(0, j.maxAngle)], motor: { target: 0, ...hold } });
    return w.addJoint({ ...pair, kind: 'ball', hold });
  });
  return { ids, joints };
}

// ---- Running ----

interface Row {
  time: string;
  numbers: Record<string, string>;
  memory: number;
  repeats: boolean;
  resumes: boolean;
}

async function measure(scene: Scene, make: Make): Promise<Row> {
  const w = await make(scene.options), run = await scene.start(w, make);
  const times = new Array<number>(run.ticks).fill(Infinity);
  // What the scene's own listeners do is not the solver's time, but it is the same for both; those that are heavy are few.
  // Every tick is run twice, doing exactly the same work: the faster time is the one nothing else got in the way of.
  const go = (world: PhysicsWorld, from: number, to: number): void => {
    for (let i = from; i < to; i++) {
      const t = performance.now();
      world.advance();
      times[i] = Math.min(times[i], performance.now() - t);
    }
  };
  go(w, 0, run.ticks);
  const memory = w.stats().memory, end = hash(w), numbers = run.result();
  w.dispose();
  // Once more, from the same start: the same bits? And from a snapshot half way?
  const again = await make(scene.options), second = await scene.start(again, make), ticks = second.ticks, half = Math.floor(ticks / 2);
  go(again, 0, half);
  const saved = again.snapshot();
  go(again, half, ticks);
  const repeats = hash(again) === end;
  again.dispose();
  const plain = await make(scene.options);
  plain.restore(saved);
  plain.advance(60);
  const one = hash(plain);
  plain.restore(saved);
  plain.advance(60);
  const resumes = hash(plain) === one;
  plain.dispose();
  const sorted = times.sort((a, b) => a - b), mean = times.reduce((a, b) => a + b, 0) / times.length;
  return { time: `${mean.toFixed(2)} (${sorted[Math.floor(sorted.length * 0.95)].toFixed(2)}, ${sorted[sorted.length - 1].toFixed(2)})`, numbers, memory, repeats, resumes };
}

const kb = (n: number): string => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const out: string[] = [];
const print = (line = ''): void => {
  out.push(line);
  console.log(line);
};
const wanted = scenes.filter((s) => !only || s.name.includes(only));
const all: Row[] = [];
print('| Scene | | Built-in | Rapier |');
print('| --- | --- | --- | --- |');
for (const scene of wanted) {
  const a = await measure(scene, backends.builtin), b = await measure(scene, backends.rapier);
  all.push(a, b);
  print(`| **${scene.name}** | ms per step (95th percentile, slowest) | ${a.time} | ${b.time} |`);
  for (const key of Object.keys(a.numbers)) print(`| | ${key} | ${a.numbers[key]} | ${b.numbers[key]} |`);
  print(`| | memory | ${kb(a.memory)} | ${kb(b.memory)} |`);
  if (scene.today) print(`| | today’s own: ${scene.today.what} | ${(scene.today.run(), scene.today.run()).toFixed(2)} ms | |`);
}
print();
const root = new URL('..', import.meta.url).pathname;
const bundle = await build({ stdin: { contents: "export * from './src/physics/world/index.ts'", resolveDir: root }, bundle: true, minify: true, format: 'esm', write: false, external: ['three', '@dimforge/*'] });
const own = bundle.outputFiles[0].contents, theirs = readFileSync(createRequire(import.meta.url).resolve('@dimforge/rapier3d-deterministic-compat').replace(/cjs$/, 'mjs'));
print('| | Built-in | Rapier |');
print('| --- | --- | --- |');
print(`| Download, gzip (unpacked) | ${kb(gzipSync(own).length)} (${kb(own.length)}), adapter and debug view included | ${kb(gzipSync(theirs).length)} (${kb(theirs.length)}) more |`);
print(`| Ready to use after loading | at once | ${(ready - loading).toFixed(0)} ms (module ${(loaded - loading).toFixed(0)}, WebAssembly ${(ready - loaded).toFixed(0)}) |`);
print(`| Same run twice, same bits | ${all.filter((r, i) => i % 2 === 0 && r.repeats).length} of ${wanted.length} | ${all.filter((r, i) => i % 2 === 1 && r.repeats).length} of ${wanted.length} |`);
print(`| Goes on from a snapshot to the bit | ${all.filter((r, i) => i % 2 === 0 && r.resumes).length} of ${wanted.length} | ${all.filter((r, i) => i % 2 === 1 && r.resumes).length} of ${wanted.length} |`);
const took = ((performance.now() - began) / 1000).toFixed(0);
console.log(`\n${cpus()[0]?.model}, Node ${process.version}, ${took} s`);

if (args.includes('--write')) {
  const file = new URL('../docs/roadmap/physics-world.md', import.meta.url), text = readFileSync(file, 'utf8');
  const start = '<!-- bench:physics -->', stop = '<!-- /bench:physics -->', a = text.indexOf(start), b = text.indexOf(stop);
  if (a < 0 || b < a) throw new Error('docs/roadmap/physics-world.md has no place for the tables');
  const label = `Measured on ${cpus()[0]?.model ?? 'an unknown processor'}, ${cpus().length} threads, Node ${process.version}, by \`npm run bench:physics\` in ${took} s.`;
  writeFileSync(file, `${text.slice(0, a + start.length)}\n${label}\n\n${out.join('\n')}\n${text.slice(b)}`);
}
