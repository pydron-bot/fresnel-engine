import * as THREE from 'three/webgpu';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import { CollisionWorld } from '../src/physics/collision';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { waterAt } from '../examples/curbside-city/island/islandBuoys';
import { withLinks } from '../examples/curbside-city/travel/links';
import { crossingRoads, LINK_RUN_ON, onRoad, pointIn } from '../examples/curbside-city/crossing';
import { laybyDecks, planCauseways, RAIL, REPEAT, type CausewayPlan } from '../examples/curbside-city/causewayPlan';
import { CurbsideCauseways, type CausewaysFrame } from '../examples/curbside-city/causeways';
import { collideCurbsideStatic, createPhysicsCar } from '../examples/curbside-city/curbsidePhysics';
import { comeInAt, FOG_FROM, fogAt, HAND_OVER_FROM, STEP, STEP_BACK_AT, stretchAir } from '../examples/curbside-city/travel/stretch';

const load = (id: string): CityMapFile =>
  withLinks(JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')));
const made = new Map<string, ReturnType<typeof make>>();
function make(id: string) {
  const map = load(id), graph = graphFromMap(map), field = bakeMapField(map, graph);
  return { map, graph, field, plan: planCauseways(graph, field), roads: crossingRoads({ id, roads: map.roads as never }, graph) };
}
const town = (id: string) => { if (!made.has(id)) made.set(id, make(id)); return made.get(id)!; };
const spot = { d: 0, lateral: 0, ox: 0, oz: 0 };
const frame = (over: Partial<CausewaysFrame>): CausewaysFrame => ({ dt: 1, time: 0, night: 0, storm: 0, eye: { x: 0, y: 5, z: 0 }, far: Infinity, x: 0, z: 0, speed: 0, spray: null, splash() {}, ...over });
const build = (plan: CausewayPlan, tier: 'phone' | 'high' = 'phone') => {
  const collision = new CollisionWorld();
  return { collision, bridges: new CurbsideCauseways({ scene: new THREE.Scene(), plan, tier, collision, lift: null }) };
};

describe("Curbside's roads over the water", () => {
  it('made a stretch at a time, they are the same to the last bit', () => {
    const { plan } = town('sterling');
    const { bridges } = build(plan);
    const collision = new CollisionWorld();
    const steps = CurbsideCauseways.build({ scene: new THREE.Scene(), plan, tier: 'phone', collision, lift: null });
    let n = 0, r = steps.next();
    for (; !r.done; r = steps.next()) n++;
    expect(n).toBeGreaterThan(5);
    const data = (c: CurbsideCauseways) => (c.group.children as THREE.Mesh[]).map((m) => [m.name, Buffer.from(m.geometry.attributes.position.array.buffer).toString('base64'), Buffer.from(m.geometry.index!.array.buffer).toString('base64')]);
    expect(data(r.value)).toEqual(data(bridges));
  });

  it('every coast has a rail on both sides, lamps, feet, towers and a lay-by to walk on', () => {
    for (const id of ['city', 'lowkey', 'sterling']) {
      const { graph, field, plan } = town(id);
      const long = plan.bridges.filter((b) => !b.plain);
      expect(long.length, id).toBeGreaterThan(0);
      expect(plan.feet.length, id).toBeGreaterThan(20);
      expect(long.some((b) => b.towers.length === 2), id).toBe(true);
      const decks = laybyDecks(plan);
      expect(decks.length, id).toBeGreaterThan(0);
      const wet = waterAt(graph, field, decks, true), sea = waterAt(graph, field, [], true);
      for (const y of decks) for (const r of y.rods) {
        expect(sea(r.x, r.z), id).toBe(true);
        expect(wet(r.x, r.z), id).toBe(false);
      }
    }
  });

  it('a place that builds its own bridges gets no second rail or lamp, but light where its lamps are', () => {
    const { graph, field } = town('palmera');
    const plan = planCauseways(graph, field, () => 6);
    expect(plan.bridges.flatMap((b) => b.lengths).some((l) => l.rail[0] || l.rail[1])).toBe(false);
    expect(plan.bridges.every((b) => !b.lamps.length && !b.laybys.length)).toBe(true);
    expect(plan.posts.length).toBeGreaterThan(4);
  });

  it('roads on dry land get nothing', () => {
    const { plan } = town('northpass');
    expect(plan.bridges.every((b) => !b.towers.length && !b.laybys.length)).toBe(true);
  });

  it('out on the stretch everything comes round again, to the very end of the road', () => {
    for (const id of ['city', 'lowkey', 'sterling']) {
      const { plan, roads } = town(id);
      for (const road of roads.filter((r) => r.bridge)) {
        const b = plan.bridges.find((q) => q.edge === road.edge)!;
        const out = (list: readonly { x: number; z: number }[]) => list.flatMap((p) => (onRoad(road, p.x, p.z, spot, 60) && spot.d < 0 ? [Math.round(spot.d * 10) / 10] : [])).sort((u, v) => u - v);
        const lamps = out(b.lamps.map((l) => ({ x: l.hx, z: l.hz }))), joints = out(b.joints);
        expect(lamps.length, id).toBeGreaterThan(6);
        for (const [list, every] of [[lamps, REPEAT], [joints, REPEAT]] as const) for (const d of list) {
          if (d + every < -1) expect(list.some((q) => Math.abs(q - d - every) < 0.3), `${id} ${d}`).toBe(true);
        }
        const rail = out(b.lengths.filter((l) => l.rail[0] && l.rail[1]).map((l) => ({ x: (l.a.x + l.b.x) / 2, z: (l.a.z + l.b.z) / 2 })));
        expect(rail[0], id).toBeLessThan(-road.runOn + RAIL * 1.5);
        // What is ahead of them where they leave is as far ahead where they come in.
        for (const d of [HAND_OVER_FROM, -23.7, -60, -101]) {
          const y = comeInAt(d), ahead = lamps.map((l) => d - l).filter((h) => h > 0), there = lamps.map((l) => l - y).filter((h) => h > 0);
          expect(fogAt(y)).toBe(1);
          expect(y).toBeGreaterThan(-LINK_RUN_ON + 132);
          expect(Math.min(...ahead)).toBeCloseTo(Math.min(...there), 0);
        }
      }
    }
    expect(STEP % REPEAT).toBe(0);
  });

  it("the road's end is never in the air's reach, however clear the day", () => {
    for (const clear of [320, 700, 1300]) for (let d = 900; d >= STEP_BACK_AT; d -= 7) {
      const air = { near: clear * 0.4, far: clear }, toEnd = d + LINK_RUN_ON;
      stretchAir(air, d < FOG_FROM ? fogAt(d) : 0, toEnd);
      expect(air.far, `${clear} m, ${d} from the cut`).toBeLessThan(toEnd);
      expect(air.near).toBeLessThan(air.far);
    }
  });

  it('a barrier holds a car, gives way to one that comes flat out, and is whole again later', () => {
    const { plan } = town('lowkey');
    const { collision, bridges } = build(plan);
    const b = plan.bridges.find((q) => !q.plain && q.lengths.some((l) => l.rail[1]))!, l = b.lengths.filter((q) => q.rail[1])[10];
    const [p, q] = l.right, x = (p.x + q.x) / 2, z = (p.z + q.z) / 2, tx = (q.x - p.x) / RAIL, tz = (q.z - p.z) / RAIL;
    const drive = (speed: number, angle: number) => {
      const car = createPhysicsCar('sedan', x - p.nx * 3, z - p.nz * 3, 0), hit = { x: 0, z: 0 };
      car.vx = (tx * Math.cos(angle) + p.nx * Math.sin(angle)) * speed;
      car.vz = (tz * Math.cos(angle) + p.nz * Math.sin(angle)) * speed;
      car.heading = Math.atan2(car.vx, car.vz);
      let hard = 0;
      for (let i = 0; i < 90; i++) {
        const fx = car.x, fz = car.z;
        car.x += car.vx / 60;
        car.z += car.vz / 60;
        hard = Math.max(hard, bridges.crash(car, 1 / 60, hit));
        collideCurbsideStatic(car, collision, fx, fz);
      }
      return { hard, out: (car.x - x) * p.nx + (car.z - z) * p.nz };
    };
    for (const [speed, angle] of [[8, 1.2], [20, 0.9], [30, 0.5], [45, 0.05]]) {
      const r = drive(speed, angle);
      expect(r.hard, `${speed} m/s`).toBe(0);
      expect(r.out, `${speed} m/s`).toBeLessThan(0.6);
    }
    const r = drive(42, 0.8);
    expect(r.hard).toBeGreaterThan(34);
    expect(r.out).toBeGreaterThan(4);
    expect(bridges.broken).toBeGreaterThan(0);
    let splashes = 0;
    for (let i = 0; i < 240; i++) bridges.update(frame({ dt: 1 / 60, x, z, eye: { x, y: 3, z }, splash: () => splashes++ }));
    expect(splashes).toBeGreaterThan(0);
    expect(bridges.broken).toBeGreaterThan(0);
    bridges.update(frame({ x: x + 2000, z }));
    expect(bridges.broken).toBe(0);
    expect(drive(20, 0.9).out).toBeLessThan(0.6);
    bridges.dispose();
  });

  it('nothing thin lies across the road: from a car it is less than a pixel high, and flickers', () => {
    for (const id of ['city', 'lowkey', 'sterling', 'palmera']) {
      const { plan } = town(id), { bridges } = build(plan, 'high'), p = new THREE.Vector3(), q = new THREE.Vector3();
      const joints = plan.bridges.flatMap((b) => b.joints);
      expect(joints.length, id).toBeGreaterThan(0);
      let across = 0;
      for (const m of bridges.group.children as THREE.Mesh[]) {
        if ((m as THREE.InstancedMesh).isInstancedMesh) continue;
        const at = m.geometry.attributes.position, { array } = m.geometry.index!;
        for (let i = 0; i < array.length; i++) {
          p.fromBufferAttribute(at, array[i]);
          q.fromBufferAttribute(at, array[i % 3 === 2 ? i - 2 : i + 1]);
          // An edge from side to side over the paving (0.07 m; the deck itself lies under it).
          if (Math.min(p.y, q.y) > 0.06 && Math.max(p.y, q.y) < 0.3 && p.distanceTo(q) > 5) across += joints.some((j) => Math.hypot((p.x + q.x) / 2 - j.x, (p.z + q.z) / 2 - j.z) < 1) ? 1 : 0;
        }
      }
      expect(across, id).toBe(0);
      bridges.dispose();
    }
  });

  it('but the wheels still feel its joints', () => {
    const { plan } = town('lowkey'), { bridges } = build(plan), j = plan.bridges.find((b) => !b.plain)!.joints[3];
    const at = (d: number) => ({ x: j.x + j.tx * d, z: j.z + j.tz * d });
    const far = at(-4), near = at(4);
    expect(bridges.thumps(near as never, far.x, far.z)).toBe(2);
    expect(bridges.thumps(far as never, far.x, far.z)).toBe(0);
    bridges.dispose();
  });

  it('draws only what is in reach, and little of it', () => {
    for (const id of ['city', 'lowkey', 'sterling']) {
      const { plan, roads } = town(id), { bridges } = build(plan);
      const road = roads.find((r) => r.bridge)!, at = pointIn(road, 100, 0);
      const shown = () => bridges.group.children.reduce((n, m) => n + (m.visible && !(m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.Mesh).geometry.index!.count / 3 : 0), 0);
      bridges.update(frame({ far: 300, eye: { x: at.x, y: 4, z: at.z } }));
      expect(shown(), id).toBeGreaterThan(500);
      expect(shown(), id).toBeLessThan(16_000);
      bridges.update(frame({ far: 300, eye: { x: at.x + 9000, y: 4, z: at.z } }));
      expect(shown(), id).toBe(0);
    }
  });
});
