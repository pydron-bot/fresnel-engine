/** Port Sterling only. This entire module is behind the decals=1 boot flag. */
import * as T from 'three/webgpu';
import { vec3, clamp } from 'three/tsl';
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
  // Asphalt, rubber and oil darken the existing road, including its fine grit,
  // lamp pools and shadows. Lighting an opaque second surface here produces a
  // white sky reflection at grazing angles. Keep the atlas fade, rain and wear.
  const stains = new PlacedDecalSet(pack.atlas, pack);
  const original = stains.mesh.material as T.MeshStandardNodeMaterial;
  const film = new T.MeshBasicNodeMaterial({
    transparent: true,
    premultipliedAlpha: true,
    blending: T.MultiplyBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
    fog: false,
  });
  film.colorNode = clamp(
    vec3(original.colorNode as T.Node<'vec3'>)
      .mul(3.7)
      .add(0.075),
    0.08,
    0.78,
  );
  film.opacityNode = original.opacityNode;
  stains.mesh.material = film;
  stains.mesh.receiveShadow = false;
  original.dispose();
  // All the receiving faces are flat. Reuse one local plane at the specified
  // face instead of raycasting the entire town or clipping against moving props.
  const face = new T.Mesh(new T.PlaneGeometry(10, 10), new T.MeshBasicMaterial());
  const front = new T.Vector3(0, 0, 1);
  const n = new T.Vector3();
  for (const mark of harborWear(sites)) {
    face.position.fromArray(mark.position);
    face.quaternion.setFromUnitVectors(front, n.fromArray(mark.normal));
    face.updateMatrixWorld();
    const underfoot = ['asphalt_crack', 'oil_spots', 'tire_scuff', 'road_patch'].includes(mark.kind);
    (underfoot ? stains : set).place(mark, [face]);
  }
  face.geometry.dispose();
  face.material.dispose();
  set.rebuild();
  stains.rebuild();
  const group = new T.Group();
  group.name = 'sterling-wear';
  group.add(stains.mesh, set.mesh);
  scene.add(group);
  const a = stains.stats(),
    b = set.stats();
  const stats = {
    count: a.count + b.count,
    triangles: a.triangles + b.triangles,
    vertices: a.vertices + b.vertices,
    drawCalls: a.drawCalls + b.drawCalls,
    geometryBytes: a.geometryBytes + b.geometryBytes,
  };
  let disposed = false;
  return {
    setWetness(w) {
      stains.wetness.value = set.wetness.value = w;
    },
    stats: () => stats,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      stains.dispose();
      set.dispose();
      pack.dispose?.();
    },
  };
}
