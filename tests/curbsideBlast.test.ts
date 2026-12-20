import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { type FxEmit, FxKind } from '../src/vfx/fxParticles';
import { CurbsideFx, type FxBlastKind } from '../examples/curbside-city/curbsideFx';

const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 4, 20);
camera.updateMatrixWorld();
const sun = new THREE.Vector3(0, 1, 0);
const white = new THREE.Color(1, 1, 1);

function capture(kind: FxBlastKind, night = 0, tier: 'phone' | 'high' = 'phone'): FxEmit[] {
  const fx = new CurbsideFx(tier);
  fx.frame(1 / 60, camera, sun, white, white, night, 1, 0, 0);
  const records: FxEmit[] = [];
  // Each emitter reuses a scratch description. Copy it before the next particle is staged.
  vi.spyOn(fx.system.particles, 'emit').mockImplementation((p) => {
    records.push({ ...p });
  });
  if (kind === 'car') fx.carExplosion(0, 4, 0, 0xff8000, 1);
  else fx.blast(kind, 0, 4, 0, 9);
  fx.dispose();
  return records;
}

describe('Curbside staged blasts', () => {
  it('throws fire outward, then lifts fuel pockets and transfers their momentum to glowing soot', () => {
    const records = capture('car');
    const fire = records.filter((p) => p.kind === FxKind.FIRE);
    const jets = fire.filter((p) => p.delay < 0.1);
    expect(jets.length).toBeGreaterThanOrEqual(3);
    expect(jets.every((p) => p.x * p.vx + p.z * p.vz > 0)).toBe(true);
    expect(jets.some((p) => p.vz < 0)).toBe(true);
    expect(jets.some((p) => p.vz > 0)).toBe(true);
    const pockets = fire.filter((p) => p.delay > 0.1);
    expect(pockets.length).toBeGreaterThanOrEqual(2);
    for (const p of pockets) {
      expect(p.vy).toBeGreaterThan(Math.hypot(p.vx, p.vz));
      const cap = records.find(
        (q) =>
          q.kind === FxKind.SMOKE &&
          q.delay > p.delay &&
          q.delay < p.delay + p.life &&
          q.y > p.y &&
          q.x * p.x + q.z * p.z > 0 &&
          q.wind > p.wind &&
          q.heat > 0,
      );
      expect(cap).toBeDefined();
    }
  });

  it('keeps pressure and dust at ground level and omits both on a helicopter explosion', () => {
    const ground = capture('rocket');
    expect(ground.find((p) => p.kind === FxKind.RING)?.y).toBeCloseTo(4.1);
    const dust = (p: FxEmit) => p.kind === FxKind.SMOKE && Math.hypot(p.vx, p.vz) > 6;
    expect(ground.filter(dust).length).toBeGreaterThan(2);
    expect(ground.filter(dust).every((p) => p.y > 4 && p.y < 5)).toBe(true);
    const air = capture('heli');
    expect(air.some((p) => p.kind === FxKind.RING || dust(p))).toBe(false);
    expect(air.some((p) => p.kind === FxKind.FIRE && p.delay > 0.1)).toBe(true);
  });

  it('reduces flash brightness at night and scales the number of lobes by tier', () => {
    const day = capture('car');
    const night = capture('car', 1);
    const high = capture('car', 0, 'high');
    const hot = (p: FxEmit) => p.kind === FxKind.FLASH || p.kind === FxKind.FIRE;
    expect(high.filter(hot).length).toBeGreaterThan(day.filter(hot).length);
    for (const [i, p] of day.entries()) {
      if (hot(p)) expect(night[i].alpha).toBeLessThan(p.alpha);
      expect(night[i].delay).toBe(p.delay);
    }
  });

  it('fits a phone chain into the shared pool, attenuates secondary bursts and clears cleanly', () => {
    const fx = new CurbsideFx('phone');
    const pool = fx.system.particles;
    fx.carExplosion(0, 0, 0, 0xff8000, 1);
    const first = pool.liveCount;
    expect(first).toBeLessThanOrEqual(56);
    for (let i = 2; i <= 8; i++) fx.carExplosion(i, 0, 0, 0xff8000, i);
    expect(pool.liveCount).toBeLessThan(first * 5);
    fx.frame(0.05, camera, sun, white, white, 0, 1, 0, 0);
    expect(fx.system.drawCalls).toBe(2);
    expect(fx.system.flipbooks!.activeCount).toBe(8);
    fx.clear();
    expect(fx.system.active).toBe(false);
    expect(pool.liveCount).toBe(0);
    fx.dispose();
  });
});
