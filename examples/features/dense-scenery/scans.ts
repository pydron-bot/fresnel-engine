// Use the same 1k maps for both levels. Phone never fetches or simplifies the full scans.
import * as THREE from 'three/webgpu';
import { float, mix, normalWorldGeometry, smoothstep, texture } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

function makeNodeMatFromGltf(
  src: THREE.MeshStandardMaterial,
  name: string,
): {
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
    // A sky-facing scan is lit from the whole hemisphere. At a rock's foot the
    // ground blocks most of that light, even where a shadow texel misses the lip.
    const sky = smoothstep(float(-0.70), float(0.18), normalWorldGeometry.y);
    mat.colorNode = texture(src.map).rgb.mul(mix(float(0.28), float(1), sky));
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
  sinkFrac: number,
  phone: boolean,
): Promise<LoadedRockScan> {
  const base = `../../assets/dense-scenery/${id}/`;
  // Both files share the same material. Read the original as geometry only so the
  // full and budget views can switch without a second set of decoded textures.
  async function fullGeometry() {
    const response = await fetch(base + id + '_1k.gltf');
    if (!response.ok) throw new Error('Missing scan ' + id);
    const data = await response.json();
    delete data.images;
    delete data.textures;
    delete data.materials;
    for (const m of data.meshes) for (const p of m.primitives) delete p.material;
    return loader.parseAsync(data, base);
  }
  const [gltf, full] = await Promise.all([loader.loadAsync(base + id + '_phone.gltf'), phone ? null : fullGeometry()]);
  const srcMat = gltf.scene.getObjectByProperty('isMesh', true) as THREE.Mesh;
  const { material, maps } = makeNodeMatFromGltf(srcMat.material as THREE.MeshStandardMaterial, `scan-${id}`);
  function mergedGeometry(gltf: Awaited<ReturnType<GLTFLoader['loadAsync']>>) {
    gltf.scene.updateMatrixWorld(true);
    const geos: THREE.BufferGeometry[] = [];
    gltf.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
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
    return normalizeScanGeo(merged, targetSizeM, sinkFrac);
  }
  const lowGeo = mergedGeometry(gltf);
  const highGeo = full ? mergedGeometry(full) : lowGeo;
  return {
    id,
    highGeo,
    lowGeo,
    material,
    highTris: triCountOf(highGeo),
    lowTris: triCountOf(lowGeo),
    maps,
    dispose: () => {
      if (full) highGeo.dispose();
      lowGeo.dispose();
      material.dispose();
      maps.map?.dispose();
      maps.normalMap?.dispose();
      maps.armMap?.dispose();
    },
  };
}

export async function loadRockScans(phone: boolean): Promise<RockScanPack> {
  const loader = new GLTFLoader();
  const [cliff, boulders, face] = await Promise.all([
    loadOne(loader, 'namaqualand_cliff_01', 18.0, 0.14, phone),
    loadOne(loader, 'namaqualand_boulders_01', 5.2, 0.06, phone),
    loadOne(loader, 'rock_face_01', 9.0, 0.16, phone),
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
