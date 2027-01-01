import { Group, MathUtils, type Object3D, type Skeleton, type SkinnedMesh } from 'three';
import { Wardrobe } from '../../../src/kits/characters/dress';
import type { ModelCatalog } from '../../../tools/editor/models';
import { checkOutfit, side, type Outfit, type Place } from './outfit';

/** Keep the fitted bone frame separate from the user transform. Only cloned
 * skeletons belong to this instance. The catalog owns meshes and textures. */
export function attachOutfit(person: Object3D, outfit: Outfit, models: Pick<ModelCatalog, 'instance'>) {
  checkOutfit(outfit);
  const wardrobe = new Wardrobe(person);
  const skins = new Set<Skeleton>();
  function dispose() {
    wardrobe.dispose();
    for (const skin of skins) skin.dispose();
    skins.clear();
  }
  try {
    // Measure the person before introducing any accessory skeletons.
    const keys = Object.keys(outfit) as Place[];
    for (const key of keys) if (key !== 'handL' && key !== 'handR') wardrobe.spot(key);
    for (const key of keys) {
      const a = outfit[key]!;
      const hand = side(key);
      if (!a.model) {
        if (hand && a.pose) wardrobe.hand(hand, a.pose);
        continue;
      }
      const model = models.instance(a.model);
      let fit: unknown;
      model.traverse(o => {
        if ((o as SkinnedMesh).isSkinnedMesh) skins.add((o as SkinnedMesh).skeleton);
        if (!fit && o.userData.fit) fit = o.userData.fit;
      });
      const meta = fit as { thick?: number; hangs?: boolean; band?: number; depth?: number } | undefined;
      const size = (n?: number) => n && Number.isFinite(n) && n >= .001 && n <= 10 ? n : undefined;
      const frame = new Group();
      frame.name = 'Dress.' + key;
      if (key === 'handL' || key === 'handR') {
        wardrobe.hold(frame, hand, { pose: a.pose, thick: (size(meta?.thick) ?? .03) * a.scale, hangs: meta?.hangs === true });
      } else wardrobe.wear(frame, { place: key, band: size(meta?.band), depth: size(meta?.depth) });
      model.position.fromArray(a.offset).divideScalar(frame.scale.x);
      model.rotation.set(...a.degrees.map(MathUtils.degToRad) as [number, number, number]);
      model.scale.setScalar(a.scale);
      frame.add(model);
    }
    wardrobe.update(1);
    return { dispose, step: (dt: number) => wardrobe.update(dt) };
  } catch (e) {
    dispose();
    throw e;
  }
}

/** Reject a guard swap before committing it if the new skeleton cannot carry the outfit. */
export function checkFit(ref: string, outfit: Outfit, models: Pick<ModelCatalog, 'instance'>) {
  const root = models.instance(ref);
  try {
    attachOutfit(root, outfit, models).dispose();
  } catch (cause) {
    throw new Error('This figure cannot wear the current outfit. Take the accessories off first.', { cause });
  } finally {
    const skins = new Set<Skeleton>();
    root.traverse(o => {
      if ((o as SkinnedMesh).isSkinnedMesh) skins.add((o as SkinnedMesh).skeleton);
    });
    for (const skin of skins) skin.dispose();
  }
}
