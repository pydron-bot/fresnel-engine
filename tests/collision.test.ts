import { describe, expect, it } from 'vitest';
import { EventBus, SceneManager, CollisionWorld, resolveCircleVsObb, type GameScene } from '../src/index';

describe('Fresnel Engine v0.4.0 — EventBus, SceneManager & CollisionWorld', () => {
  it('delivers typed EventBus on/once/off events safely even during self-unsubscribe', () => {
    interface TestEvents {
      hit: { dmg: number };
      ping: string;
    }
    const bus = new EventBus<TestEvents>();
    let total = 0;
    let onceCount = 0;

    const unsub = bus.on('hit', ({ dmg }) => {
      total += dmg;
      if (total >= 10) unsub();
    });
    bus.once('hit', () => { onceCount++; });

    bus.emit('hit', { dmg: 6 });
    bus.emit('hit', { dmg: 6 });
    bus.emit('hit', { dmg: 6 });

    expect(total).toBe(12);
    expect(onceCount).toBe(1);
    expect(bus.listenerCount('hit')).toBe(0);
  });

  it('transitions scenes cleanly via SceneManager with history back()', () => {
    const log: string[] = [];
    const mk = (id: string): GameScene<string[]> => ({
      id,
      onEnter: (ctx) => ctx.push(`enter:${id}`),
      onFixedUpdate: (_dt, ctx) => ctx.push(`fixed:${id}`),
      onExit: (ctx) => ctx.push(`exit:${id}`),
    });
    const sm = new SceneManager(log);
    sm.register(mk('menu')).register(mk('play'));
    sm.switchTo('menu');
    sm.fixedUpdate(0.016);
    sm.switchTo('play');
    expect(sm.currentId).toBe('play');
    sm.back();
    expect(sm.currentId).toBe('menu');
    sm.dispose();
    expect(log).toEqual(['enter:menu', 'fixed:menu', 'exit:menu', 'enter:play', 'exit:play', 'enter:menu', 'exit:menu']);
  });

  it('resolves AABB, circle, inside-box, and corner collisions via spatial-hash CollisionWorld', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('b1', 0, 0, 10, 10, 'building');
    cw.addCircle('c1', -5, 5, 2, 'tree');

    // Penetrating west face of box b1 (x = -0.4, r = 1.0 -> should push to x = -1.0)
    const r1 = cw.resolveCircle(-0.4, 5, 1.0);
    expect(r1.hit).toBe(true);
    expect(r1.x).toBeCloseTo(-1.0, 4);
    expect(r1.normalX).toBeCloseTo(-1, 4);
    expect(r1.hitId).toBe('b1');

    // Deep inside box near top face (minZ=0) -> pushes out along shallowest axis (-Z)
    const rInside = cw.resolveCircle(5, 0.5, 1.0);
    expect(rInside.hit).toBe(true);
    expect(rInside.z).toBeCloseTo(-1.0, 4);

    // Circle-vs-circle pushout
    const rCirc = cw.resolveCircle(-2.5, 5, 1.0); // dist = 2.5 < 2 + 1 = 3.0
    expect(rCirc.hit).toBe(true);
    expect(rCirc.x).toBeCloseTo(-2.0, 4);
    expect(rCirc.hitTag).toBe('tree');

    // Removal cleans spatial buckets
    expect(cw.remove('c1')).toBe(true);
    expect(cw.resolveCircle(-2.5, 5, 1.0).hit).toBe(false);
  });

  it('performs exact 2D raycasts across AABBs and circles with tag filtering', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('wall', 10, -5, 14, 5, 'building');
    cw.addCircle('post', 6, 0, 1.0, 'prop');

    const hitAll = cw.raycast(0, 0, 1, 0, 30);
    expect(hitAll).not.toBeNull();
    expect(hitAll!.hitId).toBe('post');
    expect(hitAll!.dist).toBeCloseTo(5.0, 4);

    // Filter to buildings only -> ray passes through 'post' and hits 'wall' at x=10
    const hitBldg = cw.raycast(0, 0, 1, 0, 30, ['building']);
    expect(hitBldg).not.toBeNull();
    expect(hitBldg!.hitId).toBe('wall');
    expect(hitBldg!.dist).toBeCloseTo(10.0, 4);
    expect(hitBldg!.normalX).toBeCloseTo(-1, 4);

    // Miss when firing opposite direction
    expect(cw.raycast(0, 0, -1, 0, 30)).toBeNull();
  });

  it('resolves rotated OBB colliders, OBB raycasts, dynamic vehicle OBBs, and anti-tunneling swept moves', () => {
    const cw = new CollisionWorld(8);
    // 45° rotated 4×2 box centered at (0, 0)
    cw.addOrientedBox('angled-crate', 0, 0, 4, 2, Math.PI * 0.25, 'prop', 2.5);

    // Circle penetrating the rotated box gets pushed cleanly outside
    const rObb = cw.resolveCircle(0.2, 0.2, 0.6);
    expect(rObb.hit).toBe(true);
    expect(rObb.hitId).toBe('angled-crate');
    // Re-checking at resolved position should be free of penetration
    expect(cw.resolveCircle(rObb.x, rObb.z, 0.59).hit).toBe(false);

    // Raycast hits the rotated OBB
    const ray = cw.raycast(-6, 0, 1, 0, 12);
    expect(ray).not.toBeNull();
    expect(ray!.hitId).toBe('angled-crate');
    expect(ray!.dist).toBeGreaterThan(3.5);
    expect(ray!.dist).toBeLessThan(5.5);

    // Anti-tunneling swept move cannot jump across a thin 0.5m barrier at x = 10
    cw.addBox('thin-wall', 9.75, -5, 10.25, 5, 'cover', 3);
    const swept = cw.resolveSweptCircle(8.5, 0, 11.5, 0, 0.55);
    expect(swept.hit).toBe(true);
    expect(swept.x).toBeLessThan(9.5); // stopped cleanly on the near (-X) side!

    // Standalone dynamic vehicle OBB helper pushes on-foot character outside parked car
    const carHit = resolveCircleVsObb(0.4, 0.0, 0.5, 0, 0, 1.0, 2.2, 0);
    expect(carHit.hit).toBe(true);
    expect(carHit.x).toBeCloseTo(1.5, 4);
  });
});
