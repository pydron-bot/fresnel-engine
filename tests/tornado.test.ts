import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { StormFront } from '../src/webgpu/sky/stormFront';

function storm() {
  const front = new StormFront({
    seed: 18,
    shape: 'supercell',
    quality: 'phone',
    center: new Vector3(420, 210, -220),
    size: 300,
  });
  front.ground = 20;
  front.tornado.enabled = true;
  front.advance(0);
  return front;
}

describe('tornadic storm cell', () => {
  it('seeks and fades with the primary updraft, leaving no residual wind when disabled', () => {
    const f = storm(),
      v = f.tornado;
    const x0 = v.x,
      z0 = v.z;
    expect(v.intensity).toBe(1);
    f.advance(20);
    expect(v.intensity).toBeGreaterThan(0.5);
    expect(v.x).not.toBe(x0);
    f.advance(25);
    expect(v.intensity).toBe(0);
    expect(v.windAt(v.x, v.z)).toEqual({ x: 0, y: 0, z: 0 });
    f.advance(45);
    expect(v.intensity).toBe(1);
    expect(v.x).toBeCloseTo(x0);
    expect(v.z).toBeCloseTo(z0);
    v.enabled = false;
    f.advance(0);
    expect(v.foot.value.w).toBe(0);
    expect(v.debrisAt(v.x, v.z)).toBe(0);
    expect(v.windAt(v.x + v.radius, v.z)).toEqual({ x: 0, y: 0, z: 0 });
    f.dispose();
  });

  it('keeps inward spiral and updraft finite at the centre and tapers to calm', () => {
    const f = storm(),
      v = f.tornado;
    const { x, z, radius } = v;
    expect(radius).toBeCloseTo(6.9);
    const right = v.windAt(x + radius, z),
      left = v.windAt(x - radius, z);
    expect(right.x).toBeCloseTo(-18);
    expect(right.z).toBeCloseTo(55);
    expect(left.x).toBeCloseTo(-right.x);
    expect(left.z).toBeCloseTo(-right.z);
    expect(v.windAt(x, z).y).toBeCloseTo(28);
    expect(v.windAt(x + 2 * radius, z).z).toBeLessThan(right.z);
    expect(v.debrisAt(x, z)).toBe(1);
    expect(v.debrisAt(x + 4 * radius, z)).toBe(0);
    const out = { x: 2, y: -1, z: 4 };
    expect(v.windAt(x + 8 * radius, z, f.ground, out)).toBe(out);
    expect(out).toEqual({ x: 0, y: 0, z: 0 });
    expect(v.windAt(x, z, f.ground - 1)).toEqual(out);
    expect(v.windAt(x, z, f.ground + v.height)).toEqual(out);
    f.dispose();
  });

  it('follows a translating weather zone, matching shader height and tilt even without rain', () => {
    const f = storm(),
      v = f.tornado;
    v.persistent = true;
    v.strength = 0.5;
    f.precipitation = 0;
    f.advance(45);
    const { x, z } = v;
    expect(v.intensity).toBe(0.5);
    expect(f.rainAt(x, z)).toBe(0);
    f.center.x += 100;
    f.center.z -= 70;
    f.advance(0);
    expect(v.x).toBeCloseTo(x + 100);
    expect(v.z).toBeCloseTo(z - 70);
    const size = f.controls.size.value,
      axis = v.lean.value;
    const px = f.center.x + (v.foot.value.x + axis.x * 0.5 + axis.z) * size;
    const pz = f.center.z + (v.foot.value.y + axis.y * 0.5 + axis.w) * size;
    const y = f.ground + 0.5 * v.span.value * size;
    const wind = v.windAt(px, pz, y);
    expect(wind.x).toBeCloseTo(0);
    expect(wind.z).toBeCloseTo(0);
    expect(wind.y).toBeCloseTo(14);
    expect(v.debrisAt(px, pz, y)).toBe(0);
    f.humidity = 0;
    f.advance(0);
    expect(v.intensity).toBe(0);
    f.humidity = 0.8;
    f.ground = f.center.y + size;
    f.advance(0);
    expect(v.intensity).toBe(0);
    expect(v.windAt(v.x, v.z).y).toBe(0);
    f.dispose();
  });
});
