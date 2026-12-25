import { describe, expect, it } from 'vitest';
import { VehicleFx } from '../../examples/tethered/src/client/vehiclefx.ts';
import { mapToTS } from '../../examples/tethered/src/editor/codegen.ts';
import { InstancedMesh, Matrix4, Scene } from 'three/webgpu';
import { ShutterField, riftLanes } from '../../examples/tethered/src/client/shutters.ts';
import { buildMap, docFromMap } from '../../examples/tethered/src/editor/doc.ts';
import { makeMap } from '../../examples/tethered/src/sim/map.ts';
import { mapToJSON, parseMap } from '../../examples/tethered/src/sim/mapio.ts';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { findPath, nearestNode } from '../../examples/tethered/src/sim/nav.ts';
import { idleInput, SHUTTER_HP, World } from '../../examples/tethered/src/sim/world.ts';
import { vehicleBox } from '../../examples/tethered/src/sim/vehicles.ts';

const fresh = () => new World(makeMap('rift'), { seed: 1 });

describe('Rift Crossing', () => {
  it('has six unobstructed pads and preserves authored data when edited and exported', () => {
    const w = fresh();
    expect(w.map.teamSize).toBe(10);
    expect(w.vehicles).toHaveLength(6);
    for (const v of w.vehicles) expect(w.col.overlaps(vehicleBox(v))).toBeNull();
    const restored = buildMap(docFromMap(parseMap(mapToJSON(w.map)))).map;
    expect(restored.shutters).toEqual(w.map.shutters);
    const generated = mapToTS(restored);
    for (const k of ['shutters', 'relays', 'vehicles'] as const)
      expect(generated).toContain(k + ': ' + JSON.stringify(restored[k]));
    expect(restored.vehicles?.map((v) => v.kind)).toEqual(['hammer', 'bike', 'apc', 'hammer', 'bike', 'apc']);
    expect(restored.relays).toEqual(w.map.relays);
    expect(() => parseMap({ ...w.map, shutters: [{}] })).toThrow(/shutters/);
    expect(() => parseMap({ ...w.map, shutters: Array(17).fill(w.map.shutters![0]) })).toThrow(/shutters/);
  });

  it(
    'stops rays and walkers until a breach then opens a shorter path only for this match',
    { timeout: 30000 },
    () => {
      const create = () => new Match({ map: 'rift', difficulty: 'normal', humanTeam: 0, seed: 1 });
      const a = create(),
        b = create();
      expect(a.nav).toBe(b.nav);
      const left = { x: -34, y: 1.6, z: 0 },
        right = { x: -18, y: 1.6, z: 0 };
      const distance = (m: Match) => {
        const a = nearestNode(m.nav, { ...left, y: 0 }),
          b = nearestNode(m.nav, { ...right, y: 0 });
        const path = findPath(m.nav, a, b, undefined, (l) => m.world.shutters[l.gate!].closed);
        expect(path).not.toBeNull();
        return path!.length;
      };
      const closed = distance(a);
      expect(a.world.col.clear(left, right)).toBe(false);
      expect(a.world.col.ray(left, { x: 1, y: 0, z: 0 }, 12)?.t).toBeCloseTo(9.6);
      const box = { min: { x: -24.1, y: 0, z: -1 }, max: { x: -23.9, y: 2, z: 1 } };
      expect(a.world.col.overlaps(box)).toBe(a.world.shutters[0]);
      const at = { x: -24.55, y: 1.2, z: 0 };
      for (const kind of ['emp', 'overload', 'haze'] as const) a.world.blast(at, kind, null);
      expect(a.world.shutters[0].hp).toBe(SHUTTER_HP);
      a.world.blast(at, 'rocket', null);
      a.world.blast(at, 'rocket', null);
      expect(a.world.events.filter((e) => e.type === 'breach')).toHaveLength(1);
      expect(a.world.col.clear(left, right)).toBe(true);
      expect(a.world.col.overlaps(box)).toBeNull();
      expect(distance(a)).toBeLessThan(closed);
      expect(distance(b)).toBe(closed);
      expect(b.world.shutters[0].hp).toBe(SHUTTER_HP);
    },
  );

  it('builds distinct vehicles and removes them at reset', () => {
    const scene = new Scene(),
      fx = new VehicleFx(scene);
    const w = fresh();
    fx.update(w, 0, 0, () => {});
    const pools = [...fx.roots()] as InstancedMesh[];
    const pool = (name: string) => pools.find((p) => p.name === name)!;
    const m = new Matrix4();
    const minZ = (name: string, idx: number) => {
      const p = pool(name);
      p.geometry.computeBoundingBox();
      p.getMatrixAt(idx, m);
      return p.geometry.boundingBox!.clone().applyMatrix4(m).min.z;
    };
    expect(minZ('veh_hammer_dark', 0) - w.vehicles[0].pos.z).toBeLessThan(minZ('veh_bike_dark', 0) - w.vehicles[1].pos.z);
    expect(fx.activeCount).toBe(6);
    expect(pools.length).toBeGreaterThan(0);
    fx.clear();
    expect(fx.activeCount).toBe(0);
    expect([...fx.roots()]).toHaveLength(0);
  });

  it('shows gradual weapon damage, renders fragments and restores the barrier on the next match', () => {
    const w = fresh(),
      p = w.addPlayer('Frame', 0, false);
    p.pos = { x: -30, y: 0, z: 0 };
    const field = new ShutterField(w);
    expect(field.group.children).toHaveLength(2);
    const lanes = riftLanes(w);
    lanes.computeBoundingBox();
    expect(lanes.boundingBox!.max.x).toBeGreaterThan(83);
    expect(lanes.boundingBox!.min.z).toBeLessThan(-48);
    const panels = field.group.children[0] as InstancedMesh;
    const m = new Matrix4();
    panels.getMatrixAt(0, m);
    const start = m.clone();
    const damage = () => w.step([{ ...idleInput(-Math.PI / 2, 0), fire: true }]);
    for (let i = 0; i < 30; i++) damage();
    expect(w.shutters[0].hp).toBeLessThan(SHUTTER_HP);
    expect(w.shutters[0].hp).toBeGreaterThan(0);
    for (let i = 0; i < 240 && w.shutters[0].closed; i++) damage();
    expect(w.shutters[0].closed).toBe(false);
    for (let i = 0; i < 10; i++) w.step([]);
    field.update(w);
    panels.getMatrixAt(0, m);
    expect(m.equals(start)).toBe(false);
    for (let i = 0; i < 85; i++) w.step([]);
    field.update(w);
    panels.getMatrixAt(0, m);
    expect(m.elements[13]).toBeLessThan(-500);
    field.update(fresh());
    panels.getMatrixAt(0, m);
    expect(m.equals(start)).toBe(true);
  });

  it('requires a high speed forward run and gives each human a reachable Hammer', () => {
    for (const team of [0, 1]) {
      const w = fresh(),
        dir = team === 0 ? 1 : -1;
      const p = w.addPlayer('Driver', team, false);
      const sled = w.vehicleInReach(p)!;
      expect(sled.kind).toBe('hammer');
      const forward = idleInput((-dir * Math.PI) / 2, 0);
      w.step([{ ...forward, use: true }]);
      expect(sled.driver).toBe(p.id);
      for (let i = 0; i < 220; i++) w.step([{ ...forward, mz: 1 }]);
      expect(w.shutters[team * 3].closed).toBe(false);
      expect(sled.pos.x * dir).toBeGreaterThan(-23);
      expect(sled.health).toBeGreaterThan(0);
    }
    const w = fresh(),
      p = w.addPlayer('Driver', 0, false),
      sled = w.vehicleInReach(p)!;
    const f = idleInput(-Math.PI / 2, 0);
    w.step([{ ...f, use: true }]);
    sled.pos.x = -27;
    for (let i = 0; i < 100; i++) w.step([{ ...f, mz: 1 }]);
    expect(w.shutters[0].closed).toBe(true);
    expect(sled.pos.x).toBeLessThan(-25);
  });

  it(
    'crews transports, breaks through, contests all three rotations, and repeats a seed',
    { timeout: 45000 },
    () => {
      const create = () => new Match({ map: 'rift', difficulty: 'normal', seed: 1, humanTeam: -1 });
      const m = create(),
        copy = create();
      const visits = [0, 0, 0];
      const ridden = new Set<string>();
      let deployed = false;
      for (let i = 0; i < 85 * 60; i++) {
        m.step();
        const w = m.world,
          r = w.relay!;
        if (r.owner !== -1) visits[r.index]++;
        if (w.vehicles.some(v => v.deployed)) deployed = true;
        for (const v of w.vehicles) if (v.driver >= 0) ridden.add(v.kind);
        if (i < 420) {
          copy.step();
          if (i === 419) {
            expect(copy.world.shutters).toEqual(w.shutters);
            expect(copy.world.vehicles).toEqual(w.vehicles);
            expect(w.shutters.some((g) => !g.closed)).toBe(true);
          }
        }
      }
      expect(deployed).toBe(true);
      expect(ridden).toEqual(new Set(['hammer', 'bike', 'apc']));
      for (const n of visits) expect(n).toBeGreaterThan(60);
    },
  );
});
