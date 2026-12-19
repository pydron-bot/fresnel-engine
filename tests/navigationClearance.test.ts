import { describe, expect, test } from 'vitest';
import { CollisionWorld } from '../src/physics/collision';
import { tileWaypoints, type Gate, type NavTile } from '../src/experimental/panel';

function corridor(length: number, width = 4): { tiles: NavTile[]; gates: Gate[] } {
  return {
    tiles: [
      { id: 'a', minX: 0, maxX: length / 2, minZ: -width / 2, maxZ: width / 2 },
      { id: 'b', minX: length / 2, maxX: length, minZ: -width / 2, maxZ: width / 2 },
    ],
    gates: [{ a: 'a', b: 'b', blockers: [] }],
  };
}

describe('tileWaypoints swept clearance', () => {
  test('detects a thin box between samples at minimum clearanceSamples', () => {
    const world = new CollisionWorld();
    const { tiles, gates } = corridor(40);
    // Wall 0.01 thick, offset from the portal midpoint, off the sample grid.
    world.addBox('wall', 7.123, -0.4, 7.133, 0.4, 'prop', 1, 0);
    const r = tileWaypoints(tiles, gates, world, 'a', 'b', 0.2, { startPos: [1, 0], endPos: [39, 0], clearanceSamples: 2 });
    expect(r.blockedReason).toBe('blocked-segment');
    expect(r.waypoints).toBeNull();
  });

  test('detects thin obb and small circle between samples', () => {
    const { tiles, gates } = corridor(40);
    const obbWorld = new CollisionWorld();
    obbWorld.addOrientedBox('slat', 30.3, 0, 0.02, 0.5, 0.4, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, obbWorld, 'a', 'b', 0.2, { startPos: [1, 0], endPos: [39, 0], clearanceSamples: 2 }).blockedReason).toBe('blocked-segment');

    const circleWorld = new CollisionWorld();
    circleWorld.addCircle('post', 11.37, 0.05, 0.05, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, circleWorld, 'a', 'b', 0.2, { startPos: [1, 0], endPos: [39, 0], clearanceSamples: 2 }).blockedReason).toBe('blocked-segment');
  });

  test('passes obstacles that are just outside the swept disc and respects clearance edge', () => {
    const { tiles, gates } = corridor(40);
    const opts = { startPos: [1, 0] as [number, number], endPos: [39, 0] as [number, number], clearanceSamples: 4 };
    const near = new CollisionWorld();
    near.addBox('wall', 7, 0.25, 7.01, 2, 'prop', 1, 0); // 0.25 away, radius 0.1
    expect(tileWaypoints(tiles, gates, near, 'a', 'b', 0.2, opts).blockedReason).toBe('none');

    const touching = new CollisionWorld();
    touching.addBox('wall', 7, 0.05, 7.01, 2, 'prop', 1, 0); // 0.05 away < radius
    expect(tileWaypoints(tiles, gates, touching, 'a', 'b', 0.2, opts).blockedReason).toBe('blocked-segment');
  });

  test('diagonal segment clips a box corner exactly', () => {
    const { tiles, gates } = corridor(40, 40);
    const opts = { startPos: [1, -15] as [number, number], endPos: [39, 15] as [number, number], clearanceSamples: 2 };
    // Segment from (1,-15) to portal (20,0) to (39,15); slope ~0.789 near x=10: z = -15+ (9)*0.789 = -7.9
    const miss = new CollisionWorld();
    miss.addBox('b', 10, -6, 10.02, -5.5, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, miss, 'a', 'b', 0.2, opts).blockedReason).toBe('none');
    const hit = new CollisionWorld();
    hit.addBox('b', 9.9, -8.2, 10.02, -7.7, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, hit, 'a', 'b', 0.2, opts).blockedReason).toBe('blocked-segment');
  });

  test('zero-diameter point path crosses thin obstacles but not through them', () => {
    const { tiles, gates } = corridor(40);
    const opts = { startPos: [1, 0] as [number, number], endPos: [39, 0] as [number, number], clearanceSamples: 2 };
    const through = new CollisionWorld();
    through.addBox('wall', 7.1, -0.4, 7.11, 0.4, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, through, 'a', 'b', 0, opts).blockedReason).toBe('blocked-segment');
    const beside = new CollisionWorld();
    beside.addBox('wall', 7.1, 0.1, 7.11, 0.9, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, beside, 'a', 'b', 0, opts).blockedReason).toBe('none');
  });

  test('bounds broad-phase work and fails closed on extreme inputs', () => {
    const world = new CollisionWorld();
    const huge = corridor(2e9, 4);
    const r = tileWaypoints(huge.tiles, huge.gates, world, 'a', 'b', 0.5, { clearanceSamples: 16 });
    expect(r.blockedReason).toBe('blocked-segment');
    expect(r.checkedSamples).toBeLessThanOrEqual(3);

    const long = corridor(200);
    const ok = tileWaypoints(long.tiles, long.gates, world, 'a', 'b', 0.5, { clearanceSamples: 16 });
    expect(ok.blockedReason).toBe('none');
    expect(ok.checkedSamples).toBeLessThanOrEqual(2 + 2 * 16);
  });

  test('keeps option validation', () => {
    const world = new CollisionWorld();
    const { tiles, gates } = corridor(10);
    expect(() => tileWaypoints(tiles, gates, world, 'a', 'b', 1, { clearanceSamples: 1 })).toThrow(RangeError);
    expect(() => tileWaypoints(tiles, gates, world, 'a', 'b', 1, { clearanceSamples: 257 })).toThrow(RangeError);
  });
});
