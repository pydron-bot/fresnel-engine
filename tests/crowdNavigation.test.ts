import { describe, expect, it } from 'vitest';
import { Scene, SkinnedMesh } from 'three/webgpu';
import { CrowdNavigation } from '../src/ai/crowdNavigation';
import { createBayCrowd } from '../examples/bay/crowd';

const bounds = { minX: -5, maxX: 5, minZ: -3, maxZ: 3 };
const block = { minX: -0.8, maxX: 0.8, minZ: -1, maxZ: 1 };
const left = { x: -4, z: 0 },
  right = { x: 4, z: 0 };

describe('local crowd navigation', () => {
  it('checks the full swept path and replans when a shortcut closes and reopens', () => {
    const nav = new CrowdNavigation(bounds, 0.3);
    const walker = nav.add(left, right);
    nav.update(0.25);
    expect(nav.route(walker, right)).toEqual([right]);
    expect(nav.setObstacles([block])).toBe(true);
    const route = nav.route(walker, right)!;
    expect(route).toHaveLength(3);
    expect(Math.abs(route[0].z)).toBeGreaterThan(1.3);
    for (let i = 0; i < 240; i++) {
      nav.update(1 / 60);
      if (Math.abs(walker.x) <= 1.1) expect(Math.abs(walker.z)).toBeGreaterThan(1.3);
    }
    expect(walker.x).toBeGreaterThan(0);
    nav.setObstacles([]);
    expect(nav.reroutes).toBe(2);
    expect(nav.route(walker, right)).toEqual([right]);
    for (let i = 0; i < 30; i++) nav.update(0.2);
    expect(walker.status).toBe('arrived');
    expect(nav.arrivals).toBe(1);
  });

  it('rejects occupied closures atomically, blocks narrow gaps and resumes after reopening', () => {
    const nav = new CrowdNavigation(bounds, 0.3);
    const a = nav.add(left, right);
    expect(nav.setObstacles([{ ...block, minX: -5 }])).toBe(false);
    expect(nav.route(a, right)).toEqual([right]);
    expect(nav.reroutes).toBe(0);
    const walls = [
      { minX: -0.001, maxX: 0.001, minZ: -4, maxZ: -0.29 },
      { minX: -0.001, maxX: 0.001, minZ: 0.29, maxZ: 4 },
    ];
    nav.setObstacles(walls);
    expect(nav.route(a, right)).toBeNull();
    expect(a.status).toBe('blocked');
    nav.update(0.25);
    expect(a.x).toBe(left.x);
    nav.setObstacles([
      { ...walls[0], maxZ: -0.4 },
      { ...walls[1], minZ: 0.4 },
    ]);
    expect(a.status).toBe('walking');
    expect(nav.route(a, right)).toEqual([right]);
    expect(nav.route(a, { x: 4.9, z: 0 })).toBeNull();
    expect(nav.route(a, { x: NaN, z: 1 })).toBeNull();
  });

  it('passes head-on without overlap and yields identical motion at different render rates', () => {
    function run(hz: number) {
      const nav = new CrowdNavigation(bounds);
      const a = nav.add(left, right),
        b = nav.add(right, left);
      let separation = Infinity,
        avoiding = false;
      for (let i = 0; i < 8 * hz; i++) {
        nav.update(1 / hz);
        separation = Math.min(separation, Math.hypot(a.x - b.x, a.z - b.z));
        avoiding ||= a.avoiding || b.avoiding;
      }
      expect(avoiding).toBe(true);
      expect(separation).toBeGreaterThanOrEqual(2 * nav.radius - 1e-8);
      expect(nav.arrivals).toBe(2);
      return [a.x, a.z, b.x, b.z];
    }
    expect(run(60)).toEqual(run(30));
    expect(run(144)).toEqual(run(60));
  });

  it('validates bounds, spawn clearance, ownership and layout limits', () => {
    expect(() => new CrowdNavigation(bounds, -1)).toThrow();
    const nav = new CrowdNavigation(bounds);
    nav.setObstacles([block]);
    const a = nav.add(left, right);
    expect(() => nav.add(left, right)).toThrow();
    expect(() => nav.add({ x: 0, z: 0 }, right)).toThrow();
    expect(() => nav.add(right, left, Infinity)).toThrow();
    expect(() => nav.retarget({ ...a }, right)).toThrow();
    expect(() => nav.setObstacles([{ ...block, maxZ: NaN }])).toThrow();
    expect(() => nav.setObstacles(Array(33).fill(block))).toThrow();
    expect(nav.route(a, right)).toHaveLength(3);
  });
});

describe('Bay crowd stop', () => {
  it.each([true, false])('animates, reroutes, reopens and disposes with phone = %s', (phone) => {
    const scene = new Scene();
    const crowd = createBayCrowd(scene, phone);
    const count = phone ? 4 : 6;
    expect(crowd.report()).toMatchObject({ closed: false, pending: false, agents: count, reroutes: 0 });
    // One skinned draw per walker, its bones carrying it along and swinging its legs.
    const walkers: SkinnedMesh[] = [];
    scene.traverse((o) => o instanceof SkinnedMesh && walkers.push(o));
    expect(walkers).toHaveLength(count);
    const pose = () => ['hips', 'shinL'].map((name) => walkers[0].skeleton.getBoneByName(name)!.matrixWorld.toArray());
    const frame = pose();
    for (let i = 0; i < 50; i++) crowd.update(1 / 30);
    const later = pose();
    for (const k of [0, 1]) expect(later[k]).not.toEqual(frame[k]);
    crowd.setClosed(true);
    expect(crowd.report().pending).toBe(true);
    for (let i = 0; i < 390; i++) crowd.update(1 / 30);
    expect(crowd.report()).toMatchObject({ closed: true, pending: false, reroutes: count });
    expect(crowd.report().arrivals).toBeGreaterThanOrEqual(count);
    crowd.setClosed(false);
    expect(crowd.report()).toMatchObject({ closed: false, pending: false, reroutes: 2 * count });
    for (let i = 0; i < 300; i++) crowd.update(1 / 30);
    expect(crowd.report().arrivals).toBeGreaterThanOrEqual(2 * count);
    crowd.dispose();
    crowd.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
