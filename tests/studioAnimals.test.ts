import { describe, it, expect } from 'vitest';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AnimationMixer, SkinnedMesh, Vector3 } from 'three/webgpu';
import {
  breeds,
  start,
  parameters,
  readAnimal,
  sizes,
  moves,
  patterns,
  scaleOf,
  type Species,
} from '../examples/studio/animals/design';
import { animalGlb } from '../examples/studio/animals/asset';
import { animalSkin } from '../examples/studio/animals/skin';
import { animalClips } from '../examples/studio/animals/clips';
import { buildAnimalMesh } from '../src/experimental/animals';
import { parseGlb } from '../src/experimental/glb';

describe('Studio animal designer', () => {
  for (const species of Object.keys(breeds) as Species[]) {
    it(
      species + ' builds all breeds and tiers within the selected budget',
      () => {
        for (const breed of Object.keys(breeds[species])) {
          const d = start(species, breed);
          const total = [];
          for (const detail of Object.keys(sizes) as (keyof typeof sizes)[]) {
            const skin = animalSkin({ ...d, detail });
            total.push(skin.triangles);
            expect(skin.triangles).toBeLessThanOrEqual(sizes[detail]);
            expect(skin.triangles).toBeGreaterThan(400);
            for (const a of [skin.positions, skin.weights, skin.normals, skin.colors])
              expect(a.every(Number.isFinite)).toBe(true);
            expect(skin.indices.every((i) => i * 3 < skin.positions.length)).toBe(true);
            expect(skin.joints.every((i) => i < 25)).toBe(true);
          }
          console.log(breed, total);
          expect(total[0]).toBeGreaterThan(total[1]);
          expect(total[1]).toBeGreaterThan(total[2]);
        }
      },
      30000,
    );
    it(
      species + ' reopens as a rig with six seamless clips in ordinary GLTFLoader',
      async () => {
        const d = {
          ...start(species),
          motion: 'Sleep',
          age: 'Young',
          size: 1.1,
          pattern: 'Spots',
          color: 0xd4a895,
        } as const;
        expect(scaleOf(d)).toBeCloseTo(0.715);
        const { bytes } = animalGlb(d);
        expect(readAnimal(bytes)).toEqual(d);
        expect(parseGlb(bytes).info.clips).toBe(6);
        const loaded = await new GLTFLoader().parseAsync(bytes, '');
        expect(loaded.animations[0].name).toBe('Sleep');
        const mixer = new AnimationMixer(loaded.scene);
        const mesh = loaded.scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
        expect(mesh.skeleton.bones.length).toBe(25);
        const poses = new Set<string>();
        for (const clip of loaded.animations) {
          expect(moves).toContain(clip.name);
          const action = mixer.clipAction(clip).play();
          mixer.update(clip.duration * 0.25);
          loaded.scene.updateMatrixWorld(true);
          mesh.skeleton.update();
          const pt = new Vector3();
          for (let j = 0; j < mesh.geometry.attributes.position.count; j += 13) {
            mesh.getVertexPosition(j, pt);
            if (!Number.isFinite(pt.length())) throw Error('Invalid deformation');
          }
          poses.add(mesh.skeleton.boneMatrices!.join(','));
          for (const track of clip.tracks) {
            const n = track.getValueSize();
            const first = track.values.slice(0, n),
              last = track.values.slice(-n);
            if (!first.every((v, i) => Math.abs(v - last[i]) < 0.001)) throw Error('Open loop ' + track.name);
          }
          action.stop();
        }
        expect(poses.size).toBe(6);
      },
      10000,
    );
  }
  it('uses the same anatomy across coat changes and greys senior muzzles', () => {
    const d = start(),
      m = buildAnimalMesh(parameters(d), 'low');
    const colors = patterns.map((pattern) => animalSkin({ ...d, pattern }, m).colors);
    colors.push(animalSkin({ ...d, age: 'Senior' }, m).colors);
    expect(new Set(colors.map((a) => a.join(','))).size).toBe(colors.length);
    expect(animalClips(d).bind[5].z).toBeGreaterThan(0);
  });
  it('rejects damaged recipes, including inherited keys', () => {
    const { bytes } = animalGlb(start());
    for (const [a, b] of [
      ['Dog', 'Pig'],
      ['Middle', 'Muddle'],
      ['Sable shepherd', 'Bad breed name'],
      ['"size":1', '"size":7'],
      ['"version":1', '"version":9'],
    ]) {
      const copy = bytes.slice(0);
      const at = new TextDecoder().decode(bytes).indexOf(a);
      expect(at).toBeGreaterThan(0);
      new Uint8Array(copy).set(new TextEncoder().encode(b), at);
      expect(() => readAnimal(copy)).toThrow();
    }
    expect(() => start('Dog', 'constructor')).toThrow();
  });
});
