/** Landmark art and low roadside planting for the authored maps. Distances in metres. */
import * as T from 'three/webgpu';
import { attribute, max, positionWorld, smoothstep, uniform } from 'three/tsl';
import { hasPower, powerAt } from '../../src/kits/urban/index';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld, QualityTier } from '../../src/index';
import { eachPlace, placeFor, type CurbsideMapId, type DistrictSite } from './places/index';
import { CURBSIDE_VERSION, curbsideAssetUrl } from './curbsideRelease';
import { textureContext } from '../../src/core/paper';

// At each entrance the two posts sit on clear sections of pavement, 74 cm past
// the road width. These placements are deliberately excluded from edited maps.
export const districtSites = eachPlace((p) => p.districts.sites);

export function postPosition(id: CurbsideMapId, site: DistrictSite, side: number, distance = 0) {
  const c = Math.cos(site.heading);
  const s = Math.sin(site.heading);
  const { halfSpan } = placeFor(id).districts.kit;
  return { x: site.x + c * side * halfSpan + s * distance, z: site.z - s * side * halfSpan + c * distance };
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
  beds.push(...(placeFor(id).districts.beds?.() ?? []));
  return beds;
}

function legend(site: DistrictSite, rich: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = rich ? 1024 : 512;
  canvas.height = rich ? 192 : 96;
  const c = textureContext(canvas)!;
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
  const { kit } = placeFor(id).districts;
  const rich = tier === 'high' || tier === 'ultra';
  const group = new T.Group();
  group.name = 'district-landmarks';
  const resources = new Set<{ dispose(): void }>();
  const colliders: string[] = [];
  const night = uniform(0);
  const signs: { site: DistrictSite; root: T.Group; face: T.MeshBasicMaterial }[] = [];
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
      const powered = hasPower(site.x, site.z);
      face.color.setScalar(powered ? 0.88 + 0.63 * dark : 0.05);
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
      const arch = scene.getObjectByName(kit.arch) as T.Mesh;
      const shrub = scene.getObjectByName(kit.plant) as T.Mesh;
      if (!arch?.isMesh || !shrub?.isMesh) throw Error('Incomplete district kit');
      const frame = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.64 });
      const paint = attribute('color', 'vec3');
      frame.emissiveNode = paint.mul(smoothstep(0.7, 0.96, max(paint.r, paint.g, paint.b))).mul(night).mul(1.38).mul(powerAt(positionWorld.xz));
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
