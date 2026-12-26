/**
 * The lights of the world past the fog. At night Curbside's fog and far plane end about 150 m out, so a street ran on
 * into black. Every lamp, a share of the windows and signs, the traffic and what stands beyond the map's edge is also
 * a small glow here: it fades in where the real thing fades out, shines through the fog, and is drawn just
 * inside the far plane however far off it is, along the same line of sight, so near buildings still hide it. The
 * buildings farther off are not drawn and could not: which lights stand behind them is worked out here (`Rooftops`), a
 * share of them each frame. Without it all of the City's three thousand lamps lay on its shore, one on another, and
 * bloom made one blinding bar of them.
 *
 * Past the edge of the map stand the places its roads lead to: their outline against the glow the sky keeps along the
 * horizon (`island/sky.ts`), and their lights. By day only the outlines show, in the haze.
 *
 * Two draws: one instanced (the lights), one merged (the outlines), neither with depth writes. The low views only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { keepSceneVelocity } from '../../src/webgpu/post/velocity';
import { worldLight, type CityMapFile } from '../../src/kits/urban/index';
import { reliefInside, reliefHeight, type Relief } from './island/relief';
import type { Pose, RoadGraph } from './island/roadGraph';
import { placeFor } from './places/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { attribute, cameraPosition, cross, exp, float, length, max, min, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, uv, varying, vec3, vec4 } = TSL as N;

/** Light kinds (`w` of the colour): steady with a shimmer, a mast's slow red blink, a lighthouse's sweep coming round. */
export const STEADY = 0;
export const BEACON = 1;
export const LIGHTHOUSE = 2;

export interface DistantLight {
  x: number; y: number; z: number;
  /** Radius of the glow, m (never drawn smaller than a pixel or so). */
  size: number;
  /** Linear colour × strength. */
  r: number; g: number; b: number;
  kind: number;
}
/** A flat outline facing the map: a tower, or with its top drawn in (`taper`, 0 … 1) a hill. */
export interface Outline { x: number; z: number; w: number; h: number; taper: number }
export interface DistantPlan { lights: DistantLight[]; outlines: Outline[] }

export interface LotLike { x: number; z: number; rot?: number; w: number; d: number; h: number; kind?: string; sign?: string; style?: string }
export interface DistantInput {
  map: { id?: string; seed?: number; lots: readonly LotLike[]; roads: { nodes: readonly { x: number; z: number; link?: string }[] } };
  /** Lamp heads, x and z in turn (`lampHeads`). */
  lamps: ArrayLike<number>;
  relief?: Relief | null;
  /** How tall a lot's building is drawn, m. */
  heightOf?: (lot: number) => number;
  signColour?: (name: string) => string | undefined;
  /** Fewer lit windows in tall buildings, for a phone. */
  few?: boolean;
}

const LAMP_Y = 5.6;
const WARM: readonly (readonly [number, number, number])[] = [[1, 0.62, 0.28], [1, 0.74, 0.42], [1, 0.52, 0.2], [0.8, 0.88, 1]];
/** How far past the road that leads there a place stands, m. */
const BEYOND = 1500;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every fixed light and outline of a map. Pure, and the same for the same map. */
export function planDistantLights(input: DistantInput): DistantPlan {
  const { map, lamps, relief } = input;
  const rand = rng((map.seed ?? 1) ^ 0x51c7);
  const lights: DistantLight[] = [];
  const outlines: Outline[] = [];
  const add = (x: number, y: number, z: number, size: number, c: readonly [number, number, number], k: number, kind = STEADY) =>
    lights.push({ x, y, z, size, r: c[0] * k, g: c[1] * k, b: c[2] * k, kind });

  for (let i = 0; i + 1 < lamps.length; i += 2) add(lamps[i], LAMP_Y, lamps[i + 1], 0.55, [1, 0.72, 0.36], 2.2);

  const colour = new THREE.Color();
  map.lots.forEach((l, i) => {
    if (l.kind === 'lighthouse') return void add(l.x, Math.max(14, l.h), l.z, 1.6, [1, 0.95, 0.8], 5, LIGHTHOUSE);
    const h = input.heightOf?.(i) ?? l.h;
    const c = Math.cos(l.rot ?? 0), s = Math.sin(l.rot ?? 0);
    const wall = (y: number): [number, number, number] => {
      // On one of the four walls, just off it.
      const side = Math.floor(rand() * 4), along = rand() - 0.5;
      const u = side < 2 ? (side ? 1 : -1) * (l.w / 2 + 0.4) : along * l.w * 0.8;
      const v = side < 2 ? along * l.d * 0.8 : (side === 2 ? 1 : -1) * (l.d / 2 + 0.4);
      return [l.x + c * u + s * v, y, l.z - s * u + c * v];
    };
    const windows = h > 12 ? Math.min(input.few ? 2 : 6, 1 + Math.floor(h / 11)) : rand() < 0.7 ? 1 : 0;
    for (let k = 0; k < windows; k++) {
      const [x, y, z] = wall(h > 12 ? 3 + rand() * (h - 5) : Math.min(h - 0.6, 1.7));
      add(x, y, z, 0.45, WARM[Math.floor(rand() * WARM.length)], 0.7 + rand() * 0.7);
    }
    const sign = l.sign ? input.signColour?.(l.sign) : undefined;
    if (sign) {
      colour.set(sign);
      add(l.x + s * l.d * 0.4, h + 1.2, l.z + c * l.d * 0.4, 1.1, [colour.r, colour.g, colour.b], 1.8);
    }
    if (h > 58) add(l.x, h + 3, l.z, 0.9, [1, 0.06, 0.03], 3, BEACON);
  });

  // Mountains: cabins up the slopes in twos and threes, and masts on the highest ground.
  if (relief) {
    const spots: { x: number; z: number; h: number }[] = [];
    const [w, d] = [relief.cols * relief.cell, relief.rows * relief.cell];
    for (let t = 0, made = 0; t < 1500 && made < 34; t++) {
      const x = relief.minX + rand() * w, z = relief.minZ + rand() * d;
      const inside = reliefInside(relief, x, z), h = reliefHeight(relief, x, z);
      if (inside > 200) spots.push({ x, z, h });
      if (inside < 45 || inside > 150 || h < 9) continue;
      made++;
      for (let k = 1 + Math.floor(rand() * 3); k > 0; k--) {
        const px = x + (rand() - 0.5) * 26, pz = z + (rand() - 0.5) * 26;
        add(px, reliefHeight(relief, px, pz) + 2, pz, 0.5, WARM[Math.floor(rand() * 3)], 1.1 + rand() * 0.6);
      }
    }
    spots.sort((a, b) => b.h - a.h);
    const masts: typeof spots = [];
    for (const p of spots) {
      if (masts.length === 4) break;
      if (masts.every((m) => Math.hypot(m.x - p.x, m.z - p.z) > 450)) masts.push(p);
    }
    for (const m of masts) add(m.x, m.h + 26, m.z, 1.2, [1, 0.06, 0.03], 3.4, BEACON);
  }

  // What the roads out lead to.
  let mx = 0, mz = 0;
  for (const n of map.roads.nodes) { mx += n.x / map.roads.nodes.length; mz += n.z / map.roads.nodes.length; }
  for (const n of map.roads.nodes) {
    if (!n.link) continue;
    const reach = Math.hypot(n.x - mx, n.z - mz) || 1;
    const ox = (n.x - mx) / reach, oz = (n.z - mz) / reach;
    const at = (across: number, out: number) => ({ x: n.x + ox * (BEYOND + out) - oz * across, z: n.z + oz * (BEYOND + out) + ox * across });
    const { afar } = placeFor(n.link).air;
    if (afar === 'towers') {
      for (let k = 0; k < 64; k++) {
        const u = (rand() + rand() - 1) * 950;
        const p = at(u, rand() * 260);
        const h = 35 + rand() * 60 + 170 * Math.exp(-((u / 330) ** 2)) * rand();
        const wide = 26 + rand() * 40;
        outlines.push({ ...p, w: wide, h, taper: 0 });
        for (let q = 2 + Math.floor(h / 22); q > 0; q--) {
          const v = (rand() - 0.5) * wide * 0.8;
          add(p.x - oz * v, 6 + rand() * (h - 10), p.z + ox * v, 2.6, WARM[Math.floor(rand() * 4)], 0.5 + rand() * 0.7);
        }
        if (h > 170) add(p.x, h + 6, p.z, 4, [1, 0.06, 0.03], 3, BEACON);
      }
    } else if (afar === 'beach') {
      for (let k = 0; k < 90; k++) {
        const p = at((rand() + rand() - 1) * 800, rand() * 200);
        add(p.x, 3 + rand() * 9, p.z, 2.4, rand() < 0.16 ? [0.9, 0.2, 0.55] : WARM[Math.floor(rand() * 3)], 0.5 + rand() * 0.6);
      }
      const p = at(620, 0);
      add(p.x, 26, p.z, 6, [1, 0.95, 0.8], 4, LIGHTHOUSE);
      for (let k = 0; k < 5; k++) outlines.push({ ...at((k - 2) * 330 + rand() * 90, 200), w: 520, h: 12 + rand() * 12, taper: 0.5 });
    } else {
      // Hill country.
      for (let k = 0; k < 7; k++) {
        const u = (k - 3) * 290 + rand() * 120, h = 90 + rand() * 120;
        const p = at(u, 260);
        outlines.push({ ...p, w: 620 + rand() * 260, h, taper: 0.88 });
        for (let q = 0; q < 6; q++) {
          const v = (rand() - 0.5) * 300;
          add(p.x - oz * v, 6 + rand() * h * 0.35, p.z + ox * v, 2.4, WARM[Math.floor(rand() * 3)], 0.6 + rand() * 0.5);
        }
      }
    }
  }
  return { lights, outlines };
}

/** A cell of `Rooftops`, m: a street is a few of them wide. */
const ROOF_CELL = 4;
/** A light shines past the wall it is on for this far, m. */
const OFF_THE_WALL = 5;

/** How high the buildings of a map stand, on a grid: what lies behind them from somewhere. */
export class Rooftops {
  private readonly minX: number = 0;
  private readonly minZ: number = 0;
  private readonly cols: number = 0;
  private readonly rows: number = 0;
  private highest = 0;
  /** Metres. */
  private readonly high: Uint8Array;

  constructor(lots: readonly LotLike[], heightOf: (lot: number) => number = (i) => lots[i].h) {
    let maxX = -Infinity, maxZ = -Infinity, minX = Infinity, minZ = Infinity;
    for (const l of lots) {
      const r = Math.hypot(l.w, l.d) / 2;
      minX = Math.min(minX, l.x - r); maxX = Math.max(maxX, l.x + r);
      minZ = Math.min(minZ, l.z - r); maxZ = Math.max(maxZ, l.z + r);
    }
    if (lots.length) {
      this.minX = minX;
      this.minZ = minZ;
      this.cols = Math.ceil((maxX - minX) / ROOF_CELL);
      this.rows = Math.ceil((maxZ - minZ) / ROOF_CELL);
    }
    this.high = new Uint8Array(this.cols * this.rows);
    lots.forEach((l, i) => {
      const h = Math.min(255, Math.round(heightOf(i))), r = Math.hypot(l.w, l.d) / 2, c = Math.cos(l.rot ?? 0), s = Math.sin(l.rot ?? 0);
      this.highest = Math.max(this.highest, h);
      for (let row = Math.max(0, Math.floor((l.z - r - minZ) / ROOF_CELL)); row < Math.min(this.rows, (l.z + r - minZ) / ROOF_CELL); row++) {
        for (let col = Math.max(0, Math.floor((l.x - r - minX) / ROOF_CELL)); col < Math.min(this.cols, (l.x + r - minX) / ROOF_CELL); col++) {
          const dx = minX + (col + 0.5) * ROOF_CELL - l.x, dz = minZ + (row + 0.5) * ROOF_CELL - l.z, at = row * this.cols + col;
          if (Math.abs(dx * c - dz * s) <= l.w / 2 && Math.abs(dx * s + dz * c) <= l.d / 2 && this.high[at] < h) this.high[at] = h;
        }
      }
    });
  }

  /** Is (x, y, z) to be seen from the eye, over the roofs and between them? */
  sees(eye: THREE.Vector3Like, x: number, y: number, z: number): boolean {
    const dx = eye.x - x, dy = eye.y - y, dz = eye.z - z, dist = Math.hypot(dx, dz);
    const { minX, minZ, cols, rows, high, highest } = this;
    const ux = dx / dist, uy = dy / dist, uz = dz / dist;
    for (let s = OFF_THE_WALL; s < dist; s += ROOF_CELL) {
      const h = y + uy * s;
      if (h > highest && uy >= 0) return true;
      const col = Math.floor((x + ux * s - minX) / ROOF_CELL), row = Math.floor((z + uz * s - minZ) / ROOF_CELL);
      if (col < 0 || row < 0 || col >= cols || row >= rows) {
        // Out of the town, on the way to somebody outside it.
        if ((col < 0 && ux <= 0) || (row < 0 && uz <= 0) || (col >= cols && ux >= 0) || (row >= rows && uz >= 0)) return true;
        continue;
      }
      if (high[row * cols + col] > h) return false;
    }
    return true;
  }
}

interface Driver { edge: number; back: 0 | 1; s: number; speed: number }

/** Lights of cars nobody is near: they drive the map's roads, turning wherever they can. */
export class DistantTraffic {
  readonly cars: Driver[] = [];
  private readonly rand: () => number;
  private readonly pose: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

  constructor(private readonly graph: RoadGraph, most: number, seed: number) {
    this.rand = rng(seed ^ 0x7a31);
    const open = graph.edges.flatMap((e, i) => (e.access === 'open' && e.length > 20 ? [i] : []));
    const metres = open.reduce((m, i) => m + graph.edges[i].length, 0);
    const n = Math.min(most, Math.floor(metres / 90));
    for (let k = 0; k < n && metres > 0; k++) {
      let at = this.rand() * metres;
      const edge = open.find((i) => (at -= graph.edges[i].length) <= 0) ?? open[0];
      const e = graph.edges[edge];
      this.cars.push({ edge, back: e.oneway === 1 ? 0 : e.oneway === -1 ? 1 : this.rand() < 0.5 ? 0 : 1, s: this.rand() * e.length, speed: Math.min(24, e.speed) * (0.8 + this.rand() * 0.3) });
    }
  }

  step(dt: number): void {
    for (const c of this.cars) {
      const e = this.graph.edges[c.edge];
      c.s += c.speed * dt;
      if (c.s < e.length) continue;
      const node = c.back ? e.a : e.b;
      const ways = this.graph.nodes[node].edges.filter((i) => {
        const o = this.graph.edges[i];
        return i !== c.edge && o.access === 'open' && o.oneway !== (o.a === node ? -1 : 1);
      });
      // A dead end: back the way it came (on a one-way road, from its start).
      c.s = Math.min(c.s - e.length, 5);
      if (ways.length === 0) {
        if (!e.oneway) c.back = c.back ? 0 : 1;
        continue;
      }
      c.edge = ways[Math.floor(this.rand() * ways.length)];
      c.back = this.graph.edges[c.edge].a === node ? 0 : 1;
    }
  }

  /** Where car `i` is, and which way it is going. */
  at(i: number): Pose & { y: number } {
    const c = this.cars[i];
    const e = this.graph.edges[c.edge];
    const s = c.back ? e.length - c.s : c.s;
    const p = this.graph.centre(c.edge, s, this.pose);
    const way = c.back ? -1 : 1;
    const tx = p.tx * way, tz = p.tz * way;
    const off = e.width * 0.25;
    return { x: p.x - tz * off, z: p.z + tx * off, tx, tz, y: 0.8 + this.graph.heightAt(c.edge, s) };
  }
}

/** Drawn this share of the far plane out at most: inside the sky's dome. */
const REACH = 0.9;
/** The lights come in between these shares of the fog's end, as the real ones go. */
const FADE_IN = [0.5, 0.8] as const;
/** Every light is looked for behind the roofs once in this many seconds, and goes or comes over the next so many. */
const LOOK_ROUND = 1.2;
const COMES = 0.8;
/** The eye went this far in one frame, m: it is somewhere else, and all of them are looked for at once. */
const LEAP = 40;

export class DistantLights {
  readonly group = new THREE.Group();
  readonly plan: DistantPlan;
  readonly traffic: DistantTraffic;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  /** How much of each light is seen past the roofs: from, to, and since when. */
  private readonly seen: THREE.InstancedBufferAttribute;
  private readonly roofs: Rooftops;
  private next = 0;
  private readonly was = new THREE.Vector3(Infinity, 0, 0);
  private readonly u = {
    reach: uniform(140), from: uniform(70), to: uniform(120), night: uniform(0), time: uniform(0), pixel: uniform(0.002), clear: uniform(1),
    cityGlow: uniform(1),
    haze: uniform(new THREE.Color()),
  };
  private readonly disposables: { dispose(): void }[] = [];

  constructor(input: DistantInput, graph: RoadGraph, handheld: boolean) {
    this.group.name = 'curbside-distant-lights';
    this.plan = planDistantLights({ ...input, few: handheld });
    this.roofs = new Rooftops(input.map.lots, input.heightOf);
    this.traffic = new DistantTraffic(graph, handheld ? 48 : 90, input.map.seed ?? 1);
    // The cars first: only their part is uploaded each frame.
    const cars = this.traffic.cars.length;
    const n = cars + this.plan.lights.length;
    const place = new Float32Array(n * 4);
    const look = new Float32Array(n * 4);
    this.plan.lights.forEach((l, i) => {
      place.set([l.x, l.y, l.z, l.size], (cars + i) * 4);
      look.set([l.r, l.g, l.b, l.kind], (cars + i) * 4);
    });
    this.place = new THREE.InstancedBufferAttribute(place, 4).setUsage(THREE.DynamicDrawUsage);
    this.look = new THREE.InstancedBufferAttribute(look, 4).setUsage(THREE.DynamicDrawUsage);
    this.seen = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    // One triangle round each glow, half what a quad costs.
    const geo = new THREE.InstancedBufferGeometry();
    const w = Math.sqrt(3);
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-w, -1, 0, w, -1, 0, 0, 2, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([(1 - w) / 2, 0, (1 + w) / 2, 0, 0.5, 1.5], 2));
    geo.setAttribute('aPlace', this.place);
    geo.setAttribute('aLook', this.look);
    geo.setAttribute('aSeen', this.seen);
    geo.instanceCount = n;
    const lights = new THREE.Mesh(geo, this.lightMaterial());
    lights.name = 'distant-lights';
    lights.renderOrder = 1;
    this.group.add(lights);
    this.disposables.push(geo, lights.material as THREE.Material);
    if (this.plan.outlines.length > 0) {
      const outlines = new THREE.Mesh(this.outlineGeometry(input), this.outlineMaterial());
      outlines.name = 'distant-outlines';
      this.group.add(outlines);
      this.disposables.push(outlines.geometry, outlines.material as THREE.Material);
    }
    for (const m of this.group.children) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
    }
  }

  /** Along the same ray, no farther than `reach`. */
  private drawn(world: N): { at: N; dist: N; ray: N; near: N } {
    const to = world.sub(cameraPosition).toVar();
    const dist = max(length(to), 0.01).toVar();
    const ray = to.div(dist).toVar();
    const near = min(dist, this.u.reach).toVar();
    return { at: cameraPosition.add(ray.mul(near)), dist, ray, near };
  }

  private lightMaterial(): THREE.Material {
    const { u } = this;
    // The brightest wins where several lie on one another: looking down a street, sixty lamps come together in a few
    // pixels, and their sum would be a searchlight.
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    mat.name = 'curbside-distant-lights';
    mat.fog = false;
    mat.lights = false;
    keepSceneVelocity(mat);
    const place = attribute('aPlace', 'vec4');
    const look = attribute('aLook', 'vec4');
    const seen = attribute('aSeen', 'vec3');
    const vLight = varying(vec3(0), 'vDistant');
    mat.positionNode = TSL.Fn(() => {
      const { at, dist, ray, near } = this.drawn(place.xyz);
      const right = normalize(cross(ray, vec3(0, 1, 0))).toVar();
      const up = cross(right, ray);
      // Its true size as seen, but never less than a pixel and a half: a point that small would crawl. So much larger
      // than it is, it is that much dimmer.
      const seenAs = place.w.div(dist).toVar(), drawn = max(seenAs, u.pixel.mul(1.6)).toVar();
      const radius = drawn.mul(near).toVar();
      const seed = place.x.mul(0.37).add(place.z.mul(0.73)).toVar();
      const shimmer = sin(u.time.mul(2.3).add(seed)).mul(0.09).add(0.91);
      const blink = smoothstep(0.2, 0.75, sin(u.time.mul(2.4).add(seed)));
      const sweep = exp(sin(u.time.mul(0.62)).sub(1).mul(26)).mul(1.4).add(0.08);
      const beat = mix(mix(shimmer, blink, step(0.5, look.w)), sweep, step(1.5, look.w));
      // Fixed city lamps/windows (`look.w >= 0`) dim with `cityGlow`; moving traffic (`look.w == -1`) keeps shining.
      const powMask = mix(float(1), u.cityGlow, step(float(-0.5), look.w));
      const shown = smoothstep(u.from, u.to, dist).mul(exp(dist.div(-2600))).mul(u.night).mul(u.clear).mul(beat).mul(powMask).mul(seenAs.div(drawn)).mul(mix(seen.x, seen.y, u.time.sub(seen.z).div(COMES).clamp(0, 1))).toVar();
      vLight.assign(look.xyz.mul(shown));
      // Nothing to show: no triangle.
      return at.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(radius).mul(step(0.004, shown)));
    })();
    const d = length(uv().mul(2).sub(1));
    const halo = max(float(1).sub(d), 0);
    mat.colorNode = vec4(vLight.mul(smoothstep(0.55, 0.15, d).add(halo.mul(halo).mul(0.4))), 1);
    return mat;
  }

  private outlineGeometry(input: DistantInput): THREE.BufferGeometry {
    const pos: number[] = [];
    const nodes = input.map.roads.nodes;
    const mx = nodes.reduce((a, n) => a + n.x, 0) / nodes.length;
    const mz = nodes.reduce((a, n) => a + n.z, 0) / nodes.length;
    for (const o of this.plan.outlines) {
      const d = Math.hypot(o.x - mx, o.z - mz) || 1;
      const ax = -(o.z - mz) / d, az = (o.x - mx) / d;
      const at = (across: number, y: number) => [o.x + ax * across, y, o.z + az * across];
      const b = o.w / 2, t = b * (1 - o.taper);
      // Extend well below y = 0 so the clamped far-plane skirt never hovers above the ground/fog edge on low views.
      const [p, q, r, s] = [at(-b, -120), at(b, -120), at(t, o.h), at(-t, o.h)];
      pos.push(...p, ...q, ...r, ...p, ...r, ...s);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geo;
  }

  private outlineMaterial(): THREE.Material {
    // Transparent only to be drawn after the sky and left out of the depth pre-pass.
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    mat.name = 'curbside-distant-outlines';
    mat.fog = false;
    mat.lights = false;
    keepSceneVelocity(mat);
    const vAlt = varying(float(0), 'vOutlineY');
    mat.positionNode = TSL.Fn(() => {
      vAlt.assign(positionGeometry.y);
      return this.drawn(positionGeometry).at;
    })();
    mat.colorNode = this.u.haze;
    // Soften both the lower skirt into the fog band and the silhouette opacity so far ridges never read as floating black cutouts.
    mat.opacityNode = this.u.clear.mul(mix(float(0.38), float(0.55), this.u.night)).mul(smoothstep(float(-6), float(18), vAlt));
    return mat;
  }

  /**
   * Once a frame, the fog and far plane set. `low`: a view that sees the horizon. `height`: the drawing buffer's, px.
   */
  update(dt: number, camera: THREE.PerspectiveCamera, fog: THREE.Fog, night: number, low: boolean, height: number): void {
    const { u } = this;
    // Rain, snow and mist close in; the fog's end says how much.
    const clear = THREE.MathUtils.smoothstep(fog.far, 75, 140);
    this.group.visible = low && clear > 0.01;
    const [lights] = this.group.children;
    const shone = lights.visible;
    lights.visible = this.group.visible && night > 0.02;
    if (!this.group.visible) return;
    u.reach.value = camera.far * REACH;
    u.from.value = fog.far * FADE_IN[0];
    u.to.value = fog.far * FADE_IN[1];
    u.night.value = night;
    u.cityGlow.value = worldLight.cityGlow.value;
    u.clear.value = clear;
    u.time.value = (u.time.value + dt) % 10000;
    u.pixel.value = (2 * Math.tan((camera.fov / camera.zoom) * (Math.PI / 360))) / Math.max(1, height);
    // By day the far shore is the haze a shade deeper; at night it stays a dark hazy ridge rather than pitch black.
    u.haze.value.copy(fog.color).multiplyScalar(0.62 - 0.24 * night);
    if (!lights.visible) return;
    this.traffic.step(dt);
    const eye = camera.position;
    const place = this.place.array as Float32Array;
    const look = this.look.array as Float32Array;
    const cars = this.traffic.cars.length;
    for (let i = 0; i < cars; i++) {
      const p = this.traffic.at(i);
      place[i * 4] = p.x;
      place[i * 4 + 1] = p.y;
      place[i * 4 + 2] = p.z;
      place[i * 4 + 3] = 0.6;
      // White coming, red going.
      const to = p.tx * (eye.x - p.x) + p.tz * (eye.z - p.z);
      const coming = THREE.MathUtils.clamp(to / (Math.hypot(eye.x - p.x, eye.z - p.z) || 1) * 2 + 0.5, 0, 1);
      look[i * 4] = 1.1 + 1.1 * coming;
      look[i * 4 + 1] = 0.06 + 1.94 * coming;
      look[i * 4 + 2] = 0.03 + 1.6 * coming;
      look[i * 4 + 3] = -1; // moving traffic stays lit during city blackouts
    }
    for (const a of [this.place, this.look]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, cars * 4);
      a.needsUpdate = true;
    }
    this.lookRound(eye, dt, !shone || this.was.distanceTo(eye) > LEAP);
    this.was.copy(eye);
  }

  /** Which lights the roofs hide from `eye`: the next few of them, or all at once. */
  private lookRound(eye: THREE.Vector3, dt: number, all: boolean): void {
    const place = this.place.array as Float32Array, seen = this.seen.array as Float32Array;
    const n = this.seen.count, now = this.u.time.value;
    const some = all ? n : Math.min(n - this.next, Math.ceil((n * Math.max(dt, 1 / 120)) / LOOK_ROUND));
    const first = all ? 0 : this.next;
    for (let i = first; i < first + some; i++) {
      const p = i * 4, o = i * 3;
      const to = this.roofs.sees(eye, place[p], place[p + 1], place[p + 2]) ? 1 : 0;
      const share = THREE.MathUtils.clamp((now - seen[o + 2]) / COMES, 0, 1);
      // With the time standing still nothing would come or go.
      seen[o] = all || dt === 0 ? to : seen[o] + (seen[o + 1] - seen[o]) * share;
      seen[o + 1] = to;
      seen[o + 2] = now;
    }
    this.next = (first + some) % n || 0;
    this.seen.clearUpdateRanges();
    this.seen.addUpdateRange(first * 3, some * 3);
    this.seen.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}

/** The map file as the plan reads it. */
export const distantMap = (map: CityMapFile): DistantInput['map'] => map as unknown as DistantInput['map'];
