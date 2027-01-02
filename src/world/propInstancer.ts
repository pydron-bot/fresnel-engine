/**
 * High-Density GPU Prop Batcher (`PropInstancer`) for Fresnel Engine:
 *  - Renders thousands of placed world props (7,788+ on a full 1 km city map) in ~10 instanced draw calls
 *  - Supports streetlamps (night-dimmed emissive bulbs), tall/round/palm trees, hedges & flowering shrubs,
 *    and rich urban street furniture (hydrants, benches, dumpsters, food carts, vending machines, ATMs, etc.)
 *  - Automatically registers solid tree trunks into `CollisionWorld`
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { allAtOnce, inSteps, type Rest, type Steps } from '../core/steps';
import { PED_ONLY_TAG, type CollisionWorld } from '../physics/collision';
import type { MapPropDef } from './mapTypes';
import { createBarkPbrMaps, createFoliagePbrMaps, createUrbanMetalPbrMaps } from './urbanTextures';
import { POST_HALF } from './poles';
import { addPowerCut } from './worldLight';
import type { KnockProps } from '../vfx/knockFx';
import { FreeRanges } from './freeRanges';
import { IndexBatch } from './indexBatch';
import { textureContext } from '../core/paper';
import { pictureLoader } from '../core/pictureLoader';

const FOLIAGE_PROP_KINDS = new Set([
  'tree_tall', 'tree_round', 'palm', 'flame_tree', 'shrub', 'shrub_flower', 'hedge', 'potted_plant',
]);

// Exclude 3,066 streetlamps (-294k shadow tris!) & tiny street furniture from directional shadow pass!
const SHADOW_PROP_KINDS = new Set([
  'tree_tall', 'tree_round', 'palm', 'flame_tree', 'bus_shelter',
  'food_cart_coffee', 'food_cart_hotdog', 'fruit_stand',
  'vending_machine', 'atm', 'traffic_light',
  // Stunt ramps, kickers and the pier jump (big solid wedges: the original's cast shadows).
  'ramp', 'kicker', 'pier_ramp',
]);

function mergePropRootToVertexColoredGeo(root: THREE.Object3D): THREE.BufferGeometry | null {
  const saved = root.position.clone();
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const toRoot = new THREE.Matrix4();
  const parts: THREE.BufferGeometry[] = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    if (!mat) return;
    toRoot.multiplyMatrices(invRoot, mesh.matrixWorld);

    let g = mesh.geometry.clone();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    if (g.index) g = g.toNonIndexed();
    g.applyMatrix4(toRoot);
    if (!g.getAttribute('normal')) g.computeVertexNormals();

    const n = g.getAttribute('position').count;
    const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const nrmAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    // Box-projected local UVs so every GLB street prop & tree receives crisp PBR texture detail!
    const uvs = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const px = posAttr.getX(i), py = posAttr.getY(i), pz = posAttr.getZ(i);
      const ax = Math.abs(nrmAttr.getX(i)), ay = Math.abs(nrmAttr.getY(i)), az = Math.abs(nrmAttr.getZ(i));
      if (ay >= ax && ay >= az) {
        uvs[i * 2] = px * 0.75; uvs[i * 2 + 1] = pz * 0.75;
      } else if (ax >= az) {
        uvs[i * 2] = pz * 0.75; uvs[i * 2 + 1] = py * 0.75;
      } else {
        uvs[i * 2] = px * 0.75; uvs[i * 2 + 1] = py * 0.75;
      }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

    const cols = new Float32Array(n * 3);
    const c = mat.color ?? new THREE.Color(0x94a3b8);
    // Slightly brighten emissive prop lenses (lamps, vending screens) in vertex color
    const boost = mat.emissiveIntensity && mat.emissiveIntensity > 0.4 ? 1.35 : 1.0;
    for (let i = 0; i < n; i++) {
      cols[i * 3] = Math.min(1, c.r * boost);
      cols[i * 3 + 1] = Math.min(1, c.g * boost);
      cols[i * 3 + 2] = Math.min(1, c.b * boost);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  });

  root.position.copy(saved);
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

interface BoxSpec { w: number; h: number; d: number; y: number; hex: number; glowHex?: number; }

/** Spare instances per GLB batch for this frame's flying / toppled copies (`beginDynamic` … `endDynamic`). */
export const DYNAMIC_SPARE = 48;

/** The largest model {@link PropInstancer.setMerged} merges, vertices: a big one is worth its own draw and its coarser model. */
const MERGE_VERTICES = 900;

export interface PropInstancerOptions {
  /**
   * Kinds a car knocks flying (v6.6.0, original `systems/knockables.ts`): their colliders are tagged `PED_ONLY_TAG`,
   * so people still bump into them but cars go through (the game's `Knockables` decides what flies).
   */
  knockable?: (kind: string) => boolean;
  /**
   * Draw the GLB models in their own paints, matte (no detail maps, no metal) and at each prop's `scale`, as the
   * Curbside original does (default false: the engine's textured look, unit scale).
   */
  modelPaints?: boolean;
  /** Kinds something else draws (a foliage system): their colliders and places in the list stay, their models don't. */
  drawnElsewhere?: (kind: string) => boolean;
}

export interface NearFurnitureOptions {
  /** URL of the geometry-only GLB with named prop meshes matching `props.glb` kinds. */
  glbUrl: string;
  /** Shared atlas URLs: sRGB albedo, linear tangent normal, linear ORM (R=AO, G=rough, B=metal), sRGB emissive. */
  albedoUrl: string;
  normalUrl: string;
  ormUrl: string;
  emissiveUrl: string;
  /** Distance (m) within which placed props seamlessly swap to the detailed model. */
  radius: number;
  /** Keep no copy of the pictures in memory once they are on the GPU: see `pictureLoader`'s `once` (default false). */
  once?: boolean;
  /** Optional max texture edge length (e.g. `512` on phone) to downscale the atlas into releasable `DataTexture`s. */
  maxAtlasSize?: number;
}

interface NearBatch {
  kind: string;
  mesh: THREE.InstancedMesh;
  parent: GlbBatch;
  capacity: number;
  vis: number;
  dyn: number;
  lastDyn: number;
  fullDirty: boolean;
  mask: Uint8Array;
}

interface GlbBatch {
  kind: string;
  mesh: THREE.InstancedMesh;
  /** Packed [x, y, z, heading, scale] per placed instance for fast zero-GC distance culling! */
  data: Float32Array;
  total: number;
  defaultCastShadow: boolean;
  /** 1 for a placed instance knocked over / down (not drawn where it stood). */
  hidden: Uint8Array;
  /** Instances drawn by the culling (the dynamic copies go after them). */
  vis: number;
  /** Dynamic copies this frame and last. */
  dyn: number;
  lastDyn: number;
  /** The culling rewrote the whole buffer this frame (no update range for the dynamic tail). */
  fullDirty: boolean;
  /** Where each placed instance's vertices stand in the merged mesh ({@link PropInstancer.setMerged}), -1: they don't. */
  slots: Int32Array;
}
interface CylSpec { rt: number; rb: number; h: number; y: number; hex: number; }

const BOX_PROPS: Record<string, BoxSpec> = {
  bench:            { w: 1.85, h: 0.55, d: 0.62, y: 0.42, hex: 0x7c4f2b },
  dumpster:         { w: 2.15, h: 1.35, d: 1.35, y: 0.68, hex: 0x2f5e42 },
  vending_machine:  { w: 1.12, h: 1.95, d: 0.82, y: 0.98, hex: 0xd9383a, glowHex: 0x7fd8ff },
  atm:              { w: 0.92, h: 1.85, d: 0.72, y: 0.92, hex: 0x1e3a5f, glowHex: 0x38e8ff },
  food_cart_coffee: { w: 1.95, h: 1.45, d: 1.15, y: 0.74, hex: 0x8b4513, glowHex: 0xffc66e },
  food_cart_hotdog: { w: 1.95, h: 1.45, d: 1.15, y: 0.74, hex: 0xd97706, glowHex: 0xffd166 },
  fruit_stand:      { w: 2.45, h: 1.35, d: 1.25, y: 0.68, hex: 0x2f855a, glowHex: 0xf6c478 },
  mailbox:          { w: 0.52, h: 1.18, d: 0.52, y: 0.59, hex: 0x1d4ed8 },
  newspaper_box:    { w: 0.58, h: 1.08, d: 0.48, y: 0.54, hex: 0xd97706 },
  planter:          { w: 1.45, h: 0.62, d: 1.45, y: 0.31, hex: 0x8b7e74 },
  recycling_bin:    { w: 0.68, h: 1.05, d: 0.68, y: 0.52, hex: 0x2563eb },
  cafe_table:       { w: 1.15, h: 0.82, d: 1.15, y: 0.41, hex: 0xd4c5b2 },
  bike_rack:        { w: 2.1,  h: 0.72, d: 0.45, y: 0.36, hex: 0x94a3b8 },
  shopping_cart:    { w: 0.62, h: 0.95, d: 0.98, y: 0.48, hex: 0xcbd5e1 },
  milk_crates:      { w: 0.65, h: 0.58, d: 0.65, y: 0.29, hex: 0x0284c7 },
  cardboard_boxes:  { w: 0.85, h: 0.62, d: 0.75, y: 0.31, hex: 0xb08968 },
  old_sofa:         { w: 1.95, h: 0.82, d: 0.92, y: 0.41, hex: 0x6b4f4f },
  mattress:         { w: 1.85, h: 0.26, d: 1.15, y: 0.13, hex: 0xd6d3d1 },
  old_fridge:       { w: 0.85, h: 1.72, d: 0.78, y: 0.86, hex: 0xdbe4ef },
  loose_litter:     { w: 0.55, h: 0.08, d: 0.45, y: 0.04, hex: 0x9ca3af },
};

const CYL_PROPS: Record<string, CylSpec> = {
  hydrant:       { rt: 0.16, rb: 0.20, h: 0.84, y: 0.42, hex: 0xdc2626 },
  trash_bin:     { rt: 0.30, rb: 0.26, h: 0.94, y: 0.47, hex: 0x334155 },
  parking_meter: { rt: 0.09, rb: 0.10, h: 1.38, y: 0.69, hex: 0x64748b },
  bollard:       { rt: 0.13, rb: 0.15, h: 0.92, y: 0.46, hex: 0xeab308 },
  trash_bags:    { rt: 0.34, rb: 0.42, h: 0.58, y: 0.29, hex: 0x1e293b },
  tyres:         { rt: 0.38, rb: 0.38, h: 0.48, y: 0.24, hex: 0x18181b },
};

export class PropInstancer implements KnockProps {
  readonly group = new THREE.Group();
  readonly fallbackGroup = new THREE.Group();
  readonly glbGroup = new THREE.Group();
  readonly lampPositions: { x: number; z: number; heading: number }[] = [];
  readonly totalPlaced!: number;
  readonly lampCount!: number;
  readonly treeCount!: number;
  glbKindsLoaded = 0;

  private readonly sourceProps: readonly MapPropDef[];
  private readonly heightAtFn: (x: number, z: number) => number;
  private lampBulbMat!: THREE.MeshStandardNodeMaterial;
  private lampBulbMesh: THREE.InstancedMesh | null = null;
  private glowPropMat!: THREE.MeshStandardNodeMaterial;
  private glowPropMesh: THREE.InstancedMesh | null = null;
  private glowPropEntries: { kind: string; x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }[] = [];
  private readonly glbBatches: GlbBatch[] = [];
  private readonly batchByKind = new Map<string, GlbBatch>();
  private readonly nearBatches: NearBatch[] = [];
  private readonly nearByKind = new Map<string, NearBatch>();
  private nearMat: THREE.MeshStandardNodeMaterial | null = null;
  private nearRadius = 0;
  private nearEnterR2 = -1;
  private lastNearX = Number.NaN;
  private lastNearZ = Number.NaN;
  private nearNight = 0;
  private nearVisibleCount = 0;
  /** Per source prop: its GLB batch and index in it (after `upgradeFromGlb`). */
  private propBatch: (GlbBatch | null)[] = [];
  private propLocal = new Int32Array(0);
  /** Per source prop: its lamp bulb's instance (streetlamps), else -1. */
  private readonly lampBulbIndex: Int32Array;
  private readonly bulbDummy = new THREE.Object3D();
  private readonly cullDummy = new THREE.Object3D();
  private lastCullX = Number.NaN;
  private lastCullZ = Number.NaN;
  private lastCullR = -1;
  private allowPropShadows = true;
  private readonly modelPaints: boolean;
  private readonly elsewhere: (kind: string) => boolean;
  /** The street furniture's shared material: the kinds {@link setMerged} draws together. */
  private furnitureMat: THREE.MeshStandardNodeMaterial | null = null;
  private mergedOn = false;
  private merged: IndexBatch | null = null;
  private mergedSpheres: Float32Array = new Float32Array(0);
  private mergedRanges: Uint32Array = new Uint32Array(0);
  private mergedReach = 0;
  /** The vertices of {@link merged} nobody stands in. */
  private mergedFree = new FreeRanges(0);
  /** The radius {@link merged} has room for. */
  private mergedRadius = 0;

  constructor(scene: THREE.Scene, props: readonly MapPropDef[], collisionWorld?: CollisionWorld, heightAt?: (x: number, z: number) => number, opts?: PropInstancerOptions);
  constructor(
    scene: THREE.Scene,
    props: readonly MapPropDef[],
    collisionWorld?: CollisionWorld,
    heightAt: (x: number, z: number) => number = () => 0,
    opts: PropInstancerOptions = {},
    later = false,
  ) {
    this.sourceProps = props;
    this.modelPaints = opts.modelPaints ?? false;
    this.elsewhere = opts.drawnElsewhere ?? (() => false);
    this.lampBulbIndex = new Int32Array(props.length).fill(-1);
    this.heightAtFn = heightAt;
    if (!later) allAtOnce(this.place(scene, collisionWorld, opts));
  }

  /** `new PropInstancer` in small steps: whole when the last one is done, and in `scene` by then. */
  static *build(...of: ConstructorParameters<typeof PropInstancer>): Steps<PropInstancer> {
    const [scene, props, collisionWorld, heightAt, opts = {}] = of;
    const Later = PropInstancer as unknown as new (...a: unknown[]) => PropInstancer;
    const placed = new Later(scene, props, collisionWorld, heightAt, opts, true);
    yield* placed.place(scene, collisionWorld, opts);
    return placed;
  }

  private *place(scene: THREE.Scene, collisionWorld: CollisionWorld | undefined, opts: PropInstancerOptions): Steps<void> {
    const { sourceProps: props, elsewhere, heightAtFn: heightAt } = this;
    const made = this as { -readonly [K in keyof this]: this[K] };
    const knockable = opts.knockable ?? (() => false);
    /** A knockable's collider: solid to people only (cars knock it flying). */
    const tagFor = (kind: string, tag: string) => (knockable(kind) ? PED_ONLY_TAG : tag);
    this.group.add(this.fallbackGroup, this.glbGroup);
    const lamps: MapPropDef[] = [];
    const tallTrees: MapPropDef[] = [];
    const roundTrees: MapPropDef[] = [];
    const palms: MapPropDef[] = [];
    const shrubs: { p: MapPropDef; hex: number; sx: number; sy: number; sz: number }[] = [];
    const boxes: { p: MapPropDef; s: BoxSpec }[] = [];
    const cyls: { p: MapPropDef; s: CylSpec }[] = [];
    const glows: { kind: string; x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; hex: number }[] = [];

    for (let i = 0; i < props.length; i++) {
      if (i % 1500 === 1499) yield 'street furniture: what stands where';
      const p = props[i];
      if (p.kind === 'streetlamp') {
        this.lampBulbIndex[i] = lamps.length;
        lamps.push(p);
        // v6.6.0, 1:1 original `finishIsland`: a lamp post is a POST_HALF box (it snaps under a fast car: `Poles`).
        collisionWorld?.addBox(`plamp-${i}`, p.x - POST_HALF, p.z - POST_HALF, p.x + POST_HALF, p.z + POST_HALF, 'prop', 6);
      } else if (p.kind === 'power_pole' || p.kind === 'power_pole_transformer') {
        // Wired posts stay upright. Match the island planner's 25 cm half-width at the trunk only.
        const scale = this.modelPaints ? (p.scale ?? 1) : 1;
        const h = 9.24 * scale;
        collisionWorld?.addCircle(`ppower-${i}`, p.x, p.z, 0.25 * scale, 'prop', h);
        cyls.push({ p, s: { rt: 0.16 * scale, rb: 0.16 * scale, h, y: h / 2, hex: 0x6d4832 } });
      } else if (p.kind === 'traffic_light') {
        collisionWorld?.addCircle(`ptlight-${i}`, p.x, p.z, 0.28, 'prop', 6);
      } else if (p.kind === 'bus_shelter') {
        collisionWorld?.addOrientedBox(`pbus-${i}`, p.x, p.z, 3.2, 1.4, p.heading ?? 0, 'prop', 2.8);
      } else if (p.kind === 'tree_tall') {
        if (!elsewhere(p.kind)) tallTrees.push(p);
        collisionWorld?.addCircle(`ptree-${i}`, p.x, p.z, 0.48, 'tree', 7);
      } else if (p.kind === 'tree_round' || p.kind === 'flame_tree') {
        // 6.8.0: a flame tree (Low Key's poinciana: props.glb `flame_tree`) stands in for a round tree until the models load.
        if (!elsewhere(p.kind)) roundTrees.push(p);
        collisionWorld?.addCircle(`ptree-${i}`, p.x, p.z, 0.48, 'tree', 6);
      } else if (p.kind === 'palm') {
        if (!elsewhere(p.kind)) palms.push(p);
        collisionWorld?.addCircle(`ptree-${i}`, p.x, p.z, 0.44, 'tree', 8);
      } else if (p.kind === 'shrub' || p.kind === 'shrub_flower' || p.kind === 'hedge' || p.kind === 'potted_plant') {
        const hex = p.kind === 'shrub_flower' ? 0xd946ef : p.kind === 'hedge' ? 0x2d6a3e : 0x3b7a48;
        const sx = p.kind === 'hedge' ? 1.8 : p.kind === 'potted_plant' ? 0.52 : 0.95;
        const sy = p.kind === 'hedge' ? 0.95 : p.kind === 'potted_plant' ? 0.85 : 0.78;
        const sz = p.kind === 'hedge' ? 0.85 : sx;
        if (!elsewhere(p.kind)) shrubs.push({ p, hex, sx, sy, sz });
        if (p.kind === 'hedge') {
          collisionWorld?.addOrientedBox(`phedge-${i}`, p.x, p.z, sx, sz, p.heading ?? 0, 'prop', sy);
        } else if (p.kind === 'potted_plant') {
          collisionWorld?.addCircle(`ppot-${i}`, p.x, p.z, 0.34, tagFor(p.kind, 'prop'), sy);
        }
      } else if (BOX_PROPS[p.kind]) {
        const s = BOX_PROPS[p.kind];
        boxes.push({ p, s });
        // Register solid OBB colliders for all bulky sidewalk furniture (skip tiny ground clutter!)
        if (p.kind !== 'loose_litter' && p.kind !== 'mattress' && p.kind !== 'milk_crates' && p.kind !== 'cardboard_boxes') {
          collisionWorld?.addOrientedBox(`pbox-${i}`, p.x, p.z, s.w * 0.92, s.d * 0.92, p.heading ?? 0, tagFor(p.kind, 'prop'), s.h);
        }
        if (s.glowHex) {
          glows.push({
            kind: p.kind,
            x: p.x,
            y: heightAt(p.x, p.z) + s.h + 0.16,
            z: p.z,
            sx: s.w * 0.72,
            sy: 0.24,
            sz: s.d * 0.72,
            rot: p.heading ?? 0,
            hex: s.glowHex,
          });
        }
      } else if (CYL_PROPS[p.kind]) {
        const s = CYL_PROPS[p.kind];
        cyls.push({ p, s });
        if (p.kind !== 'trash_bags') {
          collisionWorld?.addCircle(`pcyl-${i}`, p.x, p.z, Math.max(0.18, s.rb), tagFor(p.kind, 'prop'), s.h);
        }
      }
    }

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    const barkMaps = createBarkPbrMaps(128);
    const foliageMaps = createFoliagePbrMaps(128);
    const metalMaps = createUrbanMetalPbrMaps(128);

    yield 'street furniture: what stands where';
    // 1. Streetlamps (poles + sleek luminaire LED panel aligned to exact props.glb streetlamp_lamp (0, 5.87, +1.85)!)
    this.lampBulbMat = new THREE.MeshStandardNodeMaterial({ color: 0xfff0cc, emissive: 0xffcf7a, emissiveIntensity: 0.0 });
    addPowerCut(this.lampBulbMat);
    if (lamps.length > 0) {
      const poleMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.08, 0.13, 6.0, 6),
        new THREE.MeshStandardNodeMaterial({ color: 0x3b4556, map: metalMaps.map, roughnessMap: metalMaps.roughnessMap, bumpMap: metalMaps.bumpMap, bumpScale: 0.04, roughness: 1.0, metalness: 0.58 }),
        lamps.length,
      );
      const bulbMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.06, 0.78), this.lampBulbMat, lamps.length);
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i];
        const y = heightAt(l.x, l.z);
        const h = l.heading ?? 0;
        dummy.position.set(l.x, y + 3.0, l.z);
        dummy.rotation.set(0, h, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(l.x + Math.sin(h) * 1.85, y + 5.85, l.z + Math.cos(h) * 1.85);
        dummy.rotation.set(0, h, 0);
        dummy.updateMatrix();
        bulbMesh.setMatrixAt(i, dummy.matrix);
      }
      poleMesh.instanceMatrix.needsUpdate = true;
      bulbMesh.instanceMatrix.needsUpdate = true;
      this.fallbackGroup.add(poleMesh);
      this.lampBulbMesh = bulbMesh;
      this.group.add(bulbMesh);
      for (const l of lamps) this.lampPositions.push({ x: l.x, z: l.z, heading: l.heading ?? 0 });
    }

    yield 'street furniture: lamps';
    // 2. Urban Forest Trunks + Conifer / Deciduous / Palm Crowns (PBR bark & leaf clusters!)
    const totalTrees = tallTrees.length + roundTrees.length + palms.length;
    if (totalTrees > 0) {
      const trunkMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.16, 0.28, 1.0, 6),
        new THREE.MeshStandardNodeMaterial({ color: 0x9c7656, map: barkMaps.map, roughnessMap: barkMaps.roughnessMap, bumpMap: barkMaps.bumpMap, bumpScale: 0.09, roughness: 1.0 }),
        totalTrees,
      );
      trunkMesh.castShadow = true;
      let ti = 0;
      const addTrunk = (p: MapPropDef, h: number, tilt = 0) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + h * 0.5, p.z);
        dummy.rotation.set(tilt, p.heading ?? 0, 0);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(ti++, dummy.matrix);
      };
      tallTrees.forEach((p) => addTrunk(p, 3.4));
      roundTrees.forEach((p) => addTrunk(p, 2.8));
      palms.forEach((p) => addTrunk(p, 6.2, 0.09));
      trunkMesh.instanceMatrix.needsUpdate = true;
      this.group.add(trunkMesh);
    }

    yield 'street furniture: trees';
    if (tallTrees.length > 0) {
      const coneMesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.0, 5.4, 7),
        new THREE.MeshStandardNodeMaterial({ color: 0x3b7d48, map: foliageMaps.map, roughnessMap: foliageMaps.roughnessMap, bumpMap: foliageMaps.bumpMap, bumpScale: 0.12, roughness: 1.0 }),
        tallTrees.length,
      );
      coneMesh.castShadow = true;
      tallTrees.forEach((p, i) => {
        const y = heightAt(p.x, p.z);
        const sc = 0.85 + ((i * 37) % 35) * 0.01;
        dummy.position.set(p.x, y + 5.2 * sc, p.z);
        dummy.rotation.set(0, p.heading ?? i, 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        coneMesh.setMatrixAt(i, dummy.matrix);
      });
      coneMesh.instanceMatrix.needsUpdate = true;
      this.group.add(coneMesh);
    }

    if (roundTrees.length + shrubs.length > 0) {
      const count = roundTrees.length + shrubs.length;
      const foliageMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1.0, 1),
        new THREE.MeshStandardNodeMaterial({ color: 0xffffff, map: foliageMaps.map, roughnessMap: foliageMaps.roughnessMap, bumpMap: foliageMaps.bumpMap, bumpScale: 0.12, roughness: 1.0 }),
        count,
      );
      foliageMesh.castShadow = true;
      let idx = 0;
      roundTrees.forEach((p, i) => {
        const y = heightAt(p.x, p.z);
        const sc = 1.9 + ((i * 29) % 30) * 0.025;
        dummy.position.set(p.x, y + 4.3, p.z);
        dummy.rotation.set(0, i, 0);
        dummy.scale.set(sc, sc * 0.85, sc);
        dummy.updateMatrix();
        foliageMesh.setMatrixAt(idx, dummy.matrix);
        col.setHex(i % 3 === 0 ? 0x3a7d44 : i % 3 === 1 ? 0x4d8b46 : 0x2f6e3f);
        foliageMesh.setColorAt(idx, col);
        idx++;
      });
      shrubs.forEach((s) => {
        const y = heightAt(s.p.x, s.p.z);
        dummy.position.set(s.p.x, y + s.sy * 0.45, s.p.z);
        dummy.rotation.set(0, s.p.heading ?? 0, 0);
        dummy.scale.set(s.sx * 0.65, s.sy * 0.6, s.sz * 0.65);
        dummy.updateMatrix();
        foliageMesh.setMatrixAt(idx, dummy.matrix);
        col.setHex(s.hex);
        foliageMesh.setColorAt(idx, col);
        idx++;
      });
      foliageMesh.instanceMatrix.needsUpdate = true;
      if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
      this.group.add(foliageMesh);
    }

    yield 'street furniture: trees';
    if (palms.length > 0) {
      // Sculpted Miami-deco flared palm frond crown (1 draw call!)
      const palmCrown = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.6, 1.35, 6),
        new THREE.MeshStandardNodeMaterial({ color: 0x4b9c58, map: foliageMaps.map, roughnessMap: foliageMaps.roughnessMap, bumpMap: foliageMaps.bumpMap, bumpScale: 0.12, roughness: 1.0 }),
        palms.length,
      );
      palmCrown.castShadow = true;
      palms.forEach((p, i) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + 6.4, p.z + 0.3);
        dummy.rotation.set(0, p.heading ?? i, 0);
        dummy.scale.set(1.1, 1.0, 1.1);
        dummy.updateMatrix();
        palmCrown.setMatrixAt(i, dummy.matrix);
      });
      palmCrown.instanceMatrix.needsUpdate = true;
      this.group.add(palmCrown);
    }

    yield 'street furniture: trees';
    // 3. Street Furniture Boxes & Cylinders (weathered painted metal PBR!) + Glowing Kiosk Accents
    if (boxes.length > 0) {
      const bm = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardNodeMaterial({ color: 0xffffff, map: metalMaps.map, roughnessMap: metalMaps.roughnessMap, bumpMap: metalMaps.bumpMap, bumpScale: 0.05, roughness: 1.0, metalness: 0.22 }),
        boxes.length,
      );
      boxes.forEach(({ p, s }, i) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + s.y, p.z);
        dummy.rotation.set(0, p.heading ?? 0, 0);
        dummy.scale.set(s.w, s.h, s.d);
        dummy.updateMatrix();
        bm.setMatrixAt(i, dummy.matrix);
        col.setHex(s.hex);
        bm.setColorAt(i, col);
      });
      bm.instanceMatrix.needsUpdate = true;
      if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
      this.group.add(bm);
    }

    yield 'street furniture';
    if (cyls.length > 0) {
      const cm = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(1, 1, 1, 8),
        new THREE.MeshStandardNodeMaterial({ color: 0xffffff, map: metalMaps.map, roughnessMap: metalMaps.roughnessMap, bumpMap: metalMaps.bumpMap, bumpScale: 0.05, roughness: 1.0, metalness: 0.34 }),
        cyls.length,
      );
      cyls.forEach(({ p, s }, i) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + s.y, p.z);
        dummy.rotation.set(0, p.heading ?? 0, 0);
        dummy.scale.set(s.rb, s.h, s.rb);
        dummy.updateMatrix();
        cm.setMatrixAt(i, dummy.matrix);
        col.setHex(s.hex);
        cm.setColorAt(i, col);
      });
      cm.instanceMatrix.needsUpdate = true;
      if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
      this.group.add(cm);
    }

    this.glowPropMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3.0 });
    addPowerCut(this.glowPropMat);
    if (glows.length > 0) {
      const gm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.glowPropMat, glows.length);
      glows.forEach((g, i) => {
        dummy.position.set(g.x, g.y, g.z);
        dummy.rotation.set(0, g.rot, 0);
        dummy.scale.set(g.sx, g.sy, g.sz);
        dummy.updateMatrix();
        gm.setMatrixAt(i, dummy.matrix);
        col.setHex(g.hex);
        gm.setColorAt(i, col);
      });
      gm.instanceMatrix.needsUpdate = true;
      if (gm.instanceColor) gm.instanceColor.needsUpdate = true;
      this.glowPropMesh = gm;
      this.glowPropEntries = glows;
      this.group.add(gm);
    }

    made.lampCount = lamps.length;
    made.treeCount = totalTrees;
    made.totalPlaced = lamps.length + totalTrees + shrubs.length + boxes.length + cyls.length;
    // Move remaining fallback primitives (trees, shrubs, boxes, cyls) under fallbackGroup so upgradeFromGlb hides them cleanly
    for (const child of [...this.group.children]) {
      if (child !== this.fallbackGroup && child !== this.glbGroup && (child as THREE.InstancedMesh).material !== this.lampBulbMat && (child as THREE.InstancedMesh).material !== this.glowPropMat) {
        this.fallbackGroup.add(child);
      }
    }
    scene.add(this.group);
  }

  /**
   * Upgrade all placed street & rural/mountain props to real Blender GLB models (`props.glb`, plus optional
   * biome packs like `forest.glb` / `island.glb`, 1 instanced draw call per active prop kind).
   * Returns number of distinct prop kinds upgraded. `rest`: called after each kind; what it returns is waited for.
   */
  async upgradeFromGlb(propsGlbUrl: string | readonly string[], rest?: Rest, opts?: { sequential?: boolean }): Promise<number> {
    const urls = Array.isArray(propsGlbUrl) ? propsGlbUrl : [propsGlbUrl];
    const loader = new GLTFLoader();
    const gltfs = opts?.sequential
      ? await (async () => {
          const list = [];
          for (const u of urls) list.push(await loader.loadAsync(u));
          return list;
        })()
      : await Promise.all(urls.map((u) => loader.loadAsync(u)));
    return inSteps(this.takeIn(gltfs.flatMap((g) => [...g.scene.children])), rest);
  }

  /** Every kind the models have, in place of the plain shapes: these stay until all of them are there. */
  private *takeIn(models: readonly THREE.Object3D[]): Steps<number> {
    const byKind = new Map<string, number[]>();
    for (let i = 0; i < this.sourceProps.length; i++) {
      const p = this.sourceProps[i];
      if (this.elsewhere(p.kind)) continue;
      let arr = byKind.get(p.kind);
      if (!arr) { arr = []; byKind.set(p.kind, arr); }
      arr.push(i);
    }
    this.propBatch = new Array<GlbBatch | null>(this.sourceProps.length).fill(null);
    this.propLocal = new Int32Array(this.sourceProps.length).fill(-1);

    const urbanMetal = createUrbanMetalPbrMaps(128);
    const leafDetail = createFoliagePbrMaps(128);
    const propMat = this.modelPaints ? new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0 }) : new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: urbanMetal.map,
      roughnessMap: urbanMetal.roughnessMap,
      bumpMap: urbanMetal.bumpMap,
      bumpScale: 0.045,
      roughness: 1.0,
      metalness: 0.22,
    });
    this.furnitureMat = propMat;
    const foliagePropMat = this.modelPaints ? propMat : new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: leafDetail.map,
      roughnessMap: leafDetail.roughnessMap,
      bumpMap: leafDetail.bumpMap,
      bumpScale: 0.11,
      roughness: 1.0,
      metalness: 0.04,
    });
    const dummy = new THREE.Object3D();
    let loadedKinds = 0;
    const seenKinds = new Set<string>();

    yield 'props: sorting them';
    for (const child of models) {
      if (seenKinds.has(child.name)) continue;
      const list = byKind.get(child.name);
      if (!list || list.length === 0) continue;
      seenKinds.add(child.name);
      const geo = mergePropRootToVertexColoredGeo(child);
      if (!geo) continue;

      const matForKind = FOLIAGE_PROP_KINDS.has(child.name) ? foliagePropMat : propMat;
      // Room after the placed instances for this frame's flying / toppled copies (v6.6.0).
      const mesh = new THREE.InstancedMesh(geo, matForKind, list.length + DYNAMIC_SPARE);
      mesh.userData.propKind = child.name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const defaultCastShadow = SHADOW_PROP_KINDS.has(child.name);
      mesh.castShadow = this.allowPropShadows && defaultCastShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const packed = new Float32Array(list.length * 5);
      for (let i = 0; i < list.length; i++) {
        const p = this.sourceProps[list[i]];
        const y = this.heightAtFn(p.x, p.z);
        const sc = this.modelPaints
          ? (p.scale ?? 1)
          : child.name.startsWith('tree') || child.name === 'palm'
            ? 0.88 + ((i * 37) % 28) * 0.01
            : 1.0;
        const rot = p.heading ?? 0;
        packed[i * 5] = p.x;
        packed[i * 5 + 1] = y;
        packed[i * 5 + 2] = p.z;
        packed[i * 5 + 3] = rot;
        packed[i * 5 + 4] = sc;
        dummy.position.set(p.x, y, p.z);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      this.glbGroup.add(mesh);
      const batch: GlbBatch = {
        kind: child.name, mesh, data: packed, total: list.length, defaultCastShadow,
        hidden: new Uint8Array(list.length), vis: list.length, dyn: 0, lastDyn: 0, fullDirty: true, slots: new Int32Array(list.length).fill(-1),
      };
      this.glbBatches.push(batch);
      this.batchByKind.set(child.name, batch);
      for (let i = 0; i < list.length; i++) {
        this.propBatch[list[i]] = batch;
        this.propLocal[list[i]] = i;
      }
      loadedKinds++;
      yield `props: ${child.name}`;
    }

    if (loadedKinds > 0) {
      // Properly dispose fallback meshes/geometries when GLB props take over!
      this.fallbackGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      this.fallbackGroup.clear();
      this.fallbackGroup.visible = false;
      this.glbKindsLoaded = loadedKinds;
      // Immediately apply any active cull center/radius once GLBs finish loading!
      this.recull();
    }
    return loadedKinds;
  }

  /** Was this prop kind upgraded to its GLB model (`upgradeFromGlb`)? */
  hasGlbKind(kind: string): boolean {
    return this.glbBatches.some((b) => b.kind === kind);
  }

  /** Number of detailed near-camera prop kinds currently attached. */
  get nearKindCount(): number {
    return this.nearBatches.length;
  }

  /** Number of detailed near-camera prop instances currently in range. */
  get nearInstanceCount(): number {
    return this.nearVisibleCount;
  }

  /**
   * Attach detailed near-camera street furniture models sharing ONE PBR atlas material.
   * Within `opts.radius`, placed instances and knocked-over dynamic copies seamlessly swap
   * from `props.glb` to the detailed mesh while colliders, places, and distant batches stay untouched.
   */
  async attachNearFurniture(opts: NearFurnitureOptions): Promise<number> {
    if (this.glbBatches.length === 0 || opts.radius <= 0) return 0;
    const gltfLoader = new GLTFLoader();
    const texLoader = pictureLoader({ flipY: false, once: opts.once });
    const cap = opts.maxAtlasSize;
    const shrink = (raw: THREE.Texture, colorSpace: THREE.ColorSpace, anisotropy = 1): THREE.Texture => {
      const img = raw.image as { width?: number; height?: number } | null;
      if (!cap || !img?.width || !img?.height || (img.width <= cap && img.height <= cap) || typeof document === 'undefined') {
        raw.flipY = false;
        raw.wrapS = THREE.ClampToEdgeWrapping;
        raw.wrapT = THREE.ClampToEdgeWrapping;
        raw.generateMipmaps = true;
        raw.minFilter = THREE.LinearMipmapLinearFilter;
        raw.colorSpace = colorSpace;
        raw.anisotropy = anisotropy;
        return raw;
      }
      const scale = Math.min(1, cap / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = textureContext(c);
      if (!ctx) {
        raw.flipY = false;
        raw.wrapS = THREE.ClampToEdgeWrapping;
        raw.wrapT = THREE.ClampToEdgeWrapping;
        raw.generateMipmaps = true;
        raw.minFilter = THREE.LinearMipmapLinearFilter;
        raw.colorSpace = colorSpace;
        raw.anisotropy = anisotropy;
        return raw;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(raw.image as CanvasImageSource, 0, 0, w, h);
      (raw.image as Partial<ImageBitmap>).close?.();
      const id = ctx.getImageData(0, 0, w, h);
      c.width = 0;
      c.height = 0;
      raw.dispose();
      const dt = new THREE.DataTexture(new Uint8Array(id.data.buffer), w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
      dt.flipY = false;
      dt.wrapS = THREE.ClampToEdgeWrapping;
      dt.wrapT = THREE.ClampToEdgeWrapping;
      dt.generateMipmaps = true;
      dt.minFilter = THREE.LinearMipmapLinearFilter;
      dt.magFilter = THREE.LinearFilter;
      dt.colorSpace = colorSpace;
      dt.anisotropy = anisotropy;
      dt.needsUpdate = true;
      return dt;
    };
    let gltf: Awaited<ReturnType<GLTFLoader['loadAsync']>>;
    let albedoTex: THREE.Texture;
    let emissiveTex: THREE.Texture;
    let normalTex: THREE.Texture;
    let ormTex: THREE.Texture;
    if (cap) {
      // On constrained devices, decode and shrink one atlas image at a time so 4 full-res images + canvases never coexist.
      albedoTex = shrink(await texLoader.loadAsync(opts.albedoUrl), THREE.SRGBColorSpace, 4);
      emissiveTex = shrink(await texLoader.loadAsync(opts.emissiveUrl), THREE.SRGBColorSpace);
      normalTex = shrink(await texLoader.loadAsync(opts.normalUrl), THREE.NoColorSpace);
      ormTex = shrink(await texLoader.loadAsync(opts.ormUrl), THREE.NoColorSpace);
      gltf = await gltfLoader.loadAsync(opts.glbUrl);
    } else {
      const [g, albedoRaw, normalRaw, ormRaw, emissiveRaw] = await Promise.all([
        gltfLoader.loadAsync(opts.glbUrl),
        texLoader.loadAsync(opts.albedoUrl),
        texLoader.loadAsync(opts.normalUrl),
        texLoader.loadAsync(opts.ormUrl),
        texLoader.loadAsync(opts.emissiveUrl),
      ]);
      gltf = g;
      albedoTex = shrink(albedoRaw, THREE.SRGBColorSpace, 4);
      emissiveTex = shrink(emissiveRaw, THREE.SRGBColorSpace);
      normalTex = shrink(normalRaw, THREE.NoColorSpace);
      ormTex = shrink(ormRaw, THREE.NoColorSpace);
    }

    // Tear down any previous near-furniture set cleanly
    this.disposeNearFurniture();

    const mat = new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      map: albedoTex,
      normalMap: normalTex,
      roughnessMap: ormTex,
      roughness: 1.0,
      metalnessMap: ormTex,
      metalness: 1.0,
      emissive: 0xffffff,
      emissiveMap: emissiveTex,
      emissiveIntensity: 0.08 + this.nearNight * 1.65,
    });
    mat.name = 'fe-near-street-furniture';
    this.nearMat = mat;
    this.nearRadius = opts.radius;
    this.nearEnterR2 = opts.radius * opts.radius;

    let added = 0;
    gltf.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const kind = m.name || m.parent?.name || '';
      const parent = this.batchByKind.get(kind);
      if (!parent || this.nearByKind.has(kind)) return;

      const geo = m.geometry.clone();
      for (const attr of Object.keys(geo.attributes)) {
        if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') geo.deleteAttribute(attr);
      }
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();
      const cap = Math.min(parent.total, 128);
      const mesh = new THREE.InstancedMesh(geo, mat, cap + DYNAMIC_SPARE);
      mesh.userData.nearPropKind = kind;
      mesh.name = `near-prop-${kind}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = this.allowPropShadows && parent.defaultCastShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.glbGroup.add(mesh);

      const nb: NearBatch = {
        kind,
        mesh,
        parent,
        capacity: cap,
        vis: 0,
        dyn: 0,
        lastDyn: 0,
        fullDirty: true,
        mask: new Uint8Array(parent.total),
      };
      this.nearBatches.push(nb);
      this.nearByKind.set(kind, nb);
      added++;
    });

    if (added === 0) {
      this.disposeNearFurniture();
      return 0;
    }
    this.lastNearX = Number.NaN;
    this.lastNearZ = Number.NaN;
    this.syncGlowBoxes();
    this.recull();
    return added;
  }

  /** Hide blocky floating top glow boxes on prop kinds whose detailed near model has its own emissive display. */
  private syncGlowBoxes(): void {
    const gm = this.glowPropMesh;
    if (!gm) return;
    const dm = this.cullDummy;
    let dirty = false;
    for (let i = 0; i < this.glowPropEntries.length; i++) {
      const g = this.glowPropEntries[i];
      if (!this.nearByKind.has(g.kind) && g.kind !== 'vending_machine') continue;
      const hide = this.nearByKind.has(g.kind);
      dm.position.set(g.x, g.y, g.z);
      dm.rotation.set(0, g.rot, 0);
      if (hide) dm.scale.set(0, 0, 0);
      else dm.scale.set(g.sx, g.sy, g.sz);
      dm.updateMatrix();
      gm.setMatrixAt(i, dm.matrix);
      dirty = true;
    }
    if (dirty) gm.instanceMatrix.needsUpdate = true;
  }

  private disposeNearFurniture(): void {
    for (const nb of this.nearBatches) {
      nb.mesh.removeFromParent();
      nb.mesh.geometry.dispose();
    }
    this.nearBatches.length = 0;
    this.nearByKind.clear();
    this.syncGlowBoxes();
    if (this.nearMat) {
      this.nearMat.map?.dispose();
      this.nearMat.normalMap?.dispose();
      this.nearMat.roughnessMap?.dispose();
      this.nearMat.emissiveMap?.dispose();
      this.nearMat.dispose();
      this.nearMat = null;
    }
    this.nearRadius = 0;
    this.nearEnterR2 = -1;
    this.nearVisibleCount = 0;
  }

  private isNear(b: GlbBatch, i: number): boolean {
    const nb = this.nearByKind.get(b.kind);
    return !!nb && nb.mask[i] === 1;
  }

  /** Refresh which placed instances fall within `nearRadius` of `(cx, cz)`. Returns true if membership changed. */
  private refreshNearMasks(cx: number, cz: number): boolean {
    if (this.nearBatches.length === 0) return false;
    const r2 = this.nearEnterR2;
    let changed = false;
    let totalVis = 0;
    const dm = this.cullDummy;
    for (let k = 0; k < this.nearBatches.length; k++) {
      const nb = this.nearBatches[k];
      const b = nb.parent;
      const d = b.data;
      const hidden = b.hidden;
      const mask = nb.mask;
      let vis = 0;
      for (let i = 0; i < b.total; i++) {
        let want = 0;
        if (!hidden[i] && vis < nb.capacity) {
          const dx = d[i * 5] - cx;
          const dz = d[i * 5 + 2] - cz;
          if (dx * dx + dz * dz <= r2) want = 1;
        }
        if (mask[i] !== want) {
          mask[i] = want;
          changed = true;
        }
        if (want === 1) {
          dm.position.set(d[i * 5], d[i * 5 + 1], d[i * 5 + 2]);
          dm.rotation.set(0, d[i * 5 + 3], 0);
          dm.scale.setScalar(d[i * 5 + 4]);
          dm.updateMatrix();
          nb.mesh.setMatrixAt(vis++, dm.matrix);
        }
      }
      nb.vis = vis;
      nb.mesh.count = vis + nb.dyn;
      nb.mesh.visible = vis + nb.dyn > 0;
      nb.fullDirty = true;
      nb.mesh.instanceMatrix.clearUpdateRanges();
      if (vis > 0) nb.mesh.instanceMatrix.needsUpdate = true;
      totalVis += vis;
    }
    this.nearVisibleCount = totalVis;
    return changed;
  }

  /**
   * Draw every kind of street furniture as one mesh instead of a batch each: a street corner has twenty kinds in view
   * and hardly five of any, a draw per kind for fifty triangles. Follow the instancer with
   * `pipeline.instanceCuller.follow(props)` so that only those in view are drawn. For tiers whose props cast no
   * shadow: the mesh casts none. `reach` is the largest radius it will be culled to, m, so that the mesh is made once:
   * call this with the models loaded, before the prewarm that compiles it. Plants, large models and whatever flies or lies toppled keep their own batches.
   */
  setMerged(on: boolean, reach = 0): void {
    this.mergedReach = reach;
    if (on) this.mergedFor(reach);
    if (on === this.mergedOn) return;
    this.mergedOn = on;
    if (this.merged && !on) this.merged.mesh.visible = false;
    this.recull();
  }

  /** What the camera sees of the merged street furniture ({@link setMerged}). */
  view(frustum: THREE.Frustum | null, eye: THREE.Vector3): void {
    if (this.mergedOn) this.merged?.view(frustum, eye);
  }

  /** Cull again now, round the same centre. */
  private recull(): void {
    if (!Number.isFinite(this.lastCullX) || this.lastCullR <= 0) return;
    const r = this.lastCullR;
    this.lastCullR = -1;
    this.updateCulling(this.lastCullX, this.lastCullZ, r);
  }

  /** Not the plants (a planter's too): they sway in the wind, by a material of their own. */
  private mergeable(b: GlbBatch): boolean {
    return b.mesh.material === this.furnitureMat && !FOLIAGE_PROP_KINDS.has(b.kind) && b.kind !== 'planter' && b.mesh.geometry.getAttribute('position').count <= MERGE_VERTICES;
  }

  /** The merged mesh, with room for the furniture within `radius` of anywhere (made again only for a larger radius). */
  private mergedFor(within: number): IndexBatch | null {
    const radius = Math.max(within, this.mergedReach);
    if (this.merged && radius <= this.mergedRadius) return this.merged;
    const CELL = 32;
    const cells = new Map<string, [cx: number, cz: number, vertices: number, items: number]>();
    for (const b of this.glbBatches) {
      if (!this.mergeable(b)) continue;
      const vertices = b.mesh.geometry.getAttribute('position').count;
      for (let i = 0; i < b.total; i++) {
        const cx = Math.floor(b.data[i * 5] / CELL);
        const cz = Math.floor(b.data[i * 5 + 2] / CELL);
        const cell = cells.get(`${cx},${cz}`);
        if (cell) {
          cell[2] += vertices;
          cell[3]++;
        } else cells.set(`${cx},${cz}`, [cx, cz, vertices, 1]);
      }
    }
    // The most there can be round any centre, also one with nothing beside it: whole cells, a cell's diagonal further
    // than the radius.
    const reach = radius / CELL + Math.SQRT2;
    const span = Math.floor(reach);
    const round = new Map<string, [vertices: number, items: number]>();
    let vertices = 0;
    let items = 0;
    for (const [cx, cz, cv, cn] of cells.values()) {
      for (let x = -span; x <= span; x++) {
        for (let z = -span; z <= span; z++) {
          if (Math.hypot(x, z) > reach) continue;
          const key = `${cx + x},${cz + z}`;
          let sum = round.get(key);
          if (!sum) round.set(key, (sum = [0, 0]));
          vertices = Math.max(vertices, (sum[0] += cv));
          items = Math.max(items, (sum[1] += cn));
        }
      }
    }
    if (vertices === 0) return null;
    this.merged?.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(vertices * 4), 4, true).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vertices * 2), 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(vertices * 4), 4, true).setUsage(THREE.DynamicDrawUsage));
    this.merged = new IndexBatch(g, this.furnitureMat!, vertices, Infinity, true);
    this.merged.mesh.name = 'street-furniture';
    this.merged.mesh.receiveShadow = true;
    this.mergedSpheres = new Float32Array(items * 4);
    this.mergedRanges = new Uint32Array(items * 4);
    this.mergedRadius = radius;
    this.mergedFree = new FreeRanges(vertices);
    for (const b of this.glbBatches) b.slots.fill(-1);
    this.glbGroup.add(this.merged.mesh);
    return this.merged;
  }

  /**
   * Stand the furniture of every mergeable kind within the radius in the merged mesh, where its batch would. What stands
   * there already keeps its place, so only what has come within reach is worked out and sent.
   */
  private fillMerged(into: IndexBatch, cx: number, cz: number, r2: number): void {
    const { geometry } = into.mesh, { mergedSpheres: spheres, mergedRanges: ranges, mergedFree: free } = this;
    const within = (b: GlbBatch, i: number) => !b.hidden[i] && !this.isNear(b, i) && (b.data[i * 5] - cx) ** 2 + (b.data[i * 5 + 2] - cz) ** 2 <= r2;
    const all = this.glbBatches.filter((b) => this.mergeable(b));
    // First whoever leaves, then whoever comes.
    for (const b of all) {
      const count = b.mesh.geometry.getAttribute('position').count;
      for (let i = 0; i < b.total; i++) {
        if (b.slots[i] < 0 || within(b, i)) continue;
        free.give(b.slots[i], count);
        b.slots[i] = -1;
      }
    }
    const added: [start: number, count: number][] = [];
    let n = 0;
    for (let round = 0; round < 2; round++) {
      let full = false;
      n = 0;
      for (const b of all) {
        const src = b.mesh.geometry;
        if (!src.boundingSphere) src.computeBoundingSphere();
        const { center, radius } = src.boundingSphere!;
        const count = src.getAttribute('position').count;
        const d = b.data;
        for (let i = 0; i < b.total; i++) {
          if (!within(b, i) || n * 4 >= spheres.length) continue;
          if (b.slots[i] < 0) {
            const at = free.take(count);
            if (at < 0) {
              full = true;
              continue;
            }
            this.standAt(geometry, b, i, at);
            b.slots[i] = at;
            added.push([at, count]);
          }
          const o = i * 5, s = d[o + 4], cos = Math.cos(d[o + 3]), sin = Math.sin(d[o + 3]);
          const q = n * 4;
          spheres[q] = d[o] + s * (cos * center.x + sin * center.z);
          spheres[q + 1] = d[o + 1] + s * center.y;
          spheres[q + 2] = d[o + 2] + s * (cos * center.z - sin * center.x);
          spheres[q + 3] = s * radius;
          ranges[q] = b.slots[i];
          ranges[q + 1] = count;
          n++;
        }
      }
      if (!full || round) break;
      // Room enough, but in pieces: everybody closes up. (There is room for all that can ever be within the radius.)
      free.clear();
      added.length = 0;
      for (const b of all) b.slots.fill(-1);
    }
    if (added.length) {
      added.sort((a, b) => a[0] - b[0]);
      for (const name of ['position', 'normal', 'uv', 'color']) {
        const attr = geometry.getAttribute(name) as THREE.BufferAttribute;
        let from = added[0][0], to = from;
        for (const [start, count] of added) {
          if (start !== to) {
            attr.addUpdateRange(from * attr.itemSize, (to - from) * attr.itemSize);
            from = start;
          }
          to = start + count;
        }
        attr.addUpdateRange(from * attr.itemSize, (to - from) * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
    into.setItems(n, spheres, ranges);
  }

  /** Write placed instance `i` of `b` into the merged mesh's vertices from `at` on. */
  private standAt(geometry: THREE.BufferGeometry, b: GlbBatch, i: number, at: number): void {
    const src = b.mesh.geometry, d = b.data, o = i * 5;
    const pos = geometry.getAttribute('position').array as Float32Array;
    const nrm = geometry.getAttribute('normal').array as Int8Array;
    const tex = geometry.getAttribute('uv').array as Float32Array;
    const col = geometry.getAttribute('color').array as Uint8Array;
    const sPosAttr = src.getAttribute('position'), sNrmAttr = src.getAttribute('normal'), sTexAttr = src.getAttribute('uv'), sColAttr = src.getAttribute('color');
    const sPos = sPosAttr.array as Float32Array;
    const sTex = sTexAttr.array as Float32Array;
    const x = d[o], y = d[o + 1], z = d[o + 2], s = d[o + 4], cos = Math.cos(d[o + 3]), sin = Math.sin(d[o + 3]);
    const vc = sPosAttr.count;
    for (let v = 0, a = 0, t = at * 3, p4 = at * 4; v < vc; v++, a += 3, t += 3, p4 += 4) {
      pos[t] = x + s * (cos * sPos[a] + sin * sPos[a + 2]);
      pos[t + 1] = y + s * sPos[a + 1];
      pos[t + 2] = z + s * (cos * sPos[a + 2] - sin * sPos[a]);
      const nx = sNrmAttr.getX(v), ny = sNrmAttr.getY(v), nz = sNrmAttr.getZ(v);
      nrm[p4] = Math.max(-127, Math.min(127, Math.round((cos * nx + sin * nz) * 127)));
      nrm[p4 + 1] = Math.max(-127, Math.min(127, Math.round(ny * 127)));
      nrm[p4 + 2] = Math.max(-127, Math.min(127, Math.round((cos * nz - sin * nx) * 127)));
      nrm[p4 + 3] = 0;
      col[p4] = Math.max(0, Math.min(255, Math.round(sColAttr.getX(v) * 255)));
      col[p4 + 1] = Math.max(0, Math.min(255, Math.round(sColAttr.getY(v) * 255)));
      col[p4 + 2] = Math.max(0, Math.min(255, Math.round(sColAttr.getZ(v) * 255)));
      col[p4 + 3] = 255;
    }
    tex.set(sTex, at * 2);
  }

  /** Toggle shadow casting on GLB props (disable on `phone` tier to cut shadow-pass draws & tris in half!). */
  setCastShadows(enabled: boolean): void {
    this.allowPropShadows = enabled;
    for (let i = 0; i < this.glbBatches.length; i++) {
      const b = this.glbBatches[i];
      b.mesh.castShadow = enabled && b.defaultCastShadow;
    }
    for (let i = 0; i < this.nearBatches.length; i++) {
      const nb = this.nearBatches[i];
      nb.mesh.castShadow = enabled && nb.parent.defaultCastShadow;
    }
  }

  /**
   * Distance-cull all 7,788+ GLB props into visible radius around `(cx, cz)`!
   * Dirty-skipped unless camera moves `> 16m` or radius changes (~94% triangle reduction on mobile!).
   */
  updateCulling(cx: number, cz: number, radius: number): void {
    let nearChanged = false;
    if (
      this.nearBatches.length > 0 &&
      (!Number.isFinite(this.lastNearX) || (cx - this.lastNearX) ** 2 + (cz - this.lastNearZ) ** 2 >= 4 * 4 || this.lastCullR !== radius)
    ) {
      this.lastNearX = cx;
      this.lastNearZ = cz;
      nearChanged = this.refreshNearMasks(cx, cz);
    }
    if (
      !nearChanged &&
      this.lastCullR === radius &&
      Number.isFinite(this.lastCullX) &&
      (cx - this.lastCullX) * (cx - this.lastCullX) + (cz - this.lastCullZ) * (cz - this.lastCullZ) < 16 * 16
    ) {
      return;
    }
    this.lastCullX = cx;
    this.lastCullZ = cz;
    this.lastCullR = radius;
    if (this.glbBatches.length === 0) return;

    const r2 = radius * radius;
    const dm = this.cullDummy;
    const merged = this.mergedOn ? this.mergedFor(radius) : null;
    if (merged) this.fillMerged(merged, cx, cz, r2);
    for (let b = 0; b < this.glbBatches.length; b++) {
      const batch = this.glbBatches[b];
      const d = batch.data;
      let vis = 0;
      const hidden = batch.hidden;
      const own = !merged || !this.mergeable(batch);
      for (let i = 0; own && i < batch.total; i++) {
        if (hidden[i] || this.isNear(batch, i)) continue;
        const px = d[i * 5];
        const pz = d[i * 5 + 2];
        const dx = px - cx;
        const dz = pz - cz;
        if (dx * dx + dz * dz <= r2) {
          dm.position.set(px, d[i * 5 + 1], pz);
          dm.rotation.set(0, d[i * 5 + 3], 0);
          dm.scale.setScalar(d[i * 5 + 4]);
          dm.updateMatrix();
          batch.mesh.setMatrixAt(vis++, dm.matrix);
        }
      }
      batch.vis = vis;
      batch.mesh.count = vis + batch.dyn;
      batch.mesh.visible = vis + batch.dyn > 0;
      batch.fullDirty = true;
      batch.mesh.instanceMatrix.clearUpdateRanges();
      if (vis > 0) batch.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ---- v6.6.0: knocked-over furniture and toppled poles (`KnockProps`, original `WorldProps.knock` / `restore`,
  // `PropBatch.addMatrix`) ----

  /** Is a placed prop's kind drawn by its GLB model (only those are knocked: the original's `props.loaded`)? */
  isGlbProp(id: number): boolean {
    return this.propBatch[id] != null;
  }

  /** The model of a kind drawn by its GLB, with its colours, or null: what breaks into pieces is made from it. */
  modelOf(kind: string): THREE.BufferGeometry | null {
    return this.batchByKind.get(kind)?.mesh.geometry ?? null;
  }

  /** What street furniture is made of, once its models are in. */
  get furnitureMaterial(): THREE.MeshStandardNodeMaterial | null {
    return this.furnitureMat;
  }

  /** Where the placed prop `id` stands, in `out`; false for one without a GLB model. */
  placed(id: number, out: THREE.Matrix4): boolean {
    const b = this.propBatch[id];
    if (!b) return false;
    const i = this.propLocal[id] * 5, s = b.data[i + 4];
    out.makeRotationY(b.data[i + 3]).scale(new THREE.Vector3(s, s, s)).setPosition(b.data[i], b.data[i + 1], b.data[i + 2]);
    return true;
  }

  /** Hide the placed prop `id` where it stood (knocked flying, toppled) and its lamp bulb. */
  knock(id: number): void {
    this.setHidden(id, true);
  }

  /** Show the placed prop `id` again (put back). */
  restore(id: number): void {
    this.setHidden(id, false);
  }

  /** Is the placed prop `id` hidden (knocked)? */
  isHidden(id: number): boolean {
    const b = this.propBatch[id];
    return !!b && b.hidden[this.propLocal[id]] === 1;
  }

  private setHidden(id: number, hide: boolean): void {
    const b = this.propBatch[id];
    if (b) {
      const v = hide ? 1 : 0;
      if (b.hidden[this.propLocal[id]] === v) return;
      b.hidden[this.propLocal[id]] = v;
      // A knock is an event, not a frame.
      this.lastNearX = Number.NaN;
      this.recull();
    }
    const bulb = this.lampBulbIndex[id];
    if (bulb >= 0 && this.lampBulbMesh) {
      const l = this.lampPositions[bulb];
      const dm = this.bulbDummy;
      const h = l.heading;
      dm.position.set(l.x + Math.sin(h) * 1.85, this.heightAtFn(l.x, l.z) + 5.85, l.z + Math.cos(h) * 1.85);
      dm.rotation.set(0, h, 0);
      dm.scale.setScalar(hide ? 0 : 1);
      dm.updateMatrix();
      this.lampBulbMesh.setMatrixAt(bulb, dm.matrix);
      this.lampBulbMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Start this frame's dynamic copies. */
  beginDynamic(): void {
    for (let i = 0; i < this.glbBatches.length; i++) this.glbBatches[i].dyn = 0;
    for (let i = 0; i < this.nearBatches.length; i++) this.nearBatches[i].dyn = 0;
  }

  /** One copy of `kind` drawn with `m` this frame (dropped past `DYNAMIC_SPARE` or for a kind with no GLB batch). */
  addMatrix(kind: string, m: THREE.Matrix4): void {
    const nb = this.nearByKind.get(kind);
    if (nb && nb.dyn < DYNAMIC_SPARE) {
      const e = m.elements;
      const nearOk = !Number.isFinite(this.lastNearX) || (e[12] - this.lastNearX) ** 2 + (e[14] - this.lastNearZ) ** 2 <= (this.nearRadius + 20) ** 2;
      if (nearOk) {
        nb.mesh.setMatrixAt(nb.vis + nb.dyn, m);
        nb.dyn++;
        return;
      }
    }
    const b = this.batchByKind.get(kind);
    if (!b || b.dyn >= DYNAMIC_SPARE) return;
    b.mesh.setMatrixAt(b.vis + b.dyn, m);
    b.dyn++;
  }

  /** Upload this frame's dynamic copies (only the batches that had any, this frame or last). */
  endDynamic(): void {
    for (let i = 0; i < this.glbBatches.length; i++) {
      const b = this.glbBatches[i];
      if (b.dyn === 0 && b.lastDyn === 0) {
        b.fullDirty = false;
        continue;
      }
      b.mesh.count = b.vis + b.dyn;
      b.mesh.visible = b.mesh.count > 0;
      if (b.dyn > 0) {
        const attr = b.mesh.instanceMatrix;
        if (!b.fullDirty) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(b.vis * 16, b.dyn * 16);
        }
        attr.needsUpdate = true;
      }
      b.lastDyn = b.dyn;
      b.fullDirty = false;
    }
    for (let i = 0; i < this.nearBatches.length; i++) {
      const nb = this.nearBatches[i];
      if (nb.dyn === 0 && nb.lastDyn === 0) {
        nb.fullDirty = false;
        continue;
      }
      nb.mesh.count = nb.vis + nb.dyn;
      nb.mesh.visible = nb.mesh.count > 0;
      if (nb.dyn > 0) {
        const attr = nb.mesh.instanceMatrix;
        if (!nb.fullDirty) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(nb.vis * 16, nb.dyn * 16);
        }
        attr.needsUpdate = true;
      }
      nb.lastDyn = nb.dyn;
      nb.fullDirty = false;
    }
  }

  /** Dynamic copies drawn this frame (all batches). */
  get dynamicCount(): number {
    let n = 0;
    for (let i = 0; i < this.glbBatches.length; i++) n += this.glbBatches[i].dyn;
    for (let i = 0; i < this.nearBatches.length; i++) n += this.nearBatches[i].dyn;
    return n;
  }

  update(night: number): void {
    // Streetlamps turn off cleanly in bright daylight and glow warmly at dusk/night!
    const lampGlow = Math.max(0, (night - 0.06) / 0.94);
    this.lampBulbMat.emissiveIntensity = lampGlow * 5.4;
    if (this.lampBulbMesh) this.lampBulbMesh.visible = lampGlow > 0.02;
    this.glowPropMat.emissiveIntensity = 0.25 + night * 3.8;
    this.nearNight = night;
    if (this.nearMat) this.nearMat.emissiveIntensity = 0.1 + night * 1.65;
  }

  dispose(): void {
    this.disposeNearFurniture();
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
