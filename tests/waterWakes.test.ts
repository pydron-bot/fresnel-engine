/**
 * What bodies leave on the water (`src/webgpu/water/waterWakes.ts`) and where Curbside's sea stands for them
 * (`examples/curbside-city/island/waterline.ts`).
 */
import { describe, expect, it } from 'vitest';
import { WaterWakes, type WakeBody, type WakeSpray } from '../src/webgpu/water/waterWakes';
import { noiseAt, waterDepth, WAVE_PERIOD, WAVES_REACH } from '../examples/curbside-city/island/waterline';
import { floatersOf } from '../examples/curbside-city/island/islandModels';

const DT = 1 / 60;
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const car = (over: Partial<WakeBody> = {}): WakeBody => ({ id: 'car', kind: 'wheels', x: 0, z: 0, yaw: 0, vx: 0, vz: 0, length: 4.6, beam: 1.9, axle: 1.35, track: 0.78, ...over });

/** Drive a car +z at `speed` for `seconds`, turning `turn` rad/s, over water `depth` deep. */
function drive(speed: number, seconds: number, depth: (x: number, z: number) => number, turn = 0) {
  const drops: WakeSpray[] = [], splashes: number[] = [], path: [number, number][] = [];
  const w = new WaterWakes({ depth, spray: (s) => drops.push({ ...s }), splash: (_x, _z, k) => splashes.push(k), rand: seeded(3) });
  const b = car();
  for (let t = 0; t < seconds; t += DT) {
    b.yaw += turn * DT;
    b.vx = Math.sin(b.yaw) * speed;
    b.vz = Math.cos(b.yaw) * speed;
    b.x += b.vx * DT;
    b.z += b.vz * DT;
    path.push([b.x, b.z]);
    w.step(DT, b.x, b.z, [b]);
  }
  return { w, b, drops, splashes, path };
}
/** Farthest foam to the side of a car driving +z, `behind` metres back. */
const width = (w: WaterWakes, b: WakeBody, behind: number): number => {
  let most = 0;
  for (let x = 0; x < 20; x += 0.2) for (let d = -0.8; d <= 0.8; d += 0.2) if (Math.max(w.field.at(b.x + x, b.z - behind + d), w.field.at(b.x - x, b.z - behind + d)) > 0.1) most = Math.max(most, x);
  return most;
};

describe('WaterWakes', () => {
  it('on dry ground: no foam, no spray, no work', () => {
    const { w, drops, splashes } = drive(15, 1, () => 0);
    expect([w.active, w.field.active, drops.length, splashes.length, w.effort]).toEqual([0, 0, 0, 0, 0]);
    expect(w.field.texture.version).toBe(1);
  });

  it('at the edge only the wheels in the water throw it, away from the car', () => {
    const { w, b, drops } = drive(14, 1.2, (x) => (x > 0.3 ? 0.1 : 0));
    expect(drops.length).toBeGreaterThan(20);
    const later = drops.filter((d) => d.z > 4);
    expect(later.every((d) => d.x > 0.3 && d.vx > 0 && d.vy > 0)).toBe(true);
    // Forward, but slower than the car: it falls behind.
    expect(later.every((d) => d.vz > 0 && d.vz < 14 * 0.6)).toBe(true);
    let left = 0, right = 0;
    for (let d = 2; d < 10; d += 0.4) {
      left += w.field.at(b.x + 0.9, b.z - d);
      right += w.field.at(b.x - 0.9, b.z - d);
    }
    expect(left).toBeGreaterThan(2);
    expect(right).toBeLessThan(left / 10);
  });

  it('throws more the faster, and hardly any at a walking pace', () => {
    const n = (v: number) => drive(v, 2, () => 0.1).drops.length;
    const [walk, town, fast] = [n(1.5), n(8), n(20)];
    expect(walk).toBeLessThan(town / 3);
    expect(town).toBeLessThan(fast);
  });

  it('further in: a V that opens behind, and foam that trails, fades and stops', () => {
    const { w, b } = drive(12, 2.5, () => 0.6);
    expect(width(w, b, 1)).toBeLessThan(3.2);
    expect(width(w, b, 12)).toBeGreaterThan(width(w, b, 1) + 1);
    expect(w.field.at(b.x, b.z + 8)).toBe(0);
    for (let t = 0; t < 14; t += DT) w.step(DT, b.x, b.z, []);
    expect(w.field.calm).toBe(true);
    const { version } = w.field.texture;
    for (let i = 0; i < 60; i++) w.step(DT, b.x, b.z, []);
    expect(w.field.texture.version).toBe(version);
  });

  it('the wake lies along the path driven, not behind the way the car points', () => {
    const { w, b, path } = drive(9, 2.4, () => 0.6, 1.1);
    const [px, pz] = path[path.length - 70];
    const round = (x: number, z: number) => Math.max(...[-0.7, 0, 0.7].flatMap((i) => [-0.7, 0, 0.7].map((j) => w.field.at(x + i, z + j))));
    expect(round(px, pz)).toBeGreaterThan(0.1);
    // Straight back from where it is now, as far off: hardly touched.
    const back = Math.hypot(px - b.x, pz - b.z);
    expect(round(b.x - Math.sin(b.yaw) * back, b.z - Math.cos(b.yaw) * back)).toBeLessThan(round(px, pz) / 2);
  });

  it('standing still: small foam round the outline, none of it a ring, and no spray', () => {
    const drops: unknown[] = [];
    const w = new WaterWakes({ depth: () => 0.5, spray: (s) => drops.push(s), rand: seeded(5) });
    for (let t = 0; t < 4; t += DT) w.step(DT, 0, 0, [car()]);
    expect(drops.length).toBe(0);
    const round: number[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      round.push(Math.max(...[1.1, 1.5, 1.9, 2.3, 2.6].map((r) => w.field.at(Math.sin(a) * r, Math.cos(a) * r))));
    }
    expect(Math.max(...round)).toBeGreaterThan(0.1);
    expect(Math.min(...round)).toBeLessThan(0.02);
    expect(w.field.at(5, 0) + w.field.at(0, 6)).toBe(0);
  });

  it('driving in splashes, harder the faster; a wave that draws back and returns is not a new one', () => {
    const into = (v: number) => drive(v, 1.5, (_x, z) => (z > 4 ? 0.1 : 0)).splashes;
    expect(into(5)).toHaveLength(1);
    expect(into(16)[0]).toBeGreaterThan(into(5)[0] + 0.4);
    // Dry for a third of a second in the middle.
    expect(drive(6, 3, (_x, z) => (z > 4 && z < 12 || z > 14 ? 0.1 : 0)).splashes).toHaveLength(1);
    // From the shallows into deep water: the second, bigger one.
    expect(drive(12, 2, (_x, z) => (z > 16 ? 0.6 : z > 2 ? 0.1 : 0)).splashes).toHaveLength(2);
  });

  it('a swimmer leaves a thin trail, a buoy only what laps round it; far bodies cost nothing', () => {
    const w = new WaterWakes({ depth: () => 1, rand: seeded(8) });
    const swimmer: WakeBody = { id: 's', kind: 'swimmer', x: 0, z: 0, yaw: 0, vx: 0, vz: 1.5, length: 1.1, beam: 0.6 };
    const buoy: WakeBody = { id: 'b', kind: 'float', x: 8, z: 0, yaw: 0, vx: 0, vz: 0, length: 1.3, beam: 1.3 };
    for (let t = 0; t < 4; t += DT) {
      swimmer.z += 1.5 * DT;
      w.step(DT, 0, 0, [swimmer, buoy, car({ id: 'far', x: 200, vx: 10 })]);
    }
    expect(w.active).toBe(2);
    expect(width(w, swimmer, 1.2)).toBeLessThan(1.3);
    expect(w.field.at(0.1, swimmer.z - 0.9) + w.field.at(-0.1, swimmer.z - 1.2)).toBeGreaterThan(0.1);
    expect(w.field.at(10.5, 0)).toBe(0);
  });
});

describe('Where the sea stands', () => {
  it('runs up a beach and back once a wave, and never past its reach', () => {
    const wet = (coast: number) => {
      let n = 0;
      for (let i = 0; i < 70; i++) if (waterDepth(40, 60, coast, coast + 4, (i / 70) * WAVE_PERIOD) > 0) n++;
      return n;
    };
    expect(wet(-6)).toBe(70);
    expect(wet(1)).toBeGreaterThan(3);
    expect(wet(1)).toBeLessThan(66);
    for (let x = 0; x < 200; x += 7) for (let t = 0; t < 14; t += 0.5) expect(waterDepth(x, 3, WAVES_REACH + 0.01, 9, t)).toBe(0);
  });

  it('gets deeper going out', () => {
    let was = 0;
    for (let coast = -2; coast > -16; coast -= 2) {
      const d = waterDepth(10, 10, coast, -50, 3);
      expect(d).toBeGreaterThan(was);
      was = d;
    }
  });

  it('reads the shaders\' noise: 0 … 1, smooth, and round again after 256', () => {
    for (let i = 0; i < 300; i++) {
      const x = i * 1.37 - 90, y = i * 0.71;
      const n = noiseAt(x, y);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
      expect(noiseAt(x + 256, y - 256)).toBeCloseTo(n, 9);
      expect(Math.abs(noiseAt(x + 0.01, y) - n)).toBeLessThan(0.02);
    }
  });

  it('boats and buoys float, the rest of what is placed does not', () => {
    const at = { x: 1, z: 2, y: 0, heading: 0.5, scale: 1.1 };
    const f = floatersOf([{ kind: 'boat_skiff', ...at }, { kind: 'buoy', ...at }, { kind: 'lighthouse', ...at }]);
    expect(f.map((b) => b.kind)).toEqual(['hull', 'float']);
    expect(f[0].length).toBeCloseTo(5.5);
  });
});
