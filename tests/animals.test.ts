import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ANIMAL_BONE,
  AnimalWalker,
  DEER_PARAMS,
  DOG_PARAMS,
  animalFroude,
  blendAnimals,
  buildAnimalMesh,
  functionalLegLength,
  selectAnimalGait,
} from '../src/experimental/animals';

const unevenGround = (x: number, z: number): number =>
  Math.sin(x * 0.45) * 0.14 + Math.cos(z * 0.55) * 0.18 + Math.sin((x + z) * 0.9) * 0.05;

describe('animals made from rules (deer & dog)', () => {
  it('stays pure TypeScript without DOM/Three imports', () => {
    for (const f of ['params.ts', 'mesh.ts', 'gait.ts']) {
      const src = readFileSync(`src/experimental/animals/${f}`, 'utf8');
      expect(src).not.toMatch(/\b(window|document|HTMLElement|three\/webgpu)\b/);
    }
  });

  it('builds closed valid skinned meshes with normalized bone weights for deer, dog, and 0.5 hybrid', () => {
    for (const p of [DEER_PARAMS, DOG_PARAMS, blendAnimals(DEER_PARAMS, DOG_PARAMS, 0.5)]) {
      const mesh = buildAnimalMesh(p, 'full');
      expect(mesh.vertexCount).toBeGreaterThan(500);
      expect(mesh.triangleCount).toBeGreaterThan(900);
      expect(mesh.positions.every(Number.isFinite)).toBe(true);
      expect(mesh.normals.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < mesh.indices.length; i++) {
        expect(mesh.indices[i]).toBeLessThan(mesh.vertexCount);
      }
      // Every vertex's 4 skin weights sum to 1.0 and reference valid bone indices.
      for (let v = 0; v < mesh.vertexCount; v++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          expect(mesh.skinIndices[v * 4 + k]).toBeLessThan(ANIMAL_BONE.COUNT);
          sum += mesh.skinWeights[v * 4 + k];
        }
        expect(sum).toBeCloseTo(1.0, 4);
      }
    }
  });

  it('selects walk -> trot -> run monotonically by Alexander Froude number', () => {
    for (const p of [DEER_PARAMS, DOG_PARAMS]) {
      const L = functionalLegLength(p);
      expect(selectAnimalGait(0, p)).toBe('stand');
      const vWalk = Math.sqrt(0.25 * 9.81 * L);
      const vTrot = Math.sqrt(1.10 * 9.81 * L);
      const vRun = Math.sqrt(3.20 * 9.81 * L);
      expect(animalFroude(vWalk, L)).toBeLessThan(0.5);
      expect(selectAnimalGait(vWalk, p)).toBe('walk');
      expect(selectAnimalGait(vTrot, p)).toBe('trot');
      expect(selectAnimalGait(vRun, p)).toBe('run');
    }
  });

  it('keeps stance foot slide <= 2 cm over rolling uneven terrain for deer, dog, and 0.5 hybrid', () => {
    for (const p of [DEER_PARAMS, DOG_PARAMS, blendAnimals(DEER_PARAMS, DOG_PARAMS, 0.5)]) {
      for (const [gait, speed] of [['walk', 1.1], ['trot', 2.6], ['run', 4.8]] as const) {
        const w = new AnimalWalker(p, unevenGround);
        w.resetSlideMetrics();
        for (let step = 0; step < 180; step++) {
          w.step(1 / 60, speed, gait, false);
        }
        for (const f of w.feet) {
          expect(f.maxSlideM).toBeLessThanOrEqual(0.02);
        }
      }
    }
  });
});
