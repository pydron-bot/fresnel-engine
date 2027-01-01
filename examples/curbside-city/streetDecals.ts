/** What a working harbor leaves on its streets and walls: loaded with Port Sterling alone (`?decals=0` leaves it out). */
import * as T from 'three/webgpu';
import { vec3, clamp, normalGeometry, step } from 'three/tsl';
import { PlacedDecalSet, type PlacedDecalAtlas, type PlacedDecalStats } from '../../src/experimental/decals';
import { streetPictures } from '../features/decals/pictures';
import { keepSceneVelocity } from '../../src/webgpu/post/velocity';
import { harborWear, type HarborSites } from './streetWear';
import { islandEnv } from './island/ubTsl';

export { streetPictures };

export interface StreetDecalAtlasPack {
  readonly atlas: PlacedDecalAtlas;
  readonly albedo: T.Texture;
  readonly normal?: T.Texture | null;
  readonly roughness?: T.Texture | null;
  dispose?(): void;
}

export interface HarborWearMarks {
  setWetness(w: number): void;
  stats(): PlacedDecalStats;
  dispose(): void;
}

/** Marks laid between two pauses: all of them at once hold a phone up for several frames. */
const AT_ONCE = 16;

/**
 * Lay the marks, with a `pause` now and then. Nothing is in the scene before all of them lie. Where the pause throws
 * (the town was let go meanwhile), what was made is freed.
 */
export async function layHarborWear(
  scene: T.Scene,
  sites: HarborSites,
  pack: StreetDecalAtlasPack,
  pause?: (done: string) => Promise<void> | void,
): Promise<HarborWearMarks> {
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
  // Snow lies on top of what is on the ground. Walls keep their posters.
  const bare = islandEnv.snow.oneMinus();
  film.opacityNode = (original.opacityNode as T.Node<'float'>).mul(bare);
  // Multiplied in, the film's own motion would wipe out that of the road it lies on: smeared by TAA and motion blur.
  keepSceneVelocity(film);
  const lit = set.mesh.material as T.MeshStandardNodeMaterial;
  lit.opacityNode = (lit.opacityNode as T.Node<'float'>).mul(islandEnv.snow.mul(step(0.5, normalGeometry.y)).oneMinus());
  stains.mesh.material = film;
  stains.mesh.receiveShadow = false;
  original.dispose();
  // All the receiving faces are flat. Reuse one local plane at the specified
  // face instead of raycasting the entire town or clipping against moving props.
  const face = new T.Mesh(new T.PlaneGeometry(10, 10), new T.MeshBasicMaterial());
  const front = new T.Vector3(0, 0, 1);
  const n = new T.Vector3();
  const marks = harborWear(sites);
  try {
    for (const [i, mark] of marks.entries()) {
      if (pause && i && i % AT_ONCE === 0) await pause('street marks');
      face.position.fromArray(mark.position);
      face.quaternion.setFromUnitVectors(front, n.fromArray(mark.normal));
      face.updateMatrixWorld();
      const underfoot = ['asphalt_crack', 'oil_spots', 'tire_scuff', 'road_patch'].includes(mark.kind);
      (underfoot ? stains : set).place(mark, [face]);
    }
    await pause?.('street marks');
    set.rebuild();
    stains.rebuild();
  } catch (e) {
    set.dispose();
    stains.dispose();
    throw e;
  } finally {
    face.geometry.dispose();
    face.material.dispose();
  }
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
