import { describe, expect, test } from 'vitest';
import { CollisionWorld } from '../src/physics/collision';
import { DebrisPool } from '../src/experimental/debris';
import { BreakablePanel, tileWaypoints, traceRay, type Gate, type NavTile, type PanelPiece } from '../src/experimental/panel';
import { routeBounded, type Portal } from '../src/experimental/spatial';

const doorPieces: PanelPiece[] = [
  { id: 'door', center: [0, 0.5, 0], size: [1, 1, 0.2], anchored: true, neighbors: ['lintel'], threshold: 5 },
  { id: 'lintel', center: [0, 1.5, 0], size: [1, 1, 0.2], anchored: false, neighbors: [], threshold: 5 },
  { id: 'side', center: [1, 0.5, 0], size: [1, 1, 0.2], anchored: true, neighbors: [], threshold: 5 },
];

const doorTiles: NavTile[] = [
  { id: 'a', minX: -0.5, maxX: 0.5, minZ: -2, maxZ: 0 },
  { id: 'b', minX: -0.5, maxX: 0.5, minZ: 0, maxZ: 2 },
];

const doorGates: Gate[] = [{ a: 'a', b: 'b', blockers: ['door', 'lintel'] }];

describe('DebrisPool', () => {
  test('emits deterministically, enforces ring-buffer cap, and expires shards', () => {
    const a = new DebrisPool({ capacity: 6, floorY: 0 });
    const b = new DebrisPool({ capacity: 6, floorY: 0 });

    a.emit({ sourceId: 'door', tick: 3, center: [0, 1, 0], size: [1, 1, 0.2], count: 4, lifetime: 1, seed: 42 });
    b.emit({ sourceId: 'door', tick: 3, center: [0, 1, 0], size: [1, 1, 0.2], count: 4, lifetime: 1, seed: 42 });
    expect(a.active()).toEqual(b.active());

    // Mutating returned snapshot must not alias internal state.
    const snap = a.active();
    snap[0].position[0] = 999;
    expect(a.active()[0].position[0]).not.toBe(999);

    // Second burst overflows capacity of 6 -> evicts oldest 2 slots.
    a.emit({ sourceId: 'lintel', tick: 4, center: [0, 2, 0], size: [1, 1, 0.2], count: 4, lifetime: 1, seed: 42 });
    expect(a.stats()).toEqual({ capacity: 6, active: 6, emitted: 8, evicted: 2, expired: 0 });

    a.step(0.5);
    expect(a.active().every((s) => s.position[1] >= 0)).toBe(true);

    a.step(2);
    expect(a.stats()).toEqual({ capacity: 6, active: 0, emitted: 8, evicted: 2, expired: 6 });

    a.emit({ sourceId: 'side', tick: 5, center: [1, 0.5, 0], size: [1, 1, 0.2], count: 2, lifetime: 1 });
    expect(a.stats().active).toBe(2);
    a.clear();
    expect(a.stats().active).toBe(0);
    expect(a.stats().emitted).toBe(10);
  });

  test('rejects invalid pool parameters', () => {
    expect(() => new DebrisPool({ capacity: 0 })).toThrow(RangeError);
    expect(() => new DebrisPool({ gravity: -1 })).toThrow(RangeError);
    const pool = new DebrisPool({ capacity: 4 });
    expect(() => pool.step(-0.1)).toThrow(RangeError);
    expect(() => pool.emit({ sourceId: '', tick: 0, center: [0, 0, 0], size: [1, 1, 1] })).toThrow();
  });
});

describe('BreakablePanel debris integration', () => {
  test('emits capped deterministic debris on commit without affecting colliders or restore', () => {
    const worldA = new CollisionWorld();
    const poolA = new DebrisPool({ capacity: 5 });
    const panelA = new BreakablePanel(worldA, doorPieces, undefined, {
      debris: poolA,
      shardsPerPiece: 3,
      debrisLifetime: 2,
      debrisSeed: 7,
    });

    const worldB = new CollisionWorld();
    const poolB = new DebrisPool({ capacity: 5 });
    const panelB = new BreakablePanel(worldB, doorPieces, undefined, {
      debris: poolB,
      shardsPerPiece: 3,
      debrisLifetime: 2,
      debrisSeed: 7,
    });

    // Sub-threshold impact leaves wall intact and emits nothing.
    expect(panelA.commit(1, [{ id: 'door', force: 4 }])).toEqual([]);
    expect(poolA.stats().emitted).toBe(0);
    expect(traceRay(worldA, [0, 0.5, -2], [0, 0, 1], 4).hit?.id).toBe('door');

    // Threshold impact breaks door and unsupported lintel; 6 requested shards cap at 5.
    const brokenA = panelA.commit(2, [{ id: 'door', force: 5 }]);
    const brokenB = panelB.commit(2, [{ id: 'door', force: 5 }]);
    expect(brokenA).toEqual(['door', 'lintel']);
    expect(brokenA).toEqual(brokenB);
    expect(poolA.active()).toEqual(poolB.active());
    expect(poolA.stats()).toEqual({ capacity: 5, active: 5, emitted: 6, evicted: 1, expired: 0 });
    expect(panelA.debrisStats()).toEqual(poolA.stats());

    // Debris is visual-only: ray passes through opening while side piece still blocks.
    expect(traceRay(worldA, [0, 0.5, -2], [0, 0, 1], 4).hit).toBeNull();
    expect(traceRay(worldA, [1, 0.5, -2], [0, 0, 1], 4).hit?.id).toBe('side');

    // Checkpoint restore preserves opening without re-emitting debris.
    const saved = panelA.snapshot();
    panelA.dispose();
    const restorePool = new DebrisPool({ capacity: 5 });
    const restored = new BreakablePanel(worldA, doorPieces, saved, { debris: restorePool, shardsPerPiece: 3 });
    expect(restorePool.stats().emitted).toBe(0);
    expect(traceRay(worldA, [0, 0.5, -2], [0, 0, 1], 4).hit).toBeNull();
    expect(traceRay(worldA, [1, 0.5, -2], [0, 0, 1], 4).hit?.id).toBe('side');
    restored.dispose();
    panelB.dispose();
  });
});

describe('routeBounded', () => {
  test('breaks ties deterministically and enforces expansion budgets', () => {
    const graph1 = new Map<string, Portal[]>([
      ['s', [{ to: 'c', cost: 1, width: 2 }, { to: 'b', cost: 1, width: 2 }]],
      ['b', [{ to: 'e', cost: 1, width: 2 }]],
      ['c', [{ to: 'e', cost: 1, width: 2 }]],
      ['e', []],
    ]);
    const graph2 = new Map<string, Portal[]>([
      ['s', [{ to: 'b', cost: 1, width: 2 }, { to: 'c', cost: 1, width: 2 }]],
      ['c', [{ to: 'e', cost: 1, width: 2 }]],
      ['b', [{ to: 'e', cost: 1, width: 2 }]],
      ['e', []],
    ]);

    expect(routeBounded(graph1, 's', 'e', 1, 10)).toEqual({ path: ['s', 'b', 'e'], expanded: 4, limit: 10, exhausted: false });
    expect(routeBounded(graph2, 's', 'e', 1, 10)).toEqual({ path: ['s', 'b', 'e'], expanded: 4, limit: 10, exhausted: false });

    // Budget too small stops cleanly.
    expect(routeBounded(graph1, 's', 'e', 1, 2)).toEqual({ path: null, expanded: 2, limit: 2, exhausted: true });

    // Trivial and unloaded cases.
    expect(routeBounded(graph1, 's', 's', 1, 0)).toEqual({ path: ['s'], expanded: 0, limit: 0, exhausted: false });
    expect(routeBounded(graph1, 's', 'missing', 1, 10)).toEqual({ path: null, expanded: 0, limit: 10, exhausted: false });
  });
});

describe('tileWaypoints', () => {
  test('computes clearance-checked world waypoints through panel opening', () => {
    const world = new CollisionWorld();
    const panel = new BreakablePanel(world, doorPieces);

    const blocked = tileWaypoints(doorTiles, doorGates, world, 'a', 'b', 1);
    expect(blocked.blockedReason).toBe('no-path');
    expect(blocked.waypoints).toBeNull();

    panel.commit(1, [{ id: 'door', force: 5 }]);

    const open = tileWaypoints(doorTiles, doorGates, world, 'a', 'b', 1);
    expect(open.blockedReason).toBe('none');
    expect(open.tiles).toEqual(['a', 'b']);
    expect(open.waypoints).toEqual([[0, -1], [0, 0], [0, 1]]);
    expect(open.checkedSamples).toBeGreaterThanOrEqual(4);

    // Slightly oversized agent cannot squeeze through the 1.0-wide opening.
    const tooWide = tileWaypoints(doorTiles, doorGates, world, 'a', 'b', 1.01);
    expect(tooWide.blockedReason).toBe('unloaded');
    expect(tooWide.waypoints).toBeNull();

    // Unloaded tile reports unloaded.
    expect(tileWaypoints(doorTiles.slice(1), doorGates, world, 'a', 'b', 1).blockedReason).toBe('unloaded');

    panel.dispose();
  });

  test('rejects unlisted portal obstacles, interior segment obstacles, and blocked endpoints', () => {
    const world = new CollisionWorld();
    const tiles: NavTile[] = [
      { id: 'west', minX: -2, maxX: 2, minZ: -4, maxZ: 0 },
      { id: 'east', minX: -2, maxX: 2, minZ: 0, maxZ: 4 },
    ];
    const gates: Gate[] = [{ a: 'west', b: 'east', blockers: [] }];

    // Obstacle centered in the doorway, not listed in gate.blockers.
    world.addBoxCenter('crate-door', 0, 0, 0.5, 0.5, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, world, 'west', 'east', 1).blockedReason).toBe('no-path');
    world.remove('crate-door');

    // Rotated OBB obstacle along the interior segment in the west tile.
    world.addOrientedBox('beam', 0, -1, 1.2, 0.4, Math.PI / 4, 'prop', 1, 0);
    const segBlocked = tileWaypoints(tiles, gates, world, 'west', 'east', 0.8, { clearanceSamples: 12 });
    expect(segBlocked.blockedReason).toBe('blocked-segment');
    expect(segBlocked.waypoints).toBeNull();
    expect(segBlocked.checkedSamples).toBeLessThanOrEqual(2 + 12);
    world.remove('beam');

    // Blocked start and end positions.
    world.addBoxCenter('pillar-start', 0, -2, 0.6, 0.6, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, world, 'west', 'east', 0.8).blockedReason).toBe('blocked-start');
    world.remove('pillar-start');

    world.addBoxCenter('pillar-end', 0, 2, 0.6, 0.6, 'prop', 1, 0);
    expect(tileWaypoints(tiles, gates, world, 'west', 'east', 0.8).blockedReason).toBe('blocked-end');
    world.remove('pillar-end');
  });

  test('enforces expansion budget across multi-tile corridors and validates options', () => {
    const world = new CollisionWorld();
    const tiles: NavTile[] = Array.from({ length: 6 }, (_, i) => ({
      id: `t${i}`,
      minX: i * 2,
      maxX: i * 2 + 2,
      minZ: 0,
      maxZ: 2,
    }));
    const gates: Gate[] = Array.from({ length: 5 }, (_, i) => ({
      a: `t${i}`,
      b: `t${i + 1}`,
      blockers: [],
    }));

    const exhausted = tileWaypoints(tiles, gates, world, 't0', 't5', 1, { maxExpansions: 2 });
    expect(exhausted.blockedReason).toBe('budget-exhausted');
    expect(exhausted.exhausted).toBe(true);
    expect(exhausted.expanded).toBe(2);

    const ok = tileWaypoints(tiles, gates, world, 't0', 't5', 1, {
      startPos: [0.5, 1],
      endPos: [11.5, 1],
      maxExpansions: 10,
      clearanceSamples: 6,
    });
    expect(ok.blockedReason).toBe('none');
    expect(ok.tiles).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
    expect(ok.waypoints).toEqual([[0.5, 1], [2, 1], [4, 1], [6, 1], [8, 1], [10, 1], [11.5, 1]]);

    expect(() => tileWaypoints(tiles, gates, world, 't0', 't5', 1, { startPos: [99, 1] })).toThrow();
    expect(() => tileWaypoints(tiles, gates, world, 't0', 't5', 1, { clearanceSamples: 1 })).toThrow(RangeError);
  });
});
