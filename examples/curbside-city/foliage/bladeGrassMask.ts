/**
 * World-space grass growth mask baked once at load from a Curbside `FoliageSite` (map-agnostic: zero town checks).
 *
 * Channels (RGBA8 DataTexture, LinearFilter, ClampToEdgeWrapping):
 * - R (`grow`):      0 strictly outside valid grass (roads, sidewalks, junctions, bridge decks/parapets,
 *                    lots/walls/floors, pads, parking, trails, water, `own.stands`, `own.paved`);
 *                    sharp 0..255 ramp across `[inset, inset + 0.55 m]` at built edges,
 *                    organic domain-warped 1.8–2.2 m thinning fade into beach sand!
 * - G (`lawn`):      255 on mown lawns round house lots & boulevard medians (short height, e.g. 5–8 cm),
 *                    0 on verges and open meadows (tall height, e.g. 20–40 cm), soft 1.8 m blend.
 * - B (`elev/shore`): on land (`B < 0.5`), encodes `shoreBand * 0.45` (1.0 near beach sand for coastal tall tufts/reeds);
 *                     on raised boulevard medians (`B >= 0.5`), `1.0` encodes `Y_PAVE = 0.07` m.
 * - A (`edgeScale`): height taper near boundaries (0.38 at edge -> 1.0 at inset + 0.75 m) so edges never form hard walls.
 */
import * as THREE from 'three/webgpu';
import type { Steps } from '../../../src/core/steps';
import { coastDistance, sandDistance } from '../island/islandField';
import { SIDEWALK_W, Y_PAVE } from '../island/islandPaving';
import { crosswalkS } from '../island/crosswalks';
import type { FoliageSite, BladeGrassSpec } from './plan';
import { trailLines } from './plan';

const ELEV_MAX = 0.16;

interface Obb {
  x: number;
  z: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  kind: 'block' | 'houseLawn';
}

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  half: number;
  len: number;
  /** Deck bridge (no sidewalk, parapet width 0.55 m) or regular street (sidewalk SIDEWALK_W). */
  isDeck: boolean;
  /** Edge longitudinal stations for median/crosswalk bounds. */
  sA: number;
  medianHalf: number;
  /** Crosswalk clearances on this edge (in edge s), or -1. */
  cwA: number;
  cwB: number;
  edgeMinS: number;
  edgeMaxS: number;
}

interface Hull {
  pts: Float32Array; // [x0, z0, x1, z1, ...] CCW or CW convex polygon
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface BladeGrassMask {
  readonly texture: THREE.DataTexture;
  readonly data: Uint8Array;
  readonly size: number;
  readonly minX: number;
  readonly minZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  /** CPU bilinear lookup matching the GPU texture (for WebGL 2 tiling). */
  sample(wx: number, wz: number): { grow: number; lawn: number; elev: number; edge: number };
  dispose(): void;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smooth01(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Signed distance to an axis-aligned rectangle rotated by `(c, s)` (`+` outside, `-` inside). */
function obbSdf(x: number, z: number, b: Obb): number {
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = Math.abs(dx * b.c - dz * b.s) - b.hx;
  const lz = Math.abs(dx * b.s + dz * b.c) - b.hz;
  const ox = lx > 0 ? lx : 0;
  const oz = lz > 0 ? lz : 0;
  const inside = Math.max(lx, lz);
  return Math.hypot(ox, oz) + (inside < 0 ? inside : 0);
}

function convexHull(pts: number[]): number[] {
  const P: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of P) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const out: number[] = [];
  for (const [x, z] of lower.concat(upper)) out.push(x, z);
  return out;
}

/** Signed distance to a convex polygon (`+` outside, `-` inside). */
function hullSdf(x: number, z: number, h: Hull): number {
  const p = h.pts;
  const n = p.length >> 1;
  let inside = false;
  let minD2 = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = p[j * 2], az = p[j * 2 + 1];
    const bx = p[i * 2], bz = p[i * 2 + 1];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    const abx = bx - ax, abz = bz - az;
    const denom = abx * abx + abz * abz;
    const t = denom > 1e-8 ? clamp01(((x - ax) * abx + (z - az) * abz) / denom) : 0;
    const dx = x - (ax + abx * t);
    const dz = z - (az + abz * t);
    const d2 = dx * dx + dz * dz;
    if (d2 < minD2) minD2 = d2;
  }
  const d = Math.sqrt(minD2);
  return inside ? -d : d;
}

/** Bakes a crisp world-space grass mask across the map's playable land bounds. */
export function* bakeBladeGrassMask(
  site: FoliageSite,
  spec: BladeGrassSpec,
  size = 1024,
  rowsPerYield = 2,
): Steps<BladeGrassMask> {
  const inset = spec.inset ?? 0.45;
  const wallInset = Math.max(0.28, inset - 0.12);
  const lawnMargin = spec.lawnMargin ?? 10.0;
  const shoreInset = spec.shoreInset ?? 2.2;
  const f = site.field;

  // Compute tight world bounds from land surfaces (falls back to field bounds).
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const s of site.map.surfaces) {
    if (s.kind === 'water' || s.kind === 'sand' || s.kind === 'mountain') continue;
    for (const [x, z] of s.poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  if (!Number.isFinite(minX)) {
    minX = f.minX;
    minZ = f.minZ;
    maxX = f.minX + f.cols * f.cell;
    maxZ = f.minZ + f.rows * f.cell;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);

  // 1. Collect oriented boxes (buildings/lots, pads, parking, own stands, and mown house lawns).
  const blockers: Obb[] = [];
  const houseLawns: Obb[] = [];
  const addBox = (arr: Obb[], x: number, z: number, w: number, d: number, rot: number, kind: Obb['kind'], pad = 0) => {
    arr.push({ x, z, hx: w * 0.5 + pad, hz: d * 0.5 + pad, c: Math.cos(rot), s: Math.sin(rot), kind });
  };

  for (const l of site.map.lots) {
    addBox(blockers, l.x, l.z, l.w, l.d, l.rot, 'block', wallInset - inset);
    if (l.kind === 'house') {
      addBox(houseLawns, l.x, l.z, l.w, l.d, l.rot, 'houseLawn', 0);
    }
  }
  for (const p of site.map.pads ?? []) {
    addBox(blockers, p.x, p.z, p.w, p.d, p.rot, 'block', 0.05);
  }
  for (const s of site.own?.stands ?? []) {
    addBox(blockers, s.x, s.z, s.w, s.d, s.rot, 'block', 0.05);
  }
  for (const pk of site.map.parking ?? []) {
    addBox(blockers, pk.x, pk.z, 2.7, 5.4, (pk as { heading?: number }).heading ?? 0, 'block', 0);
  }

  // 2. Collect road segments (excluding decks + sidewalks + parapets, and optionally re-allowing median strips).
  const segs: Seg[] = [];
  const medianSegs: Seg[] = [];
  const hasMedian = spec.medianGrass !== false;
  for (let e = 0; e < site.graph.edges.length; e++) {
    const E = site.graph.edges[e];
    const isDeck = !!E.deck;
    const hw = E.width * 0.5;
    const exclHalf = isDeck ? hw + 0.58 : hw + SIDEWALK_W;
    const medHalf = !isDeck && E.median > 1.2 ? E.median * 0.5 - 0.36 : 0;
    const ra = site.graph.nodes[E.a].radius;
    const rb = site.graph.nodes[E.b].radius;
    const cwA = crosswalkS(site.graph, e, E.a);
    const cwB = crosswalkS(site.graph, e, E.b);
    const edgeMinS = Math.max(0.8, ra + 0.65);
    const edgeMaxS = Math.min(E.length - 0.8, E.length - rb - 0.65);
    for (let i = 0; i < E.xs.length - 1; i++) {
      const ax = E.xs[i], az = E.zs[i];
      const bx = E.xs[i + 1], bz = E.zs[i + 1];
      const sA = E.cum[i];
      const len = Math.max(1e-5, E.cum[i + 1] - sA);
      const seg: Seg = {
        ax, az, bx, bz,
        minX: Math.min(ax, bx) - exclHalf - inset - 1.5,
        maxX: Math.max(ax, bx) + exclHalf + inset + 1.5,
        minZ: Math.min(az, bz) - exclHalf - inset - 1.5,
        maxZ: Math.max(az, bz) + exclHalf + inset + 1.5,
        half: exclHalf,
        len,
        isDeck,
        sA,
        medianHalf: medHalf,
        cwA,
        cwB,
        edgeMinS,
        edgeMaxS,
      };
      segs.push(seg);
      if (hasMedian && medHalf > 0.25) medianSegs.push(seg);
    }
  }

  // 3. Collect footpath trails (`trail-*`).
  for (const t of trailLines(site.map.surfaces as readonly { id?: string; poly: readonly (readonly number[])[] }[])) {
    for (let i = 0; i < t.length - 1; i++) {
      const [ax, az] = t[i], [bx, bz] = t[i + 1];
      segs.push({
        ax, az, bx, bz,
        minX: Math.min(ax, bx) - 1.4 - inset - 1.2,
        maxX: Math.max(ax, bx) + 1.4 + inset + 1.2,
        minZ: Math.min(az, bz) - 1.4 - inset - 1.2,
        maxZ: Math.max(az, bz) + 1.4 + inset + 1.2,
        half: 1.25,
        len: Math.max(1e-5, Math.hypot(bx - ax, bz - az)),
        isDeck: false,
        sA: 0,
        medianHalf: 0,
        cwA: -1,
        cwB: -1,
        edgeMinS: 0,
        edgeMaxS: 0,
      });
    }
  }

  // 4. Collect exact junction sidewalk convex hulls (matches islandPaving.ts lines 364-374).
  const hulls: Hull[] = [];
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let n = 0; n < site.graph.nodes.length; n++) {
    const N = site.graph.nodes[n];
    if (N.radius <= 0) continue;
    const pts: number[] = [];
    for (const e of N.edges) {
      const E = site.graph.edges[e];
      const d = Math.min(N.radius, E.length * 0.5);
      site.graph.centre(e, E.a === n ? d : E.length - d, P);
      const ww = E.deck ? E.width * 0.5 + 0.55 : E.width * 0.5 + SIDEWALK_W;
      for (const side of [-1, 1]) {
        pts.push(P.x - P.tz * ww * side, P.z + P.tx * ww * side);
      }
    }
    if (pts.length >= 6) {
      const hull = convexHull(pts);
      let hx0 = Infinity, hx1 = -Infinity, hz0 = Infinity, hz1 = -Infinity;
      for (let k = 0; k < hull.length; k += 2) {
        hx0 = Math.min(hx0, hull[k]);
        hx1 = Math.max(hx1, hull[k]);
        hz0 = Math.min(hz0, hull[k + 1]);
        hz1 = Math.max(hz1, hull[k + 1]);
      }
      hulls.push({ pts: new Float32Array(hull), minX: hx0 - inset - 1.5, maxX: hx1 + inset + 1.5, minZ: hz0 - inset - 1.5, maxZ: hz1 + inset + 1.5 });
    }
  }

  // Spatial bucket grid (16 m cells) so 1024×1024 baking finishes in ~15–25 ms.
  const CELL = 16;
  const gxN = Math.ceil(spanX / CELL) + 1;
  const gzN = Math.ceil(spanZ / CELL) + 1;
  const bucketBoxes: Obb[][] = Array.from({ length: gxN * gzN }, () => []);
  const bucketLawns: Obb[][] = Array.from({ length: gxN * gzN }, () => []);
  const bucketSegs: Seg[][] = Array.from({ length: gxN * gzN }, () => []);
  const bucketHulls: Hull[][] = Array.from({ length: gxN * gzN }, () => []);
  const bucketMeds: Seg[][] = Array.from({ length: gxN * gzN }, () => []);

  const addRange = <T>(buckets: T[][], x0: number, z0: number, x1: number, z1: number, item: T) => {
    const c0 = Math.max(0, Math.floor((x0 - minX) / CELL));
    const c1 = Math.min(gxN - 1, Math.floor((x1 - minX) / CELL));
    const r0 = Math.max(0, Math.floor((z0 - minZ) / CELL));
    const r1 = Math.min(gzN - 1, Math.floor((z1 - minZ) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * gxN + c].push(item);
  };

  const marginB = inset + 1.8;
  for (const b of blockers) {
    const reach = Math.hypot(b.hx, b.hz) + marginB;
    addRange(bucketBoxes, b.x - reach, b.z - reach, b.x + reach, b.z + reach, b);
  }
  for (const b of houseLawns) {
    const reach = Math.hypot(b.hx, b.hz) + lawnMargin + 2.5;
    addRange(bucketLawns, b.x - reach, b.z - reach, b.x + reach, b.z + reach, b);
  }
  for (const s of segs) addRange(bucketSegs, s.minX, s.minZ, s.maxX, s.maxZ, s);
  for (const s of medianSegs) addRange(bucketMeds, s.minX, s.minZ, s.maxX, s.maxZ, s);
  for (const h of hulls) addRange(bucketHulls, h.minX, h.minZ, h.maxX, h.maxZ, h);

  const data = new Uint8Array(size * size * 4);
  const dxStep = spanX / size;
  const dzStep = spanZ / size;
  const pavedFn = site.own?.paved;
  const rowStride = Math.max(1, rowsPerYield);
  yield 'grass: mapping lawns & verges';

  for (let row = 0; row < size; row++) {
    if (row > 0 && row % rowStride === 0) yield 'grass: mapping lawns & verges';
    const wz = minZ + (row + 0.5) * dzStep;
    const br = Math.min(gzN - 1, Math.max(0, Math.floor((wz - minZ) / CELL)));
    const rowOff = row * size * 4;
    for (let col = 0; col < size; col++) {
      const wx = minX + (col + 0.5) * dxStep;
      const bc = Math.min(gxN - 1, Math.max(0, Math.floor((wx - minX) / CELL)));
      const bi = br * gxN + bc;

      // Built-edge clearance (sharp razor cutoff at roads, sidewalks, walls, decks, trails, parking).
      let clearDist = 100;
      const sandD = sandDistance(f, wx, wz);
      const coastD = coastDistance(f, wx, wz);
      // Organic 1.8–2.2 m shoreline thinning feather into beach sand (NOT a straight hard line!).
      const wobble = Math.sin(wx * 0.17 + wz * 0.13) * 0.48
        + Math.cos(wx * 0.31 - wz * 0.27) * 0.28
        + Math.sin(wx * 0.67 + wz * 0.53) * 0.16;
      const sandClear = -sandD + wobble; // >0 on land, 0 at sand edge, <0 on beach
      const waterClear = coastD - 1.4;
      const shoreFade = smooth01(-0.25, Math.max(1.4, shoreInset), Math.min(sandClear, waterClear));
      const shoreBand = sandD > -14 ? clamp01(1 - smooth01(0.4, 5.5, sandClear)) * (waterClear > 0 ? 1 : 0) : 0;

      if (shoreFade <= 0) clearDist = -5;
      if (f.urban) {
        const uc = Math.floor((wx - f.minX) / f.cell);
        const ur = Math.floor((wz - f.minZ) / f.cell);
        if (uc >= 0 && ur >= 0 && uc < f.cols && ur < f.rows && f.urban[ur * f.cols + uc] > 0) {
          clearDist = -5;
        }
      }
      if (pavedFn && clearDist > -2 && pavedFn(wx, wz)) clearDist = -5;

      // Check blockers (lots/walls, pads, parking, own stands).
      if (clearDist > -1.0) {
        const boxes = bucketBoxes[bi];
        for (let i = 0; i < boxes.length; i++) {
          const d = obbSdf(wx, wz, boxes[i]);
          if (d < clearDist) clearDist = d;
        }
      }

      // Check junction sidewalk convex hulls.
      if (clearDist > -1.0) {
        const hs = bucketHulls[bi];
        for (let i = 0; i < hs.length; i++) {
          const h = hs[i];
          if (wx < h.minX || wx > h.maxX || wz < h.minZ || wz > h.maxZ) continue;
          const d = hullSdf(wx, wz, h);
          if (d < clearDist) clearDist = d;
        }
      }

      // Check road/sidewalk/deck/trail segments.
      if (clearDist > -1.0) {
        const rs = bucketSegs[bi];
        for (let i = 0; i < rs.length; i++) {
          const s = rs[i];
          if (wx < s.minX || wx > s.maxX || wz < s.minZ || wz > s.maxZ) continue;
          const abx = s.bx - s.ax, abz = s.bz - s.az;
          const t = clamp01(((wx - s.ax) * abx + (wz - s.az) * abz) / (s.len * s.len));
          const d = Math.hypot(wx - (s.ax + abx * t), wz - (s.az + abz * t)) - s.half;
          if (d < clearDist) clearDist = d;
        }
      }

      const hardGrow = smooth01(inset, inset + 0.50, clearDist);
      let grow = Math.min(hardGrow, shoreFade);
      let edge = Math.min(0.45 + 0.55 * smooth01(inset, inset + 0.72, clearDist), 0.35 + 0.65 * shoreFade);
      let lawn = 0;
      let bByte = Math.round(shoreBand * 0.45 * 255);

      // Boulevard median lawn strip (sits at Y_PAVE = 0.07, clear of crosswalks & junction discs).
      if (grow <= 0 && hasMedian) {
        const ms = bucketMeds[bi];
        let bestMed = -1;
        for (let i = 0; i < ms.length; i++) {
          const s = ms[i];
          if (wx < s.minX || wx > s.maxX || wz < s.minZ || wz > s.maxZ) continue;
          const abx = s.bx - s.ax, abz = s.bz - s.az;
          const t = clamp01(((wx - s.ax) * abx + (wz - s.az) * abz) / (s.len * s.len));
          const sPos = s.sA + t * s.len;
          const dEnd = Math.min(sPos - s.edgeMinS, s.edgeMaxS - sPos);
          if (dEnd <= 0) continue;
          let dCw = 10;
          if (s.cwA >= 0) dCw = Math.min(dCw, Math.abs(sPos - s.cwA) - 2.9);
          if (s.cwB >= 0) dCw = Math.min(dCw, Math.abs(sPos - s.cwB) - 2.9);
          if (dCw <= 0) continue;
          const lat = Math.hypot(wx - (s.ax + abx * t), wz - (s.az + abz * t));
          const dMed = Math.min(s.medianHalf - lat, dEnd, dCw);
          if (dMed > bestMed) bestMed = dMed;
        }
        if (bestMed > 0) {
          grow = smooth01(0.0, 0.32, bestMed);
          edge = 0.65 + 0.35 * smooth01(0.0, 0.42, bestMed);
          lawn = 1;
          bByte = 255; // >= 128 encodes median Y_PAVE = 0.07 m (shoreBand = 0)
        }
      }

      // Mown lawns around houses (smooth 2 m blend into verges/meadows).
      if (grow > 0 && lawn < 1) {
        const ls = bucketLawns[bi];
        let bestHouse = Infinity;
        for (let i = 0; i < ls.length; i++) {
          const d = obbSdf(wx, wz, ls[i]);
          if (d < bestHouse) bestHouse = d;
        }
        if (bestHouse < lawnMargin + 1.8) {
          lawn = 1 - smooth01(lawnMargin - 1.2, lawnMargin + 1.6, bestHouse);
        }
      }

      const o = rowOff + col * 4;
      data[o] = Math.round(grow * 255);
      data[o + 1] = Math.round(lawn * 255);
      data[o + 2] = bByte;
      data[o + 3] = Math.round(edge * 255);
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const sample = (wx: number, wz: number) => {
    const u = ((wx - minX) / spanX) * size - 0.5;
    const v = ((wz - minZ) / spanZ) * size - 0.5;
    if (u < 0 || v < 0 || u >= size - 1 || v >= size - 1) return { grow: 0, lawn: 0, elev: 0, edge: 0 };
    const x0 = Math.floor(u), z0 = Math.floor(v);
    const fx = u - x0, fz = v - z0;
    const i00 = (z0 * size + x0) * 4;
    const i10 = i00 + 4;
    const i01 = i00 + size * 4;
    const i11 = i01 + 4;
    const lerp = (ch: number) => {
      const a = data[i00 + ch] + (data[i10 + ch] - data[i00 + ch]) * fx;
      const b = data[i01 + ch] + (data[i11 + ch] - data[i01 + ch]) * fx;
      return (a + (b - a) * fz) / 255;
    };
    return {
      grow: lerp(0),
      lawn: lerp(1),
      elev: lerp(2) >= 0.5 ? Y_PAVE : 0,
      edge: lerp(3),
    };
  };

  return {
    texture,
    data,
    size,
    minX,
    minZ,
    spanX,
    spanZ,
    sample,
    dispose() {
      texture.dispose();
    },
  };
}
