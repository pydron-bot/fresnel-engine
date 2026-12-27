/**
 * What stands on the ground close by: trees that suit the climate, boulders, icebergs, grass round one's feet, and the
 * houses of a town along its streets. All of it hangs on fixed patterns of cells, so one always finds the same tree
 * again; only the cells round the camera are worked out, a few in a frame. Everything of a kind and fineness is one
 * draw. A sun map of the nearest trees and houses gives them shadows.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, dot, exp, float, floor, Fn, fract, If, length, max, min, mix, normalize, positionGeometry, screenCoordinate, select, sin, smoothstep, step, texture, uniform, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import type { Steps } from '../../core/steps';
import { treeMaps } from '../trees/grove';
import { DesignedTree } from '../trees/grow';
import { mesh } from '../trees/mesh';
import { throughAir, type AirNodes } from './air';
import { BLOCK, builtUp, peopleAt, townNear, type Town } from './cities';
import { barkPicture, boughPicture, berg, boulder, spruce, tuft } from './growth';
import { FACES, squareAt, type Square } from './quadtree';
import { fifth, read } from './read';
import { landAt, newPlace, PLANET_RADIUS, smooth, type Place } from './shape';
import { townHaze, type PlanetView } from './view';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface StandingBudget {
  /** Trees drawn at most, in how wide a round (m), and how near they are drawn with more leaves. */
  trees: number;
  reach: number;
  near: number;
  /** Of those at most. */
  close: number;
  /** From how far on they are drawn with the fewest triangles (m). */
  last: number;
  /** Boulders and icebergs drawn at most. */
  stones: number;
  /** Tufts of grass drawn at most, in how wide a round (m), and blades in each. */
  tufts: number;
  meadow: number;
  blades: number;
  /** Houses drawn at most, and in how wide a round (m). */
  houses: number;
  town: number;
  /** Texels a side of the sun map; 0 for none. */
  shadow: number;
  /** Cells worked out in a frame. */
  cells: number;
}

const KINDS = ['palm', 'broad leaves', 'spruce', 'boulder', 'iceberg'] as const;
const PALM = 0, BROAD = 1, SPRUCE = 2, STONE = 3, BERG = 4;
/** Size of each at most, about, and metres it is high at size 1. */
const SIZE = [1.15, 1.75, 1.75], TALL = [14, 14, 14, 2, 3.4];
/** The patterns of cells: about 19 m a side for trees and stones, 1.2 m for grass. */
const TREE_LEVEL = 18, GRASS_LEVEL = 22;
/** Half the width of the sun map, metres. */
const SUN_MAP = 105;

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c + 7, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** A round of cells that moves with the camera; a cell keeps its place in it as long as it is inside. */
class Ring {
  readonly ix: Int32Array;
  readonly iy: Int32Array;
  /** Six numbers a cell: the foot (m from the planet's middle), and three for whoever fills it. Kind -1: empty. */
  readonly data: Float64Array;
  readonly kind: Int8Array;
  private at = 0;
  constructor(readonly n: number) {
    this.ix = new Int32Array(n * n).fill(-(2 ** 30));
    this.iy = new Int32Array(n * n);
    this.data = new Float64Array(n * n * 6);
    this.kind = new Int8Array(n * n).fill(-1);
  }
  clear(): void {
    this.ix.fill(-(2 ** 30));
    this.kind.fill(-1);
  }
  /** Goes round once at most and has up to `most` cells filled that belong round (cx, cy) now; whether some are left. */
  turn(cx: number, cy: number, most: number, fill: (slot: number, ix: number, iy: number) => void): boolean {
    const { n } = this, half = n >> 1;
    for (let k = 0; k < n * n; k++) {
      const s = this.at, sx = s % n, sy = (s / n) | 0;
      const ix = cx - half + ((((sx - cx + half) % n) + n) % n), iy = cy - half + ((((sy - cy + half) % n) + n) % n);
      if (this.ix[s] !== ix || this.iy[s] !== iy) {
        if (most-- <= 0) return true;
        this.ix[s] = ix;
        this.iy[s] = iy;
        this.kind[s] = -1;
        fill(s, ix, iy);
      }
      this.at = (s + 1) % (n * n);
    }
    return false;
  }
}

/** Copies of one mesh: eight numbers each. */
class Copies {
  readonly mesh: THREE.Mesh;
  readonly geometry = new THREE.InstancedBufferGeometry();
  readonly a: THREE.InstancedBufferAttribute;
  readonly b: THREE.InstancedBufferAttribute;
  count = 0;
  constructor(from: THREE.BufferGeometry, readonly most: number, material: THREE.Material) {
    for (const [name, buffer] of Object.entries(from.attributes)) this.geometry.setAttribute(name, buffer as THREE.BufferAttribute);
    this.geometry.setIndex(from.index);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4);
    for (const t of [this.a, this.b]) t.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('copyA', this.a);
    this.geometry.setAttribute('copyB', this.b);
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  add(x: number, y: number, z: number, w: number, p: number, q: number, r: number, s: number): void {
    if (this.count >= this.most) return;
    const o = this.count++ * 4, a = this.a.array, b = this.b.array;
    a[o] = x;
    a[o + 1] = y;
    a[o + 2] = z;
    a[o + 3] = w;
    b[o] = p;
    b[o + 1] = q;
    b[o + 2] = r;
    b[o + 3] = s;
  }
  send(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const t of [this.a, this.b]) {
      t.clearUpdateRanges();
      t.addUpdateRange(0, this.count * 4);
      t.needsUpdate = true;
    }
  }
  get triangles(): number {
    return (this.count * this.geometry.index!.count) / 3;
  }
}

/** A box without a floor, sides 1 to -1 and 0 to 1 up; `uv` runs round each wall. */
function box(): THREE.BufferGeometry {
  const at: number[] = [], out: number[] = [], index: number[] = [];
  for (let i = 0; i < 4; i++) {
    const c = [1, 0, -1, 0][i], s = [0, 1, 0, -1][i], o = at.length / 3;
    for (const [along, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      at.push(c - s * along, y, s + c * along);
      out.push(c, 0, s);
    }
    index.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }
  const o = at.length / 3;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    at.push(x, 1, z);
    out.push(0, 1, 0);
  }
  index.push(o, o + 2, o + 1, o, o + 3, o + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
  g.setIndex(index);
  return g;
}

/** Shadows of what stands near the camera, read by the ground, too. */
export class SunMap {
  readonly target: THREE.RenderTarget;
  /** The two ways across the map, each over half its width. */
  readonly right: N = uniform(new THREE.Vector3());
  readonly over: N = uniform(new THREE.Vector3());
  readonly shift: N = uniform(new THREE.Vector2());
  readonly on: N = uniform(0);
  constructor(readonly size: number, private readonly view: PlanetView) {
    this.target = new THREE.RenderTarget(Math.max(1, size), Math.max(1, size), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.target.texture.name = 'planet: sun map';
  }
  /** Looks along the sun; `eye` is the camera from the planet's middle, so that the texels stay where they are. */
  look(sun: THREE.Vector3, up: THREE.Vector3, ex: number, ey: number, ez: number): void {
    const r = this.right.value as THREE.Vector3, o = this.over.value as THREE.Vector3;
    r.crossVectors(up, sun).normalize();
    o.crossVectors(sun, r).normalize();
    const texel = (2 * SUN_MAP) / this.size, a = ex * r.x + ey * r.y + ez * r.z, b = ex * o.x + ey * o.y + ez * o.z;
    this.shift.value.set((a - Math.floor(a / texel) * texel) / SUN_MAP, (b - Math.floor(b / texel) * texel) / SUN_MAP);
    r.divideScalar(SUN_MAP);
    o.divideScalar(SUN_MAP);
  }
  /** Where a place (from the camera, m) lies on the map, -1 to 1. */
  at(p: N): N {
    return vec2(dot(p, this.right), dot(p, this.over)).add(this.shift);
  }
  clip(p: N): N {
    const q = this.at(p), z = dot(p, this.view.sun).mul(-0.5 / 700).add(0.5);
    return vec4(q, this.view.webgl ? z.mul(2).sub(1) : z, 1);
  }
  /** Share of the sun that gets to a place, 0 to 1. */
  share(p: N, soft: N = float(0)): N {
    if (!this.size) return float(1);
    return (Fn as N)(() => {
      const lit = float(1).toVar();
      If(this.on.greaterThan(0.001), () => {
        const q = this.at(p).toVar(), edge = smoothstep(1, 0.85, max(abs(q.x), abs(q.y))).mul(this.on).toVar();
        If(edge.greaterThan(0.001), () => {
          const s = vec2(q.x.mul(0.5).add(0.5), q.y.mul(-0.5).add(0.5)).mul(this.size).sub(0.5).toVar(), base = floor(s).toVar(), f = s.sub(base).toVar(), here = dot(p, this.view.sun).add(0.35).add(soft).toVar();
          // 4-tap bilinear PCF instead of 9-tap tent: 2.25x fewer shadow reads with smooth edges.
          const t00 = step(read(this.target.texture, base.add(vec2(0.5, 0.5)).div(this.size)).x, here);
          const t10 = step(read(this.target.texture, base.add(vec2(1.5, 0.5)).div(this.size)).x, here);
          const t01 = step(read(this.target.texture, base.add(vec2(0.5, 1.5)).div(this.size)).x, here);
          const t11 = step(read(this.target.texture, base.add(vec2(1.5, 1.5)).div(this.size)).x, here);
          const sum = mix(mix(t00, t10, f.x), mix(t01, t11, f.x), f.y);
          lit.assign(mix(1, sum, edge));
        });
      });
      return lit;
    })();
  }
}

/** What grows or lies about: its meshes, the finest first, and the pictures of its bark and leaves. */
export interface Growth {
  lod: THREE.BufferGeometry[];
  /** Of ice: white and blue, and some light comes through it. */
  ice?: boolean;
  map: { wood: THREE.Texture; leaves: THREE.Texture };
}
export interface Growths {
  kinds: Growth[];
  grass: THREE.BufferGeometry;
  dispose(): void;
}

export interface StandingParts {
  view: PlanetView;
  air: AirNodes;
  shade: (rel: N, unit: N) => N;
}

export class PlanetStanding {
  readonly group = new THREE.Group();
  readonly sunMap: SunMap;
  /** Draws every kind once, however small, so that all of it is compiled. */
  showAll = false;
  /** Every draw, for counting. */
  readonly copies: Copies[] = [];
  private readonly shadows: Copies[] = [];
  private readonly sunScene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  /** Of each kind the finest, the middle and the simplest; stones have one that serves for all. */
  private readonly levels: Copies[][] = [];
  private readonly grass: Copies;
  private readonly houses: Copies;
  private readonly houseShadows: Copies | null = null;
  private readonly trees: Ring;
  private readonly lots: Ring;
  private readonly meadow: Ring;
  private readonly spot = newPlace();
  private readonly dir = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly eastV = new THREE.Vector3();
  private readonly northV = new THREE.Vector3();
  private readonly checked = new THREE.Vector3();
  private town: Town | null = null;
  private readonly east: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly north: N = uniform(new THREE.Vector3(0, 0, 1));
  private readonly wide: N = uniform(new THREE.Vector3(1, 0, 0));
  private readonly deep: N = uniform(new THREE.Vector3(0, 0, 1));
  private roots: readonly Square[] = [];
  private readonly cell = { face: -1 };

  constructor(readonly budget: StandingBudget, private readonly parts: StandingParts, private readonly growths: Growths) {
    const { view } = parts;
    this.sunMap = new SunMap(budget.shadow, view);
    this.trees = new Ring(Math.ceil((budget.reach * 2) / 17));
    this.lots = new Ring(Math.ceil((budget.town * 2) / (BLOCK / 2)) + 1);
    this.meadow = new Ring(Math.ceil((budget.meadow * 2) / 1.05));
    growths.kinds.forEach(({ lod, map, ice }, i) => {
      const { near, last } = budget, reach = lod.length > 1 ? [[0, near], [near, last], [last, 1e9]] : [[0, 1e9]];
      this.levels.push(reach.map(([from, to], k) => {
        const c = new Copies(lod[k], lod.length < 2 ? budget.stones : k ? budget.trees : budget.close, this.treeMaterial(map, from, to, ice));
        c.mesh.name = `planet: ${KINDS[i]} ${k}`;
        return c;
      }));
      if (budget.shadow) this.shadows.push(new Copies(lod[Math.min(1, lod.length - 1)], 90, this.treeShadow(map)));
    });
    this.grass = new Copies(growths.grass, budget.tufts, this.grassMaterial());
    this.grass.mesh.name = 'planet: grass';
    const block = box();
    this.houses = new Copies(block, budget.houses, this.houseMaterial());
    this.houses.mesh.name = 'planet: houses';
    this.copies.push(...this.levels.flat(), this.grass, this.houses);
    this.group.add(...this.copies.map((c) => c.mesh));
    if (budget.shadow) {
      const m = new THREE.NodeMaterial();
      m.name = 'planet: house in the sun map';
      m.blending = THREE.NoBlending;
      const p: N = varyingProperty('float', 'vAlong');
      m.vertexNode = Fn(() => {
        const at = this.houseCorner().toVar();
        p.assign(dot(at, view.sun));
        return this.sunMap.clip(at);
      })();
      m.fragmentNode = vec4(p, 0, 0, 1);
      this.houseShadows = new Copies(block, 240, m);
      this.shadows.push(this.houseShadows);
      this.sunScene.add(...this.shadows.map((c) => c.mesh));
      this.sunScene.matrixWorldAutoUpdate = false;
    }
  }

  /** Grows all that can stand on a planet, a few milliseconds a piece. */
  static *steps(high: boolean, blades: number): Steps<Growths> {
    const maps = treeMaps(false), designs: DesignedTree[] = [], kinds: Growth[] = [];
    for (const preset of ['coconut_palm', 'ash_medium'] as const) {
      const t = yield* DesignedTree.steps({ preset, seed: 11, ...(preset === 'ash_medium' ? { spread: 1.35, ...(high ? { phoneNear: 2200, phoneMiddle: 860 } : {}) } : {}) }, 'phone');
      yield* maps.steps(t.shape);
      designs.push(t);
      const least = yield* mesh(t.shape, 64, 1.5);
      kinds.push({ lod: [t.lod[high ? 0 : 1], t.lod[high ? 1 : 2], least], map: maps.get(t.shape) });
    }
    const bark = barkPicture(), bough = yield* boughPicture();
    const lod = [spruce(high ? 0 : 1), spruce(1), spruce(2)];
    kinds.push({ lod, map: { wood: bark, leaves: bough } }, { lod: [boulder(0.8, 2)], map: { wood: bark, leaves: bough } }, { lod: [berg(6)], map: { wood: bark, leaves: bough }, ice: true });
    return {
      kinds, grass: tuft(blades, Math.max(2, blades >> 3)),
      dispose() {
        for (const t of designs) t.dispose();
        maps.dispose();
        bark.dispose();
        bough.dispose();
      },
    };
  }

  get triangles(): number {
    let n = 0;
    for (const c of this.copies) n += c.triangles;
    for (const c of this.shadows) n += c.triangles;
    return n;
  }
  get draws(): number {
    let n = 0;
    for (const c of this.copies) if (c.count) n++;
    for (const c of this.shadows) if (c.count) n++;
    return n;
  }
  /** The town whose houses stand here, if any. */
  get here(): Town | null {
    return this.town;
  }

  // ---- Which cells hold what.

  private readonly plant = (slot: number, ix: number, iy: number): void => {
    const { dir, spot, cell } = this, n = 2 ** TREE_LEVEL, r = hash(ix, iy, cell.face), r2 = hash(iy, ix, 3 + cell.face), r3 = hash(ix, iy, 40);
    const u = Math.tan(((ix + 0.15 + 0.7 * r) / n) * (Math.PI / 2) - Math.PI / 4), v = Math.tan(((iy + 0.15 + 0.7 * r2) / n) * (Math.PI / 2) - Math.PI / 4), [f, a, b] = FACES[cell.face];
    dir.set(f[0] + a[0] * u + b[0] * v, f[1] + a[1] * u + b[1] * v, f[2] + a[2] * u + b[2] * v).normalize();
    landAt(dir.x, dir.y, dir.z, 2, spot);
    const { height, warmth, wet, dunes, slope } = spot, lean = Math.hypot(slope[0], slope[1], slope[2]), r4 = hash(ix, iy, 91);
    // Ice that has broken off drifts in cold water, a few large pieces and many small ones, in flocks.
    if (height < -3 && warmth < -2.5 && warmth > -14 && r4 < 0.2 * smooth(0.1, 0.8, Math.sin(ix * 0.071 + 2 * Math.sin(iy * 0.043)) * Math.sin(iy * 0.057 + ix * 0.021))) {
      const size = 1.5 + 25 * hash(ix, iy, 17) ** 3.5;
      this.stand(slot, BERG, r, r2, size, PLANET_RADIUS - size * 0.7);
      return;
    }
    if (height < 1.9 || lean > 1.1) return;
    if (r4 > 1 - (0.012 + 0.05 * smooth(0.1, 0.5, spot.rugged) + 0.12 * smooth(0.3, 0.8, lean)) * (1 - dunes) && !(this.town && this.crowd(dir) > 0.1)) {
      const size = 0.35 + 2.3 * hash(ix, iy, 17) ** 4;
      this.stand(slot, STONE, r, r2, size, PLANET_RADIUS + height - size * 0.25);
      return;
    }
    if (lean > 0.75 || dunes > 0.15 || warmth < -3) return;
    // Palms along the beach where it is warm; broad leaves inland; needles where it is cool.
    const shore = smooth(22, 5, height + r3 * 8), clump = 0.5 + 0.5 * Math.sin(ix * 0.21 + 3 * Math.sin(iy * 0.13)) * Math.sin(iy * 0.17 + ix * 0.05);
    let kind = warmth < 10 + r3 * 4 ? SPRUCE : BROAD, chance = smooth(0.28, 0.6, wet) * smooth(0.75, 0.5, lean) * (0.35 + 0.65 * clump);
    if (warmth > 19 && r3 < shore) {
      kind = PALM;
      chance = 0.62 * smooth(0.12, 0.35, wet) * (0.35 + 0.65 * clump);
    }
    if (kind === SPRUCE) chance *= smooth(-3, 3, warmth);
    if (r4 > chance) return;
    if (this.town && this.crowd(dir) > 0.1) return;
    this.stand(slot, kind, r, r2, SIZE[kind] * (0.62 + 0.6 * hash(ix, iy, 17)), PLANET_RADIUS + height - 0.15 - lean * 0.4);
  };
  /** Puts a thing at `dir`, its foot so far from the planet's middle. */
  private stand(slot: number, kind: number, r: number, r2: number, size: number, h: number): void {
    const { trees, dir } = this, o = slot * 6, d = trees.data;
    d[o] = dir.x * h;
    d[o + 1] = dir.y * h;
    d[o + 2] = dir.z * h;
    d[o + 3] = r * 6.283;
    d[o + 4] = size;
    d[o + 5] = r2;
    trees.kind[slot] = kind;
  }
  private readonly sow = (slot: number, ix: number, iy: number): void => {
    const { meadow, dir, spot, cell } = this, n = 2 ** GRASS_LEVEL, r = hash(ix, iy, 23 + cell.face), r2 = hash(iy, ix, 29);
    const u = Math.tan(((ix + r) / n) * (Math.PI / 2) - Math.PI / 4), v = Math.tan(((iy + r2) / n) * (Math.PI / 2) - Math.PI / 4), [f, a, b] = FACES[cell.face];
    dir.set(f[0] + a[0] * u + b[0] * v, f[1] + a[1] * u + b[1] * v, f[2] + a[2] * u + b[2] * v).normalize();
    landAt(dir.x, dir.y, dir.z, 2, spot);
    const { height, warmth, wet, dunes, slope } = spot, lean = Math.hypot(slope[0], slope[1], slope[2]);
    // Not on the beach, not where it is bare, cold or steep; thicker here, thinner there.
    const thick = 0.62 + 0.38 * Math.sin(ix * 0.11 + 2.1 * Math.sin(iy * 0.083)) * Math.sin(iy * 0.13 + ix * 0.037);
    if (r2 > smooth(4.2, 8, height) * smooth(0.22, 0.46, wet) * smooth(0, 5, warmth) * smooth(0.75, 0.4, lean) * (1 - dunes) * thick * 1.25) return;
    if (this.town && this.crowd(dir) > 0.1) return;
    const o = slot * 6, h = PLANET_RADIUS + height, d = meadow.data, e = this.east.value as THREE.Vector3, nn = this.north.value as THREE.Vector3;
    d[o] = dir.x * h;
    d[o + 1] = dir.y * h;
    d[o + 2] = dir.z * h;
    d[o + 3] = slope[0] * e.x + slope[1] * e.y + slope[2] * e.z;
    d[o + 4] = slope[0] * nn.x + slope[1] * nn.y + slope[2] * nn.z;
    d[o + 5] = smooth(0.24, 0.52, wet) * smooth(2, 9, warmth);
    meadow.kind[slot] = 0;
  };
  /** How closely a town is built at a place. */
  private crowd(p: THREE.Vector3): number {
    return builtUp(away(p, this.town!)) * peopleAt(this.spot as Place);
  }

  /** The ways a town's streets run at a place. */
  private streets(p: THREE.Vector3, turn: number): void {
    const l = Math.hypot(p.x, p.z) || 1e-9, e = this.eastV.set(p.z / l, 0, -p.x / l), n = this.northV.crossVectors(p, e), c = Math.cos(turn), s = Math.sin(turn);
    this.a.set(e.x * c + n.x * s, e.y * c + n.y * s, e.z * c + n.z * s);
    this.b.crossVectors(p, this.a);
  }
  /** Metres along both ways from a place to the middle of the town. */
  private across(p: THREE.Vector3, t: Town, out: [number, number]): void {
    const x = (t.x - p.x) * PLANET_RADIUS, y = (t.y - p.y) * PLANET_RADIUS, z = (t.z - p.z) * PLANET_RADIUS;
    out[0] = x * this.a.x + y * this.a.y + z * this.a.z;
    out[1] = x * this.b.x + y * this.b.y + z * this.b.z;
  }
  private readonly pq: [number, number] = [0, 0];
  private readonly eyeDir = new THREE.Vector3();
  private readonly build = (slot: number, ix: number, iy: number): void => {
    const t = this.town!, { dir, spot, lots, pq } = this, half = BLOCK / 4;
    // Two lots a block each way, away from the streets, which run at the odd halves of a block.
    const wantA = ix * half * 2 + half, wantB = iy * half * 2 + half;
    dir.copy(this.eyeDir);
    for (let k = 0; k < 3; k++) {
      this.streets(dir, t.turn);
      this.across(dir, t, pq);
      dir.addScaledVector(this.a, (pq[0] - wantA) / PLANET_RADIUS).addScaledVector(this.b, (pq[1] - wantB) / PLANET_RADIUS).normalize();
    }
    landAt(dir.x, dir.y, dir.z, 4, spot);
    if (spot.height < 2.2) return;
    const crowd = this.crowd(dir), r = hash(ix, iy, 5), r2 = hash(ix, iy, 6);
    if (crowd < 0.08 + r * 0.22) return;
    const d = away(dir, t), big = smooth(2500, 9000, t.radius), core = smooth(0.42, 0.06, d) * big;
    const o = slot * 6, h = PLANET_RADIUS + spot.height - 1.5, q = lots.data;
    q[o] = dir.x * h;
    q[o + 1] = dir.y * h;
    q[o + 2] = dir.z * h;
    q[o + 3] = r;
    q[o + 4] = 7 + 13 * r2 + big * 20 * r * r + core * (22 + 190 * r2 ** 3.2 + 40 * r);
    q[o + 5] = r2;
    lots.kind[slot] = 0;
  };

  /**
   * Works out what is missing round the camera and sends what is in view. `eye` is the direction from the planet's
   * middle, `planes` the sides of the view as the picker has them.
   */
  update(eye: THREE.Vector3, altitude: number, height: number, planes: Float64Array, roots: readonly Square[], all = false): void {
    const { budget, trees, lots } = this, R = PLANET_RADIUS + altitude, ex = eye.x * R, ey = eye.y * R, ez = eye.z * R;
    this.roots = roots;
    for (const c of this.copies) c.count = 0;
    for (const c of this.shadows) c.count = 0;
    const low = height < Math.max(budget.reach, budget.town) * 2.2, sunUp = eye.dot(this.parts.view.sun.value) > -0.02;
    if (low) {
      this.eyeDir.copy(eye);
      if (all || this.checked.distanceToSquared(eye) * PLANET_RADIUS ** 2 > 400 ** 2) {
        this.checked.copy(eye);
        const city = townNear(eye.x, eye.y, eye.z, 'cities'), small = townNear(eye.x, eye.y, eye.z, 'towns');
        const t = city && away(eye, city) < 1.15 ? city : small && away(eye, small) < 1.6 ? small : null;
        if (t?.x !== this.town?.x) {
          this.town = t;
          lots.clear();
          trees.clear();
          this.meadow.clear();
        }
      }
      const e = this.east.value as THREE.Vector3, l = Math.hypot(eye.x, eye.z) || 1e-9;
      e.set(eye.z / l, 0, -eye.x / l);
      (this.north.value as THREE.Vector3).crossVectors(eye, e);
      this.grow(eye, height, all);
      this.cull(trees, ex, ey, ez, eye, planes, sunUp && height < 260);
      if (height < budget.meadow * 1.5) this.cullGrass(ex, ey, ez, planes);
      if (this.town) {
        this.streets(eye, this.town.turn);
        (this.wide.value as THREE.Vector3).copy(this.a);
        (this.deep.value as THREE.Vector3).copy(this.b);
        this.across(eye, this.town, this.pq);
        lots.turn(Math.floor(this.pq[0] / (BLOCK / 2)), Math.floor(this.pq[1] / (BLOCK / 2)), all ? 1e9 : budget.cells >> 1, this.build);
        this.cullHouses(ex, ey, ez, eye, planes, sunUp && height < 260);
      }
    }
    // Under a town's haze: its middle, low down, at night.
    const land = this.town ? builtUp(away(eye, this.town)) : 0, dark = smooth(0.06, -0.1, eye.dot(this.parts.view.sun.value));
    this.parts.view.town.value = Math.min(1, land * 1.2) * dark * (1 - smooth(600, 3000, height)) * (low ? 1 : 0);
    this.sunMap.on.value = low && sunUp && height < 260 ? 1 - smooth(150, 260, height) : 0;
    if (this.sunMap.on.value > 0) this.sunMap.look(this.parts.view.sun.value, eye, ex, ey, ez);
    if (this.showAll) for (const c of [...this.copies, ...this.shadows]) c.add(0, 0, 0, 0, 0, 0, 0, 0);
    for (const c of this.copies) c.send();
    for (const c of this.shadows) c.send();
  }

  /** Finds the cells under the camera and has those missing round it worked out: trees and stones, and low down the grass. */
  private grow(eye: THREE.Vector3, height: number, all: boolean): void {
    const { budget, cell } = this, root = squareAt(this.roots, eye.x, eye.y, eye.z, 0), [f, a, b] = FACES[root.face], d = eye.x * f[0] + eye.y * f[1] + eye.z * f[2];
    if (cell.face !== root.face) {
      this.trees.clear();
      this.meadow.clear();
    }
    cell.face = root.face;
    const x = (Math.atan((eye.x * a[0] + eye.y * a[1] + eye.z * a[2]) / d) + Math.PI / 4) / (Math.PI / 2), y = (Math.atan((eye.x * b[0] + eye.y * b[1] + eye.z * b[2]) / d) + Math.PI / 4) / (Math.PI / 2);
    this.trees.turn(Math.floor(x * 2 ** TREE_LEVEL), Math.floor(y * 2 ** TREE_LEVEL), all ? 1e9 : budget.cells, this.plant);
    if (height < budget.meadow * 3) this.meadow.turn(Math.floor(x * 2 ** GRASS_LEVEL), Math.floor(y * 2 ** GRASS_LEVEL), all ? 1e9 : budget.cells, this.sow);
  }
  /** Of the meadow what is in view. */
  private cullGrass(ex: number, ey: number, ez: number, planes: Float64Array): void {
    const { grass } = this, { data, kind, ix, iy } = this.meadow, far = this.budget.meadow;
    for (let i = 0; i < kind.length; i++) {
      if (kind[i] < 0) continue;
      const o = i * 6, x = data[o] - ex, y = data[o + 1] - ey, z = data[o + 2] - ez, d = Math.sqrt(x * x + y * y + z * z);
      if (d > far || !inside(planes, x, y, z, 1.3)) continue;
      const own = hash(ix[i], iy[i], 61);
      grass.add(x, y, z, (0.75 + 0.6 * own) * smooth(far, far * 0.62, d), data[o + 3], data[o + 4], own, data[o + 5]);
    }
  }

  private cull(ring: Ring, ex: number, ey: number, ez: number, up: THREE.Vector3, planes: Float64Array, sun: boolean): void {
    const { budget, levels, shadows } = this, { data, kind } = ring, high = budget.reach;
    for (let i = 0; i < kind.length; i++) {
      const k = kind[i];
      if (k < 0) continue;
      const o = i * 6, x = data[o] - ex, y = data[o + 1] - ey, z = data[o + 2] - ez, d = Math.sqrt(x * x + y * y + z * z);
      if (d > high) continue;
      // It grows as one comes near, and makes room where one stands.
      const size = data[o + 4] * smooth(high, high * 0.7, d) * (k < STONE ? smooth(5, 11, d) : smooth(1.2, 1.7, d / data[o + 4])), tall = size * TALL[k], mid = k < STONE ? tall * 0.5 : 0, yaw = data[o + 3], s = Math.sin(yaw), c = Math.cos(yaw), r = data[o + 5];
      if (size <= 0) continue;
      if (sun && d < SUN_MAP * 1.35 && shadows.length) shadows[k].add(x, y, z, size, s, c, r, d);
      if (!inside(planes, x + up.x * mid, y + up.y * mid, z + up.z * mid, tall * 0.62)) continue;
      const kinds = levels[k];
      if (kinds.length < 2) {
        kinds[0].add(x, y, z, size, s, c, r, d);
        continue;
      }
      if (d < budget.near * 1.12) kinds[0].add(x, y, z, size, s, c, r, d);
      if (d > budget.near * 0.88 && d < budget.last * 1.12) kinds[1].add(x, y, z, size, s, c, r, d);
      if (d > budget.last * 0.88) kinds[2].add(x, y, z, size, s, c, r, d);
    }
  }
  private cullHouses(ex: number, ey: number, ez: number, up: THREE.Vector3, planes: Float64Array, sun: boolean): void {
    const { data, kind } = this.lots, reach = this.budget.town, { houses, houseShadows } = this;
    for (let i = 0; i < kind.length; i++) {
      if (kind[i] < 0) continue;
      const o = i * 6, x = data[o] - ex, y = data[o + 1] - ey, z = data[o + 2] - ez, d = Math.sqrt(x * x + y * y + z * z);
      if (d > reach) continue;
      const r = data[o + 3], r2 = data[o + 5], grown = smooth(reach, reach * 0.75, d), tall = data[o + 4] * grown, mid = tall / 2, small = data[o + 4] < 16;
      const wide = small ? 8 + 7 * r : 12 + 7 * r2, deep = small ? 7 + 6 * r2 : 12 + 7 * r;
      if (sun && d < SUN_MAP * 2 && houseShadows) houseShadows.add(x, y, z, tall, wide, deep, r, d);
      if (!inside(planes, x + up.x * mid, y + up.y * mid, z + up.z * mid, mid + 28)) continue;
      // The high ones step back once on their way up.
      if (tall > 60) {
        const low = tall * (0.45 + 0.35 * r);
        houses.add(x, y, z, low, wide, deep, r, 0);
        houses.add(x + up.x * low, y + up.y * low, z + up.z * low, tall - low, wide * 0.68, deep * 0.7, r, low);
      } else houses.add(x, y, z, tall, wide, deep, r, 0);
    }
  }

  // ---- How it looks.

  private treeCorner(): { at: N; normal: N } {
    const a: N = attribute('copyA', 'vec4'), b: N = attribute('copyB', 'vec4'), f: N = attribute('aFoliage', 'vec4'), { view } = this.parts, p = positionGeometry, n: N = attribute('normal', 'vec3');
    const x = this.east.mul(b.y).add(this.north.mul(b.x)), z = this.north.mul(b.y).sub(this.east.mul(b.x)), t = view.time;
    // It leans with the wind, and the leaves shiver.
    const sway = f.y.mul(f.y).mul(sin(t.mul(0.9).add(b.z.mul(40))).mul(0.35).add(0.3)).mul(0.5), shiver = f.x.mul(f.z).mul(sin(t.mul(3.1).add(b.z.mul(90)).add(p.x.mul(1.3)).add(p.z.mul(1.7)))).mul(0.09);
    const local = x.mul(p.x.add(sway)).add(z.mul(p.z.add(sway.mul(0.6)))).add(view.up.mul(p.y.add(shiver)));
    return { at: a.xyz.add(local.mul(a.w)), normal: normalize(x.mul(n.x).add(z.mul(n.z)).add(view.up.mul(n.y))) };
  }
  /** Air between here and the camera, and the sunlight there, worked out at the corners. */
  private lightAt(at: N, foot: N, steps: number): { light: N; left: N; sun: N; sky: N } {
    const { view, air, shade } = this.parts, far = length(at).toVar(), dir = at.div(max(far, 1e-3)).toVar(), km = throughAir(view, dir).toVar(), end = far.mul(0.001).toVar();
    const sum = air.along(view.alt, dot(dir, view.up), dot(view.sun, view.up), dot(dir, view.sun), min(km.x, end), end, steps, float(0));
    const rel = foot.add(view.up.mul(view.altitude)), unit = normalize(view.up.mul(PLANET_RADIUS).add(rel)), sunUp = dot(unit, view.sun), alt = view.ground.mul(0.001);
    return { light: sum.light, left: sum.left, sun: air.sun(alt, sunUp).mul(shade(rel, unit)), sky: air.sky(alt, sunUp) };
  }

  private treeMaterial(map: Growth['map'], from: number, to: number, ice = false): THREE.NodeMaterial {
    const { view } = this.parts, m = new THREE.NodeMaterial();
    m.name = 'planet: tree';
    m.side = THREE.DoubleSide;
    m.blending = THREE.NoBlending;
    m.fog = false;
    const vAt: N = varyingProperty('vec3', 'vAt'), vN: N = varyingProperty('vec3', 'vN'), vLight: N = varyingProperty('vec3', 'vLight'), vLeft: N = varyingProperty('vec3', 'vLeft'), vSun: N = varyingProperty('vec3', 'vSun'), vSky: N = varyingProperty('vec3', 'vSky'), vFade: N = varyingProperty('vec2', 'vFade');
    m.vertexNode = Fn(() => {
      const c = this.treeCorner(), at = c.at.toVar(), foot = (attribute('copyA', 'vec4') as N).xyz, l = this.lightAt(at, foot, 3);
      vAt.assign(at);
      vN.assign(c.normal);
      vLight.assign(l.light);
      vLeft.assign(l.left);
      vSun.assign(l.sun);
      vSky.assign(l.sky);
      // One fineness gives way to the next dot by dot.
      const away: N = (attribute('copyB', 'vec4') as N).w;
      vFade.assign(vec2(from ? smoothstep(0.88 * from, 1.12 * from, away) : 1, smoothstep(0.88 * to, 1.12 * to, away)));
      return view.clip(at);
    })();
    m.fragmentNode = Fn(() => {
      const f: N = attribute('aFoliage', 'vec4'), tint: N = attribute('color', 'vec3'), bark: N = texture(map.wood, uv()), leaf: N = texture(map.leaves, uv());
      const far = length(vAt).toVar(), px = screenCoordinate.xy, grain = fract(fract(dot(px, vec2(0.06711056, 0.00583715))).mul(52.9829189)), shown = grain.lessThanEqual(vFade.x).and(grain.greaterThanEqual(vFade.y));
      mix(bark.a, leaf.a, f.x).lessThan(0.38).or((shown as N).not()).discard();
      // No two trees are quite as green as each other.
      const own: N = (attribute('copyB', 'vec4') as N).z, hue = mix(vec3(1.06, 1.03, 0.86), vec3(0.8, 0.95, 1.04), own).mul(fract(own.mul(17)).mul(0.36).add(0.82)), stone = ice ? mix(vec3(0.62, 0.78, 0.87), vec3(0.93, 0.96, 0.98), bark.g.mul(2)) : bark.rgb;
      const albedo = mix(stone, leaf.rgb.mul(vec3(0.5, 0.385, 0.4)).mul(hue), f.x).mul(tint).mul(0.8).toVar(), n = normalize(vN).toVar(), nl = dot(n, view.sun);
      const lit = this.sunMap.share(vAt, float(0.9));
      // Leaves let the sun through: brightest seen against it.
      const through = max(dot(normalize(vAt), view.sun), 0).pow(3).mul(0.5).add(0.1).mul(f.x), direct = mix(max(nl, 0), max(nl.mul(0.55).add(0.4), 0), f.x);
      const light: N = vSun.mul(direct.div(Math.PI).add(through.mul(vec3(0.6, 0.52, 0.2)).mul(0.42))).mul(lit).add(vSky.mul(dot(n, view.up).mul(0.35).add(0.65)).mul(f.w.mul(0.9).add(0.6))).toVar();
      light.addAssign(vec3(1, 0.62, 0.34).mul(view.town.mul(view.lamps).mul(0.12)));
      if (ice) light.addAssign(vec3(0.3, 0.62, 0.8).mul(vSun.mul(0.04).add(vSky.mul(0.16))));
      return vec4(albedo.mul(light).mul(vLeft).add(vLight).add(townHaze(view, far)), far.mul(0.001));
    })();
    return m;
  }
  private treeShadow(map: Growth['map']): THREE.NodeMaterial {
    const m = new THREE.NodeMaterial(), along: N = varyingProperty('float', 'vAlong');
    m.name = 'planet: tree in the sun map';
    m.side = THREE.DoubleSide;
    m.blending = THREE.NoBlending;
    m.vertexNode = Fn(() => {
      const at = this.treeCorner().at.toVar();
      along.assign(dot(at, this.parts.view.sun));
      return this.sunMap.clip(at);
    })();
    m.fragmentNode = Fn(() => {
      const f: N = attribute('aFoliage', 'vec4');
      mix(float(1), (texture(map.leaves, uv()) as N).a, f.x).lessThan(0.38).discard();
      return vec4(along, 0, 0, 1);
    })();
    return m;
  }

  private grassMaterial(): THREE.NodeMaterial {
    const { view } = this.parts, m = new THREE.NodeMaterial();
    m.name = 'planet: grass';
    m.side = THREE.DoubleSide;
    m.blending = THREE.NoBlending;
    m.fog = false;
    const vAt: N = varyingProperty('vec3', 'vAt'), vTint: N = varyingProperty('vec3', 'vTint'), vSun: N = varyingProperty('vec3', 'vSun'), vSky: N = varyingProperty('vec3', 'vSky'), vOwn: N = varyingProperty('vec3', 'vOwn');
    m.vertexNode = Fn(() => {
      const a: N = attribute('copyA', 'vec4'), b: N = attribute('copyB', 'vec4'), f: N = attribute('aFoliage', 'vec4'), n: N = attribute('normal', 'vec3'), p: N = positionGeometry, t = view.time;
      // Gusts run over the meadow; a blade bends the more the higher up. Every tuft is turned its own way.
      const turn = b.z.mul(6.283), c = turn.cos().toVar(), s = turn.sin().toVar(), flower = f.x.greaterThan(1.5), bloom = b.z.greaterThan(0.62);
      const px = p.x.mul(c).sub(p.z.mul(s)).toVar(), pz = p.x.mul(s).add(p.z.mul(c)).toVar(), place = a.xyz.add(view.up.mul(view.altitude));
      const wave = sin(t.mul(1.7).add(dot(place, this.east).mul(0.35)).add(dot(place, this.north).mul(0.22))).toVar(), bend = f.y.mul(f.y).mul(wave.mul(0.07).add(0.05).add(sin(t.mul(5.3).add(f.z.mul(40))).mul(0.018))).mul(a.w).toVar();
      const x = px.mul(a.w).toVar(), z = pz.mul(a.w).toVar(), foot = b.x.mul(x).add(b.y.mul(z));
      const at = a.xyz.add(this.east.mul(x.add(bend))).add(this.north.mul(z.add(bend.mul(0.6)))).add(view.up.mul(p.y.mul(a.w).add(foot))).toVar();
      const rel = a.xyz.add(view.up.mul(view.altitude)), unit = normalize(view.up.mul(PLANET_RADIUS).add(rel)), sunUp = dot(unit, view.sun).toVar(), alt = view.ground.mul(0.001);
      vAt.assign(at);
      vSun.assign(this.parts.air.sun(alt, sunUp).mul(this.parts.shade(rel, unit)));
      vSky.assign(this.parts.air.sky(alt, sunUp));
      // Dry or green as the ground is; darker between the blades, brighter at their tips.
      const green = mix(vec3(0.2, 0.158, 0.066), mix(vec3(0.078, 0.112, 0.024), vec3(0.105, 0.13, 0.03), b.z), b.w), petal = mix(mix(vec3(0.72, 0.7, 0.62), vec3(0.75, 0.48, 0.03), step(0.45, f.z)), vec3(0.3, 0.16, 0.6), step(0.75, f.z));
      vTint.assign(select(f.x.greaterThan(2.5), petal, green.mul(attribute('color', 'vec3')).mul(f.y.mul(1.15).add(0.42))));
      const lean = normalize(this.east.mul(n.x.mul(c).sub(n.z.mul(s))).add(this.north.mul(n.x.mul(s).add(n.z.mul(c)))).add(view.up.mul(n.y)));
      vOwn.assign(vec3(max(dot(lean, view.sun), 0), f.w, select(f.x.greaterThan(2.5), 0.3, 1)));
      return (select as N)(flower.and(bloom.not()), vec4(0, 0, 2, 1), view.clip(at));
    })();
    m.fragmentNode = Fn(() => {
      const far = length(vAt).toVar(), lit = this.sunMap.share(vAt, float(0.25)), through = max(dot(vAt.div(far), view.sun), 0).pow(4).mul(vOwn.y).mul(vOwn.z);
      const light: N = vSun.mul(vOwn.x.mul(0.85).add(0.1).div(Math.PI).add(through.mul(vec3(0.5, 0.42, 0.12)))).mul(lit).add(vSky.mul(vOwn.y.mul(0.6).add(0.4))).toVar();
      light.addAssign(vec3(1, 0.62, 0.34).mul(view.town.mul(view.lamps).mul(0.12)));
      return vec4(vTint.mul(light).add(townHaze(view, far)), far.mul(0.001));
    })();
    return m;
  }

  private houseCorner(): N {
    const a: N = attribute('copyA', 'vec4'), b: N = attribute('copyB', 'vec4'), p: N = positionGeometry;
    return a.xyz.add(this.wide.mul(p.x.mul(b.x))).add(this.deep.mul(p.z.mul(b.y))).add(this.parts.view.up.mul(p.y.mul(a.w)));
  }
  private houseMaterial(): THREE.NodeMaterial {
    const { view } = this.parts, m = new THREE.NodeMaterial();
    m.name = 'planet: houses';
    m.side = THREE.DoubleSide;
    m.blending = THREE.NoBlending;
    m.fog = false;
    const vAt: N = varyingProperty('vec3', 'vAt'), vP: N = varyingProperty('vec4', 'vP'), vN: N = varyingProperty('vec3', 'vN'), vLight: N = varyingProperty('vec3', 'vLight'), vLeft: N = varyingProperty('vec3', 'vLeft'), vSun: N = varyingProperty('vec3', 'vSun'), vSky: N = varyingProperty('vec3', 'vSky'), vSeed: N = varyingProperty('float', 'vSeed');
    m.vertexNode = Fn(() => {
      const at = this.houseCorner().toVar(), a: N = attribute('copyA', 'vec4'), b: N = attribute('copyB', 'vec4'), p: N = positionGeometry, l = this.lightAt(at, a.xyz, 3), n: N = attribute('normal', 'vec3');
      vAt.assign(at);
      vP.assign(vec4(p.x.mul(b.x), p.y.mul(a.w).add(b.w), p.z.mul(b.y), a.w.add(b.w)));
      vN.assign(n);
      vLight.assign(l.light);
      vLeft.assign(l.left);
      vSun.assign(l.sun);
      vSky.assign(l.sky);
      vSeed.assign(b.z);
      return view.clip(at);
    })();
    const h2 = (p: N): N => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
    m.fragmentNode = Fn(() => {
      const far = length(vAt).toVar(), dir = vAt.div(far).toVar(), wall = vN.y.lessThan(0.5), side = abs(vN.x).greaterThan(0.5);
      const n = normalize(this.wide.mul(vN.x).add(this.deep.mul(vN.z)).add(view.up.mul(vN.y))).toVar(), u = select(side, vP.z, vP.x), own = floor(vSeed.mul(997)).toVar();
      const g = vec2(u.div(mix(2.6, 3.6, fract(own.mul(0.37)))), vP.y.div(3.3)).toVar(), cell = floor(g), f = fract(g), px = far.mul(view.pixel).div(3).toVar();
      const e = max(px, 0.04), pane = smoothstep(0.13, e.add(0.13), f.x).mul(smoothstep(0.87, float(0.87).sub(e), f.x)).mul(smoothstep(0.19, e.add(0.19), f.y)).mul(smoothstep(0.86, float(0.86).sub(e), f.y)).toVar();
      // Subtle central mullion bar & floor spandrel relief so facades and windows never read flat close up.
      const mullion = smoothstep(0.015, e.add(0.045), abs(f.x.sub(0.5))).toVar();
      const glass: N = (select(wall, mix(pane.mul(mix(0.32, 1, mullion)), 0.45, smoothstep(0.35, 0.9, px)) as N, float(0)) as N).toVar();
      const spandrel = mix(0.84, 1.04, smoothstep(0.14, 0.24, f.y)).mul(mix(1.03, 0.9, smoothstep(0.84, 0.95, f.y)));
      const tone = fract(own.mul(0.618)), paint = mix(mix(vec3(0.36, 0.32, 0.29), vec3(0.24, 0.28, 0.34), step(0.46, tone)), vec3(0.44, 0.43, 0.42), fract(own.mul(0.27)).mul(0.55)).mul(0.82).mul(select(wall, spandrel, 1)).toVar();
      const lit = this.sunMap.share(vAt), nl = max(dot(n, view.sun), 0), from = vSun.mul(nl).mul(lit).div(Math.PI).add(vSky.mul(dot(n, view.up).mul(0.35).add(0.6))).toVar();
      const colour = mix(select(wall, paint, paint.mul(0.55)), vec3(0.025, 0.036, 0.06), glass).mul(from).toVar();
      // Panes give back the sky (cool indigo tint at dusk so dark windows catch the twilight dome).
      const duskRefl = mix(vSky, vec3(0.06, 0.1, 0.22).div(view.exposure), smoothstep(0.06, -0.14, dot(view.sun, view.up)).mul(0.65));
      colour.addAssign(duskRefl.mul(glass).mul(fifth(abs(dot(dir, n)).oneMinus()).mul(0.85).add(0.16)));
      // Who is at home: interior depth via vertical ceiling-lit gradient, blinds/curtains, warm/cool hue variety.
      const night = smoothstep(0.08, -0.05, dot(view.sun, view.up)), r = h2(cell.add(own.mul(1.7)).add(select(side, float(31), float(0)))), r2 = fract(r.mul(19.3)).toVar(), floorOn = step(0.72, h2(vec2(cell.y, own))), share = mix(0.3, 0.62, fract(own.mul(0.71))).mul(floorOn.mul(0.5).add(0.75));
      const blindDrop = smoothstep(r2.mul(0.5).add(0.18), r2.mul(0.5).add(0.24), f.y).mul(step(0.48, r2));
      const roomGrad = mix(0.46, 1.24, smoothstep(0.18, 0.85, f.y)).mul(mix(1, 0.6, smoothstep(0.24, 0.44, abs(f.x.sub(0.5))).mul(step(0.35, fract(r.mul(7.1)))))).mul(float(1).sub(blindDrop.mul(0.42))).toVar();
      const on = mix(step(r.oneMinus(), share).mul(fract(r.mul(37)).mul(0.72).add(0.38)).mul(roomGrad), share.mul(0.58), smoothstep(0.35, 0.9, px)), hue = mix(vec3(1, 0.58, 0.25), vec3(0.82, 0.89, 1), step(0.74, fract(r.mul(91)).mul(0.5).add(tone.mul(0.5))));
      colour.addAssign(hue.mul(glass).mul(on).mul(night).mul(view.lamps).mul(0.95));
      const foot = clamp(vP.y.div(-9).exp(), 0, 1);
      colour.addAssign(paint.mul(vec3(1, 0.62, 0.32)).mul(foot).mul(night).mul(view.lamps).mul(select(wall, 0.38, 0)));
      // What the lamps below and the lit sky make of a wall, less the higher up; and a red light on the highest roofs.
      colour.addAssign(paint.mul(vec3(1, 0.62, 0.36)).mul(view.town.mul(view.lamps)).mul(exp(vP.y.div(-45)).mul(0.1).add(0.018)));
      const mast = smoothstep(1.6, 0.6, length(vP.xz)).mul(step(0.5, vN.y)).mul(step(110, vP.w)).mul(sin(view.time.mul(2.4).add(own)).mul(0.5).add(0.6));
      colour.addAssign(vec3(3, 0.12, 0.05).mul(mast).mul(view.lamps));
      return vec4(colour.mul(vLeft).add(vLight).add(townHaze(view, far)), far.mul(0.001));
    })();
    return m;
  }

  /** The sun map, when there is anything to throw a shadow. */
  draw(renderer: THREE.WebGPURenderer): void {
    if (!this.budget.shadow || (this.sunMap.on.value <= 0 && !this.showAll)) return;
    const before = renderer.getRenderTarget(), c = renderer.getClearColor(this.clear), alpha = renderer.getClearAlpha();
    renderer.setClearColor(FAR_OFF, 1);
    renderer.setRenderTarget(this.sunMap.target);
    renderer.render(this.sunScene, this.camera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(c, alpha);
  }
  private readonly clear = new THREE.Color() as THREE.Color & { a: number };

  dispose(): void {
    for (const c of [...this.copies, ...this.shadows]) {
      c.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
    }
    this.growths.dispose();
    this.sunMap.target.dispose();
  }
}
const FAR_OFF = /* @__PURE__ */ new THREE.Color(-5000, 0, 0);
/** From the middle of a town, in its radii. */
const away = (p: THREE.Vector3, t: Town): number => (Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) * PLANET_RADIUS) / t.radius;
function inside(p: Float64Array, x: number, y: number, z: number, reach: number): boolean {
  for (let i = 0; i < 16; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z < -reach) return false;
  return true;
}
