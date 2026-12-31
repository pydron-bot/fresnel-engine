/**
 * The original's dressing models for a map (`world/islandDressing.ts`): the moored boats (`island.glb`'s cruiser or
 * skiff, whichever fits the berth), the lighthouse turned to face the island, the firehouse on its lot's front and the
 * POLICE sign over the station's door (`props.glb`). Placed as the original places them (pure: tests pin it), drawn
 * instanced, one draw per model, in the models' own paints.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addWorldLight, pointInPolygon, type CityMapFile } from '../../../src/kits/urban/index';
import type { CollisionWorld } from '../../../src/index';
import { inSteps, type Rest, type Steps } from '../../../src/core/steps';
import { ruralRoad, type RoadGraph } from './roadGraph';

/** A model placed. */
export interface LandmarkPlacement { kind: string; x: number; z: number; y: number; heading: number; scale: number }

/** Solid collision box for a closed-road jersey barrier row. */
export interface BarrierSolid { x: number; z: number; halfWidth: number; halfDepth: number; heading: number }

/** 1:1 original `islandDressing.ts` / `lowKey.ts` barrier constants. The model itself is 4 m long: each overlaps the next. */
const ROAD_BARRIER_LEN = 3.2;
const ROAD_BARRIER_MODEL = 4;
const ROAD_END_OVER = 2;
const ROAD_END_BACK = 6;
const ROAD_SHUT_OUT = 2.2;

/**
 * 1:1 port of original `lowKey.ts` (`roadEnds`) + `islandDressing.ts` (road barriers):
 * places a row of `road_barrier_long` jersey barriers and 5 `traffic_barrel`s across every
 * closed/pedestrian road junction end (e.g. Northridge's closed north road) and marked dead ends.
 * The row reaches over a country road's shoulders and from kerb to kerb of a street, whose pavements stay open; it is
 * solid as far as it is drawn, so there is no driving through its ends. The barrels before it are street furniture a
 * car knocks flying (`closedRoadBarrels`).
 */
export function planClosedRoadBarriers(graph: RoadGraph): { placements: LandmarkPlacement[]; solids: BarrierSolid[] } {
  const placements: LandmarkPlacement[] = [];
  const solids: BarrierSolid[] = [];
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  const addBar = (e: number, s: number, ab: boolean, over: number) => {
    const E = graph.edges[e];
    graph.centre(e, Math.max(0, Math.min(E.length, s)), P);
    const heading = ab ? Math.atan2(P.tx, P.tz) : Math.atan2(-P.tx, -P.tz);
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const width = E.width + 2 * (over - ROAD_END_OVER);
    const n = Math.max(1, ruralRoad(E.kind) || E.kind === 'causeway' ? Math.ceil((width + 4) / ROAD_BARRIER_LEN) : Math.round((width - ROAD_BARRIER_MODEL + ROAD_BARRIER_LEN) / ROAD_BARRIER_LEN));
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * ROAD_BARRIER_LEN;
      placements.push({ kind: 'road_barrier_long', x: P.x + fz * off, z: P.z - fx * off, y: 0, heading, scale: 1 });
    }
    for (let k = 0; k < 5; k++) {
      const off = (k - 2) * (Math.max(4, width) / 5);
      placements.push({ kind: 'traffic_barrel', x: P.x - fx * 1.6 + fz * off, z: P.z - fz * 1.6 - fx * off, y: 0, heading: ((k * 1.7 + e) % 6.28), scale: 1 });
    }
    solids.push({ x: P.x, z: P.z, halfWidth: ((n - 1) * ROAD_BARRIER_LEN + ROAD_BARRIER_MODEL) / 2, halfDepth: 0.35, heading });
  };
  for (let n = 0; n < graph.nodes.length; n++) {
    const N = graph.nodes[n] as { barrier?: boolean; linked?: boolean; edges: number[]; radius: number };
    if (!N.barrier || N.linked || N.edges.length !== 1) continue;
    const e = N.edges[0];
    const E = graph.edges[e];
    if (E.a === E.b) continue;
    addBar(e, E.b === n ? E.length - ROAD_END_BACK : ROAD_END_BACK, E.b === n, ROAD_END_OVER);
  }
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.access === 'open') continue;
    const na = graph.nodes[E.a];
    const nb = graph.nodes[E.b];
    const sa = na.edges.length > 1 ? na.radius + 3.2 + ROAD_SHUT_OUT : -1;
    const sb = nb.edges.length > 1 ? E.length - nb.radius - 3.2 - ROAD_SHUT_OUT : Infinity;
    if (sa >= sb) addBar(e, E.length / 2, true, 0);
    else {
      if (sa >= 0) addBar(e, sa, true, 0);
      if (sb < Infinity) addBar(e, sb, false, 0);
    }
  }
  return { placements, solids };
}

/** The barrels before the barriers, as props of the map. */
export const closedRoadBarrels = (graph: RoadGraph): LandmarkPlacement[] => planClosedRoadBarriers(graph).placements.filter((p) => p.kind === 'traffic_barrel');

/** The barriers' solid boxes, square to their roads. */
export function addBarrierSolids(collision: CollisionWorld, solids: readonly BarrierSolid[]): void {
  solids.forEach((b, i) => collision.addOrientedBox(`road-barrier-${i}`, b.x, b.z, 2 * b.halfWidth, 2 * b.halfDepth, b.heading, 'prop', 1.4));
}

/** 1:1 original `propBatch.ts:642-649` buoy bob & swell rock at world `(x, z)` and time `t` (s). */
export function buoyBobState(x: number, z: number, t: number): { dy: number; rock: number } {
  const bp = x * 0.13 + z * 0.11;
  const rock = Math.sin(t * 1.3 + bp) * 0.09 + Math.sin(t * 2.1 + bp * 1.7) * 0.04;
  const dy = 0.07 * Math.sin(t * 1.7 + bp * 1.3) - 0.03 - Math.abs(rock) * 0.2;
  return { dy, rock };
}

const _buoyMat = new THREE.Matrix4();
const _buoyQuat = new THREE.Quaternion();
const _buoyTilt = new THREE.Quaternion();
const _buoyPos = new THREE.Vector3();
const _buoyScale = new THREE.Vector3();
const _buoyUp = new THREE.Vector3(0, 1, 0);
const _buoySwellAxis = new THREE.Vector3(0.8, 0, -0.6).normalize();

/** Animate the instanced buoy mesh in-place (0 extra draws, <0.01 ms CPU). */
export function updateBuoyInstances(mesh: THREE.InstancedMesh, placements: readonly LandmarkPlacement[], t: number): void {
  const n = Math.min(mesh.count, placements.length);
  for (let i = 0; i < n; i++) {
    const p = placements[i];
    const { dy, rock } = buoyBobState(p.x, p.z, t);
    _buoyQuat.setFromAxisAngle(_buoyUp, p.heading);
    _buoyTilt.setFromAxisAngle(_buoySwellAxis, rock);
    _buoyQuat.premultiply(_buoyTilt);
    _buoyMat.compose(_buoyPos.set(p.x, p.y + dy, p.z), _buoyQuat, _buoyScale.set(p.scale, p.scale, p.scale));
    mesh.setMatrixAt(i, _buoyMat);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/** What floats among the placements: hulls at their moorings and buoys, by their size at the water. */
export interface Afloat { x: number; z: number; yaw: number; length: number; beam: number; kind: 'hull' | 'float' }
export function floatersOf(placements: readonly LandmarkPlacement[]): Afloat[] {
  return placements.flatMap(({ kind, x, z, heading, scale }): Afloat[] => {
    if (kind === 'buoy') return [{ x, z, yaw: heading, length: 1.3, beam: 1.3, kind: 'float' }];
    if (kind !== 'boat_cruiser' && kind !== 'boat_skiff') return [];
    const [hx, hz] = HULL[kind];
    return [{ x, z, yaw: heading, length: hz * 2 * scale, beam: hx * 2 * scale, kind: 'hull' }];
  });
}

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
export function planIslandLandmarks(map: CityMapFile, graph: RoadGraph | null = null): LandmarkPlacement[] {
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
  // A span-wire signal head over every signalled lane (`islandDressing.ts` signalHead, `graphSignals.ts`).
  if (graph) {
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    for (let n = 0; n < graph.nodes.length; n++) {
      const N = graph.nodes[n];
      if (!N.signal || N.edges.length < 3) continue;
      for (const e of N.edges) {
        const lane = graph.edges[e].b === n ? e * 2 : e * 2 + 1;
        if (!graph.drivable(lane)) continue;
        graph.lanePose(lane, graph.laneEnd(lane) - 1, graph.edges[e].width / 4, P);
        out.push({ kind: 'traffic_signal_island', x: P.x, z: P.z, y: 0, heading: Math.atan2(-P.tx, -P.tz), scale: 1 });
      }
    }
  }
  return out;
}

/** Smooth coincident-position normals + subtle stone strata/crevice shading on low-poly rock/tunnel meshes. */
function softenRockGeometry(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const acc = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 50)},${Math.round(pos.getY(i) * 50)},${Math.round(pos.getZ(i) * 50)}`;
    const prev = acc.get(k);
    if (prev) {
      prev[0] += nrm.getX(i);
      prev[1] += nrm.getY(i);
      prev[2] += nrm.getZ(i);
    } else {
      acc.set(k, [nrm.getX(i), nrm.getY(i), nrm.getZ(i)]);
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.round(x * 50)},${Math.round(y * 50)},${Math.round(z * 50)}`;
    const sum = acc.get(k)!;
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    const nx = sum[0] / len, ny = sum[1] / len, nz = sum[2] / len;
    nrm.setXYZ(i, nx, ny, nz);
    // Subtle weathered horizontal granite strata & dark ground-contact crevice shading.
    const strata = 0.86 + 0.14 * Math.sin(y * 2.7 + x * 0.35 + z * 0.25);
    const foot = Math.min(1, Math.max(0.68, 0.68 + Math.max(0, y) * 0.08));
    const moss = 0.90 + 0.10 * Math.max(0, ny);
    const shade = strata * foot * moss;
    col.setXYZ(i, col.getX(i) * shade, col.getY(i) * shade, col.getZ(i) * shade);
  }
  nrm.needsUpdate = true;
  col.needsUpdate = true;
}

/** A model's meshes merged into one geometry in its root's frame, each part painted its material's colour. */
function mergeModel(root: THREE.Object3D, smoothRock = false): THREE.BufferGeometry | null {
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
  if (merged && smoothRock) softenRockGeometry(merged);
  return merged;
}

/** The placed models, loaded from `urls` (the first file holding a kind wins): resolves to their group. */
export async function loadIslandModels(urls: readonly string[], placements: readonly LandmarkPlacement[], rest?: Rest, sequential = false): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = 'island-models';
  if (placements.length === 0) return group;
  const kinds = new Set(placements.map((p) => p.kind));
  const loader = new GLTFLoader();
  const gltfs = sequential
    ? await (async () => {
        const list: Array<{ scene: THREE.Object3D } | null> = [];
        for (const u of urls) list.push(await loader.loadAsync(u).catch(() => null));
        return list;
      })()
    : await Promise.all(urls.map((u) => loader.loadAsync(u).catch(() => null)));
  await inSteps(place(group, kinds, gltfs, placements), rest);
  return group;
}

function* place(group: THREE.Group, kinds: ReadonlySet<string>, gltfs: ReadonlyArray<{ scene: THREE.Object3D } | null>, placements: readonly LandmarkPlacement[]): Steps<void> {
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
    const geo = mergeModel(root, /^(mine_entrance|tunnel_portal|crag|rock_)/.test(kind));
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
    mesh.receiveShadow = true;
    // Buoys lie all round the island, so one of them is always near enough to draw them all; nothing takes their shadow.
    mesh.castShadow = kind !== 'buoy';
    group.add(mesh);
    yield `models: ${kind}`;
  }
}

/** A model placed with its own scales (across x, up, along z). */
export interface ScaledPlacement { kind: string; x: number; z: number; y: number; heading: number; sx: number; sy: number; sz: number }

/** The first model named `kind` in the files, merged in its own paints (null if none has it). */
export function modelGeometry(gltfs: ReadonlyArray<{ scene: THREE.Object3D } | null>, kind: string): THREE.BufferGeometry | null {
  for (const g of gltfs) {
    const root = g?.scene.children.find((c) => c.name === kind);
    if (root) return mergeModel(root);
  }
  return null;
}

/**
 * Many models (the forest, the mountains' foot) drawn near a focus only: one instanced mesh per kind, refilled with
 * the pieces within `radius` of the focus whenever it has moved a few metres. Draws only the kinds in reach. `shape`
 * may finish a model's geometry before it is drawn.
 */
export class NearModels {
  readonly group = new THREE.Group();
  private readonly kinds: Array<{ mesh: THREE.InstancedMesh; items: ScaledPlacement[]; cells: Map<number, number[]> }> = [];
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private static readonly CELL = 64;

  private constructor(private readonly radius: number) {
    this.group.name = 'island-near-models';
  }

  /** From the models in `gltfs`, a kind in each step. */
  static *build(gltfs: ReadonlyArray<{ scene: THREE.Object3D } | null>, items: readonly ScaledPlacement[], radius: number, material: THREE.Material, castShadow: boolean, cap = 2048, shape: (g: THREE.BufferGeometry, kind: string) => THREE.BufferGeometry = (g) => g): Steps<NearModels> {
    const near = new NearModels(radius);
    const byKind = new Map<string, ScaledPlacement[]>();
    for (const p of items) {
      let l = byKind.get(p.kind);
      if (!l) byKind.set(p.kind, (l = []));
      l.push(p);
    }
    for (const [kind, list] of byKind) {
      const model = modelGeometry(gltfs, kind);
      if (!model) continue;
      const geo = shape(model, kind);
      if (geo !== model) model.dispose();
      const cells = new Map<number, number[]>();
      list.forEach((p, i) => {
        const k = Math.floor(p.x / NearModels.CELL) * 8192 + Math.floor(p.z / NearModels.CELL);
        let c = cells.get(k);
        if (!c) cells.set(k, (c = []));
        c.push(i);
      });
      const mesh = new THREE.InstancedMesh(geo, material, Math.min(cap, list.length));
      mesh.name = `island-near-${kind}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      near.group.add(mesh);
      near.kinds.push({ mesh, items: list, cells });
      yield 'models: the woods';
    }
    return near;
  }

  /** Refill around (x, z) if it has moved 8 m or more since the last. */
  update(x: number, z: number): void {
    if (Math.abs(x - this.lastX) < 8 && Math.abs(z - this.lastZ) < 8) return;
    this.lastX = x;
    this.lastZ = z;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p3 = new THREE.Vector3(), s3 = new THREE.Vector3();
    const R = this.radius, R2 = R * R, C = NearModels.CELL;
    for (const k of this.kinds) {
      let n = 0;
      const cap = k.mesh.instanceMatrix.count;
      for (let cx = Math.floor((x - R) / C); cx <= Math.floor((x + R) / C); cx++) {
        for (let cz = Math.floor((z - R) / C); cz <= Math.floor((z + R) / C); cz++) {
          for (const i of k.cells.get(cx * 8192 + cz) ?? []) {
            const p = k.items[i];
            if ((p.x - x) ** 2 + (p.z - z) ** 2 > R2 || n >= cap) continue;
            q.setFromAxisAngle(up, p.heading);
            m.compose(p3.set(p.x, p.y, p.z), q, s3.set(p.sx, p.sy, p.sz));
            k.mesh.setMatrixAt(n++, m);
          }
        }
      }
      k.mesh.count = n;
      k.mesh.visible = n > 0;
      k.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const k of this.kinds) k.mesh.geometry.dispose();
  }
}
