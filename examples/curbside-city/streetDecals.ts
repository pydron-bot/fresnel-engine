/**
 * Optional placed-decals street trial for Port Sterling (`?decals=1`, Job 325).
 * Strictly off by default: dynamically imported only when `?decals=1` and `map=sterling`.
 * Probes the real road, stepped curbs, and roadside walls around the spawn street so every decal wraps flush.
 */
import * as T from 'three/webgpu';
import { PlacedDecalSet, type PlacedDecalAtlas, type PlacedDecalSpec, type PlacedDecalStats } from '../../src/experimental/decals';
import { buildStreetDecalTextures, STREET_DECAL_ATLAS } from '../features/decals/atlas';

/**
 * Drop-in slot for Studio Job 326's real painted street-decal atlas (replacing the procedural stand-ins).
 * Supply `atlas` matching `docs/roadmap/decals.md` v1 schema alongside loaded textures.
 */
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
  targetRoots: readonly T.Object3D[],
  originX: number,
  originZ: number,
  yaw: number,
  overrideAtlas?: StreetDecalAtlasPack,
): SterlingDecalTrial {
  const ownAtlas = overrideAtlas ? null : buildStreetDecalTextures();
  const activeAtlas = overrideAtlas ? overrideAtlas.atlas : STREET_DECAL_ATLAS;
  const decalSet = new PlacedDecalSet(activeAtlas, {
    albedo: overrideAtlas ? overrideAtlas.albedo : ownAtlas!.albedo,
    normal: overrideAtlas ? (overrideAtlas.normal ?? null) : ownAtlas!.normal,
    roughness: overrideAtlas ? (overrideAtlas.roughness ?? null) : ownAtlas!.roughness,
  });

  // Collect static meshes eligible for decal wrapping (skip moving vehicles/peds/water/sky/foliage).
  const staticTargets: T.Object3D[] = [];
  for (const root of targetRoots) {
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      const m = obj as T.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (m.userData?.isMover) return;
      if (/\b(car|boat|ped|person)\b|water|sea|sky|cloud|foliage|leaf|grass|tree|glass|window|lamp|sign|roof|flora|flower/i.test(m.name)) return;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat && /water|glass|sky|cloud|foliage|leaf|sign|roof/i.test(mat.name)) return;
      staticTargets.push(m);
    });
  }
  console.info('[Curbside] decal static targets:', staticTargets.map((o) => o.name || '(unnamed)').slice(0, 20));

  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  const ray = new T.Raycaster();
  const down = new T.Vector3(0, -1, 0);
  const up = new T.Vector3(0, 1, 0);
  const specs: PlacedDecalSpec[] = [];

  const groundAt = (along: number, across: number) => {
    const x = originX + fwdX * along + rightX * across;
    const z = originZ + fwdZ * along + rightZ * across;
    ray.set(new T.Vector3(x, 6, z), down);
    ray.far = 12;
    const hits = ray.intersectObjects(staticTargets, false);
    for (const h of hits) {
      if (h.point.y > -0.5 && h.point.y < 1.2) return h;
    }
    return null;
  };

  // Road decals (oil spills, damp patches, painted arrows) along the spawn block
  const roadSpots: { id: string; kind: string; along: number; across: number; size: [number, number, number]; layer: number; opacity: number; wear: number; seed: number; tint?: string }[] = [
    { id: 'ps_oil_1', kind: 'oil_stain', along: 7.5, across: -1.1, size: [1.8, 2.2, 0.8], layer: 0, opacity: 0.9, wear: 0.2, seed: 301 },
    { id: 'ps_oil_2', kind: 'oil_stain', along: 16.0, across: 1.5, size: [1.6, 2.0, 0.8], layer: 0, opacity: 0.82, wear: 0.35, seed: 302 },
    { id: 'ps_damp_1', kind: 'damp_patch', along: 11.5, across: -2.2, size: [2.6, 2.2, 0.8], layer: 0, opacity: 0.85, wear: 0.1, seed: 303 },
    { id: 'ps_arrow_1', kind: 'arrow_stencil', along: 10.5, across: 0.0, size: [1.8, 2.6, 0.8], layer: 2, opacity: 0.92, wear: 0.32, seed: 304 },
    { id: 'ps_arrow_2', kind: 'arrow_stencil', along: 22.0, across: 0.0, size: [1.8, 2.6, 0.8], layer: 2, opacity: 0.88, wear: 0.42, seed: 305 },
    { id: 'ps_damp_2', kind: 'damp_patch', along: 26.5, across: 2.0, size: [2.4, 2.0, 0.8], layer: 0, opacity: 0.8, wear: 0.15, seed: 306 },
  ];
  for (const s of roadSpots) {
    const h = groundAt(s.along, s.across);
    const px = originX + fwdX * s.along + rightX * s.across;
    const pz = originZ + fwdZ * s.along + rightZ * s.across;
    const py = h ? h.point.y : 0.02;
    specs.push({
      id: s.id,
      kind: s.kind,
      position: [px, py, pz],
      normal: [0, 1, 0],
      angle: yaw,
      size: s.size,
      layer: s.layer,
      opacity: s.opacity,
      wear: s.wear,
      seed: s.seed,
      fadeStart: 30,
      fadeEnd: 56,
    });
  }

  // Curb wraps: scan outward from road center for the curb step (`±4..10 m`)
  for (const side of [-1, 1] as const) {
    for (const along of [9, 17, 25]) {
      const roadH = groundAt(along, 0);
      const baseY = roadH ? roadH.point.y : 0;
      for (let d = 3.5; d <= 10.5; d += 0.5) {
        const h = groundAt(along, side * d);
        if (h && h.point.y > baseY + 0.08 && h.point.y < baseY + 0.45) {
          specs.push({
            id: `ps_curb_${side > 0 ? 'r' : 'l'}_${along}`,
            kind: along === 17 ? 'grime_drip' : 'curb_paint',
            position: [h.point.x, h.point.y - 0.04, h.point.z],
            normal: [(-rightX * side) * 0.72, 0.69, (-rightZ * side) * 0.72],
            angle: 0,
            size: [2.8, 0.72, 1.3],
            layer: 2,
            opacity: 0.92,
            wear: 0.25,
            seed: 400 + along + (side > 0 ? 10 : 0),
            fadeStart: 28,
            fadeEnd: 52,
          });
          break;
        }
      }
    }
  }

  // Wall decals: cast sideways from the spawn street to snap grime, cracks, posters, and chalk onto nearest facades
  const wallKinds = ['grime_drip', 'poster_a', 'plaster_crack', 'chalk_tag'] as const;
  let wIdx = 0;
  for (const side of [-1, 1] as const) {
    for (const along of [6, 12, 18, 24]) {
      const ox = originX + fwdX * along;
      const oz = originZ + fwdZ * along;
      ray.set(new T.Vector3(ox, 1.8, oz), new T.Vector3(rightX * side, 0, rightZ * side));
      ray.far = 34;
      const hits = ray.intersectObjects(staticTargets, false);
      const hit = hits.find((h) => h.distance > 4.0 && h.face && Math.abs(h.face.normal.y) < 0.45);
      if (hit && hit.face) {
        const worldMat = hit.object.matrixWorld.clone();
        if (hit.instanceId !== undefined && (hit.object as T.InstancedMesh).isInstancedMesh) {
          const instMat = new T.Matrix4();
          (hit.object as T.InstancedMesh).getMatrixAt(hit.instanceId, instMat);
          worldMat.multiply(instMat);
        }
        const n = hit.face.normal.clone().transformDirection(worldMat).normalize();
        const kind = wallKinds[wIdx % wallKinds.length];
        specs.push({
          id: `ps_wall_${side > 0 ? 'r' : 'l'}_${along}`,
          kind,
          position: [hit.point.x, kind === 'grime_drip' ? 1.55 : 1.75, hit.point.z],
          normal: [n.x, n.y, n.z],
          angle: 0,
          size: kind === 'grime_drip' ? [1.8, 2.5, 0.9] : kind === 'poster_a' ? [1.05, 1.4, 0.6] : [1.6, 1.6, 0.7],
          layer: kind === 'poster_a' || kind === 'chalk_tag' ? 3 : 1,
          opacity: 0.92,
          wear: 0.18,
          seed: 500 + wIdx * 17,
          fadeStart: 30,
          fadeEnd: 58,
        });
        wIdx++;
      }
    }
  }

  decalSet.loadJSON({ version: 1, atlas: activeAtlas, decals: specs }, staticTargets);
  scene.add(decalSet.mesh);
  console.info('[Curbside] Port Sterling decals trial:', decalSet.stats());

  return {
    setWetness: (w: number) => {
      decalSet.wetness.value = w;
    },
    stats: () => decalSet.stats(),
    dispose: () => {
      decalSet.mesh.removeFromParent();
      decalSet.dispose();
      if (ownAtlas) ownAtlas.dispose();
      else overrideAtlas?.dispose?.();
    },
  };
}
