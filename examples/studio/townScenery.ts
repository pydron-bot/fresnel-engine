import { Box3, Group, type Object3D, type Scene } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { decodeAsset } from '../../src/experimental/worldAssets';
import type { CollisionWorld } from '../../src/physics/collision';
import { checkModels, dropLights, type ModelTown } from './townModels';

export interface TownScene {
  scene: Scene;
  collision: Pick<CollisionWorld, 'addOrientedBox'>;
  lift?: { at(x: number, z: number): number } | null;
}
/** One decode per library item. Instances share geometry, materials and textures. One that cannot be read is left out. */
export async function scenery(town: ModelTown, missing: (name: string, why: unknown) => void = () => {}) {
  const { sources, placed } = checkModels(town, missing);
  const loader = new GLTFLoader();
  const models = new Map<string, Group>();
  for (const source of sources.values()) {
    let model: Group;
    try {
      model = (await loader.parseAsync(decodeAsset(source.data), '')).scene;
    } catch (e) {
      missing(source.name, e);
      continue;
    }
    dropLights<Object3D>(model);
    const box = new Box3().setFromObject(model, true);
    if (box.isEmpty() || ![...box.min, ...box.max].every(Number.isFinite)) {
      missing(source.name, 'nothing to measure');
      continue;
    }
    model.position.x -= (box.min.x + box.max.x) / 2;
    model.position.z -= (box.min.z + box.max.z) / 2;
    model.position.y -= box.min.y;
    models.set(source.id, model);
  }
  return (game: TownScene) => {
    const group = new Group();
    group.name = 'Studio town models';
    for (const [i, p] of placed.entries()) {
      const source = models.get(p.id);
      if (!source) continue;
      const frame = new Group();
      frame.add(source.clone());
      frame.scale.setScalar(p.scale);
      frame.rotation.y = p.heading;
      frame.position.set(p.x, game.lift?.at(p.x, p.z) ?? 0, p.z);
      frame.name = 'town-model-' + i;
      group.add(frame);
      if (p.solid) {
        const box = new Box3().setFromObject(source, true);
        const size = box.max.sub(box.min).multiplyScalar(p.scale);
        game.collision.addOrientedBox(
          frame.name,
          p.x,
          p.z,
          size.x,
          size.z,
          p.heading,
          'building',
          size.y,
          frame.position.y,
        );
      }
    }
    game.scene.add(group);
  };
}
