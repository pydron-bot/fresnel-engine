import { quayFinish, quaySteps } from './quayFinish';
import { islandEnv } from './island/ubTsl';
import { worldNoise } from '../../src/kits/urban/index';
import { quaySigns } from './quaySigns';
import * as T from 'three/webgpu';
import { attribute, clamp, float, mix, normalWorld, positionLocal, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { WEATHER_CLIMATES } from '../../src/experimental/weathering/rules';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { inSteps, pictureLoader, type CollisionWorld, type Rest, type Steps } from '../../src/index';
import { CURBSIDE_GAME_VERSION, curbsideAssetUrl } from './curbsideRelease';

export const cranes = [
  [-91, -61],
  [-24, -61],
  [67, -61],
  [93, 61],
  [-57, 61],
] as const;
export const stacks = [-1, 1].flatMap((side) =>
  [-196, -107, -80, -44, 25, 49, 76, 188, 204].map((x, i) => ({
    x,
    z: (i % 2 ? 74 : 71) * side,
    count: 1 + ((i + side + 3) % 3),
  })),
);

// Footprints double as collision boxes. Leave a route between the sidewalk
// and the shop doors, especially at the emergency services and job markers.
export const dockSites: [string, number, number, number, number, number][] = [
  ['BusStop', -223.54, -114, 5.5, 1.6, 2.7],
  ['Sweeper', -168, -111, 3.9, 2, 2.4],
  ['Scaffold', -168, -116.7, 8.4, 1.55, 7],
  ['Barrier', -172, -110, 2.8, 0.75, 1],
  ['Barrier', -165, -110, 2.8, 0.75, 1],
  ['Terrace', 81, -114, 2.7, 1, 2.8],
  ['Terrace', 85, -114, 2.7, 1, 2.8],
  ['Terrace', 89, -114, 2.7, 1, 2.8],
  ['Terrace', -238, -113, 2.7, 1, 2.8],
  ['Terrace', -242, -113, 2.7, 1, 2.8],
  ['Delivery', -189, -111, 5.9, 2.25, 2.7],
  ['Delivery', 54, -113, 5.9, 2.25, 2.7],
  ['Delivery', 174, -111, 5.9, 2.25, 2.7],
];

// Project the five atlas strips before merging. Lock bars, end plates and
// sills keep their enamel colour. Both outward faces read left to right.
export function projectDockPaint(name: string, geo: T.BufferGeometry) {
  const row = /^(?:Box|Ribs)([0-4])$/.exec(name);
  const { position: p, normal: n, color: c } = geo.attributes;
  const data = new T.BufferAttribute(new Float32Array(p.count * 4), 4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      nz = n.getZ(i);
    if (row && Math.abs(nz) > 0.98 && Math.abs(x) <= 6 && y > 0.04) {
      data.setXYZW(i, 0.5 + (Math.sign(nz) * x) / 12.12, 1 - (+row[1] + 0.5 - (y - 1.39) / 2.74) / 5, 1, 0);
    } else if (
      name === 'Freighter' &&
      x >= -26.21 &&
      x <= 38.21 &&
      y > 5.24 &&
      y < 13.6 &&
      Math.abs(p.getZ(i)) < 6.2 &&
      Math.abs(nz) > 0.98
    ) {
      // Deck cargo uses a 13 x 3.1 m pitch, stacked every 2.8 m.
      const col = Math.round((x + 20) / 13),
        tier = Math.round((y - 6.6) / 2.8);
      const lane = Math.round((p.getZ(i) + 4.65) / 3.1);
      const finish = [1, 0, 4, 3][(col + lane + tier) % 4];
      data.setXYZW(
        i,
        0.5 + (Math.sign(nz) * (x + 20 - 13 * col)) / 12.52,
        1 - (finish + 0.5 - (y - 6.6 - 2.8 * tier) / 2.76) / 5,
        1,
        0,
      );
    } else if (c.getX(i) > 0.98 && ((c.getY(i) > 0.84 && c.getZ(i) < 0.31) || (c.getY(i) < 0.02 && c.getZ(i) > 0.05))) {
      // Two reserved lens paints in curbside_harbor.py. Keep white steel dark.
      data.setW(i, 1);
    }
  }
  geo.setAttribute('dockPaint', data);
}

// Fixed landmarks are tied to the published quay outlines, like district signs.
export function buildHarbor(parent: T.Group, lots: Parameters<typeof dockShade>[0], collision?: CollisionWorld, rest?: Rest) {
  const group = new T.Group();
  group.name = 'port-sterling';
  const night = uniform(0);
  const steel = new T.MeshStandardNodeMaterial();
  const paint = attribute('color', 'vec3');
  const dock = attribute('dockPaint', 'vec4');
  const wowOld = typeof location !== 'undefined' && new URLSearchParams(location.search).get('wow') === 'old';
  const coastal = WEATHER_CLIMATES.coastal;
  const streaks = worldNoise(vec2(positionLocal.x.add(positionLocal.z).mul(3.7), positionLocal.y.mul(0.37)));
  const rainPatch = worldNoise(vec2(positionLocal.x.add(positionLocal.z).mul(1.25), positionLocal.y.mul(0.18)));
  const basePatina = streaks.mul(0.25).add(0.77);
  // Job 240: coastal weathering (rain streaks + waterline damp moss + salt rust drips), zero extra draws/textures.
  const vertMask = clamp(float(1).sub(normalWorld.y.abs()), float(0), float(1));
  const tideMask = clamp(float(1).sub(smoothstep(float(-0.9), float(1.15), positionLocal.y)), float(0), float(1)).mul(vertMask).mul(coastal.humidity);
  const rainDrip = smoothstep(float(0.36), float(0.82), rainPatch).mul(vertMask).mul(coastal.rain * 0.42);
  const rustSeam = smoothstep(float(0.55), float(0.88), streaks).mul(vertMask).mul(coastal.saltCorrosion * 0.30);
  const upMask = clamp(normalWorld.y, float(0), float(1)).mul(coastal.uvSun * 0.14);
  const patina = wowOld ? basePatina : basePatina.mul(float(1).sub(rainDrip)).add(upMask);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const weatherTint = (c: any) => {
    if (wowOld) return c.mul(patina);
    const wetBase = c.mul(patina);
    const rusted = mix(wetBase, vec3(0.34, 0.18, 0.11), rustSeam);
    return mix(rusted, vec3(0.11, 0.19, 0.14), tideMask.mul(0.68));
  };
  steel.roughnessNode = wowOld
    ? float(0.85).sub(streaks.mul(0.13)).sub(islandEnv.wetness.mul(0.32))
    : clamp(float(0.85).sub(streaks.mul(0.13)).sub(tideMask.mul(0.38)).sub(rainDrip.mul(0.24)).sub(islandEnv.wetness.mul(0.32)), float(0.18), float(0.96));
  steel.metalness = 0.12;
  steel.emissiveNode = paint.mul(dock.w).mul(night).mul(3.4);
  const resources = new Set<{ dispose(): void }>([steel]);
  const keys: string[] = [];
  const matrix = new T.Object3D();
  let finish: ReturnType<typeof quayFinish> | undefined;
  let hooks: T.InstancedMesh | undefined;
  const details: T.Mesh[] = [];
  const deliveries = dockSites.filter(([name]) => name === 'Delivery');
  let brushes: T.InstancedMesh | undefined;
  let parcels: T.InstancedMesh | undefined;
  let disposed = false;
  function solid(x: number, z: number, w: number, d: number, h: number) {
    const key = 'quay-' + keys.length;
    collision?.addBoxCenter(key, x, z, w, d, 'solid', h);
    keys.push(key);
  }
  function update(t: number, dark: number, px: number, pz: number) {
    night.value = dark;
    finish?.update(dark);
    for (const mesh of details) {
      const box = mesh.geometry.boundingBox!;
      const dx = Math.max(0, box.min.x - px, px - box.max.x);
      const dz = Math.max(0, box.min.z - pz, pz - box.max.z);
      mesh.visible = dx * dx + dz * dz < 115 * 115;
    }
    if (!hooks || !brushes || !parcels) return;
    for (const [i, [, x, z]] of deliveries.entries()) {
      const slide = Math.min(1, ((t * 0.26 + i * 0.4) % 1) * 1.65);
      matrix.position.set(x + 2.1 + 3.1 * slide, 0.98 - 0.61 * Math.max(0, (slide - 0.2) * 1.25), z);
      matrix.scale.setScalar(1 - Math.max(0, (slide - 0.85) / 0.15));
      matrix.updateMatrix();
      parcels.setMatrixAt(i, matrix.matrix);
    }
    matrix.scale.setScalar(1);
    parcels.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 2; i++) {
      matrix.position.set(-169.8, 0.13, -111.66 + 1.32 * i);
      matrix.rotation.y = t * (i ? 5 : -5);
      matrix.updateMatrix();
      brushes.setMatrixAt(i, matrix.matrix);
    }
    brushes.instanceMatrix.needsUpdate = true;
    matrix.rotation.y = 0;
    for (const [i, [x, z]] of cranes.entries()) {
      const phase = t * 0.19 + i * 2;
      const reach = 11 + 9 * Math.sin(phase);
      matrix.position.set(x, 11.2 - 3 * Math.cos(phase) ** 8, z - Math.sign(z) * reach);
      matrix.updateMatrix();
      hooks.setMatrixAt(i, matrix.matrix);
    }
    hooks.instanceMatrix.needsUpdate = true;
  }
  function clear() {
    group.removeFromParent();
    for (const key of keys.splice(0)) collision?.remove(key);
    for (const resource of resources) resource.dispose();
    resources.clear();
  }
  /** In small steps: the group is in the scene once all of it is there. */
  function* takeIn([freight, kit]: [PromiseSettledResult<T.Texture>, PromiseSettledResult<GLTF>]): Steps<void> {
    if (freight.status === 'fulfilled') {
      const atlas = freight.value;
      resources.add(atlas);
      atlas.colorSpace = T.SRGBColorSpace;
      atlas.anisotropy = 2;
      steel.colorNode = weatherTint(mix(paint, texture(atlas, dock.xy).rgb, dock.z));
      group.userData.freight = true;
    } else {
      steel.colorNode = weatherTint(paint);
    }
    if (kit.status === 'rejected') throw kit.reason;
    const { scene } = kit.value;
    const models = new Map<string, T.BufferGeometry>();
    scene.traverse((obj) => {
      if (!(obj as T.Mesh).isMesh) return;
      const mesh = obj as T.Mesh;
      for (const material of [mesh.material].flat()) material.dispose();
      resources.add(mesh.geometry);
      projectDockPaint(mesh.name, mesh.geometry);
      models.set(mesh.name, mesh.geometry);
    });
    if (disposed) return clear();
    yield 'the quays: their models';
    const wall = yield* quaySteps();
    projectDockPaint('Quay', wall);
    const parts: T.BufferGeometry[] = [wall];
    finish = quayFinish(stacks, cranes, lots);
    resources.add(finish);
    group.add(finish.group);
    yield 'the quays: markings';
    function place(name: string, x: number, y: number, z: number, rotate = false) {
      const geo = models.get(name)!.clone();
      if (rotate) geo.rotateY(Math.PI);
      parts.push(geo.translate(x, y, z));
    }
    for (const [x, z] of cranes) {
      place('Gantry', x, 0, z, z > 0);
      for (const dx of [-5, 5]) for (const dz of [-5, 5]) solid(x + dx, z + dz, 2, 3, 19);
    }
    // Keep the silhouette in the static batch. Only submit corrugation and
    // lock bars for nearby sections of either bank.
    const ribs = new Map<number, T.BufferGeometry[]>();
    for (const [i, { x, z, count }] of stacks.entries()) {
      const key = Math.floor(x / 110) * 2 + Number(z > 0);
      if (!ribs.has(key)) ribs.set(key, []);
      for (let k = 0; k < count; k++) {
        const finish = (i * 3 + k) % 5;
        place('Box' + finish, x, 2.74 * k, z);
        ribs.get(key)!.push(
          models
            .get('Ribs' + finish)!
            .clone()
            .translate(x, 2.74 * k, z),
        );
      }
      solid(x, z, 12.1, 2.65, 2.74 * count);
    }
    yield 'the quays: containers';
    for (const pieces of ribs.values()) {
      const geometry = mergeGeometries(pieces);
      for (const piece of pieces) piece.dispose();
      geometry.computeBoundingBox();
      const mesh = new T.Mesh(geometry, steel);
      mesh.name = 'container-detail';
      details.push(mesh);
      resources.add(geometry);
      group.add(mesh);
      yield 'the quays: containers';
    }
    for (const z of [-21, 21]) place('Tower', -140, 0, z);
    place('Freighter', 0, -0.4, -27);
    for (const [name, x, z, w, d, h] of dockSites) {
      place(name, x, 0, z);
      solid(x, z, w, d, h);
      if (name === 'Delivery') {
        solid(x + 4.5, z, 3, 2, 1.45);
        place('Dockhand', x + 5, 0, z + 1);
      }
    }
    for (const x of [-225, -224, -222]) place('Dockhand', x, 0, -113.4);
    const shade = dockShade(lots);
    resources.add(shade);
    group.add(shade.mesh);
    const signs = quaySigns();
    resources.add(signs);
    group.add(signs.mesh);
    yield 'the quays: signs, shade';
    const quay = mergeGeometries(parts);
    for (const geo of parts) geo.dispose();
    resources.add(quay);
    group.add(new T.Mesh(quay, steel));
    brushes = new T.InstancedMesh(models.get('Broom')!, steel, 2);
    parcels = new T.InstancedMesh(models.get('Parcel')!, steel, deliveries.length);
    for (const batch of [brushes, parcels]) {
      batch.frustumCulled = false;
      resources.add(batch);
      group.add(batch);
    }
    hooks = new T.InstancedMesh(models.get('Spreader')!, steel, cranes.length);
    hooks.frustumCulled = false;
    resources.add(hooks);
    group.add(hooks);
    update(0, 0, -245, -98);
    // (Let go of between two steps.)
    if (disposed) return clear();
    parent.add(group);
  }
  const ready = Promise.allSettled([
    pictureLoader({ once: true }).loadAsync(
      curbsideAssetUrl('curbside/materials/freight.webp') + '?v=' + CURBSIDE_GAME_VERSION,
    ),
    new GLTFLoader().loadAsync(curbsideAssetUrl('curbside/harbor.glb') + '?v=' + CURBSIDE_GAME_VERSION),
  ])
    .then((loaded) => inSteps(takeIn(loaded), rest))
    .catch((error) => {
      clear();
      console.warn('Port Sterling dock kit unavailable', error);
    });
  return {
    ready,
    update,
    dispose() {
      disposed = true;
      clear();
    },
  };
}

// One soft vertex-colour batch to seat structures on the ground. The outer
// ring fades to zero and follows the lot axes, without a shadow-map pass.
export function dockShade(lots: readonly { x: number; z: number; w: number; d: number; rot: number }[]) {
  const pos: number[] = [],
    tint: number[] = [],
    ix: number[] = [];
  function footprint(x: number, z: number, w: number, d: number, y: number, angle = 0) {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      start = pos.length / 3;
    const spread = Math.min(1.6, Math.min(w, d) * 0.45 + 0.28);
    for (const pad of [0, spread]) {
      for (const [u, v] of [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ]) {
        const a = (w * 0.48 + pad) * u,
          b = (d * 0.48 + pad) * v;
        pos.push(x + c * a + s * b, y, z - s * a + c * b);
        tint.push(0.012, 0.016, 0.031, pad === 0 ? 0.39 : 0);
      }
    }
    ix.push(start, start + 1, start + 2, start, start + 2, start + 3);
    for (let i = 0; i < 4; i++) {
      const p = start + i,
        q = start + ((i + 1) % 4);
      ix.push(p, p + 4, q + 4, p, q + 4, q);
    }
  }
  for (const l of lots) footprint(l.x, l.z, l.w, l.d, 0.018, l.rot);
  for (const [, x, z, w, d] of dockSites) footprint(x, z, w, d, 0.018);
  for (const { x, z } of stacks) footprint(x, z, 12, 2.6, 0.089);
  for (const [x, z] of cranes)
    for (const dx of [-5, 5]) for (const dz of [-5, 5]) footprint(x + dx, z + dz, 2, 3, 0.089);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 4));
  geometry.setIndex(ix);
  const material = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'quay-ground-shade';
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
