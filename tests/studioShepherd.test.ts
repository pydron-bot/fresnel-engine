import { expect, it } from 'vitest';
import { buildAnimalRestSkeleton, ANIMAL_BONE } from '../src/experimental/animals';
import { AnimalRig } from '../examples/features/animals/animalRig';
import { fitShepherd, sable } from '../examples/from-pictures/dog';

it.each(['low', 'full'] as const)(
  'shapes the %s shepherd before grooming, retaining the walk weights',
  (detail) => {
    const base = { view: 'clay' as const, tier: 'phone' as const, detail };
    const stock = new AnimalRig(sable, base);
    const fitted = new AnimalRig(sable, { ...base, fit: fitShepherd });
    try {
      const before = stock.bodyMesh.geometry.attributes;
      const after = fitted.bodyMesh.geometry.attributes;
      expect(stock.triangleCount).toBe(fitted.triangleCount);
      expect(Buffer.from(before.skinWeight.array.buffer).equals(Buffer.from(after.skinWeight.array.buffer))).toBe(
        true,
      );
      expect(Buffer.from(before.skinIndex.array.buffer).equals(Buffer.from(after.skinIndex.array.buffer))).toBe(
        true,
      );
      const sk = buildAnimalRestSkeleton(sable);
      const head = sk.restPos[ANIMAL_BONE.HEAD];
      const spread = (p: typeof after.position) => {
        const points = [];
        for (let i = 0; i < p.count; i++) {
          if (p.getX(i) > 0 && p.getY(i) > head.y + 0.11) points.push(p.getZ(i));
        }
        return Math.max(...points) - Math.min(...points);
      };
      expect(spread(after.position)).toBeGreaterThan(spread(before.position));
      // The old height cutoff moved the forehead with the ears. Only
      // the two rigid cups should move forward along the head axis.
      let ears = 0;
      let brow = 0;
      for (let i = 0; i < after.position.count; i++) {
        if (before.skinIndex.getX(i) !== ANIMAL_BONE.HEAD) continue;
        const dz = after.position.getZ(i) - before.position.getZ(i);
        if (before.skinWeight.getY(i) === 0) {
          if (dz > 0.005) ears++;
        } else {
          expect(dz).toBe(0);
          if (after.position.getY(i) - before.position.getY(i) > 0.005) brow++;
        }
      }
      expect(ears).toBeGreaterThan(0);
      expect(brow).toBeGreaterThan(0);
      expect(after.position.array.every(Number.isFinite)).toBe(true);
      expect(after.normal.array.every(Number.isFinite)).toBe(true);
      expect(Math.min(...after.position.array.filter((_, i) => i % 3 === 1))).toBeCloseTo(0, 3);
    } finally {
      stock.dispose();
      fitted.dispose();
    }
  },
);
