/** Port Sterling only. This entire module is behind the decals=1 boot flag. */
import * as T from 'three/webgpu';
import { PlacedDecalSet, type PlacedDecalAtlas, type PlacedDecalStats } from '../../src/experimental/decals';
import { streetPictures } from '../features/decals/pictures';
import { harborWear, type HarborSites } from './streetWear';

export { streetPictures };

export interface StreetDecalAtlasPack {
  readonly atlas: PlacedDecalAtlas;
  readonly albedo: T.Texture;
  readonly normal?: T.Texture | null;
  readonly roughness?: T.Texture | null;
  dispose?(): void;
}

export interface SterlingDecalTrial {
  setWetness(w: number): void;
  stats(): PlacedDecalStats;
  dispose(): void;
}

export function installSterlingDecalTrial(
  scene: T.Scene,
  sites: HarborSites,
  pack: StreetDecalAtlasPack,
): SterlingDecalTrial {
  const set = new PlacedDecalSet(pack.atlas, pack);
  // All the receiving faces are flat. Reuse one local plane at the specified
  // face instead of raycasting the entire town or clipping against moving props.
  const face = new T.Mesh(new T.PlaneGeometry(10, 10), new T.MeshBasicMaterial());
  const front = new T.Vector3(0, 0, 1);
  const n = new T.Vector3();
  for (const mark of harborWear(sites)) {
    face.position.fromArray(mark.position);
    face.quaternion.setFromUnitVectors(front, n.fromArray(mark.normal));
    face.updateMatrixWorld();
    set.place(mark, [face]);
  }
  face.geometry.dispose();
  face.material.dispose();
  set.rebuild();
  set.mesh.name = 'sterling-wear';
  scene.add(set.mesh);
  let disposed = false;
  return {
    setWetness(w) {
      set.wetness.value = w;
    },
    stats: () => set.stats(),
    dispose() {
      if (disposed) return;
      disposed = true;
      set.mesh.removeFromParent();
      set.dispose();
      pack.dispose?.();
    },
  };
}
