/**
 * Fresnel Engine — 1:1 Mountain & Gorge 3D Relief Builder (`src/world/mountainRelief.ts`, ported from
 * Original Curbside `src/world/relief.ts` + `src/render/island/reliefMesh.ts`):
 *
 * Turns flat `mountain` (and `gorge`) surface polygons (e.g. Northridge's 29 `mountain` polygons) into
 * true 3D elevated terrain matching Original Curbside's exact signed-distance profile, ridge/saddle
 * noise, hill-shade, treeline conifer canopy, 3 m rock contour ledges, scree foot bank, and snowline —
 * rendered in **1 merged draw call** (tier-scaled grid step so phone stays well under budget).
 */
import * as THREE from 'three/webgpu';
import {
  attribute, clamp, Discard, dot, float, Fn, fract, fwidth, mix, mx_noise_float, normalWorld, positionWorld,
  smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { QualityTier } from '../core/quality';
import { allAtOnce, type Steps } from '../core/steps';
import type { Pt2 } from './mapTypes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const RELIEF_CELL = 8;
export const GORGE_DEPTH = 9;
const BAND = 14;
const PROFILE = [0, 0, 3, 2.2, 20, 5, 40, 10, 80, 21, 120, 35, 180, 50, 250, 68, 400, 86];
const COLOUR_SCALE = 1.3;
const SHADE_EXAGGERATE = 2.6;
const SHADE_L: readonly [number, number, number] = [0.36, 0.78, 0.51];

export interface MountainReliefData {
  readonly minX: number;
  readonly minZ: number;
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  readonly inside: Float32Array;
  readonly height: Float32Array;
  readonly gorge: Uint8Array;
}

export interface MountainReliefMesh {
  readonly mesh: THREE.Mesh;
  readonly relief: MountainReliefData;
  setSnow(snow: number): void;
  dispose(): void;
}

function hash2i(x: number, z: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Seed-free smooth value noise in [-1, 1], 1:1 with Original Curbside `relief.ts:291-297`. */
function reliefNoise(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z);
  const tx = x - xi, tz = z - zi;
  const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
  const a = hash2i(xi, zi), b = hash2i(xi + 1, zi), c = hash2i(xi, zi + 1), d = hash2i(xi + 1, zi + 1);
  return (a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz) * 2 - 1;
}

/** Exact 1:1 mountain height `d` m inside the polygon foot (`relief.ts:46-59`). */
export function mountainHeight(d: number, x: number, z: number): number {
  if (d <= 0) return 0;
  let h = PROFILE[PROFILE.length - 1];
  for (let i = 2; i < PROFILE.length; i += 2) {
    if (d <= PROFILE[i]) {
      const t = (d - PROFILE[i - 2]) / (PROFILE[i] - PROFILE[i - 2]);
      h = PROFILE[i - 1] + (PROFILE[i + 1] - PROFILE[i - 1]) * t;
      break;
    }
  }
  const far = Math.min(1, d / 90);
  return Math.min(96, h * (1 + far * (0.32 * reliefNoise(x / 210, z / 210) + 0.12 * reliefNoise(x / 60 + 7.3, z / 60 - 2.1))));
}

/** Exact 1:1 gorge depth `d` m inside the rim (`relief.ts:62-66`). */
export function gorgeHeight(d: number, depth = GORGE_DEPTH): number {
  if (d <= 0) return 0;
  const t = Math.min(1, d / (7 * Math.max(0.35, depth / GORGE_DEPTH)));
  return -depth * t * t * (3 - 2 * t);
}

/** A polygon (x0, z0, x1, z1, …) and the square it lies in, a metre wider. */
interface Flat { p: readonly number[]; x0: number; z0: number; x1: number; z1: number }
function flat(poly: readonly Pt2[]): Flat {
  const f: Flat = { p: poly.flat(), x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const [x, z] of poly) {
    f.x0 = Math.min(f.x0, x - 1); f.x1 = Math.max(f.x1, x + 1);
    f.z0 = Math.min(f.z0, z - 1); f.z1 = Math.max(f.z1, z + 1);
  }
  return f;
}

/** Where the line at `z` crosses the polygon's sides: a point is inside when an odd number lie beyond it. */
function crossings({ p }: Flat, z: number, out: number[]): number[] {
  out.length = 0;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const zi = p[i * 2 + 1], zj = p[j * 2 + 1];
    if (zi > z !== zj > z) out.push(((p[j * 2] - p[i * 2]) * (z - zi)) / (zj - zi) + p[i * 2]);
  }
  return out;
}

const CROSSED: number[] = [];
function inFlat(f: Flat, x: number, z: number): boolean {
  if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) return false;
  let inside = false;
  for (const at of crossings(f, z, CROSSED)) if (x < at) inside = !inside;
  return inside;
}

/** Distance to a segment, or Infinity where it is plainly past the band that is measured exactly. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const ox = px - ax - dx * t, oz = pz - az - dz * t;
  return ox * ox + oz * oz > BAND * BAND * 1.001 ? Infinity : Math.hypot(ox, oz);
}

/** 1D Felzenszwalb-Huttenlocher squared distance transform. */
function edt1d(f: Float32Array, d: Float32Array, v: Int32Array, z: Float32Array, n: number): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/** Exact 2D signed Euclidean distance transform (`+` inside mask, `−` outside), in metres. */
function* signedDistance2D(mask: Uint8Array, cols: number, rows: number, cell: number): Steps<Float32Array> {
  const n = cols * rows;
  const inf = 1e12;
  const side = Math.max(cols, rows);
  const f = new Float32Array(side);
  const d = new Float32Array(side);
  const v = new Int32Array(side);
  const z = new Float32Array(side + 1);

  const runEdt = function* (target: number): Steps<Float32Array> {
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = mask[i] === target ? 0 : inf;
    for (let c = 0; c < cols; c++) {
      if (c % 64 === 0) yield 'far mountains: distances';
      for (let r = 0; r < rows; r++) f[r] = g[r * cols + c];
      edt1d(f, d, v, z, rows);
      for (let r = 0; r < rows; r++) g[r * cols + c] = d[r];
    }
    for (let r = 0; r < rows; r++) {
      if (r % 64 === 0) yield 'far mountains: distances';
      const off = r * cols;
      for (let c = 0; c < cols; c++) f[c] = g[off + c];
      edt1d(f, d, v, z, cols);
      for (let c = 0; c < cols; c++) g[off + c] = Math.sqrt(d[c]) * cell;
    }
    return g;
  };

  const toOut = yield* runEdt(0); // distance from inside pixels to nearest outside pixel
  const toIn = yield* runEdt(1);  // distance from outside pixels to nearest inside pixel
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = mask[i] ? Math.max(0, toOut[i] - cell * 0.5) : -Math.max(0, toIn[i] - cell * 0.5);
  return out;
}

function* distanceToPolys(
  polys: readonly Flat[],
  gx: number,
  gz: number,
  cell: number,
  cols: number,
  rows: number,
  bounds: { x0: number; z0: number; x1: number; z1: number },
): Steps<Float32Array | null> {
  if (!polys.length) return null;
  const mask = new Uint8Array(cols * rows);
  const row: number[] = [];
  for (let r = 0; r < rows; r++) {
    if (r % 32 === 31) yield 'far mountains: outlines';
    const z = gz + (r + 0.5) * cell;
    for (const p of polys) {
      if (z < p.z0 || z > p.z1) continue;
      crossings(p, z, row).sort((a, b) => a - b);
      // From each odd crossing to the next: the samples at or past it, and short of the next one.
      let c = 0;
      for (let k = 0; k + 1 < row.length; k += 2) {
        while (c < cols && gx + (c + 0.5) * cell < row[k]) c++;
        for (; c < cols && gx + (c + 0.5) * cell < row[k + 1]; c++) mask[r * cols + c] = 1;
      }
    }
  }
  const sd = yield* signedDistance2D(mask, cols, rows, cell);
  const exact = new Float32Array(cols * rows).fill(Infinity);
  const inAny = (x: number, z: number) => polys.some((p) => inFlat(p, x, z));
  const onBox = (x: number, z: number) =>
    x < bounds.x0 + cell * 1.5 || x > bounds.x1 - cell * 1.5 || z < bounds.z0 + cell * 1.5 || z > bounds.z1 - cell * 1.5;

  let since = 0;
  for (const { p } of polys) {
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      if (++since % 64 === 0) yield 'far mountains: outlines';
      const ax = p[i * 2], az = p[i * 2 + 1];
      const bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6 || (onBox(ax, az) && onBox(bx, bz))) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      if (inAny(mx + nx * 0.75, mz + nz * 0.75) && inAny(mx - nx * 0.75, mz - nz * 0.75)) continue;
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - BAND - gx) / cell));
      const c1 = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + BAND - gx) / cell));
      const r0 = Math.max(0, Math.floor((Math.min(az, bz) - BAND - gz) / cell));
      const r1 = Math.min(rows - 1, Math.ceil((Math.max(az, bz) + BAND - gz) / cell));
      for (let r = r0; r <= r1; r++) {
        const z = gz + (r + 0.5) * cell;
        for (let c = c0; c <= c1; c++) {
          const x = gx + (c + 0.5) * cell;
          const d = segDist(x, z, ax, az, bx, bz);
          const k = r * cols + c;
          if (d < exact[k]) exact[k] = d;
        }
      }
    }
  }
  for (let k = 0; k < sd.length; k++) if (exact[k] < BAND) sd[k] = mask[k] ? exact[k] : -exact[k];
  return sd;
}

/** Bake 1:1 relief grid from map `mountain` and `gorge` surfaces. */
export function bakeMountainRelief(surfaces: ReadonlyArray<{ kind: string; poly: readonly Pt2[] }>, cell = RELIEF_CELL): MountainReliefData | null {
  return allAtOnce(reliefSteps(surfaces, cell));
}

function* reliefSteps(surfaces: ReadonlyArray<{ kind: string; poly: readonly Pt2[] }>, cell: number): Steps<MountainReliefData | null> {
  const mountains = surfaces.filter((s) => s.kind === 'mountain' && s.poly.length >= 3).map((s) => flat(s.poly));
  const gorges = surfaces.filter((s) => s.kind === 'gorge' && s.poly.length >= 3).map((s) => flat(s.poly));
  if (!mountains.length && !gorges.length) return null;

  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const { p } of [...mountains, ...gorges]) {
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
    }
  }
  const gx = x0 - cell, gz = z0 - cell;
  const cols = Math.ceil((x1 - x0) / cell) + 2;
  const rows = Math.ceil((z1 - z0) / cell) + 2;
  const bounds = { x0: gx, z0: gz, x1: gx + cols * cell, z1: gz + rows * cell };

  const dm = yield* distanceToPolys(mountains, gx, gz, cell, cols, rows, bounds);
  const dg = yield* distanceToPolys(gorges, gx, gz, cell, cols, rows, bounds);
  const n = cols * rows;
  const inside = new Float32Array(n);
  const height = new Float32Array(n);
  const gorge = new Uint8Array(n);

  for (let r = 0; r < rows; r++) {
    if (r % 32 === 0) yield 'far mountains: heights';
    const z = gz + (r + 0.5) * cell;
    for (let c = 0; c < cols; c++) {
      const x = gx + (c + 0.5) * cell;
      const i = r * cols + c;
      const m = dm ? dm[i] : -1e6;
      const g = dg ? dg[i] : -1e6;
      if (g > 0 && g >= m) {
        inside[i] = g;
        height[i] = gorgeHeight(g, GORGE_DEPTH);
        gorge[i] = 1;
      } else {
        inside[i] = m;
        height[i] = mountainHeight(m, x, z);
      }
    }
  }
  return { minX: gx + cell * 0.5, minZ: gz + cell * 0.5, cell, cols, rows, inside, height, gorge };
}

/** Bilinear sample of baked relief height at `(x, z)`. */
export function sampleReliefHeight(r: MountainReliefData, x: number, z: number): number {
  const fx = (x - r.minX) / r.cell;
  const fz = (z - r.minZ) / r.cell;
  if (fx < 0 || fz < 0 || fx >= r.cols - 1 || fz >= r.rows - 1) return 0;
  const c = Math.floor(fx), row = Math.floor(fz);
  const tx = fx - c, tz = fz - row;
  const i = row * r.cols + c;
  const h00 = r.height[i], h10 = r.height[i + 1];
  const h01 = r.height[i + r.cols], h11 = r.height[i + r.cols + 1];
  return (h00 + (h10 - h00) * tx) * (1 - tz) + (h01 + (h11 - h01) * tx) * tz;
}

/** Bilinear sample of baked signed distance into relief at `(x, z)`. */
export function sampleReliefInside(r: MountainReliefData, x: number, z: number): number {
  const fx = (x - r.minX) / r.cell;
  const fz = (z - r.minZ) / r.cell;
  if (fx < 0 || fz < 0 || fx >= r.cols - 1 || fz >= r.rows - 1) return -1e6;
  const c = Math.floor(fx), row = Math.floor(fz);
  const tx = fx - c, tz = fz - row;
  const i = row * r.cols + c;
  const d00 = r.inside[i], d10 = r.inside[i + 1];
  const d01 = r.inside[i + r.cols], d11 = r.inside[i + r.cols + 1];
  return (d00 + (d10 - d00) * tx) * (1 - tz) + (d01 + (d11 - d01) * tx) * tz;
}

const QUAD = [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]] as const;
const srgb = (r: number, g: number, b: number) => vec3(r ** 2.2, g ** 2.2, b ** 2.2);

/**
 * Build the 3D mountain relief mesh in **1 draw call** with Original Curbside's treeline conifer canopy,
 * 3 m rock contour ledges, scree foot bank, baked hill-shade, and altitude snowline.
 */
export function buildMountainReliefMesh(
  surfaces: ReadonlyArray<{ kind: string; poly: readonly Pt2[] }>,
  tier: QualityTier = 'high',
): MountainReliefMesh | null {
  return allAtOnce(mountainReliefSteps(surfaces, tier));
}

/** {@link buildMountainReliefMesh} in small steps. */
export function* mountainReliefSteps(surfaces: ReadonlyArray<{ kind: string; poly: readonly Pt2[] }>, tier: QualityTier = 'high'): Steps<MountainReliefMesh | null> {
  // Phone uses 16 m cell spacing (~4x fewer tris) to keep Northridge well within the 310k tri budget.
  const cell = tier === 'phone' || tier === 'low' ? 16 : RELIEF_CELL;
  const relief = yield* reliefSteps(surfaces, cell);
  if (!relief) return null;

  const { minX, minZ, cols, rows, inside, height, gorge } = relief;
  // Each sample's normal and hill-shade, once for the up to six corners it is.
  const n = cols * rows;
  const normals = new Float32Array(n * 3), shades = new Float32Array(n);
  let quads = 0;
  for (let r = 0; r < rows; r++) {
    if (r % 32 === 0) yield 'far mountains: slopes';
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const cm = Math.max(0, c - 1), cp = Math.min(cols - 1, c + 1);
      const rm = Math.max(0, r - 1), rp = Math.min(rows - 1, r + 1);
      const dhdx = (height[r * cols + cp] - height[r * cols + cm]) / Math.max(1, (cp - cm) * cell);
      const dhdz = (height[rp * cols + c] - height[rm * cols + c]) / Math.max(1, (rp - rm) * cell);
      const inv = 1 / Math.hypot(-dhdx, 1, -dhdz);
      const nx = -dhdx * inv, ny = inv, nz = -dhdz * inv;
      const exInv = 1 / Math.hypot(nx * SHADE_EXAGGERATE, ny, nz * SHADE_EXAGGERATE);
      const dL = (nx * SHADE_EXAGGERATE * SHADE_L[0] + ny * SHADE_L[1] + nz * SHADE_EXAGGERATE * SHADE_L[2]) * exInv;
      shades[i] = Math.max(0.4, Math.min(COLOUR_SCALE, 1 + (dL - 0.78) * 1.3));
      normals[i * 3] = nx; normals[i * 3 + 1] = ny; normals[i * 3 + 2] = nz;
      if (overlaps(c, r)) quads++;
    }
  }
  if (quads === 0) return null;
  yield 'far mountains: slopes';

  const pos = new Float32Array(quads * 18), norm = new Float32Array(quads * 18);
  const shade = new Float32Array(quads * 6), relD = new Float32Array(quads * 6);
  let v = 0;
  for (let r = 0; r < rows - 1; r++) {
    if (r % 32 === 31) yield 'far mountains: mesh';
    for (let c = 0; c < cols - 1; c++) {
      if (!overlaps(c, r)) continue;
      // Two CCW triangles facing +Y: (00, 01, 11) and (00, 11, 10)
      for (const [dc, dr] of QUAD) {
        const i = (r + dr) * cols + c + dc;
        pos[v * 3] = minX + (c + dc) * cell;
        pos[v * 3 + 1] = inside[i] > 0 ? height[i] : 0;
        pos[v * 3 + 2] = minZ + (r + dr) * cell;
        norm[v * 3] = normals[i * 3]; norm[v * 3 + 1] = normals[i * 3 + 1]; norm[v * 3 + 2] = normals[i * 3 + 2];
        shade[v] = shades[i];
        relD[v++] = gorge[i] ? -1 : Math.max(0, inside[i]);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
  geo.setAttribute('aRelD', new THREE.BufferAttribute(relD, 1));
  yield 'far mountains: mesh';
  geo.computeBoundingSphere();
  yield 'far mountains: mesh';

  /** Does the quad from sample (c, r) have a corner in a mountain or gorge? */
  function overlaps(c: number, r: number): boolean {
    const i = r * cols + c;
    return c < cols - 1 && r < rows - 1 && (inside[i] > 0 || inside[i + 1] > 0 || inside[i + cols] > 0 || inside[i + cols + 1] > 0);
  }

  const uSnow = uniform(0);
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0 });
  mat.name = 'curbside-mountain-relief';
  const aShade = attribute<'float'>('aShade', 'float');
  const aRelD = attribute<'float'>('aRelD', 'float');

  // After Original Curbside's `reliefMesh.ts`: its forest, ledges, scree and snow. The open slope above the trees is
  // alpine turf with rock coming through it in patches (all of it was one brown with a line every 3 m).
  mat.colorNode = Fn(() => {
    const p = positionWorld.xz as N;
    const wy = positionWorld.y as N;
    const d = aRelD;
    const up = clamp(normalWorld.y, float(0), float(1));

    const nLarge = mx_noise_float(vec3(p.mul(0.011), 3.0)).mul(0.5).add(0.5);
    const nMid = mx_noise_float(vec3(p.mul(0.045), 7.1)).mul(0.5).add(0.5);
    const nTree = mx_noise_float(vec3(p.mul(0.28), 11.4)).mul(0.5).add(0.5);
    // The foot runs out raggedly over the land it stands on, not along the edges of its triangles.
    Discard(d.greaterThanEqual(0).and(wy.lessThan(nTree.mul(0.9).sub(0.1))));

    // Treeline & conifer canopy on lower mountain slopes
    const line = float(22.0).add(nLarge.mul(24.0));
    const steep = float(1.0).sub(smoothstep(0.7, 0.88, up));
    const keep = float(1.0).sub(smoothstep(line.sub(10.0), line.add(12.0), d));
    const forestMask = keep.mul(float(1.0).sub(steep));
    const canopyCol = mix(srgb(0.06, 0.13, 0.08), srgb(0.17, 0.28, 0.15), nTree);
    const forestFloor = srgb(0.07, 0.08, 0.05);
    const forestCol = mix(forestFloor, canopyCol, smoothstep(0.22, 0.65, nTree));

    // Rock + 3 m contour ledges + scree foot bank
    const rockBase = mix(srgb(0.30, 0.29, 0.27), srgb(0.45, 0.43, 0.39), nMid);
    const warmRock = mix(rockBase, srgb(0.38, 0.35, 0.29), smoothstep(0.45, 0.78, nLarge).mul(0.45));
    const lift = wy.div(3.0).add(nMid.mul(1.4));
    const band = fract(lift);
    // Ledges, softer where a pixel covers more of them.
    const wide = clamp(fwidth(lift), 0.0, 1.0);
    const ledge = float(1.0).sub(smoothstep(0.0, wide.add(0.14), band)).mul(float(1.0).sub(smoothstep(0.25, 0.8, wide)));
    const rockCol = warmRock.mul(float(1.0).sub(ledge.mul(0.45))).mul(nTree.mul(0.3).add(0.88));

    // Turf: olive in the hollows, straw on the shoulders; dwarf pine in dark tufts, fewer the higher.
    const turf = mix(srgb(0.33, 0.37, 0.19), srgb(0.47, 0.43, 0.25), smoothstep(0.3, 0.7, nLarge.mul(0.6).add(nMid.mul(0.4)))).mul(nTree.mul(0.4).add(0.8));
    const tuft = smoothstep(0.6, 0.68, nTree.add(nMid.sub(0.5).mul(0.5)).sub(smoothstep(20.0, 130.0, d).mul(0.14)));
    const open = mix(turf, srgb(0.13, 0.2, 0.11), tuft.mul(0.85));
    const outcrop = clamp(smoothstep(0.5, 0.62, nMid.mul(0.6).add(nLarge.mul(0.4))).add(steep).add(smoothstep(42.0, 74.0, wy)), 0.0, 1.0);
    const above = mix(open, rockCol, outcrop);

    const screeMask = smoothstep(0.4, 1.2, d).mul(float(1.0).sub(smoothstep(1.8, 3.2, d)));
    const slopeCol = mix(mix(above, forestCol, forestMask), srgb(0.27, 0.24, 0.20), screeMask.mul(0.55));

    // Snowline (> ~64 m dry, drops to ~6 m with snow cover)
    const snowH = wy.sub(64.0).add(uSnow.mul(58.0)).sub(nMid.mul(12.0));
    const snowAmt = smoothstep(0.0, 8.0, snowH).mul(smoothstep(0.55, 0.78, up).mul(0.6).add(0.4));
    const snowCol = mix(srgb(0.80, 0.82, 0.86), srgb(0.86, 0.89, 0.92), nLarge);
    const col = mix(slopeCol, snowCol, snowAmt);

    return vec4(col.mul(aShade), 1);
  })();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'curbside-mountain-relief';
  mesh.receiveShadow = true;

  return {
    mesh,
    relief,
    setSnow(snow: number) {
      uSnow.value = snow;
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}
