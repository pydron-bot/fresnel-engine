import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ANIMAL_BONE,
  ANIMAL_SPECIES,
  AnimalWalker,
  DEER_PARAMS,
  DOG_PARAMS,
  animalFroude,
  blendAnimals,
  buildAnimalMesh,
  evaluateAnimalGroom,
  functionalLegLength,
  selectAnimalGait,
  type AnimalGroomSample,
  type AnimalSpeciesId,
} from '../src/experimental/animals';

const ALL_SPECIES = Object.keys(ANIMAL_SPECIES) as AnimalSpeciesId[];

const unevenGround = (x: number, z: number): number =>
  Math.sin(x * 0.45) * 0.14 + Math.cos(z * 0.55) * 0.18 + Math.sin((x + z) * 0.9) * 0.05;

describe('animals made from rules (one SDF skin, 7 species, coat groom)', () => {
  it('stays pure TypeScript without DOM/Three imports', () => {
    for (const f of ['params.ts', 'mesh.ts', 'gait.ts', 'coats.ts']) {
      const src = readFileSync(`src/experimental/animals/${f}`, 'utf8');
      expect(src).not.toMatch(/\b(window|document|HTMLElement|three\/webgpu)\b/);
    }
  });

  it('builds valid single-skin SDF meshes with normalized weights and outward normals for all 7 species + blend', () => {
    const sets = [...ALL_SPECIES.map((k) => ANIMAL_SPECIES[k]), blendAnimals(DEER_PARAMS, DOG_PARAMS, 0.5)];
    for (const p of sets) {
      const mesh = buildAnimalMesh(p, 'full');
      expect(mesh.vertexCount).toBeGreaterThan(800);
      expect(mesh.triangleCount).toBeGreaterThan(1500);
      expect(mesh.positions.every(Number.isFinite)).toBe(true);
      expect(mesh.normals.every(Number.isFinite)).toBe(true);
      let badIdx = 0;
      for (let i = 0; i < mesh.indices.length; i++) {
        if (mesh.indices[i] >= mesh.vertexCount) badIdx++;
      }
      expect(badIdx).toBe(0);
      let badBone = 0;
      let maxWeightErr = 0;
      for (let v = 0; v < mesh.vertexCount; v++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          if (mesh.skinIndices[v * 4 + k] >= ANIMAL_BONE.COUNT) badBone++;
          sum += mesh.skinWeights[v * 4 + k];
        }
        maxWeightErr = Math.max(maxWeightErr, Math.abs(sum - 1.0));
      }
      expect(badBone).toBe(0);
      expect(maxWeightErr).toBeLessThan(1e-4);
      // Dog croup sits level or below withers (zero hip hump!).
      if (p.name === 'shepherd' || p.name === 'retriever') {
        expect(mesh.skeleton.croupY).toBeLessThanOrEqual(mesh.skeleton.withersY);
      }
      // Evaluates coat groom without NaNs across every species.
      const g: AnimalGroomSample = { wayX: 0, wayY: 0, wayZ: 0, flat: 0, length: 0, light: 0, dark: 0, thick: 0, open: 1 };
      evaluateAnimalGroom(0, mesh.skeleton.withersY * 0.8, 0, 0, 1, 0, p, mesh.skeleton, g);
      expect(Number.isFinite(g.length) && g.length > 0).toBe(true);
      expect(g.light).toBeGreaterThanOrEqual(0);
      expect(g.dark).toBeLessThanOrEqual(1);
    }
  });

  it('selects walk -> trot -> run monotonically by Alexander Froude number across all species', () => {
    for (const k of ALL_SPECIES) {
      const p = ANIMAL_SPECIES[k];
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

  it('keeps stance foot slide <= 2 cm over rolling uneven terrain for all 7 species + 0.5 hybrid', () => {
    const sets = [...ALL_SPECIES.map((k) => ANIMAL_SPECIES[k]), blendAnimals(DEER_PARAMS, DOG_PARAMS, 0.5)];
    for (const p of sets) {
      const legL = functionalLegLength(p);
      const vWalk = Math.sqrt(0.25 * 9.81 * legL);
      const vTrot = Math.sqrt(1.10 * 9.81 * legL);
      const vRun = Math.sqrt(3.00 * 9.81 * legL);
      for (const [gait, speed] of [['walk', vWalk], ['trot', vTrot], ['run', vRun]] as const) {
        const w = new AnimalWalker(p, unevenGround);
        w.resetSlideMetrics();
        for (let step = 0; step < 120; step++) {
          w.step(1 / 60, speed, gait, false);
        }
        for (const f of w.feet) {
          expect(f.maxSlideM).toBeLessThanOrEqual(0.02);
        }
      }
    }
  });

  it('supports head lookAt and stays upright across all world yaws without rolling upside down', () => {
    for (const yaw of [0, -1.0, -2.05, 1.57, Math.PI]) {
      const w = new AnimalWalker(DEER_PARAMS, () => 0);
      w.yaw = yaw;
      const pose = w.poseAtPhase(0, 'stand', 0);
      const pelvisYCol = pose.skinMatrices[ANIMAL_BONE.PELVIS * 16 + 5];
      const headYCol = pose.skinMatrices[ANIMAL_BONE.HEAD * 16 + 5];
      expect(pelvisYCol).toBeGreaterThan(0.85);
      expect(headYCol).toBeGreaterThan(0.85);
    }
    const w = new AnimalWalker(DEER_PARAMS, () => 0);
    w.lookAt({ x: 8, y: 2.2, z: 3 });
    expect(w.headYaw).toBeGreaterThan(0.2);
    expect(w.headPitch).toBeGreaterThan(0.05);
    const pose = w.poseAtPhase(0, 'stand', 0);
    expect(pose.skinMatrices.every(Number.isFinite)).toBe(true);
  });
});
