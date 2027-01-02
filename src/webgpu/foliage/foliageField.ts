/**
 * A place's plants: any mix of the kinds in `foliageKinds.ts`, by the tens of thousands, drawn by two materials.
 *
 * Why it is not `buildHyperForest` with more species: that updates every tree on the CPU every frame and makes a
 * material, a texture set and an impostor atlas per species. Here
 *
 *  - plants are stored in 32 m cells, packed ready for the GPU. A cell wholly inside one distance band is copied as it
 *    is; only the few cells a band's edge crosses are looked at plant by plant. The copy happens when the camera has
 *    moved a couple of metres or turned a few degrees, not each frame, and the shader fades each plant across its
 *    band's edges by its own distance, so nothing waits for the copy;
 *  - every tile is a layer of one texture, so all kinds and levels share a material (and its pipeline);
 *  - past the last mesh every tree is one quad of a single draw, from one atlas of pictures taken at load;
 *  - ground cover (`cover`) is never stored: a cell's worth is made when it comes near, a cell or two per frame;
 *  - when a view holds more triangles than the budget, the bands draw in until it fits, and relax after.
 *
 * Instance data are plain instanced attributes, not `InstancedMesh` matrices, so a second field (the next map) reuses
 * the first one's pipelines. Works on WebGPU and WebGL 2.
 */
import * as THREE from 'three/webgpu';
import {
  abs, asin, atan, attribute, cameraPosition, cameraViewMatrix, clamp, cos, cross, Discard, dot, float, floor, Fn, fract, length, max, min, mix,
  mod, modelWorldMatrix, normalize, positionGeometry, positionLocal, positionPrevious, positionWorld, pow, screenCoordinate, select, sin, smoothstep, sqrt, step,
  texture, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { allAtOnce, type Steps } from '../../core/steps';
import { compileAhead } from '../core/compileAhead';
import { fx } from '../core/shaderfx';
import { FOLIAGE_KINDS, layFoliageGeometry, type FoliageKind, type FoliageKindId, type FoliageLod } from './foliageKinds';
import { buildFoliageTileTextures, foliageTileSteps, type FoliageTile, type FoliageTileTextures, type PaintedFoliageTiles } from './foliageTiles';
import { ignDither } from './hyperTrees';
import type { WindField } from './wind';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type FoliageSeason = 'spring' | 'summer' | 'autumn' | 'winter';

/** One plant. */
export interface FoliagePlant {
  kind: FoliageKindId;
  x: number;
  y: number;
  z: number;
  /** Radians about y. */
  turn: number;
  /** Across, and up when it differs. */
  scale: number;
  tall?: number;
  /** Along its own z, for a hedge's depth (left out: as across). */
  deep?: number;
  /** 0..1: its shade, sway and which of its kind's colours it takes. */
  seed: number;
  /** A colour of its own for its leaves (or flowers), in place of the season's. */
  tint?: number;
}

/** Does the pass being built write how far each pixel moved, and so ask where a corner was in the last frame? */
const withLast = (b: THREE.NodeBuilder): boolean => (b as unknown as { needsPreviousData(): boolean }).needsPreviousData();

/** What a phone can carry, and what a desktop can. Distances in metres. */
export interface FoliageBudget {
  /** Where the full mesh gives way to the street one, that to the last one, and that to the picture. */
  full: number;
  street: number;
  mesh: number;
  /** Where the pictures end. */
  far: number;
  /** Of a low plant's own reach. */
  low: number;
  /** How far ground cover grows, and how much of it. */
  cover: number;
  coverDensity: number;
  /** Triangles a view may hold before the bands draw in. */
  triangles: number;
  /** Pixels of a leaf tile, and of one picture of a tree. */
  tile: number;
  picture: number;
  /** Veins and bark in relief. */
  relief: boolean;
  /** Metres from the camera to which trees throw shadows (0: none). */
  shadows: number;
}
export const FOLIAGE_BUDGETS: Readonly<Record<'phone' | 'low' | 'medium' | 'high' | 'ultra', FoliageBudget>> = {
  phone: { full: 12, street: 24, mesh: 40, far: 210, low: 0.6, cover: 22, coverDensity: 0.45, triangles: 70_000, tile: 128, picture: 64, relief: false, shadows: 0 },
  low: { full: 14, street: 28, mesh: 50, far: 260, low: 0.7, cover: 28, coverDensity: 0.6, triangles: 95_000, tile: 128, picture: 80, relief: false, shadows: 0 },
  medium: { full: 16, street: 40, mesh: 75, far: 340, low: 0.85, cover: 38, coverDensity: 0.8, triangles: 200_000, tile: 256, picture: 96, relief: true, shadows: 45 },
  high: { full: 28, street: 62, mesh: 105, far: 460, low: 1, cover: 52, coverDensity: 1, triangles: 420_000, tile: 256, picture: 128, relief: true, shadows: 70 },
  ultra: { full: 44, street: 90, mesh: 150, far: 620, low: 1.25, cover: 66, coverDensity: 1.25, triangles: 750_000, tile: 256, picture: 128, relief: true, shadows: 90 },
};

export interface FoliageFieldOptions {
  budget: FoliageBudget;
  plants: readonly FoliagePlant[];
  /** Kinds `cover` may add besides those among the plants. */
  kinds?: readonly FoliageKindId[];
  /**
   * The ground cover of one cell (its south-west corner and side, metres). Called once each time the cell comes near;
   * the same cell must give the same plants. `density` is the budget's.
   */
  cover?(x: number, z: number, side: number, density: number): readonly FoliagePlant[];
  /** Ground cover of one kind in a cell of 32 m, at most: what its draw has room for. Default 240. */
  coverPerKind?: number;
  season?: FoliageSeason;
  wind: WindField;
  /** Light and other features the scene's materials share (lamps, sirens). Called for each material before its first use. */
  dress?(material: THREE.NodeMaterial): void;
  /** Names the materials, for whoever looks them up in the scene. */
  name?: string;
  /** Where painted tiles are kept from one field to the next. */
  painted?: PaintedFoliageTiles;
  /** Trial flag (Job 341, default false): emit impostor atlas cell/step as uniforms so towns share one pipeline. */
  uniformAtlas?: boolean;
}

export interface FoliageLight {
  /** Towards the sun or moon, and its colour times its strength. */
  dir: THREE.Vector3;
  color: THREE.Color;
}

export interface FoliageStats {
  plants: number;
  cover: number;
  meshes: number;
  pictures: number;
  draws: number;
  triangles: number;
  cells: number;
  rebuilds: number;
  /** 1 with the bands at their full distances, less when the triangle budget drew them in. */
  squeeze: number;
  textureBytes: number;
}

const CELL = 32;
/** x, y, z, turn · across, up, deep, picture + seed · tint, how much of it takes the tint. */
const STRIDE = 12;
/** How far the camera moves (m) and turns (rad) before the cells are gone through again. */
const MOVE = 2.2;
const TURN = 0.09;
/** A cell with so many plants is enough to make in one frame (up to 6 ms on a desktop); the next waits for the next. */
const MANY = 64;
/** Bands overlap by this share of their distance while one level fades into the next. */
const BLEND = 0.08;
/** The pictures: how many round, and from which heights (radians). */
const ROUND = 8;
const HEIGHTS = [0.09, 0.56, 1.2] as const;

const { min: lesser, max: greater } = Math;
const cellKey = (x: number, z: number): number => (x + 32768) * 65536 + z + 32768;
const keyCell = (key: number): [number, number] => [Math.floor(key / 65536) - 32768, (key % 65536) - 32768];

/** The first `most` of each kind. */
function capped(plants: readonly FoliagePlant[], most: number): readonly FoliagePlant[] {
  if (plants.length <= most) return plants;
  const n = new Map<FoliageKindId, number>();
  return plants.filter((p) => { const k = (n.get(p.kind) ?? 0) + 1; n.set(p.kind, k); return k <= most; });
}

const shadeA = new THREE.Color(), shadeB = new THREE.Color();
/**
 * What colour a plant's leaves take, and how many of them: 0 none, 1 all, 2 only its pale petals, −1 they have fallen.
 */
function tintOf(kind: FoliageKind, p: FoliagePlant, season: FoliageSeason, out: Float32Array, at: number): void {
  const roll = (p.seed * 7.31) % 1;
  let share = 0;
  shadeA.setRGB(1, 1, 1);
  if (kind.bloom) {
    shadeA.setHex(p.tint ?? kind.bloom[Math.floor(roll * kind.bloom.length)]);
    share = 2;
  } else if (p.tint !== undefined) {
    shadeA.setHex(p.tint);
    share = 1.2;
  } else if (kind.leaves === 'deciduous' && kind.autumn && season === 'autumn') {
    shadeA.setHex(kind.autumn[0]).lerp(shadeB.setHex(kind.autumn[1]), roll);
    // One in six is late to turn.
    share = p.seed < 0.16 ? 0.3 : 0.75 + 0.45 * roll;
  } else if (kind.leaves === 'deciduous' && season === 'spring') {
    shadeA.setHex(0x9fc85a);
    share = 0.3 + 0.35 * roll;
  } else if (kind.leaves === 'deciduous' && kind.tree && season === 'winter') share = -1;
  out[at] = shadeA.r; out[at + 1] = shadeA.g; out[at + 2] = shadeA.b; out[at + 3] = share;
}

interface Bucket {
  kind: number;
  from: number;
  count: number;
}
interface Cell {
  x: number;
  z: number;
  data: Float32Array;
  buckets: Bucket[];
  /** The span of its plants' heights. */
  low: number;
  high: number;
}

/** One draw: a kind at one level, or every picture. */
interface Layer {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  buffer: THREE.InstancedInterleavedBuffer;
  /** Which band of distances it shows, and the kinds it holds (−1: every tree). */
  band: number;
  kind: number;
  triangles: number;
  count: number;
  last: number;
}

/**
 * `list` with zeros behind it up to a round number: how long a table is stands in the shader, so two woods with other
 * numbers of kinds would each compile their own.
 */
const filled = (list: readonly THREE.Vector4[], round: number): THREE.Vector4[] => [...list, ...Array.from({ length: (round - (list.length % round)) % round }, () => new THREE.Vector4())];

export class FoliageField {
  readonly group = new THREE.Group();
  materials: readonly THREE.NodeMaterial[] = [];
  readonly stats: FoliageStats = { plants: 0, cover: 0, meshes: 0, pictures: 0, draws: 0, triangles: 0, cells: 0, rebuilds: 0, squeeze: 1, textureBytes: 0 };

  private readonly kinds: FoliageKind[];
  private readonly slot = new Map<FoliageKindId, number>();
  /** Picture frames: a tree's place in the atlas, by kind (−1: none). */
  private readonly frame: number[] = [];
  private readonly cells = new Map<number, Cell>();
  private readonly grown = new Map<number, Cell | null>();
  private readonly layers: Layer[] = [];
  private tiles!: FoliageTileTextures;
  private atlas: Atlas | null = null;
  private readonly budget: FoliageBudget;
  private readonly cover: FoliageFieldOptions['cover'];
  private readonly coverPerKind: number;
  /** How far ground cover is made: the budget's distance, or further where one of its kinds is seen from further. */
  private readonly coverReach: number;
  private readonly season: FoliageSeason;

  private readonly uEye = uniform(new THREE.Vector3());
  private readonly uSnow = uniform(0);
  private readonly uWet = uniform(0);
  private readonly uSunDir = uniform(new THREE.Vector3(0.4, 0.8, 0.4));
  private readonly uSunColor = uniform(new THREE.Color(1, 1, 1));
  /** Leaf brightness, colour strength, wood brightness. */
  private readonly uTone = uniform(new THREE.Vector3(1, 1, 1));
  private readonly uPixels = uniform(600);
  private readonly bands: THREE.Vector4[];
  private readonly uBands: N;
  private readonly far: number[];

  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly look = new THREE.Vector3();
  private readonly lastLook = new THREE.Vector3();
  private squeeze = 1;
  private stale = true;
  private disposed = false;

  /** All of it at once, or bare for {@link build} to fill. */
  constructor(o: FoliageFieldOptions, bare = false) {
    this.budget = o.budget;
    this.cover = o.cover;
    this.coverPerKind = o.coverPerKind ?? 240;
    this.coverReach = o.budget.cover <= 0 ? 0 : greater(o.budget.cover, ...(o.kinds ?? []).map((k) => FOLIAGE_KINDS[k]).filter((k) => !k.tree).map((k) => k.reach * o.budget.low + MOVE));
    this.season = o.season ?? 'summer';
    this.group.name = 'foliage';
    const ids = [...new Set([...o.plants.map((p) => p.kind), ...(o.kinds ?? [])])];
    // Trees first: the picture frames are numbered by them.
    ids.sort((a, b) => Number(FOLIAGE_KINDS[b].tree) - Number(FOLIAGE_KINDS[a].tree) || (a < b ? -1 : 1));
    this.kinds = ids.map((id) => FOLIAGE_KINDS[id]);
    ids.forEach((id, i) => { this.slot.set(id, i); this.frame.push(FOLIAGE_KINDS[id].tree ? i : -1); });
    // Distance bands: three for tree meshes, one for the pictures, then two per low kind.
    const trees = this.kinds.filter((k) => k.tree).length;
    this.bands = Array.from({ length: 4 + (this.kinds.length - trees) * 2 }, () => new THREE.Vector4());
    this.far = this.bands.map(() => 0);
    this.uBands = uniformArray(filled(this.bands, 32), 'vec4');
    this.setBands();
    if (!bare) allAtOnce(this.fill(o));
  }

  /**
   * `new FoliageField(o)` in small steps, for one made while a game is being played (`allAtOnce`, `inSteps`). Nothing
   * of it is on the GPU before the first frame that shows it, so one given up half way needs no `dispose`.
   */
  static *build(o: FoliageFieldOptions): Steps<FoliageField> {
    const field = new FoliageField(o, true);
    yield* field.fill(o);
    return field;
  }

  private *fill(o: FoliageFieldOptions): Steps<void> {
    const trees = this.kinds.filter((k) => k.tree).length;
    const used = new Set<FoliageTile>(this.kinds.flatMap((k) => k.tiles));
    if (!used.size) used.add('rock');
    const images = yield* foliageTileSteps([...used], { size: o.budget.tile, relief: o.budget.relief, painted: o.painted });
    this.tiles = buildFoliageTileTextures(images, { surface: o.budget.relief, anisotropy: o.budget.relief ? 4 : 2 });
    yield 'plants: stacking the paintings';

    const mesh = this.meshMaterial(o);
    const materials: THREE.NodeMaterial[] = [mesh];
    yield 'plants: shading';
    yield* this.sow(o.plants);
    const layerOf = (t: FoliageTile) => this.tiles.layer.get(t)!;

    const near: { geometry: THREE.BufferGeometry }[] = [];
    for (const [i, kind] of this.kinds.entries()) {
      // Pictures are of the full mesh, whatever stands in front of them.
      if (kind.tree) near.push({ geometry: layFoliageGeometry(kind.build(0), layerOf, 0, 0) });
      const levels: FoliageLod[] = kind.tree ? [0, 1, 2] : kind.reach > 75 && kind.leaves === 'none' ? [0, 2] : [0];
      for (const [k, lod] of levels.entries()) {
        const band = kind.tree ? lod : 4 + (i - trees) * 2 + (levels.length > 1 ? k : 1);
        const source = layFoliageGeometry(kind.build(lod), layerOf, band, kind.sway);
        const layer = this.layer(source, mesh, i, band, this.room(i, band));
        layer.mesh.name = `foliage:${kind.id}:${lod}`;
        layer.mesh.castShadow = o.budget.shadows > 0 && (kind.tree || kind.reach > 75) && lod < 2;
        layer.mesh.receiveShadow = true;
        yield `plants: ${kind.id}`;
      }
    }
    if (trees) {
      this.atlas = new Atlas(near, this.tiles, o.budget.picture);
      const picture = this.pictureMaterial(o, this.atlas);
      materials.push(picture);
      const quad = new THREE.PlaneGeometry(1, 1);
      const layer = this.layer(quad, picture, -1, 3, this.room(-1, 3));
      layer.mesh.name = 'foliage:pictures';
      quad.dispose();
      yield 'plants: posing for pictures';
    }
    this.materials = materials;
    this.stats.textureBytes = this.tiles.bytes + (this.atlas?.bytes ?? 0);
  }

  /** Take the trees' pictures. Once, before the first frame that shows the field. */
  prepare(renderer: THREE.WebGPURenderer): void {
    for (const step of this.atlas?.steps(renderer, false) ?? []) step();
  }

  /**
   * {@link prepare} in steps, for a field made while a game is being played: run them in order, a frame or more apart.
   * Every tree is drawn close up from all sides for this, which can take longer than a frame lasts. Wait for what a
   * step returns before the next: the first has the pictures' pipelines compiled, beside the game and not in it.
   */
  prepareSteps(renderer: THREE.WebGPURenderer): (() => void | Promise<void>)[] {
    return this.atlas?.steps(renderer, true) ?? [];
  }

  private setBands(): void {
    const b = this.budget, s = this.squeeze;
    const edges = [0, b.full * s, b.street * s, b.mesh * s, b.far];
    const put = (i: number, from: number, to: number, last: boolean) => {
      // While one fades out the next fades in, over the same metres. The first never fades in, the last fades to nothing.
      this.bands[i].set(from * (1 - BLEND), from > 0 ? from : -1, last ? to * (1 - BLEND * 1.6) : to * (1 - BLEND), to);
      this.far[i] = to;
    };
    for (let i = 0; i < 3; i++) put(i, edges[i], edges[i + 1], false);
    put(3, edges[3], edges[4], true);
    const trees = this.kinds.filter((k) => k.tree).length;
    this.kinds.slice(trees).forEach((k, i) => {
      const reach = k.reach * b.low * (0.55 + 0.45 * s), near = lesser(24, reach * 0.4);
      const split = k.reach > 75 && k.leaves === 'none';
      put(4 + i * 2, 0, split ? near : 0, false);
      put(5 + i * 2, split ? near : 0, reach, true);
    });
  }

  /** Pack plants into cells. */
  private *sow(plants: readonly FoliagePlant[]): Steps<void> {
    const by = new Map<number, FoliagePlant[]>();
    for (const p of plants) {
      const key = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      const list = by.get(key);
      if (list) list.push(p); else by.set(key, [p]);
    }
    yield 'plants: sorting';
    for (const [key, list] of by) {
      this.cells.set(key, this.pack(list));
      yield 'plants: packing';
    }
    this.stats.plants = plants.length;
  }

  private pack(list: readonly FoliagePlant[]): Cell {
    const data = new Float32Array(list.length * STRIDE);
    const order = [...list].sort((a, b) => this.slot.get(a.kind)! - this.slot.get(b.kind)!);
    const buckets: Bucket[] = [];
    let low = Infinity, high = -Infinity;
    order.forEach((p, i) => {
      const slot = this.slot.get(p.kind)!, kind = this.kinds[slot], o = i * STRIDE, last = buckets.at(-1);
      if (last?.kind === slot) last.count++; else buckets.push({ kind: slot, from: i, count: 1 });
      const tall = p.tall ?? p.scale;
      low = lesser(low, p.y); high = greater(high, p.y + kind.height * tall);
      data[o] = p.x; data[o + 1] = p.y; data[o + 2] = p.z; data[o + 3] = p.turn;
      data[o + 4] = p.scale; data[o + 5] = tall; data[o + 6] = p.deep ?? p.scale;
      data[o + 7] = greater(0, this.frame[slot]) + lesser(0.999, greater(0, p.seed));
      tintOf(kind, p, this.season, data, o + 8);
    });
    return { x: Math.floor(order[0].x / CELL) * CELL, z: Math.floor(order[0].z / CELL) * CELL, data, buckets, low, high };
  }

  /** The most plants a layer can hold at once: the fullest neighbourhood its band can cover. */
  private room(kind: number, band: number): number {
    const r = Math.ceil((this.far[band] + MOVE + 1) / CELL + 0.5);
    const n = new Map<number, number>();
    for (const [key, c] of this.cells) {
      let sum = 0;
      for (const b of c.buckets) if (kind < 0 ? this.kinds[b.kind].tree : b.kind === kind) sum += b.count;
      if (sum) n.set(key, sum);
    }
    // Each cell's row of neighbours first, then those rows down a column: a square round the band's circle.
    const rows = new Map<number, number>(), all = new Map<number, number>();
    for (const [key, sum] of n) for (let d = -r; d <= r; d++) rows.set(key + d * 65536, (rows.get(key + d * 65536) ?? 0) + sum);
    for (const [key, sum] of rows) for (let d = -r; d <= r; d++) all.set(key + d, (all.get(key + d) ?? 0) + sum);
    let most = 0;
    for (const sum of all.values()) most = greater(most, sum);
    // Cover is made as it is reached: room for a cell's cap over the ground it can stand on.
    if (this.cover && kind >= 0 && !this.kinds[kind].tree) most += Math.ceil(((this.coverReach * 2 + CELL * 2) / CELL) ** 2) * this.coverPerKind;
    return greater(1, most);
  }

  private layer(source: THREE.BufferGeometry, material: THREE.Material, kind: number, band: number, room: number): Layer {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = source.index;
    for (const [name, a] of Object.entries(source.attributes)) geometry.setAttribute(name, a);
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(room * STRIDE), STRIDE, 1);
    buffer.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPose', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
    geometry.setAttribute('aForm', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
    geometry.setAttribute('aTint', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
    geometry.instanceCount = 1;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-1e4, -1e3, -1e4), new THREE.Vector3(1e4, 1e3, 1e4));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    const layer: Layer = { mesh, geometry, buffer, band, kind, triangles: source.index!.count / 3, count: 1, last: 0 };
    this.layers.push(layer);
    return layer;
  }

  /**
   * Follow the camera. Cheap when it hasn't moved; `pixels` is the height of the picture being drawn, for the
   * pictures' sharpness.
   */
  update(camera: THREE.Camera, pixels: number): void {
    if (this.disposed) return;
    const eye = this.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    const lens = camera.projectionMatrix.elements[5];
    this.uPixels.value = (pixels * lens) / 2;
    this.look.set(0, 0, -1).transformDirection(camera.matrixWorld);
    const grew = this.growCover(eye);
    const moved = eye.distanceToSquared(this.lastEye) > MOVE * MOVE || this.look.angleTo(this.lastLook) > TURN;
    if (!moved && !grew && !this.stale) return;
    this.stale = false;
    this.lastEye.copy(eye);
    this.lastLook.copy(this.look);
    this.gather(camera, eye);
    // Too much in view: draw the bands in. Room to spare: let them out again, slowly, or they would hunt.
    const share = this.stats.triangles / this.budget.triangles;
    const next = share > 1 ? greater(0.45, this.squeeze * greater(0.8, 0.98 / share)) : share < 0.72 && this.squeeze < 1 ? lesser(1, this.squeeze * 1.03) : this.squeeze;
    if (next !== this.squeeze) {
      this.squeeze = this.stats.squeeze = next;
      this.setBands();
      this.stale = true;
    }
  }

  /** Make the cover of cells that came near, two at most in a frame (one, if it is full), and forget those left behind. */
  private growCover(eye: THREE.Vector3): boolean {
    const cover = this.cover, reach = this.coverReach;
    if (!cover || reach <= 0) return false;
    let made = 0;
    const x0 = Math.floor((eye.x - reach) / CELL), x1 = Math.floor((eye.x + reach) / CELL);
    const z0 = Math.floor((eye.z - reach) / CELL), z1 = Math.floor((eye.z + reach) / CELL);
    // The nearest first.
    let best: [number, number, number] | null = null;
    for (let n = 0; n < 2; n++) {
      best = null;
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (this.grown.has(cellKey(x, z))) continue;
          const d = Math.hypot((x + 0.5) * CELL - eye.x, (z + 0.5) * CELL - eye.z);
          if (!best || d < best[0]) best = [d, x, z];
        }
      }
      if (!best) break;
      const [, x, z] = best;
      const plants = capped(cover(x * CELL, z * CELL, CELL, this.budget.coverDensity), this.coverPerKind);
      this.grown.set(cellKey(x, z), plants.length ? this.pack(plants) : null);
      this.stats.cover += plants.length;
      made++;
      if (plants.length >= MANY) break;
    }
    if (made) {
      for (const [key, cell] of this.grown) {
        const [x, z] = keyCell(key);
        if (x < x0 - 2 || x > x1 + 2 || z < z0 - 2 || z > z1 + 2) {
          this.stats.cover -= cell ? cell.data.length / STRIDE : 0;
          this.grown.delete(key);
        }
      }
    }
    return made > 0;
  }

  /** Go through the cells near the camera and copy what each level shows. */
  private gather(camera: THREE.Camera, eye: THREE.Vector3): void {
    const s = this.stats, e = camera.projectionMatrix.elements;
    for (const l of this.layers) l.count = 0;
    s.cells = 0;
    // A widened view cone on the ground: nothing pops in at the edge while the camera turns up to the next copy.
    const half = Math.atan(1 / greater(0.05, e[0])) + TURN + 0.05;
    const flat = Math.hypot(this.look.x, this.look.z);
    // Looking steeply down or up, the cone covers every direction.
    const open = flat < 0.55 || half > 1.4;
    const lx = this.look.x / greater(flat, 1e-3), lz = this.look.z / greater(flat, 1e-3);
    const tilt = Math.cos(lesser(1.5, half / lesser(1, flat * 1.02)));
    const reach = greater(...this.far) + CELL;
    const around = greater(this.budget.shadows, 14);
    const visit = (c: Cell) => {
      const nx = lesser(greater(eye.x, c.x), c.x + CELL) - eye.x, nz = lesser(greater(eye.z, c.z), c.z + CELL) - eye.z;
      const near = Math.hypot(nx, nz);
      if (near > reach) return;
      if (near > around && !open) {
        const mx = c.x + CELL / 2 - eye.x, mz = c.z + CELL / 2 - eye.z, d = Math.hypot(mx, mz);
        // The cell as a disc: its centre may be off the cone by the angle its radius covers.
        const slack = Math.asin(lesser(1, (CELL * 0.75 + 5) / d));
        if (Math.acos(greater(-1, lesser(1, (mx * lx + mz * lz) / d))) - slack > Math.acos(tilt)) return;
      }
      s.cells++;
      const fx0 = greater(Math.abs(c.x - eye.x), Math.abs(c.x + CELL - eye.x)), fz0 = greater(Math.abs(c.z - eye.z), Math.abs(c.z + CELL - eye.z));
      const farthest = Math.hypot(fx0, fz0);
      for (const l of this.layers) {
        const band = this.bands[l.band], from = band.x - MOVE - 1, to = band.w + MOVE + 1;
        if (band.w <= 0 || farthest < from || near > to) continue;
        const whole = near >= from && farthest <= to;
        for (const b of c.buckets) {
          if (l.kind < 0 ? this.frame[b.kind] < 0 : l.kind !== b.kind) continue;
          this.copy(l, c, b, whole, eye, from, to);
        }
      }
    };
    const x0 = Math.floor((eye.x - reach) / CELL), x1 = Math.floor((eye.x + reach) / CELL);
    const z0 = Math.floor((eye.z - reach) / CELL), z1 = Math.floor((eye.z + reach) / CELL);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) < this.cells.size) {
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const c = this.cells.get(cellKey(x, z)); if (c) visit(c); }
    } else for (const c of this.cells.values()) visit(c);
    for (const c of this.grown.values()) if (c) visit(c);

    s.meshes = s.pictures = s.draws = s.triangles = 0;
    for (const l of this.layers) {
      l.mesh.visible = l.count > 0;
      // Never none: a hidden draw still has to compile while loading.
      l.geometry.instanceCount = greater(1, l.count);
      if (l.count) {
        l.buffer.clearUpdateRanges();
        l.buffer.addUpdateRange(0, l.count * STRIDE);
        l.buffer.needsUpdate = true;
        s.draws++;
        s.triangles += l.count * l.triangles;
        if (l.kind < 0) s.pictures += l.count; else s.meshes += l.count;
      }
    }
    s.rebuilds++;
  }

  private copy(l: Layer, c: Cell, b: Bucket, whole: boolean, eye: THREE.Vector3, from: number, to: number): void {
    const out = l.buffer.array as Float32Array, room = out.length / STRIDE;
    if (whole) {
      const n = lesser(b.count, room - l.count);
      if (n <= 0) return;
      out.set(c.data.subarray(b.from * STRIDE, (b.from + n) * STRIDE), l.count * STRIDE);
      l.count += n;
      return;
    }
    const d = c.data, a2 = from > 0 ? from * from : -1, z2 = to * to;
    for (let i = b.from, end = b.from + b.count; i < end && l.count < room; i++) {
      const o = i * STRIDE, dx = d[o] - eye.x, dz = d[o + 2] - eye.z, q = dx * dx + dz * dz;
      if (q < a2 || q > z2) continue;
      let w = l.count++ * STRIDE;
      for (let k = o; k < o + STRIDE; k++) out[w++] = d[k];
    }
  }

  /** How much snow lies on the plants and how wet they are, 0..1. */
  weather(snow: number, wet: number): void {
    this.uSnow.value = snow;
    this.uWet.value = wet;
  }

  light(l: FoliageLight): void {
    this.uSunDir.value.copy(l.dir);
    this.uSunColor.value.copy(l.color);
  }

  /** Leaf brightness, how strong its colour is, and wood brightness: to sit in a scene's own palette. */
  tone(leaf: number, colour: number, wood: number): void {
    this.uTone.value.set(leaf, colour, wood);
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const l of this.layers) l.geometry.dispose();
    for (const m of this.materials) m.dispose();
    this.tiles.dispose();
    this.atlas?.dispose();
    this.cells.clear();
    this.grown.clear();
  }

  // ---- Shaders

  /** 0..1 in, 1..2 out: how far a plant this far away is into its band (whole at 1), as the screen's dots decide. */
  private fade(distance: N, band: N): N {
    const b = this.uBands.element(band);
    const into = select(b.y.lessThan(0), float(1), smoothstep(b.x, max(b.y, b.x.add(0.01)), distance));
    const out = smoothstep(b.z, max(b.w, b.z.add(0.01)), distance);
    return vec2(into, out);
  }

  /** Leaves and wood as they are lit: the tile's own colour, the season's, the weather's. */
  private paint(raw: N, leaf: N, spray: N, seed: N, tint: N, up: N, place: N): N {
    const luma = dot(raw, vec3(0.3, 0.59, 0.11));
    const own = mix(vec3(luma), raw, this.uTone.y).mul(this.uTone.x);
    // Which sprays have turned: all of them at 1, some at 0.5. Past 1 only pale petals take the colour.
    const pale = min(raw.r, min(raw.g, raw.b)).div(max(max(raw.r, max(raw.g, raw.b)), 1e-3));
    const turned = select(tint.w.greaterThan(1.5), smoothstep(0.45, 0.7, pale), smoothstep(0, 0.2, tint.w.mul(1.2).sub(spray)));
    const hue = select(tint.w.greaterThan(1.5), raw, vec3(clamp(luma.mul(4.2), 0.16, 1.2)));
    const drift = sin(place.x.mul(0.045)).mul(cos(place.y.mul(0.041))).mul(0.5).add(0.5);
    const vary = mix(0.84, 1.14, seed).mul(mix(0.92, 1.08, spray));
    const leaves = mix(own.mul(mix(vec3(0.93, 0.97, 1.04), vec3(1.07, 1.01, 0.88), drift)), tint.rgb.mul(hue), turned).mul(vary);
    const wood = raw.mul(this.uTone.z).mul(mix(0.9, 1.1, seed));
    const dry = mix(wood, leaves, leaf).mul(mix(1, mix(0.62, 0.8, leaf), this.uWet));
    // Snow lies where a surface faces up, and on leaves only on their lit, outer parts: the green shows under it.
    const lit = clamp(luma.mul(4.2), 0, 1), holds = up.add(spray.sub(0.5).mul(0.35)).add(mix(float(0), lit.sub(0.75), leaf));
    const lying = smoothstep(0.12, 0.62, holds).mul(this.uSnow).mul(mix(0.75, 0.95, leaf));
    return mix(dry, vec3(0.86, 0.91, 0.98).mul(mix(float(1), lit.mul(0.25).add(0.78), leaf)), lying);
  }

  /** Sun through the leaves, seen from behind them and round their edges. */
  private glow(color: N, normal: N, leaf: N): N {
    const back = pow(max(dot(normalize(positionWorld.sub(cameraPosition)), this.uSunDir), 0), 4).mul(0.5);
    const wrap = max(dot(normal, this.uSunDir).negate(), 0).mul(0.24);
    return color.mul(this.uSunColor).mul(leaf).mul(back.add(wrap)).mul(smoothstep(0, 0.12, this.uSunDir.y));
  }

  private meshMaterial(o: FoliageFieldOptions): THREE.NodeMaterial {
    const material = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    material.name = o.name ?? 'foliage';
    const pose: N = attribute('aPose', 'vec4'), form: N = attribute('aForm', 'vec4'), tint: N = attribute('aTint', 'vec4');
    const aSkin: N = attribute('aSkin', 'vec4'), aLeaf: N = attribute('aLeaf', 'vec4');
    const st: N = uv(0);
    const coord: N = attribute('uv', 'vec3');
    const turn = (v: N): N => { const c = cos(pose.w), s = sin(pose.w); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))); };
    const seed = fract(form.w);

    const far = length(this.uEye.xz.sub(pose.xz));
    const band = floor(coord.z).toInt(), sway = fract(coord.z);
    const vFade: N = varying(this.fade(far, band), 'vFoliageFade');
    const vNormal: N = varying(turn(aSkin.xyz.div(form.xyz)), 'vFoliageNormal');
    const vLeaf: N = varying(aLeaf, 'vFoliageLeaf');
    const vTint: N = varying(tint, 'vFoliageTint');
    // The tile, + for leaves and − for wood; the plant's seed; its place.
    const vPlant: N = varying(vec4(aSkin.w.mul(127), seed, pose.xz), 'vFoliagePlant');

    const leaf = step(0, vPlant.x);
    const layer = abs(vPlant.x).sub(1).add(0.5).toInt();
    const picture: N = (texture(this.tiles.color, st) as N).depth(layer);
    // Leaves thin out in the smaller mips: let more of them count as leaf the further they are.
    const away = clamp(length(cameraPosition.sub(positionWorld)).div(70), 0, 1);
    // Winter (a tint below nothing) has taken the leaves.
    const solid = leaf.lessThan(0.5).or(picture.a.mul(away.mul(0.9).add(1)).greaterThan(0.42).and(vTint.w.greaterThan(-0.5)));
    const dots = ignDither(screenCoordinate.xy);
    material.maskNode = material.maskShadowNode = solid.and(vFade.x.greaterThan(dots)).and(vFade.y.lessThanEqual(dots));

    const w = o.wind;
    fx(material).add({
      id: 'foliage',
      slots: {
        position: () => Fn((builder: THREE.NodeBuilder) => {
          const local: N = (positionGeometry.mul(form.xyz) as N).toVar();
          // No two stand the same: each bows its own way.
          const height = aLeaf.x, bend = aLeaf.y;
          const lean = height.mul(height).mul(form.y).mul(0.36).mul(select(coord.z.lessThan(3), 1, 0));
          local.x.addAssign(sin(seed.mul(39.7)).mul(lean));
          local.z.addAssign(cos(seed.mul(53.3)).mul(lean));
          const world = pose.xyz.add(turn(local)).toVar();
          const gust = w.windAt(pose.xz).toVar();
          const reach = sway.mul(form.y);
          /** Where the wind has this corner at time `t`. */
          const blown = (t: N): N => {
            const at: N = world.toVar();
            const swing = height.mul(height).add(bend.mul(sin(t.mul(1.8).add(seed.mul(17)).add(at.y.mul(0.65))).mul(0.18).add(0.18)));
            const shiver = bend.mul(sin(t.mul(5.6).add(at.x.mul(2.6)).add(at.z.mul(2.3)).add(seed.mul(41)))).mul(0.1).mul(gust.z.mul(0.8).add(0.35));
            at.x.addAssign(gust.x.mul(swing).add(shiver).mul(reach));
            at.z.addAssign(gust.y.mul(swing).add(shiver.mul(0.7)).mul(reach));
            at.y.subAssign(length(gust.xy).mul(swing).mul(reach).mul(0.12));
            return at;
          };
          const now = blown(w.uTime);
          // Outside its band a plant shrinks to a point, and costs no pixels.
          const there = this.fade(far, band);
          const gone = there.x.lessThanEqual(0).or(there.y.greaterThanEqual(1));
          // Its motion on screen is the camera's and its own sway's since the last frame. (A gust rolls by too slowly to count.)
          if (withLast(builder)) (positionPrevious as N).assign(select(gone, pose.xyz, blown(w.uTimeBefore ?? w.uTime)));
          return select(gone, pose.xyz, now) as N;
        })() as N,
        color: () => Fn(() => {
          const n = normalize(vNormal);
          return vec4(this.paint(picture.rgb, leaf, vLeaf.w, vPlant.y, vTint, n.y, vPlant.zw).mul(vLeaf.z), 1);
        })() as N,
        normal: () => Fn(() => {
          const n: N = (normalize(vNormal) as N).toVar();
          if (this.tiles.surface) {
            const bump = (texture(this.tiles.surface, st) as N).depth(layer).xy.mul(2).sub(1).mul(float(1).sub(smoothstep(14, 46, length(cameraPosition.sub(positionWorld)))));
            const side = normalize(cross(select(abs(n.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), n));
            n.assign(normalize(n.add(side.mul(bump.x)).add(cross(n, side).mul(bump.y))));
          }
          return normalize(cameraViewMatrix.mul(vec4(n, 0)).xyz);
        })() as N,
        emissive: (prev) => (prev as N).add(this.glow(this.paint(picture.rgb, leaf, vLeaf.w, vPlant.y, vTint, float(0), vPlant.zw), normalize(vNormal), leaf.mul(vLeaf.z))) as N,
      },
    });
    material.userData.standsAt = pose.xz;
    o.dress?.(material);
    return material;
  }

  private pictureMaterial(o: FoliageFieldOptions, atlas: Atlas): THREE.NodeMaterial {
    const material = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    material.name = `${o.name ?? 'foliage'}-pictures`;
    const pose: N = attribute('aPose', 'vec4'), form: N = attribute('aForm', 'vec4'), tint: N = attribute('aTint', 'vec4');
    const seed = fract(form.w), frames = uniformArray(filled(atlas.frames, 16), 'vec4');
    const frame: N = frames.element(floor(form.w).add(0.5).toInt());
    const far = length(this.uEye.xz.sub(pose.xz));
    const centre = pose.xyz.add(vec3(0, frame.x.mul(form.y), 0));
    const toEye: N = normalize(this.uEye.sub(centre));
    const right: N = normalize(cross(vec3(0, 1, 0), toEye));
    // Upright until the camera is well above it, so a trunk stays on its spot.
    const up: N = normalize(mix(vec3(0, 1, 0), cross(toEye, right), smoothstep(0.12, 0.45, toEye.y)));
    const size: N = max(form.x, form.y).mul(frame.y).mul(2);

    const vFade: N = varying(this.fade(far, 3), 'vPictureFade');
    const vTint: N = varying(tint, 'vPictureTint');
    const vPlant: N = varying(vec4(frame.zw, seed, size.mul(this.uPixels).div(max(length(this.uEye.sub(centre)), 1))), 'vPicturePlant');
    const vPlace: N = varying(pose.xz, 'vPicturePlace');
    const vRight: N = varying(right, 'vPictureRight'), vUp: N = varying(up, 'vPictureUp'), vEye: N = varying(toEye, 'vPictureEye');
    // Which picture: how far round the camera stands, and how high.
    const round = mod(atan(toEye.x, toEye.z).sub(pose.w).div(Math.PI * 2).add(2), 1).mul(ROUND);
    const rise = asin(clamp(toEye.y, -1, 1));
    const high = clamp(rise.sub(HEIGHTS[0]).div(HEIGHTS[1] - HEIGHTS[0]), 0, 1).add(clamp(rise.sub(HEIGHTS[1]).div(HEIGHTS[2] - HEIGHTS[1]), 0, 1));
    const vView: N = varying(vec2(round, high), 'vPictureView');

    const uAtlasStep: N = o.uniformAtlas ? uniform(new THREE.Vector2(...atlas.step)) : null;
    const uAtlasCell: N = o.uniformAtlas ? uniform(atlas.cell) : null;
    const at: N = Fn(() => {
      // Between two pictures the screen's dots choose, so a turn melts from one to the next.
      const dots = ignDither(screenCoordinate.xy.add(vec2(17.3, 5.1)));
      const pick = (v: N) => { const whole = floor(v), part = smoothstep(0.25, 0.75, fract(v)); return whole.add(select(part.greaterThan(dots), 1, 0)); };
      const cell = vec2(mod(pick(vView.x), ROUND), min(pick(vView.y), HEIGHTS.length - 1));
      const pad = uAtlasCell ? float(1).div(uAtlasCell) : 1 / atlas.cell;
      const span = uAtlasCell ? float(1).sub(float(2).div(uAtlasCell)) : 1 - 2 / atlas.cell;
      const inside = uv().mul(span).add(pad);
      // Rows run down from the top, as the renderer's own targets do.
      return vPlant.xy.add(cell.add(vec2(inside.x, float(1).sub(inside.y))).mul(uAtlasStep ?? vec2(...atlas.step)));
    })();
    const cellNode: N = uAtlasCell ?? float(atlas.cell);
    const level = clamp(sqrt(max(cellNode.div(max(vPlant.w, 1)), 1)).sub(1).mul(2.2), 0, 3);
    const shape: N = (texture(atlas.color, at) as N).level(level);
    const facts: N = (texture(atlas.facts, at) as N).level(level);
    const cover = max(shape.a, 0.05);
    const leafy = facts.z.div(cover), leaf = smoothstep(0.1, 0.2, leafy), spray = clamp(leafy.sub(0.25).div(0.75), 0, 1);
    const solid = shape.a.greaterThan(0.36).and(leaf.lessThan(0.5).or(vTint.w.greaterThan(-0.5)));
    const dots = ignDither(screenCoordinate.xy);
    material.maskNode = material.maskShadowNode = solid.and(vFade.x.greaterThan(dots)).and(vFade.y.lessThanEqual(dots));
    const bare = shape.rgb.div(cover);
    const raw = bare.mul(bare), shade = facts.w.div(cover);
    const normal: N = Fn(() => {
      const n: N = facts.xy.div(cover).mul(2).sub(1);
      const out = sqrt(max(float(1).sub(dot(n, n)), 0.02));
      return normalize(vRight.mul(n.x).add(vUp.mul(n.y)).add(vEye.mul(out)));
    })();

    fx(material).add({
      id: 'foliage-pictures',
      slots: {
        position: () => Fn((builder: THREE.NodeBuilder) => {
          const p = positionLocal as N;
          const there = this.fade(far, 3);
          const gone = there.x.lessThanEqual(0).or(there.y.greaterThanEqual(1));
          const at: N = (select(gone, pose.xyz, centre.add(right.mul(p.x.mul(size))).add(up.mul(p.y.mul(size)))) as N).toVar();
          // It stands still: what moves it on screen is the camera.
          if (withLast(builder)) (positionPrevious as N).assign(at);
          return at;
        })() as N,
        color: () => Fn(() => {
          return vec4(this.paint(raw, leaf, spray, vPlant.z, vTint, normal.y, vPlace).mul(shade), 1);
        })() as N,
        normal: () => normalize(cameraViewMatrix.mul(vec4(normal, 0)).xyz) as N,
        emissive: (prev) => (prev as N).add(this.glow(this.paint(raw, leaf, spray, vPlant.z, vTint, float(0), vPlace), normal, leaf.mul(shade))) as N,
      },
    });
    material.userData.standsAt = pose.xz;
    o.dress?.(material);
    return material;
  }
}

/**
 * Pictures of each tree from eight sides and three heights, two images in one go each: colour (square roots, so dark
 * bark keeps its steps) and facts (the normal as the camera saw it, leaf and spray, shade). Both carry coverage in the
 * way premultiplied colour does, so the smaller mips stay clean at the edges.
 */
class Atlas {
  readonly frames: THREE.Vector4[];
  readonly step: [number, number];
  readonly cell: number;
  readonly bytes: number;
  private readonly targets: [THREE.RenderTarget, THREE.RenderTarget];
  private readonly bakeDepth: THREE.DepthTexture;
  private depthDropped = false;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly materials: [THREE.MeshBasicNodeMaterial, THREE.MeshBasicNodeMaterial];
  private taken = false;

  constructor(private readonly sitters: { geometry: THREE.BufferGeometry }[], tiles: FoliageTileTextures, cell: number) {
    this.cell = cell;
    const across = sitters.length > 2 ? 2 : 1, down = Math.ceil(sitters.length / across);
    const cols = across * ROUND, rows = down * HEIGHTS.length;
    this.step = [1 / cols, 1 / rows];
    this.bakeDepth = new THREE.DepthTexture(cols * cell, rows * cell);
    this.bakeDepth.type = THREE.UnsignedIntType;
    const target = (name: string) => {
      const t = new THREE.RenderTarget(cols * cell, rows * cell, { type: THREE.UnsignedByteType, depthBuffer: true, depthTexture: this.bakeDepth, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      t.texture.name = name;
      t.texture.colorSpace = THREE.NoColorSpace;
      return t;
    };
    this.targets = [target('foliage: pictures'), target('foliage: picture facts')];
    this.bytes = Math.round(cols * cell * rows * cell * 4 * 2 * (4 / 3));
    this.camera = new THREE.OrthographicCamera(0, cols, 0, -rows, 0.1, 10);
    this.camera.position.z = 5;
    this.materials = [this.material(tiles, false), this.material(tiles, true)];
    this.frames = sitters.map(({ geometry }, i) => {
      geometry.computeBoundingBox();
      const b = geometry.boundingBox!, r = greater(-b.min.x, b.max.x, -b.min.z, b.max.z);
      const low = greater(-0.2, b.min.y), middle = (b.max.y + low) / 2;
      // From high up a crown is as wide as it is round: room for whichever is larger.
      const half = greater(r, (b.max.y - low) / 2) * 1.04;
      const col = (i % across) * ROUND, row = Math.floor(i / across) * HEIGHTS.length;
      for (let h = 0; h < HEIGHTS.length; h++) {
        for (let k = 0; k < ROUND; k++) {
          const m = new THREE.Mesh(geometry, this.materials[0]);
          m.matrixAutoUpdate = false;
          m.frustumCulled = false;
          m.matrix.makeTranslation(col + k + 0.5, -(row + h + 0.5), 0)
            .multiply(new THREE.Matrix4().makeScale(0.5 / half, 0.5 / half, 0.5 / half))
            .multiply(new THREE.Matrix4().makeRotationX(HEIGHTS[h]))
            .multiply(new THREE.Matrix4().makeRotationY((-k / ROUND) * Math.PI * 2))
            .multiply(new THREE.Matrix4().makeTranslation(0, -middle, 0));
          this.scene.add(m);
        }
      }
      return new THREE.Vector4(middle, half, col / cols, row / rows);
    });
  }

  get color(): THREE.Texture { return this.targets[0].texture; }
  get facts(): THREE.Texture { return this.targets[1].texture; }

  private material(tiles: FoliageTileTextures, facts: boolean): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending });
    m.name = facts ? 'foliage-picture-facts' : 'foliage-picture';
    m.fog = false;
    m.toneMapped = false;
    const aSkin: N = attribute('aSkin', 'vec4'), aLeaf: N = attribute('aLeaf', 'vec4');
    const code: N = varying(aSkin.w.mul(127), 'vSitterTile'), v: N = varying(aLeaf, 'vSitterLeaf');
    const n: N = varying(modelWorldMatrix.mul(vec4(aSkin.xyz, 0)).xyz, 'vSitterNormal');
    const leaf: N = step(0, code);
    const raw: N = (texture(tiles.color, uv()) as N).depth(abs(code).sub(1).add(0.5).toInt());
    m.colorNode = Fn(() => {
      Discard(leaf.greaterThan(0.5).and(raw.a.lessThan(0.4)));
      if (!facts) return vec4(sqrt(raw.rgb) as N, 1);
      const seen: N = (normalize(n) as N).toVar();
      // A leaf bent away from the camera still shows it a face.
      seen.z.assign(abs(seen.z));
      return vec4(seen.xy.mul(0.5).add(0.5), leaf.mul(v.w.mul(0.75).add(0.25)), v.z);
    })();
    return m;
  }

  /**
   * The pictures still to take, a strip of one tree's in each step (its views from one height). `ahead`: first a step
   * that compiles what they are taken with, to be waited for.
   */
  steps(renderer: THREE.WebGPURenderer, ahead: boolean): (() => void | Promise<void>)[] {
    if (this.taken) return [];
    this.taken = true;
    this.camera.updateMatrixWorld();
    this.scene.updateMatrixWorld(true);
    const sitters = [...this.scene.children] as THREE.Mesh[];
    const out: (() => void | Promise<void>)[] = [];
    if (ahead) out.push(() => compileAhead(renderer, () => this.targets.forEach((t, i) => this.shoot(renderer, t, sitters.slice(0, 1), this.materials[i], true))));
    this.targets.forEach((t, i) => {
      for (let at = 0; at < sitters.length; at += ROUND) out.push(() => this.shoot(renderer, t, sitters.slice(at, at + ROUND), this.materials[i], at === 0));
    });
    out.push(() => this.leave(renderer));
    return out;
  }

  /** Draw `sitters` into `target`, onto a blank sheet (`first`) or beside what is there: no two share a place. */
  private shoot(renderer: THREE.WebGPURenderer, target: THREE.RenderTarget, sitters: readonly THREE.Mesh[], material: THREE.Material, first: boolean): void {
    const before = renderer.getRenderTarget(), auto = renderer.autoClear, alpha = renderer.getClearAlpha(), scissor = renderer.getScissorTest();
    const clear = renderer.getClearColor(new THREE.Color());
    this.scene.clear();
    for (const m of sitters) {
      m.material = material;
      this.scene.add(m);
    }
    try {
      renderer.autoClear = first;
      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(before);
      renderer.setScissorTest(scissor);
      renderer.setClearColor(clear, alpha);
      renderer.autoClear = auto;
    }
  }

  /** The sitters and bake depth buffer are only needed once. */
  private leave(renderer?: THREE.WebGPURenderer): void {
    this.scene.clear();
    for (const s of this.sitters) s.geometry.dispose();
    for (const m of this.materials) m.dispose();
    if (!this.depthDropped) {
      this.depthDropped = true;
      for (const t of this.targets) t.depthTexture = null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b = (renderer as any)?.backend;
      if (b?.has?.(this.bakeDepth)) {
        try { b.destroyTexture(this.bakeDepth); } catch { /* ignore */ }
      }
      this.bakeDepth.dispose();
    }
  }

  dispose(): void {
    this.leave();
    for (const t of this.targets) t.dispose();
  }
}
