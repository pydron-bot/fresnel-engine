import { surfaces } from './surfaces';
import * as T from 'three/webgpu';
import { PlacedDecalSet, singleImageAtlas } from '../../../src/experimental/decals/placedDecals';
import { readMarks, type Marks } from './document';

/** Separate edit and play owners. The clipped geometry is in world space and
 * must never be part of the next clipping pass or of editor picking. */
export class WorldMarks {
  private readonly textures = new Map<string, T.Texture>();
  private readonly batches: PlacedDecalSet[] = [];
  private generation = 0;
  visibleCount = 0;

  constructor(private readonly invalidate: () => void, private readonly report: (s: string) => void) {}

  private clear() {
    this.visibleCount = 0;
    for (const batch of this.batches.splice(0)) {
      batch.mesh.removeFromParent();
      batch.dispose();
    }
  }

  dispose() {
    this.generation++;
    this.clear();
    for (const map of this.textures.values()) map.dispose();
    this.textures.clear();
  }

  // Coalesce the incoming and outgoing tiles of a single streaming step.
  show(scene: T.Scene, root: T.Object3D, data?: Marks, rain = false) {
    if (!data?.decals.length) {
      this.dispose();
      return;
    }
    const revision = ++this.generation;
    queueMicrotask(() => {
      if (this.generation !== revision) return;
      this.clear();
      try {
        this.rebuild(scene, root, readMarks(data), rain);
      } catch (error) {
        this.dispose();
        this.report(String(error));
      }
      this.invalidate();
    });
  }

  private rebuild(scene: T.Scene, root: T.Object3D, file: Marks, rain: boolean) {
    const needed = new Set<string>();
    const map = (src: string | null | undefined, color = false) => {
      if (!src) return null;
      const key = (color ? 'color' : 'data') + src;
      needed.add(key);
      let tex = this.textures.get(key);
      if (!tex) {
        tex = new T.TextureLoader().load(src, () => {
          if (this.textures.get(key) === tex) this.invalidate();
        }, undefined, () => {
          if (this.textures.get(key) === tex) this.report('A decal image could not be read.');
        });
        if (color) tex.colorSpace = T.SRGBColorSpace;
        this.textures.set(key, tex);
      }
      return tex;
    };
    const custom = new Map(file.images?.map((image) =>
      [image.id, singleImageAtlas(image.id, image.albedo, image.normal, image.roughness)]));
    // Keep order even where a custom picture lies between two stock marks.
    const targets = surfaces(root);
    const ordered = [...file.decals].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
    let current: Marks['atlas'] | undefined;
    for (const [index, mark] of ordered.entries()) {
      const atlas = custom.get(mark.kind) ?? file.atlas;
      if (atlas !== current) {
        current = atlas;
        const batch = new PlacedDecalSet(atlas, {
          albedo: map(atlas.albedo, true)!,
          normal: map(atlas.normal),
          roughness: map(atlas.roughness),
        });
        batch.wetness.value = rain ? 1 : 0;
        batch.mesh.renderOrder += this.batches.length;
        this.batches.push(batch);
      }
      this.batches[this.batches.length - 1].place({
        ...mark,
        // Retain insertion order between equal layers inside the renderer's ID sort.
        id: String(index).padStart(8, '0'),
      }, targets);
    }
    for (const batch of this.batches) {
      const stats = batch.rebuild();
      this.visibleCount += stats.count;
      if (stats.count) scene.add(batch.mesh);
    }
    for (const [key, texture] of this.textures) if (!needed.has(key)) {
      texture.dispose();
      this.textures.delete(key);
    }
  }
}
