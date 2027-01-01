/**
 * Loads the three CC0 Poly Haven photogrammetry rock/cliff scans for `examples/features/dense-scenery/`
 * (10.71 MB total, loaded ONLY on this page; full credits in `ASSETS_CREDITS.md`) and creates their
 * fair game-budget reduced twins WITH the exact same baked normal/albedo/ARM maps via `meshopt_simplifier`.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
// @ts-expect-error -- three ships meshopt_simplifier.module.js without a .d.ts declaration file
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

export interface LoadedRockScan {
  readonly id: string;
  readonly highGeo: THREE.BufferGeometry;
  readonly lowGeo: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardNodeMaterial;
  readonly highTris: number;
  readonly lowTris: number;
  readonly maps: {
    map: THREE.Texture | null;
    normalMap: THREE.Texture | null;
    armMap: THREE.Texture | null;
  };
  dispose(): void;
}

export interface RockScanPack {
  readonly cliff: LoadedRockScan;
  readonly boulders: LoadedRockScan;
  readonly face: LoadedRockScan;
  dispose(): void;
}

function triCountOf(g: THREE.BufferGeometry): number {
  return Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3);
}

/** Normalize a merged scan geometry so base sits at y=0, centered in XZ, largest horizontal/height span = `targetMax`. */
function normalizeScanGeo(geo: THREE.BufferGeometry, targetMax: number, sinkFrac = 0.08): THREE.BufferGeometry {
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const s = targetMax / maxDim;
  geo.translate(-center.x, -box.min.y - size.y * sinkFrac, -center.z);
  geo.scale(s, s, s);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Build a fair reduced-budget twin keeping UVs and normals intact for the scan's baked normal map. */
function simplifyKeepingUvs(src: THREE.BufferGeometry, targetTris: number): THREE.BufferGeometry {
  const posAttr = src.attributes.position as THREE.BufferAttribute;
  const nrmAttr = src.attributes.normal as THREE.BufferAttribute;
  const uvAttr = src.attributes.uv as THREE.BufferAttribute | undefined;
  const rawIdx = src.index ? src.index.array : null;
  const idx = rawIdx
    ? (rawIdx instanceof Uint32Array ? rawIdx : Uint32Array.from(rawIdx))
    : Uint32Array.from({ length: posAttr.count }, (_, i) => i);

  const posF32 = posAttr.array instanceof Float32Array ? posAttr.array : Float32Array.from(posAttr.array);
  const count = posAttr.count;
  const attrStride = 5; // nx, ny, nz, u, v
  const attrs = new Float32Array(count * attrStride);
  for (let i = 0; i < count; i++) {
    attrs[i * 5] = nrmAttr.getX(i);
    attrs[i * 5 + 1] = nrmAttr.getY(i);
    attrs[i * 5 + 2] = nrmAttr.getZ(i);
    attrs[i * 5 + 3] = uvAttr ? uvAttr.getX(i) : 0;
    attrs[i * 5 + 4] = uvAttr ? uvAttr.getY(i) : 0;
  }

  const targetIndices = Math.max(96, Math.min(idx.length, Math.floor(targetTris) * 3));
  const [simplified] = MeshoptSimplifier.simplifyWithAttributes(
    idx,
    posF32,
    3,
    attrs,
    attrStride,
    [0.5, 0.5, 0.5, 1.5, 1.5],
    null,
    targetIndices,
    0.25,
    ['LockBorder'],
  );

  const out = src.clone();
  out.setIndex(new THREE.BufferAttribute(simplified.slice(), 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

function makeNodeMatFromGltf(src: THREE.MeshStandardMaterial, name: string): {
  material: THREE.MeshStandardNodeMaterial;
  maps: { map: THREE.Texture | null; normalMap: THREE.Texture | null; armMap: THREE.Texture | null };
} {
  const mat = new THREE.MeshStandardNodeMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.FrontSide, // cliffs/faces face inward into the canyon; FrontSide hides open-shell backs instead of showing dark cutouts
    vertexColors: false,
  });
  mat.name = name;
  if (src.map) {
    src.map.colorSpace = THREE.SRGBColorSpace;
    src.map.anisotropy = 4;
    mat.map = src.map;
  }
  if (src.normalMap) {
    src.normalMap.colorSpace = THREE.NoColorSpace;
    src.normalMap.anisotropy = 4;
    mat.normalMap = src.normalMap;
    mat.normalScale = new THREE.Vector2(1.0, 1.0);
  }
  const arm = src.roughnessMap ?? src.metalnessMap ?? src.aoMap ?? null;
  if (arm) {
    arm.colorSpace = THREE.NoColorSpace;
    mat.roughnessMap = arm;
    mat.aoMap = arm;
    mat.aoMapIntensity = 0.85;
  }
  return { material: mat, maps: { map: src.map ?? null, normalMap: src.normalMap ?? null, armMap: arm } };
}

async function loadOne(
  loader: GLTFLoader,
  id: string,
  targetSizeM: number,
  targetLowTris: number,
  sinkFrac: number,
): Promise<LoadedRockScan> {
  const gltf = await loader.loadAsync(`../../assets/dense-scenery/${id}/${id}_1k.gltf`);
  gltf.scene.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  let srcMat: THREE.MeshStandardMaterial | null = null;
  gltf.scene.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (!srcMat && m.material instanceof THREE.MeshStandardMaterial) srcMat = m.material;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    // Keep strictly POSITION, NORMAL, UV (and strip unused attributes so merging & meshlet build succeed cleanly).
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.index) {
      const idx = Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i);
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    geos.push(g);
  });
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (!merged) throw new Error(`Failed to merge scan geometry for ${id}`);
  if (geos.length > 1) for (const g of geos) g.dispose();
  if (merged.attributes.uv && !merged.attributes.uv1) {
    merged.setAttribute('uv1', merged.attributes.uv);
  }
  const highGeo = normalizeScanGeo(merged, targetSizeM, sinkFrac);
  const lowGeo = simplifyKeepingUvs(highGeo, targetLowTris);
  const { material, maps } = makeNodeMatFromGltf(srcMat ?? new THREE.MeshStandardMaterial(), `scan-${id}`);

  return {
    id,
    highGeo,
    lowGeo,
    material,
    highTris: triCountOf(highGeo),
    lowTris: triCountOf(lowGeo),
    maps,
    dispose: () => {
      highGeo.dispose();
      lowGeo.dispose();
      material.dispose();
      maps.map?.dispose();
      maps.normalMap?.dispose();
      maps.armMap?.dispose();
    },
  };
}

/** Load all 3 Poly Haven CC0 rock scans (`10.71 MB` total) and prepare their UV/normal-preserved reduced twins. */
export async function loadRockScans(): Promise<RockScanPack> {
  await MeshoptSimplifier.ready;
  const loader = new GLTFLoader();
  const [cliff, boulders, face] = await Promise.all([
    loadOne(loader, 'namaqualand_cliff_01', 18.0, 7500, 0.14),
    loadOne(loader, 'namaqualand_boulders_01', 5.2, 3400, 0.12),
    loadOne(loader, 'rock_face_01', 9.0, 1600, 0.16),
  ]);
  return {
    cliff,
    boulders,
    face,
    dispose: () => {
      cliff.dispose();
      boulders.dispose();
      face.dispose();
    },
  };
}
