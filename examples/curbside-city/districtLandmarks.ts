/** Landmark art and low roadside planting for the authored maps. Distances in metres. */
import * as T from 'three/webgpu';
import { attribute, max, smoothstep, uniform } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld, QualityTier } from '../../src/index';
import type { CurbsideMapId } from './livingCity';
import { CURBSIDE_VERSION, curbsideAssetUrl } from './curbsideRelease';

const kits = {
  city: { model: 'City', plant: 'Heath', halfSpan: 8.74 },
  sterling: { model: 'City', plant: 'Rushes', halfSpan: 8.74 },
  testlake: { model: 'Lake', plant: 'Rushes', halfSpan: 12.74 },
  lowkey: { model: 'Key', plant: 'Yucca', halfSpan: 12.74 },
  northridge: { model: 'Ridge', plant: 'Heath', halfSpan: 8.74 },
} as const;

interface Site {
  x: number;
  z: number;
  heading: number;
  label: string;
  accent: string;
  base: string;
}

// At each entrance the two posts sit on clear sections of pavement, 74 cm past
// the road width. These placements are deliberately excluded from edited maps.
export const districtSites: Record<CurbsideMapId, Site[]> = {
  city: [
    { x: 0, z: -44, heading: 0, label: 'GLASS HEIGHTS', accent: '#62fafa', base: '#112a44' },
    { x: -192, z: -227, heading: 0, label: 'COBBLE ROW', accent: '#ffbe73', base: '#482331' },
    { x: 192, z: -221, heading: 0, label: 'NEON MILE', accent: '#ff65ba', base: '#310353' },
    { x: -192, z: 221, heading: 0, label: 'MAPLE FLATS', accent: '#b5e99c', base: '#0f433a' },
    { x: 192, z: 226, heading: 0, label: 'RUSTWATER DOCKS', accent: '#ff8c49', base: '#2c3347' },
  ],
  sterling: [{ x: -202, z: -95, heading: Math.PI / 2, label: 'PORT STERLING', accent: '#ffbb52', base: '#113849' }],
  testlake: [{ x: -24, z: 0, heading: Math.PI / 2, label: 'TEST LAKE', accent: '#6ce0be', base: '#194247' }],
  lowkey: [{ x: -6.44, z: -10.95, heading: 1.428, label: 'LOW KEY', accent: '#ff819f', base: '#0d4a5b' }],
  northridge: [{ x: -20, z: 60, heading: Math.PI / 2, label: 'NORTHRIDGE', accent: '#ffc767', base: '#452b27' }],
};

export function postPosition(id: CurbsideMapId, site: Site, side: number, distance = 0) {
  const c = Math.cos(site.heading);
  const s = Math.sin(site.heading);
  return { x: site.x + c * side * kits[id].halfSpan + s * distance, z: site.z - s * side * kits[id].halfSpan + c * distance };
}

export function districtPlanting(id: CurbsideMapId) {
  const beds = [];
  for (const site of districtSites[id]) {
    for (const side of [-1, 1]) {
      for (const d of [-1.08, 1.08]) {
        beds.push({ ...postPosition(id, site, side, d), scale: 0.82 });
      }
    }
  }
  // Break up the two broad avenue medians. Leave the junctions clear.
  if (id === 'lowkey' || id === 'testlake') {
    for (const anchor of [-93, -70, -47, 31, 62]) {
      for (let j = -3; j <= 3; j++) {
        const x = anchor + j * 1.17;
        const centre = id === 'testlake' ? 0 : -13.48 + (x + 24.25) * (x < -24 ? 0.115 : x < 5 ? 0.144 : 0.178);
        beds.push({ x, z: centre + Math.sin(j * 2.61) * 0.36, scale: 0.69 + Math.cos(x * 2.31) * 0.25 });
      }
    }
  }
  if (id === 'northridge') {
    // Heather and granite at the base of the trading post and saloon windows.
    for (const x of [-48, -37, -29, -22]) {
      for (const z of [49.5, 70.7]) {
        for (let k = 0; k < 3; k++) beds.push({ x: x + k, z, scale: 0.76 + 0.19 * k });
      }
    }
  }
  // The ellipse follows Test Lake's inner beach. Clear both bridgeheads.
  if (id === 'testlake') {
    for (let j = 0; j < 54; j++) {
      const a = j * Math.PI / 27;
      if (Math.abs(Math.cos(a)) < 0.28 || j % 5 === 0) continue;
      for (let k = 0; k < 3; k++) {
        const t = a + k * 0.021;
        const offset = 0.45 + 0.96 * Math.sin(j * 23 + k * 2);
        beds.push({
          x: 75 + (48 + offset) * Math.cos(t),
          z: 75 + (38 + offset) * Math.sin(t),
          scale: 0.95 + Math.sin(13 * j + k) * 0.37,
        });
      }
    }
  }
  return beds;
}

function legend(site: Site, rich: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = rich ? 1024 : 512;
  canvas.height = rich ? 192 : 96;
  const c = canvas.getContext('2d')!;
  c.scale(canvas.width / 1024, canvas.height / 192);
  const sign = c.createLinearGradient(0, 0, 0, 192);
  sign.addColorStop(0, site.base);
  sign.addColorStop(1, '#101725');
  c.fillStyle = sign;
  c.fillRect(0, 0, 1024, 192);
  c.strokeStyle = site.accent;
  c.lineWidth = 4;
  c.strokeRect(10, 10, 1004, 172);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#fff1d2';
  c.shadowColor = site.accent;
  c.shadowBlur = 6;
  c.font = '900 119px ' + (site.label === 'COBBLE ROW' || site.label === 'NORTHRIDGE' ? 'serif' : 'sans-serif');
  c.fillText(site.label, 512, 101, 840);
  c.fillStyle = site.accent;
  for (const x of [54, 970]) {
    c.beginPath();
    c.moveTo(x, 52);
    c.lineTo(x + 22, 96);
    c.lineTo(x, 140);
    c.lineTo(x - 22, 96);
    c.fill();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** One opaque draw for the enamel and beams, one for both faces of the
 * illuminated lettering, and one nearby plant batch shared by the whole map. */
export function buildDistrictLandmarks(parent: T.Group, id: CurbsideMapId, tier: QualityTier, collision?: CollisionWorld) {
  const kit = kits[id];
  const rich = tier === 'high' || tier === 'ultra';
  const group = new T.Group();
  group.name = 'district-landmarks';
  const resources = new Set<{ dispose(): void }>();
  const colliders: string[] = [];
  const night = uniform(0);
  const signs: { site: Site; root: T.Group; face: T.MeshBasicMaterial }[] = [];
  const beds = districtPlanting(id);
  const tmp = new T.Object3D();
  const limit = rich ? 72 : 28;
  let plants: T.InstancedMesh | undefined;
  let lastX = Infinity, lastZ = Infinity;
  let disposed = false;
  function update(x: number, z: number, dark: number) {
    night.value = dark;
    for (const { site, root, face } of signs) {
      root.visible = (site.x - x) ** 2 + (site.z - z) ** 2 < (rich ? 245 : 155) ** 2;
      face.color.setScalar(0.88 + 0.63 * dark);
    }
    if (!plants || (lastX - x) ** 2 + (lastZ - z) ** 2 < 4) return;
    lastX = x;
    lastZ = z;
    let count = 0;
    for (let i = 0; i < beds.length && count < limit; ++i) {
      const spot = beds[i];
      if ((spot.x - x) ** 2 + (spot.z - z) ** 2 > (rich ? 75 : 40) ** 2) continue;
      tmp.position.set(spot.x, 0.03, spot.z);
      tmp.rotation.y = i * 2.4;
      tmp.scale.setScalar(spot.scale);
      tmp.updateMatrix();
      plants.setMatrixAt(count++, tmp.matrix);
    }
    plants.count = count;
    plants.visible = count > 0;
    plants.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    disposed = true;
    group.removeFromParent();
    for (const key of colliders.splice(0)) collision?.remove(key);
    for (const item of resources) item.dispose();
    resources.clear();
  }
  const ready = new GLTFLoader().loadAsync(curbsideAssetUrl('curbside/landmarks.glb') + '?v=' + CURBSIDE_VERSION)
    .then(({ scene }) => {
      scene.traverse((obj) => {
        const mesh = obj as T.Mesh;
        if (!mesh.isMesh) return;
        resources.add(mesh.geometry);
        for (const material of [mesh.material].flat()) resources.add(material);
      });
      if (disposed) return dispose();
      const arch = scene.getObjectByName(kit.model) as T.Mesh;
      const shrub = scene.getObjectByName(kit.plant) as T.Mesh;
      if (!arch?.isMesh || !shrub?.isMesh) throw Error('Incomplete district kit');
      const frame = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.64 });
      const paint = attribute('color', 'vec3');
      frame.emissiveNode = paint.mul(smoothstep(0.7, 0.96, max(paint.r, paint.g, paint.b))).mul(night).mul(1.38);
      resources.add(frame);
      const leaves = new T.MeshStandardNodeMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.96 });
      resources.add(leaves);
      plants = new T.InstancedMesh(shrub.geometry, leaves, Math.min(limit, beds.length));
      plants.frustumCulled = false;
      plants.name = 'district-understory';
      plants.visible = false;
      plants.receiveShadow = true;
      resources.add(plants);
      group.add(plants);
      const label = new T.PlaneGeometry(8.45, 1.52).translate(0, 6.96, 0.265);
      const mirrored = label.clone().rotateY(Math.PI);
      // Share a single indexed geometry and one texture for both directions of travel.
      const faces = mergeGeometries([label, mirrored])!;
      label.dispose();
      mirrored.dispose();
      resources.add(faces);
      for (const site of districtSites[id]) {
        const root = new T.Group();
        root.position.set(site.x, 0, site.z);
        root.rotation.y = site.heading;
        root.name = site.label;
        const texture = legend(site, rich);
        resources.add(texture);
        const face = new T.MeshBasicMaterial({ map: texture });
        resources.add(face);
        const support = new T.Mesh(arch.geometry, frame);
        support.receiveShadow = true;
        support.castShadow = rich;
        root.add(support, new T.Mesh(faces, face));
        group.add(root);
        signs.push({ site, root, face });
        for (const side of [-1, 1]) {
          const key = 'landmark:' + site.label + ':' + side;
          const p = postPosition(id, site, side);
          collision?.addCircle(key, p.x, p.z, 0.46, 'prop', 8.4);
          colliders.push(key);
        }
      }
      parent.add(group);
    }).catch((err) => {
      dispose();
      console.warn('[Curbside] Optional district art unavailable', err);
    });
  return { ready, update, dispose };
}
