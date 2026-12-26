import { describe, expect, it } from 'vitest';
import { BoatFleet, BOAT_SPECS, BURN_SECONDS, SINK_SECONDS, type Boat, type BoatContact, type BoatEvents, type BoatKind, type BoatWorld } from '../examples/curbside-city/boats';
import { coastalSea } from '../examples/curbside-city/seaField';
import { CollisionWorld } from '../src/physics/collision';

const KINDS = Object.keys(BOAT_SPECS) as BoatKind[];
/** Open sea to the right of a straight beach at x = 0, with a clock that `run` moves. */
function harbour(o: { chop?: number; events?: BoatEvents; open?: boolean } = {}) {
  let t = 0;
  const solid = new CollisionWorld(), sea = coastalSea({ shoreAt: (x) => (o.open ? -500 : -x), time: () => t, chop: o.chop ?? 0.5 });
  const world: BoatWorld = {
    sea,
    solidAt(x: number, z: number, r: number, out: BoatContact) {
      const hit = solid.resolveCircle(x, z, r);
      if (!hit.hit) return false;
      out.nx = hit.normalX;
      out.nz = hit.normalZ;
      out.depth = Math.hypot(hit.x - x, hit.z - z);
      return true;
    },
  };
  const fleet = new BoatFleet(world, o.events);
  const run = (seconds: number, each: (t: number) => void = () => {}, hz = 60): void => {
    for (let i = 0; i < Math.round(seconds * hz); i++) {
      t += 1 / hz;
      fleet.update(1 / hz);
      each(t);
    }
  };
  return { fleet, solid, sea, run };
}
const speed = (b: Boat): number => Math.hypot(b.hull.velocity.x, b.hull.velocity.z);

describe('Curbside’s boats', () => {
  it.each(KINDS)('%s lies to near whoever jumped off it at speed', (kind) => {
    const { fleet, run } = harbour({ open: true }), b = fleet.add(kind, 0, 0, 0);
    b.manned = true;
    b.input = { throttle: 1, steer: 0 };
    run(12);
    const from = b.hull.position.clone();
    b.manned = false;
    b.input = { throttle: 0, steer: 0 };
    run(6);
    expect(b.hull.position.distanceTo(from)).toBeLessThan(20);
    expect(speed(b)).toBeLessThan(1.5);
  });

  it.each(KINDS)('%s: the hard stop brings her to a halt well before cutting the engine does, and holds her there', (kind) => {
    const stopped = (stop: boolean): { way: number; seconds: number; after: number } => {
      const { fleet, run } = harbour({ open: true, chop: 0.1 }), b = fleet.add(kind, 0, 0, 0);
      b.manned = true;
      b.input = { throttle: 1, steer: 0 };
      run(12);
      const from = b.hull.position.clone();
      b.input = { throttle: 0, steer: 0, stop };
      let seconds = Infinity;
      run(20, (t) => { if (seconds === Infinity && speed(b) < 1) seconds = t - 12; });
      return { way: b.hull.position.distanceTo(from), seconds, after: speed(b) };
    };
    const hard = stopped(true), soft = stopped(false);
    expect(hard.way).toBeLessThan(soft.way * 0.62);
    expect(hard.seconds).toBeLessThan(6);
    expect(hard.after).toBeLessThan(0.5);
  });

  it.each(KINDS)('%s: with power on the same turns her harder, and she keeps way on', (kind) => {
    const turned = (stop: boolean): number => {
      const { fleet, run } = harbour({ open: true, chop: 0.1 }), b = fleet.add(kind, 0, 0, 0);
      b.manned = true;
      b.input = { throttle: 1, steer: 0 };
      run(12);
      let yaw = b.hull.yaw, all = 0;
      b.input = { throttle: 1, steer: 1, stop };
      run(2, () => {
        all += Math.atan2(Math.sin(b.hull.yaw - yaw), Math.cos(b.hull.yaw - yaw));
        yaw = b.hull.yaw;
      });
      expect(speed(b)).toBeGreaterThan(b.spec.hull.topSpeed * 0.3);
      return Math.abs(all);
    };
    expect(turned(true)).toBeGreaterThan(turned(false) * 1.25);
  });

  it.each(KINDS)('%s floats upright in calm and in storm', (kind) => {
    for (const chop of [0.1, 4]) {
      const { fleet, run, sea } = harbour({ chop, open: true }), b = fleet.add(kind, 0, 0, 0.4);
      run(30, () => {
        const h = b.hull;
        expect(Number.isFinite(h.position.y + h.yaw + h.pitch + h.roll)).toBe(true);
        expect(Math.abs(h.roll)).toBeLessThan(0.8);
        expect(Math.abs(h.pitch)).toBeLessThan(0.7);
        expect(Math.abs(h.position.y - sea.heightAt(h.position.x, h.position.z))).toBeLessThan(1.5);
      });
      if (chop < 1) expect(Math.abs(b.hull.roll) + Math.abs(b.hull.pitch)).toBeLessThan(0.1);
      expect(b.health).toBeGreaterThan(b.spec.health * 0.8);
    }
  });

  it.each(KINDS)('%s reaches its speed, turns both ways and comes to rest', (kind) => {
    const { fleet, run } = harbour({ chop: 0.1, open: true }), b = fleet.add(kind, 0, 0, 0);
    b.input = { throttle: 1, steer: 0 };
    run(25);
    expect(speed(b)).toBeGreaterThan(b.spec.hull.topSpeed * 0.85);
    expect(speed(b)).toBeLessThan(b.spec.hull.topSpeed * 1.1);
    for (const steer of [1, -1]) {
      const from = b.hull.yaw;
      b.input = { throttle: 0.6, steer };
      run(1);
      // To starboard the bow goes toward −X, seen from above with +Z ahead.
      expect(Math.sign(Math.atan2(Math.sin(b.hull.yaw - from), Math.cos(b.hull.yaw - from)))).toBe(-steer);
      b.input = { throttle: 0.6, steer: 0 };
      run(1);
    }
    b.input = { throttle: 0, steer: 0 };
    run(40);
    expect(speed(b)).toBeLessThan(1);
  });

  it('each has a feel of its own', () => {
    const after = (kind: BoatKind, s: number): number => {
      const { fleet, run } = harbour({ chop: 0.1, open: true }), b = fleet.add(kind, 0, 0, 0);
      b.input = { throttle: 1, steer: 0 };
      run(s);
      return speed(b);
    };
    expect(after('jetski', 1)).toBeGreaterThan(after('speedboat', 1));
    expect(after('speedboat', 12)).toBeGreaterThan(after('police', 12));
    expect(after('police', 12)).toBeGreaterThan(after('rescue', 12));
    expect(after('rescue', 12)).toBeGreaterThan(after('fishing', 12) * 1.5);
  });

  it.each(KINDS)('%s never gets through a pier, at any angle and at full speed', (kind) => {
    for (let k = 0; k < 9; k++) {
      let hits = 0;
      const { fleet, solid, run } = harbour({ open: true, chop: 0.3, events: { hit: () => void hits++ } }), a = (k - 4) * 0.3;
      solid.addBox('pier', -200, 40, 200, 42.2);
      const b = fleet.add(kind, 0, 0, a);
      b.hull.velocity.set(Math.sin(a) * 26, 0, Math.cos(a) * 26);
      b.input = { throttle: 1, steer: 0, boost: true };
      // Long enough for the slowest to get there.
      run(Math.max(12, 170 / b.spec.hull.topSpeed), () => {
        for (const i of [0, 1, 2]) expect(b.hull.position.z + Math.cos(b.hull.yaw) * b.reach(i)).toBeLessThan(40.05);
      });
      expect(hits).toBeGreaterThan(0);
    }
  });

  it('runs aground on a beach, says so once, stays off the land and gets off again astern', () => {
    let said = 0;
    const { fleet, sea, run } = harbour({ events: { aground: () => void said++ } }), b = fleet.add('speedboat', 60, 0, -Math.PI / 2);
    b.input = { throttle: 1, steer: 0 };
    run(12, () => { for (const i of [0, 1, 2]) expect(sea.depthAt(b.hull.position.x + Math.sin(b.hull.yaw) * b.reach(i), b.hull.position.z)).toBeGreaterThan(-0.1); });
    expect(b.aground).toBe(true);
    expect(said).toBe(1);
    expect(speed(b)).toBeLessThan(1.5);
    b.input = { throttle: -1, steer: 0 };
    run(12);
    expect(b.aground).toBe(false);
    expect(b.hull.position.x).toBeGreaterThan(12);
  });

  it('moves the lighter one when two meet, and neither goes through the other', () => {
    const { fleet, run } = harbour({ open: true, chop: 0.1 }), ski = fleet.add('jetski', 0, 0, 0), boat = fleet.add('fishing', 0, 40, Math.PI / 2);
    ski.input = { throttle: 1, steer: 0 };
    run(6, () => {
      for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) {
        const dx = ski.hull.position.x + Math.sin(ski.hull.yaw) * ski.reach(i) - boat.hull.position.x - Math.sin(boat.hull.yaw) * boat.reach(j), dz = ski.hull.position.z + Math.cos(ski.hull.yaw) * ski.reach(i) - boat.hull.position.z - Math.cos(boat.hull.yaw) * boat.reach(j);
        expect(Math.hypot(dx, dz)).toBeGreaterThan((ski.radius + boat.radius) * 0.8);
      }
    });
    expect(ski.health).toBeLessThan(ski.spec.health);
    expect(boat.health / boat.spec.health).toBeGreaterThan(ski.health / ski.spec.health);
  });

  it('tugs at its ropes in a storm and stays where it is tied', () => {
    for (const kind of KINDS) {
      const { fleet, run } = harbour({ open: true, chop: 3 }), b = fleet.add(kind, 10, 10, 1, { tied: true });
      b.input = { throttle: 1, steer: 1 };
      let most = 0;
      run(60, () => { most = Math.max(most, Math.hypot(b.hull.position.x - 10, b.hull.position.z - 10)); });
      expect(most, kind).toBeGreaterThan(0.05);
      expect(most, kind).toBeLessThan(3);
      expect(Math.abs(Math.sin(b.hull.yaw - 1))).toBeLessThan(0.6);
    }
  });

  it('burns, sinks and is gone, and says each once', () => {
    const said: string[] = [], { fleet, run } = harbour({ open: true, events: { burning: () => said.push('burning'), sinking: () => said.push('sinking') } }), b = fleet.add('police', 0, 0, 0);
    b.damage(1000, { burning: () => said.push('burning') });
    run(BURN_SECONDS - 0.5);
    expect(b.alive).toBe(true);
    expect(fleet.save()).toEqual([]);
    run(3);
    expect(b.alive).toBe(false);
    run(SINK_SECONDS);
    expect(fleet.boats).toEqual([]);
    expect(said).toEqual(['burning', 'sinking']);
  });

  it('does the same at 30, 60 and 120 frames a second', () => {
    // The sea's clock runs with the frames, so on a still sea the steps are the same ones to the bit.
    const end = (hz: number): number[] => {
      const { fleet, run } = harbour({ open: true, chop: 0 }), b = fleet.add('speedboat', 0, 0, 0), c = fleet.add('fishing', 20, 60, 2);
      b.input = { throttle: 1, steer: 0.2 };
      run(10, () => {}, hz);
      return [b, c].flatMap((x) => [...x.hull.position.toArray(), x.hull.yaw, x.health]);
    };
    expect(end(30)).toEqual(end(60));
    expect(end(120)).toEqual(end(60));
  });

  it('comes back from a save where it was left, and shrugs off a damaged one', () => {
    const one = harbour({ open: true }), a = one.fleet.add('rescue', 12.345, -7, 1.2, { paint: 3 });
    one.fleet.add('jetski', 40, 0, 0, { tied: true });
    a.damage(50, {});
    const saved = JSON.parse(JSON.stringify(one.fleet.save())), two = harbour({ open: true });
    expect(two.fleet.load(saved)).toBe(2);
    expect(two.fleet.save()).toEqual(saved);
    expect(two.fleet.add('police', 0, 90, 0).id).toBe(3);
    // An older save has no boats at all: those of the map stay.
    expect(two.fleet.load(undefined)).toBe(0);
    expect(two.fleet.boats).toHaveLength(3);
    expect(harbour().fleet.load([null, 5, { kind: 'toString' }, { ...saved[0], x: null }, { ...saved[0], x: -50 }, saved[0], saved[0]])).toBe(1);
  });
});
