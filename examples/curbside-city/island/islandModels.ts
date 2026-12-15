/**
 * The original's dressing models for a map (`world/islandDressing.ts`): the moored boats (`island.glb`'s cruiser or
 * skiff, whichever fits the berth), the lighthouse turned to face the island, the firehouse on its lot's front and the
 * POLICE sign over the station's door (`props.glb`). Placed as the original places them (pure: tests pin it), drawn
 * instanced, one draw per model, in the models' own paints.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addWorldLight, pointInPolygon, type CityMapFile } from '../../../src/index';

/** A model placed. */
export interface LandmarkPlacement { kind: string; x: number; z: number; y: number; heading: number; scale: number }

type Obb = { cx: number; cz: number; hx: number; hz: number; rot: number };
const CRUISER_FROM = 7.5;
const HULL = { boat_cruiser: [1.6, 4.5], boat_skiff: [0.95, 2.5] } as const;

function obbCorners(b: Obb): number[] {
  const s = Math.sin(b.rot), c = Math.cos(b.rot);
  const out: number[] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push(b.cx + c * b.hx * u + s * b.hz * v, b.cz - s * b.hx * u + c * b.hz * v);
  return out;
}
function obbOverlap(a: Obb, b: Obb): boolean {
  const ca = obbCorners(a), cb = obbCorners(b);
  for (const r of [a.rot, b.rot]) {
    for (const [ax, az] of [[Math.cos(r), -Math.sin(r)], [Math.sin(r), Math.cos(r)]]) {
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (let i = 0; i < 8; i += 2) {
        const p = ca[i] * ax + ca[i + 1] * az;
        const q = cb[i] * ax + cb[i + 1] * az;
        amin = Math.min(amin, p); amax = Math.max(amax, p);
        bmin = Math.min(bmin, q); bmax = Math.max(bmax, q);
      }
      if (amax < bmin || bmax < amin) return false;
    }
  }
  return true;
}

/** Signed distance to the land's outline (+ on land), m. */
function shore(land: ReadonlyArray<readonly [number, number]>, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = land.length - 1; i < land.length; j = i++) {
    const ax = land[j][0], az = land[j][1], bx = land[i][0], bz = land[i][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2);
  }
  return Math.sqrt(best) * (pointInPolygon(land as [number, number][], x, z) ? 1 : -1);
}

/** Where the original puts its boats, lighthouse, firehouse and police sign on this map. */
export function planIslandLandmarks(map: CityMapFile): LandmarkPlacement[] {
  const out: LandmarkPlacement[] = [];
  const decks: Obb[] = (map.piers ?? []).map((p) => ({ cx: p.x + (Math.sin(p.rot) * (p.length - 1)) / 2, cz: p.z + (Math.cos(p.rot) * (p.length - 1)) / 2, hx: p.width / 2, hz: (p.length + 1) / 2, rot: p.rot }));
  const hulls: Obb[] = [];
  for (const b of map.boats ?? []) {
    for (const kind of b.length >= CRUISER_FROM ? (['boat_cruiser', 'boat_skiff'] as const) : (['boat_skiff'] as const)) {
      const [hx, hz] = HULL[kind];
      const s = Math.min(1.15, Math.max(0.9, b.length / (hz * 2)));
      const hull: Obb = { cx: b.x, cz: b.z, hx: hx * s + 0.2, hz: hz * s + 0.2, rot: b.rot };
      if (decks.some((d) => obbOverlap(d, hull)) || hulls.some((h) => obbOverlap(h, hull))) continue;
      hulls.push(hull);
      out.push({ kind, x: b.x, z: b.z, y: 0, heading: b.rot, scale: s });
      break;
    }
  }
  const land = map.surfaces.find((s) => s.kind !== 'sand' && s.kind !== 'water')?.poly;
  const lh = map.lots.find((l) => l.kind === 'lighthouse');
  if (lh && land) {
    const sh = (x: number, z: number) => shore(land, x, z);
    const seaward = Math.atan2(sh(lh.x - 1, lh.z) - sh(lh.x + 1, lh.z), sh(lh.x, lh.z - 1) - sh(lh.x, lh.z + 1));
    out.push({ kind: 'lighthouse', x: lh.x, z: lh.z, y: 0, heading: seaward + Math.PI, scale: 1 });
  }
  const fire = map.places.fire;
  if (fire && fire.frontX !== undefined && fire.frontZ !== undefined) out.push({ kind: 'fire_station', x: fire.frontX, z: fire.frontZ, y: 0, heading: fire.heading, scale: 1 });
  const police = map.lots.find((l) => l.kind === 'police');
  if (police) out.push({ kind: 'police_sign', x: police.x + Math.sin(police.rot) * (police.d / 2), z: police.z + Math.cos(police.rot) * (police.d / 2), y: 0, heading: police.rot, scale: 1 });
  return out;
}

/** A model's meshes merged into one geometry in its root's frame, each part painted its material's colour. */
function mergeModel(root: THREE.Object3D): THREE.BufferGeometry | null {
  const saved = root.position.clone();
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    let g = mesh.geometry.clone();
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
    if (g.index) g = g.toNonIndexed();
    g.applyMatrix4(mesh.matrixWorld);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const n = g.getAttribute('position').count;
    const c = mat?.color ?? new THREE.Color(0xcccccc);
    const e = mat?.emissive && (mat.emissiveIntensity ?? 0) > 0 ? mat.emissive : null;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cols.set([Math.min(1, c.r + (e ? e.r * 0.3 : 0)), Math.min(1, c.g + (e ? e.g * 0.3 : 0)), Math.min(1, c.b + (e ? e.b * 0.3 : 0))], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  });
  root.position.copy(saved);
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** The placed models, loaded from `urls` (the first file holding a kind wins): resolves to their group. */
export async function loadIslandModels(urls: readonly string[], placements: readonly LandmarkPlacement[]): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'island-models';
  if (placements.length === 0) return group;
  const kinds = new Set(placements.map((p) => p.kind));
  const loader = new GLTFLoader();
  const gltfs = await Promise.all(urls.map((u) => loader.loadAsync(u).catch(() => null)));
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  mat.name = 'curbside-island-models';
  addWorldLight(mat);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const kind of kinds) {
    let root: THREE.Object3D | undefined;
    for (const g of gltfs) {
      root = g?.scene.children.find((c) => c.name === kind);
      if (root) break;
    }
    if (!root) continue;
    const geo = mergeModel(root);
    if (!geo) continue;
    const list = placements.filter((p) => p.kind === kind);
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.name = `island-model-${kind}`;
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.heading);
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.scale, p.scale, p.scale));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
