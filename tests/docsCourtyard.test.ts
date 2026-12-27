/** The rules of examples/courtyard, whose code stands on docs/guides/walls-rays-triggers.md. */
import { beforeEach, describe, expect, it } from 'vitest';
import { CollisionWorld } from 'fresnel-engine';
import { LAMP, moveDoor, notice, reach, shinesOn, walk, walls } from '../examples/courtyard/rules';

const quiet = () => {};
const go = (who: { x: number; z: number }, dx: number, dz: number, steps: number) => {
  let touched: string | null = null;
  for (let i = 0; i < steps; i++) touched = walk(who, dx / 60, dz / 60) ?? touched;
  return touched;
};

describe('documentation: the courtyard', () => {
  beforeEach(() => {
    moveDoor(1, false);
    notice({ x: 0, z: 3 }, quiet, quiet);
  });

  it('stops you at a wall, and lets you slide along it', () => {
    const who = { x: -5, z: 3 };
    expect(go(who, 0, -3, 120)).toBe('middle left');
    expect(who.z).toBeCloseTo(0.2 + 0.4, 3); // half the wall, and your radius
    go(who, 3, -3, 60);
    expect(who.x).toBeCloseTo(-2, 1);
    expect(who.z).toBeCloseTo(0.6, 3);
  });

  it('lets you through the door once it is open, and pushes you out when it shuts on you', () => {
    const who = { x: 3.5, z: 3 };
    expect(go(who, 0, -3, 90)).toBe('door');
    expect(who.z).toBeGreaterThan(0.5);
    expect(moveDoor(1, true)).toBe(1);
    go(who, 0, -3, 90);
    expect(who.z).toBeLessThan(-1);
    who.x = 3.5;
    who.z = 0;
    moveDoor(1, false);
    walk(who, 0, 0);
    expect(Math.abs(who.z)).toBeGreaterThanOrEqual(0.15 + 0.4 - 1e-6);
  });

  it('notices you once on the way in and once on the way out', () => {
    const heard: string[] = [];
    const who = { x: 5.5, z: 1.5 };
    for (let i = 0; i < 180; i++) {
      walk(who, 0, i < 90 ? 0.03 : -0.03);
      notice(who, (id) => heard.push('in ' + id), (id) => heard.push('out ' + id));
    }
    expect(heard).toEqual(['in plate', 'out plate']);
  });

  it('ends the light at a wall, and hides you behind a pillar but not behind a crate', () => {
    const towards = (x: number, z: number) => Math.atan2(z - LAMP.z, x - LAMP.x);
    expect(reach(0, -1)).toBeCloseTo(1.2, 3); // from z = -4.6 to the north wall, whose near side is at -5.8
    const behindPillar = { x: -4.7, z: -1.85 }, behindCrate = { x: -5.3, z: -1.6 }, open = { x: -5, z: -5 };
    expect(shinesOn(open, towards(open.x, open.z))).toBe(true);
    expect(shinesOn(open, towards(open.x, open.z) + 0.3)).toBe(false);
    expect(shinesOn({ x: -1.5, z: -2.6 }, towards(-1.5, -2.6))).toBe(false);
    expect(walls.blocks(LAMP.x, LAMP.height, LAMP.z, behindPillar.x, 1.5, behindPillar.z)).toBe(true);
    walls.remove('pillar');
    expect(shinesOn(behindCrate, towards(behindCrate.x, behindCrate.z))).toBe(true);
    walls.addCircle('pillar', 0, -3, 0.7, 'wall', 3, 0);
  });

  it('is as fast as the page says: a body of 0.4 m may go 2 m a step, and a much longer jump gets through', () => {
    const world = new CollisionWorld();
    world.addBoxCenter('fence', 0, 0, 10, 0.1);
    for (let from = 0.5; from < 2; from += 0.05) expect(world.resolveSweptCircle(0, from, 0, from - 2, 0.4).z, String(from)).toBeGreaterThan(0.44);
    let through = 0;
    for (let from = 0.5; from < 6; from += 0.05) if (world.resolveSweptCircle(0, from, 0, from - 12, 0.4).z < -1) through++;
    expect(through).toBeGreaterThan(0);
  });

  it('counts a zone in the same world as a wall for whoever names no tags', () => {
    const world = new CollisionWorld();
    world.addCircle('zone', 0, 0, 1, 'zone');
    world.addCircle('tree', 5, 0, 1, 'tree');
    expect(world.resolveCircle(0.5, 0, 0.4).hit).toBe(true);
    expect(world.resolveCircle(0.5, 0, 0.4, ['tree']).hit).toBe(false);
  });
});
