import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Acting, makeBones, SHAKE } from '../examples/features/fur/acting';
import { bone, BONES, buildFox, EYE, lidTurn, onFox } from '../examples/features/fur/fox';
import { gridLine, SmoothShape, surfaceOf } from '../examples/features/fur/smooth';

describe('smooth shapes', () => {
  it('makes a closed ball of the right size, facing outwards', () => {
    const shape = new SmoothShape([{ name: 'ball', a: [0, 0, 0], radii: [0.1, 0.1, 0.1], melt: 0.01 }]), line = gridLine(-0.13, 0.13, () => 0.01), s = surfaceOf(shape, line, line, line), edges = new Map<string, number>();
    let volume = 0;
    for (let i = 0; i < s.position.length; i += 3) expect(Math.hypot(s.position[i], s.position[i + 1], s.position[i + 2])).toBeCloseTo(0.1, 2);
    for (let f = 0; f < s.index.length; f += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromArray(s.position, s.index[f + k] * 3));
      volume += a.dot(b.cross(c)) / 6;
      for (let k = 0; k < 3; k++) { const p = s.index[f + k], q = s.index[f + ((k + 1) % 3)], key = p < q ? `${p},${q}` : `${q},${p}`; edges.set(key, (edges.get(key) ?? 0) + (p < q ? 1 : -1)); }
    }
    expect(volume).toBeGreaterThan(0.00395);
    expect(volume).toBeLessThan(0.0044);
    expect([...edges.values()].every((v) => v === 0)).toBe(true);
  });
});

describe('the fox', () => {
  const fox = buildFox(2.15), points = fox.position.length / 3;

  it('is small enough for a phone and has sound numbers', () => {
    expect(points).toBeLessThan(12_000);
    for (const a of [fox.position, fox.normal, fox.comb, fox.tone, fox.skinWeight]) expect(a.every(Number.isFinite)).toBe(true);
    for (const v of fox.index) if (v >= points) throw Error('index out of range');
    for (let i = 0; i < points; i++) {
      expect(fox.skinWeight[i * 4] + fox.skinWeight[i * 4 + 1] + fox.skinWeight[i * 4 + 2] + fox.skinWeight[i * 4 + 3]).toBeCloseTo(1, 4);
      for (let k = 0; k < 4; k++) if (fox.skinIndex[i * 4 + k] >= BONES.length) throw Error('no such bone');
      // The fur lies on the skin and is nowhere longer than the tail's.
      expect(Math.abs(fox.comb[i * 4] * fox.normal[i * 3] + fox.comb[i * 4 + 1] * fox.normal[i * 3 + 1] + fox.comb[i * 4 + 2] * fox.normal[i * 3 + 2])).toBeLessThan(1e-4);
      expect(fox.comb[i * 4 + 3]).toBeLessThan(0.08);
    }
  });

  it('stands on the ground and is as tall as a fox that sits', () => {
    let low = 1, high = 0;
    for (let i = 1; i < fox.position.length; i += 3) { low = Math.min(low, fox.position[i]); high = Math.max(high, fox.position[i]); }
    expect(Math.abs(low)).toBeLessThan(0.012);
    expect(high).toBeGreaterThan(0.55);
    expect(high).toBeLessThan(0.68);
  });

  it('has lids that lie on the eye, with fur, and none where the eye looks out', () => {
    const upper = bone('lidUL'), rest = new Vector3(EYE.x, EYE.y, EYE.z);
    let n = 0, furry = 0;
    for (let i = 0; i < points; i++) if (fox.skinIndex[i * 4] === upper && fox.skinWeight[i * 4] === 1) {
      n++;
      const far = new Vector3().fromArray(fox.position, i * 3).distanceTo(rest) / EYE.r;
      expect(far).toBeGreaterThan(1.03);
      expect(far).toBeLessThan(1.1);
      if (fox.tone[i * 4 + 2] > 0.9) furry++;
    }
    expect(n).toBeGreaterThan(30);
    expect(furry).toBeGreaterThan(n / 3);
    // Shut, the edges meet: the upper lid comes down to the lower one.
    expect(0.5 - lidTurn(true, 1)).toBeLessThan(-0.45 - lidTurn(false, 1) + 0.08);
    expect(0.5 - lidTurn(true, 0)).toBeGreaterThan(0.6);
  });

  it('finds the skin near a point', () => {
    const p = onFox(0.03, 0.3, 0.15), q = onFox(...p);
    expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeLessThan(1e-3);
    expect(EYE.y).toBeGreaterThan(0.4);
  });
});

describe('acting', () => {
  it('breathes and blinks on its own, enjoys a hand, and shakes once', () => {
    const { bones } = makeBones(), acting = new Acting(bones, () => 0.4);
    let blinks = 0, was = 0, most = 0;
    for (let i = 0; i < 60 * 30; i++) {
      acting.update(1 / 60);
      if (acting.lids.left > 0.5 && was <= 0.5) blinks++;
      was = acting.lids.left;
      for (const b of bones) { const l = Math.abs(b.quaternion.length() - 1); most = Math.max(most, l); }
    }
    expect(blinks).toBeGreaterThan(4);
    expect(blinks).toBeLessThan(16);
    expect(most).toBeLessThan(1e-6);
    for (let i = 0; i < 120; i++) { acting.stroked(new Vector3(0.05, 0.5, 0.1)); acting.update(1 / 60); }
    expect(acting.joy).toBeGreaterThan(0.95);
    expect(acting.lids.left).toBeGreaterThan(0.9);
    acting.shake();
    for (let i = 0; i < (SHAKE + 0.1) * 60; i++) acting.update(1 / 60);
    expect(acting.shakes).toBe(-1);
    for (let i = 0; i < 60 * 6; i++) acting.update(1 / 60);
    expect(acting.joy).toBeLessThan(0.05);
  });

  it('looks where something moves, unless a hand is on it', () => {
    const { bones } = makeBones(), acting = new Acting(bones, () => 0), head = bones[bone('head')];
    const turnedAfter = (side: number): number => { for (let i = 0; i < 90; i++) { acting.watch(side, 0); acting.update(1 / 60); } return head.rotation.y; };
    const left = turnedAfter(-1), right = turnedAfter(1);
    expect(right - left).toBeGreaterThan(0.3);
  });

  it('does not jump, however long a frame was', () => {
    const { bones } = makeBones(), acting = new Acting(bones, () => 0), head = bones[4];
    acting.update(0.016);
    let last = head.quaternion.clone(), most = 0;
    for (let i = 0; i < 600; i++) { acting.update(i % 7 ? 0.016 : 0.05); most = Math.max(most, last.angleTo(head.quaternion)); last = head.quaternion.clone(); }
    expect(most).toBeLessThan(0.2);
  });
});
