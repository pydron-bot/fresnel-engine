/**
 * Baked light trial (Job 79 — `feat/baked-light`).
 *
 * Pre-bakes indirect light into ONE compact binary `.fblt` file:
 *  - Surface lightmap (`RGBA8` — **1 extra texture read per surface, 0 extra draws**):
 *      R = sky visibility (multiplies live skyColor)
 *      G = high/noon bounced sunlight (multiplies live sunColor * noonWeight)
 *      B = low/dusk bounced sunlight (multiplies live sunColor * duskWeight)
 *      A = lamp bounce irradiance (multiplies live lampColor * lampOn — zeroed during blackouts!)
 *  - Optional low-res probe grid (`RGBA8` per probe + `solid` mask bit) for cars, people & dynamic props.
 *    Probes inside solid walls, floors or bridge decks are flagged `solid = 1` and skipped during trilinear
 *    interpolation so bright deck light never leaks down underneath a bridge.
 *
 * Deterministic: pure Mulberry32 PRNG + Fibonacci hemisphere rays + exact box/slab intersection.
 * Same scene + seed always produces the exact same bytes.
 */
import * as THREE from 'three/webgpu';
import {
  clamp, float, Fn, max, mix, normalWorldGeometry, positionWorld, texture, uniform, uv, vec3, vec4,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export const FBLT_MAGIC = 0x544c4246; // 'FBLT' little-endian
export const FBLT_VERSION = 1;

export interface BakeBox {
  id: string;
  /** World min/max AABB bounds. */
  min: [number, number, number];
  max: [number, number, number];
  /** Diffuse linear RGB albedo [0..1]. */
  albedo: [number, number, number];
  /** UV atlas rect `[u0, v0, u1, v1]` for each face that receives a lightmap (optional). */
  faces?: Partial<Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', [number, number, number, number]>>;
  /** Whether this solid occludes rays (default true). */
  occlude?: boolean;
}

export interface BakeLamp {
  id: string;
  pos: [number, number, number];
  color: [number, number, number];
  intensity: number;
  radius: number;
}

export interface BakeProbeGridSpec {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
  nx: number;
  ny: number;
  nz: number;
}

export interface BakeSceneSpec {
  seed: number;
  atlasWidth: number;
  atlasHeight: number;
  /** Hemisphere rays per texel/probe. Default 48. */
  rays?: number;
  /** Sun direction unit vectors `[noon, dusk]`. */
  sunNoon: [number, number, number];
  sunDusk: [number, number, number];
  boxes: BakeBox[];
  lamps: BakeLamp[];
  probeGrids: BakeProbeGridSpec[];
}

export interface BakedProbeGridData {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
  nx: number;
  ny: number;
  nz: number;
  /** `nx*ny*nz * 4` RGBA8: (skyVis, noonSunBounce, duskSunBounce, lampBounce). */
  data: Uint8Array;
  /** `nx*ny*nz` solid mask (`1` = inside solid geometry, excluded from interpolation). */
  solid: Uint8Array;
  /** `nx*ny*nz * 3` subtle RGB color-bleed tint (linear sRGB 0..255). */
  tint: Uint8Array;
}

export interface BakedLightFile {
  seed: number;
  atlasWidth: number;
  atlasHeight: number;
  /** `atlasWidth * atlasHeight * 4` RGBA8 lightmap atlas. */
  atlas: Uint8Array;
  /** Optional 1/2-res RGB bleed tint (omitted if null for ultra-compact phone tier). */
  tintWidth: number;
  tintHeight: number;
  tint: Uint8Array;
  probeGrids: BakedProbeGridData[];
}

/** Deterministic Mulberry32 PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function norm3(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function rayIntersectsBox(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  b: BakeBox,
  maxT: number,
): number {
  let tmin = 0.002;
  let tmax = maxT;
  const invX = Math.abs(dx) > 1e-8 ? 1 / dx : 1e8;
  let t1 = (b.min[0] - ox) * invX;
  let t2 = (b.max[0] - ox) * invX;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  if (tmin > tmax) return -1;

  const invY = Math.abs(dy) > 1e-8 ? 1 / dy : 1e8;
  t1 = (b.min[1] - oy) * invY;
  t2 = (b.max[1] - oy) * invY;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  if (tmin > tmax) return -1;

  const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : 1e8;
  t1 = (b.min[2] - oz) * invZ;
  t2 = (b.max[2] - oz) * invZ;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  if (tmin > tmax) return -1;
  return tmin;
}

function hitScene(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  occluders: BakeBox[],
  maxT = 120,
): { t: number; box: BakeBox; nx: number; ny: number; nz: number } | null {
  let bestT = maxT;
  let bestBox: BakeBox | null = null;
  for (let i = 0; i < occluders.length; i++) {
    const t = rayIntersectsBox(ox, oy, oz, dx, dy, dz, occluders[i], bestT);
    if (t > 0 && t < bestT) {
      bestT = t;
      bestBox = occluders[i];
    }
  }
  if (!bestBox) return null;
  const hx = ox + dx * bestT, hy = oy + dy * bestT, hz = oz + dz * bestT;
  const eps = 1e-3;
  let nx = 0, ny = 0, nz = 0;
  let minD = Math.abs(hx - bestBox.min[0]); nx = -1;
  let d = Math.abs(hx - bestBox.max[0]); if (d < minD) { minD = d; nx = 1; ny = 0; nz = 0; }
  d = Math.abs(hy - bestBox.min[1]); if (d < minD) { minD = d; nx = 0; ny = -1; nz = 0; }
  d = Math.abs(hy - bestBox.max[1]); if (d < minD) { minD = d; nx = 0; ny = 1; nz = 0; }
  d = Math.abs(hz - bestBox.min[2]); if (d < minD) { minD = d; nx = 0; ny = 0; nz = -1; }
  d = Math.abs(hz - bestBox.max[2]); if (d < minD) { nx = 0; ny = 0; nz = 1; }
  void eps;
  return { t: bestT, box: bestBox, nx, ny, nz };
}

function pointInsideAnyBox(x: number, y: number, z: number, occluders: BakeBox[]): boolean {
  const pad = 0.08;
  for (let i = 0; i < occluders.length; i++) {
    const b = occluders[i];
    if (
      x > b.min[0] - pad && x < b.max[0] + pad &&
      y > b.min[1] - pad && y < b.max[1] + pad &&
      z > b.min[2] - pad && z < b.max[2] + pad
    ) return true;
  }
  return false;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/** Generate `count` cosine-weighted hemisphere directions around `(+0, +1, +0)` oriented to normal `n`. */
function buildHemisphereSamples(count: number, seed: number): [number, number, number][] {
  const rng = mulberry32(seed);
  const out: [number, number, number][] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + 0.5) / count);
    const phi = i * golden + (rng() - 0.5) * 0.25;
    const x = Math.cos(phi) * r;
    const z = Math.sin(phi) * r;
    const y = Math.sqrt(Math.max(0, 1 - r * r));
    out.push([x, y, z]);
  }
  return out;
}

function evalPointLight(
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  hasNormal: boolean,
  occluders: BakeBox[],
  lamps: BakeLamp[],
  sunNoon: [number, number, number],
  sunDusk: [number, number, number],
  hemi: [number, number, number][],
): { sky: number; noon: number; dusk: number; lamp: number; bleedR: number; bleedG: number; bleedB: number } {
  // Build tangent frame around normal (for isotropic probe we average full sphere)
  const sampleCount = hemi.length;
  let tx = 1, ty = 0, tz = 0;
  if (Math.abs(ny) < 0.9) {
    tx = -nz; ty = 0; tz = nx;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
  }
  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;

  let skyAcc = 0, noonAcc = 0, duskAcc = 0, lampAcc = 0;
  let br = 0, bg = 0, bb = 0, bWeight = 0;

  const evalDir = (dx: number, dy: number, dz: number, weight: number) => {
    const h = hitScene(px, py, pz, dx, dy, dz, occluders, 80);
    if (!h) {
      // Escaped to sky: weight slightly higher toward zenith
      const skyTerm = Math.max(0.18, 0.38 + 0.62 * Math.max(0, dy));
      skyAcc += skyTerm * weight;
      br += 0.55 * skyTerm * weight;
      bg += 0.72 * skyTerm * weight;
      bb += 1.0 * skyTerm * weight;
      bWeight += weight;
      return;
    }
    const hx = px + dx * h.t + h.nx * 0.03;
    const hy = py + dy * h.t + h.ny * 0.03;
    const hz = pz + dz * h.t + h.nz * 0.03;
    const alb = h.box.albedo;
    const luma = alb[0] * 0.2126 + alb[1] * 0.7152 + alb[2] * 0.0722;

    // 1-bounce sky bounce off hit surface (crude open-sky visibility up from hit)
    const upHit = hitScene(hx, hy, hz, 0, 1, 0, occluders, 40);
    if (!upHit) skyAcc += luma * 0.42 * weight;

    // 1-bounce sun GI (noon & dusk) off the directly sunlit hit surface
    const nDotNoon = Math.max(0, h.nx * sunNoon[0] + h.ny * sunNoon[1] + h.nz * sunNoon[2]);
    if (nDotNoon > 0.02 && !hitScene(hx, hy, hz, sunNoon[0], sunNoon[1], sunNoon[2], occluders, 80)) {
      const bVal = nDotNoon * luma * 1.45 * weight;
      noonAcc += bVal;
      br += alb[0] * nDotNoon * 1.6 * weight;
      bg += alb[1] * nDotNoon * 1.6 * weight;
      bb += alb[2] * nDotNoon * 1.6 * weight;
      bWeight += weight;
    }
    const nDotDusk = Math.max(0, h.nx * sunDusk[0] + h.ny * sunDusk[1] + h.nz * sunDusk[2]);
    if (nDotDusk > 0.02 && !hitScene(hx, hy, hz, sunDusk[0], sunDusk[1], sunDusk[2], occluders, 80)) {
      duskAcc += nDotDusk * luma * 1.7 * weight;
    }

    // 1-bounce lamp GI off hit surface (separate blackout-safe layer)
    for (let li = 0; li < lamps.length; li++) {
      const lm = lamps[li];
      const lx = lm.pos[0] - hx, ly = lm.pos[1] - hy, lz = lm.pos[2] - hz;
      const d2 = lx * lx + ly * ly + lz * lz;
      const dist = Math.sqrt(d2);
      if (dist > lm.radius || dist < 0.05) continue;
      const ldx = lx / dist, ldy = ly / dist, ldz = lz / dist;
      const ndl = Math.max(0, h.nx * ldx + h.ny * ldy + h.nz * ldz);
      if (ndl <= 0.01) continue;
      if (!hitScene(hx, hy, hz, ldx, ldy, ldz, occluders, dist - 0.1)) {
        const atten = Math.max(0, 1 - dist / lm.radius);
        lampAcc += lm.intensity * atten * atten * ndl * luma * 0.72 * weight;
      }
    }
  };

  if (hasNormal) {
    const w = 1 / sampleCount;
    for (let i = 0; i < sampleCount; i++) {
      const s = hemi[i];
      evalDir(
        tx * s[0] + nx * s[1] + bx * s[2],
        ty * s[0] + ny * s[1] + by * s[2],
        tz * s[0] + nz * s[1] + bz * s[2],
        w,
      );
    }
  } else {
    // Full-sphere sampling for isotropic probe grid
    const w = 1 / (sampleCount * 2);
    for (let i = 0; i < sampleCount; i++) {
      const s = hemi[i];
      evalDir(s[0], s[1], s[2], w);
      evalDir(s[0], -s[1], s[2], w);
    }
  }

  // Direct lamp illumination for the blackout-safe lamp layer (respects solid walls/decks!)
  for (let li = 0; li < lamps.length; li++) {
    const lm = lamps[li];
    const lx = lm.pos[0] - px, ly = lm.pos[1] - py, lz = lm.pos[2] - pz;
    const dist = Math.hypot(lx, ly, lz);
    if (dist > lm.radius || dist < 0.05) continue;
    const ldx = lx / dist, ldy = ly / dist, ldz = lz / dist;
    const ndl = hasNormal ? Math.max(0, nx * ldx + ny * ldy + nz * ldz) : 0.72;
    if (ndl <= 0.01) continue;
    if (!hitScene(px, py, pz, ldx, ldy, ldz, occluders, dist - 0.1)) {
      const atten = Math.max(0, 1 - dist / lm.radius);
      lampAcc += lm.intensity * atten * atten * ndl;
    }
  }

  const bw = bWeight > 1e-4 ? bWeight : 1;
  return {
    sky: Math.min(1, skyAcc),
    noon: Math.min(1, noonAcc),
    dusk: Math.min(1, duskAcc),
    lamp: Math.min(1, lampAcc),
    bleedR: Math.min(1, Math.max(0.25, br / bw)),
    bleedG: Math.min(1, Math.max(0.25, bg / bw)),
    bleedB: Math.min(1, Math.max(0.25, bb / bw)),
  };
}

/** Deterministically bake a scene spec into a compact `BakedLightFile`. */
export function bakeSceneLight(spec: BakeSceneSpec): BakedLightFile {
  const occluders = spec.boxes.filter((b) => b.occlude !== false);
  const sunNoon = norm3(spec.sunNoon);
  const sunDusk = norm3(spec.sunDusk);
  const W = spec.atlasWidth;
  const H = spec.atlasHeight;
  const atlas = new Uint8Array(W * H * 4);
  const tintW = Math.max(1, W >> 1);
  const tintH = Math.max(1, H >> 1);
  const tint = new Uint8Array(tintW * tintH * 3);
  const hemi = buildHemisphereSamples(spec.rays ?? 48, spec.seed);

  // Fill tint default neutral white so gaps never darken
  tint.fill(220);

  const faceNormals: Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', [number, number, number]> = {
    px: [1, 0, 0], nx: [-1, 0, 0], py: [0, 1, 0], ny: [0, -1, 0], pz: [0, 0, 1], nz: [0, 0, -1],
  };

  for (const box of spec.boxes) {
    if (!box.faces) continue;
    for (const key of Object.keys(box.faces) as ('px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz')[]) {
      const rect = box.faces[key];
      if (!rect) continue;
      const [u0, v0, u1, v1] = rect;
      const x0 = Math.max(0, Math.floor(u0 * W));
      const x1 = Math.min(W, Math.ceil(u1 * W));
      const y0 = Math.max(0, Math.floor(v0 * H));
      const y1 = Math.min(H, Math.ceil(v1 * H));
      const n = faceNormals[key];
      const rw = Math.max(1, x1 - x0);
      const rh = Math.max(1, y1 - y0);

      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const su = (px - x0 + 0.5) / rw;
          const sv = (py - y0 + 0.5) / rh;
          let wx = 0, wy = 0, wz = 0;
          if (key === 'px') { wx = box.max[0] + 0.03; wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.min[2] + (box.max[2] - box.min[2]) * (1 - su); }
          else if (key === 'nx') { wx = box.min[0] - 0.03; wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.min[2] + (box.max[2] - box.min[2]) * su; }
          else if (key === 'py') { wx = box.min[0] + (box.max[0] - box.min[0]) * su; wy = box.max[1] + 0.03; wz = box.min[2] + (box.max[2] - box.min[2]) * sv; }
          else if (key === 'ny') { wx = box.min[0] + (box.max[0] - box.min[0]) * su; wy = box.min[1] - 0.03; wz = box.min[2] + (box.max[2] - box.min[2]) * (1 - sv); }
          else if (key === 'pz') { wx = box.min[0] + (box.max[0] - box.min[0]) * su; wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.max[2] + 0.03; }
          else { wx = box.min[0] + (box.max[0] - box.min[0]) * (1 - su); wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.min[2] - 0.03; }

          const v = evalPointLight(wx, wy, wz, n[0], n[1], n[2], true, occluders, spec.lamps, sunNoon, sunDusk, hemi);
          const o = (py * W + px) * 4;
          atlas[o + 0] = clampByte(v.sky);
          atlas[o + 1] = clampByte(v.noon);
          atlas[o + 2] = clampByte(v.dusk);
          atlas[o + 3] = clampByte(v.lamp);

          const tx = Math.min(tintW - 1, px >> 1);
          const ty = Math.min(tintH - 1, py >> 1);
          const to = (ty * tintW + tx) * 3;
          tint[to + 0] = clampByte(v.bleedR);
          tint[to + 1] = clampByte(v.bleedG);
          tint[to + 2] = clampByte(v.bleedB);
        }
      }
    }
  }

  // Bake 3D probe grids with solid-probe masking (no light leaks through walls or bridge decks!)
  const probeGrids: BakedProbeGridData[] = [];
  for (const g of spec.probeGrids) {
    const count = g.nx * g.ny * g.nz;
    const data = new Uint8Array(count * 4);
    const solid = new Uint8Array(count);
    const pTint = new Uint8Array(count * 3);
    for (let iz = 0; iz < g.nz; iz++) {
      for (let iy = 0; iy < g.ny; iy++) {
        for (let ix = 0; ix < g.nx; ix++) {
          const idx = (iz * g.ny + iy) * g.nx + ix;
          const px = g.nx > 1 ? g.min[0] + (g.max[0] - g.min[0]) * (ix / (g.nx - 1)) : (g.min[0] + g.max[0]) * 0.5;
          const py = g.ny > 1 ? g.min[1] + (g.max[1] - g.min[1]) * (iy / (g.ny - 1)) : (g.min[1] + g.max[1]) * 0.5;
          const pz = g.nz > 1 ? g.min[2] + (g.max[2] - g.min[2]) * (iz / (g.nz - 1)) : (g.min[2] + g.max[2]) * 0.5;
          if (pointInsideAnyBox(px, py, pz, occluders)) {
            solid[idx] = 1;
            continue;
          }
          const v = evalPointLight(px, py, pz, 0, 1, 0, false, occluders, spec.lamps, sunNoon, sunDusk, hemi);
          data[idx * 4 + 0] = clampByte(v.sky);
          data[idx * 4 + 1] = clampByte(v.noon);
          data[idx * 4 + 2] = clampByte(v.dusk);
          data[idx * 4 + 3] = clampByte(v.lamp);
          pTint[idx * 3 + 0] = clampByte(v.bleedR);
          pTint[idx * 3 + 1] = clampByte(v.bleedG);
          pTint[idx * 3 + 2] = clampByte(v.bleedB);
        }
      }
    }
    probeGrids.push({ ...g, data, solid, tint: pTint });
  }

  return { seed: spec.seed, atlasWidth: W, atlasHeight: H, atlas, tintWidth: tintW, tintHeight: tintH, tint, probeGrids };
}

/** Serialize `BakedLightFile` to deterministic little-endian binary `.fblt` bytes. */
export function encodeFblt(file: BakedLightFile): Uint8Array {
  const enc = new TextEncoder();
  const gridMeta = file.probeGrids.map((g) => ({
    idBytes: enc.encode(g.id),
    g,
  }));
  let size = 4 + 4 + 4 + 4 + 4 + 4 + 4 + 4 + file.atlas.length + file.tint.length;
  for (const { idBytes, g } of gridMeta) {
    size += 2 + idBytes.length + 24 + 12 + g.data.length + g.solid.length + g.tint.length;
  }
  const buf = new ArrayBuffer(size);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let p = 0;
  const u32 = (v: number) => { view.setUint32(p, v >>> 0, true); p += 4; };
  const u16 = (v: number) => { view.setUint16(p, v & 0xffff, true); p += 2; };
  const f32 = (v: number) => { view.setFloat32(p, v, true); p += 4; };

  u32(FBLT_MAGIC);
  u32(FBLT_VERSION);
  u32(file.seed);
  u32(file.atlasWidth);
  u32(file.atlasHeight);
  u32(file.tintWidth);
  u32(file.tintHeight);
  u32(file.probeGrids.length);
  bytes.set(file.atlas, p); p += file.atlas.length;
  bytes.set(file.tint, p); p += file.tint.length;

  for (const { idBytes, g } of gridMeta) {
    u16(idBytes.length);
    bytes.set(idBytes, p); p += idBytes.length;
    for (let i = 0; i < 3; i++) f32(g.min[i]);
    for (let i = 0; i < 3; i++) f32(g.max[i]);
    u32(g.nx); u32(g.ny); u32(g.nz);
    bytes.set(g.data, p); p += g.data.length;
    bytes.set(g.solid, p); p += g.solid.length;
    bytes.set(g.tint, p); p += g.tint.length;
  }
  return bytes;
}

/** Decode binary `.fblt` bytes back into `BakedLightFile`. */
export function decodeFblt(bytes: Uint8Array): BakedLightFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  let p = 0;
  const u32 = () => { const v = view.getUint32(p, true); p += 4; return v; };
  const u16 = () => { const v = view.getUint16(p, true); p += 2; return v; };
  const f32 = () => { const v = view.getFloat32(p, true); p += 4; return v; };

  const magic = u32();
  if (magic !== FBLT_MAGIC) throw new Error('Invalid FBLT magic header');
  const ver = u32();
  if (ver !== FBLT_VERSION) throw new Error(`Unsupported FBLT version ${ver}`);
  const seed = u32();
  const atlasWidth = u32();
  const atlasHeight = u32();
  const tintWidth = u32();
  const tintHeight = u32();
  const gridCount = u32();

  const atlasLen = atlasWidth * atlasHeight * 4;
  const atlas = bytes.slice(p, p + atlasLen); p += atlasLen;
  const tintLen = tintWidth * tintHeight * 3;
  const tint = bytes.slice(p, p + tintLen); p += tintLen;

  const probeGrids: BakedProbeGridData[] = [];
  for (let i = 0; i < gridCount; i++) {
    const idLen = u16();
    const id = dec.decode(bytes.subarray(p, p + idLen)); p += idLen;
    const min: [number, number, number] = [f32(), f32(), f32()];
    const max: [number, number, number] = [f32(), f32(), f32()];
    const nx = u32(), ny = u32(), nz = u32();
    const count = nx * ny * nz;
    const data = bytes.slice(p, p + count * 4); p += count * 4;
    const solid = bytes.slice(p, p + count); p += count;
    const pTint = bytes.slice(p, p + count * 3); p += count * 3;
    probeGrids.push({ id, min, max, nx, ny, nz, data, solid, tint: pTint });
  }
  return { seed, atlasWidth, atlasHeight, atlas, tintWidth, tintHeight, tint, probeGrids };
}

/** CPU trilinear lookup on a probe grid, skipping any probe marked `solid === 1`. */
export function sampleProbeGrid(
  grid: BakedProbeGridData,
  x: number, y: number, z: number,
): { sky: number; noon: number; dusk: number; lamp: number; r: number; g: number; b: number; valid: boolean } {
  const fx = grid.nx > 1 ? Math.max(0, Math.min(grid.nx - 1.001, ((x - grid.min[0]) / (grid.max[0] - grid.min[0])) * (grid.nx - 1))) : 0;
  const fy = grid.ny > 1 ? Math.max(0, Math.min(grid.ny - 1.001, ((y - grid.min[1]) / (grid.max[1] - grid.min[1])) * (grid.ny - 1))) : 0;
  const fz = grid.nz > 1 ? Math.max(0, Math.min(grid.nz - 1.001, ((z - grid.min[2]) / (grid.max[2] - grid.min[2])) * (grid.nz - 1))) : 0;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
  const tx = fx - x0, ty = fy - y0, tz = fz - z0;
  const inv = 1 / 255;

  let wSum = 0, sky = 0, noon = 0, dusk = 0, lamp = 0, r = 0, g = 0, b = 0;
  for (let dz = 0; dz <= 1; dz++) {
    const iz = Math.min(grid.nz - 1, z0 + dz);
    const wz = dz === 0 ? 1 - tz : tz;
    for (let dy = 0; dy <= 1; dy++) {
      const iy = Math.min(grid.ny - 1, y0 + dy);
      const wy = dy === 0 ? 1 - ty : ty;
      for (let dx = 0; dx <= 1; dx++) {
        const ix = Math.min(grid.nx - 1, x0 + dx);
        const wx = dx === 0 ? 1 - tx : tx;
        const idx = (iz * grid.ny + iy) * grid.nx + ix;
        if (grid.solid[idx]) continue;
        const w = wx * wy * wz;
        if (w <= 1e-5) continue;
        wSum += w;
        sky += grid.data[idx * 4 + 0] * inv * w;
        noon += grid.data[idx * 4 + 1] * inv * w;
        dusk += grid.data[idx * 4 + 2] * inv * w;
        lamp += grid.data[idx * 4 + 3] * inv * w;
        r += grid.tint[idx * 3 + 0] * inv * w;
        g += grid.tint[idx * 3 + 1] * inv * w;
        b += grid.tint[idx * 3 + 2] * inv * w;
      }
    }
  }
  if (wSum <= 1e-5) return { sky: 0.25, noon: 0, dusk: 0, lamp: 0, r: 1, g: 1, b: 1, valid: false };
  return { sky: sky / wSum, noon: noon / wSum, dusk: dusk / wSum, lamp: lamp / wSum, r: r / wSum, g: g / wSum, b: b / wSum, valid: true };
}

/** Create GPU `DataTexture` for the 1-read `RGBA8` lightmap atlas (`flipY = false` matching UV rect coords). */
export function createBakedAtlasTexture(file: BakedLightFile): THREE.DataTexture {
  const tex = new THREE.DataTexture(file.atlas, file.atlasWidth, file.atlasHeight, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface BakedLightUniforms {
  uSkyColor: N;
  uNoonBounceColor: N;
  uDuskBounceColor: N;
  uLampColor: N;
  uBakedMix: N;
}

export function createBakedLightUniforms(): BakedLightUniforms {
  return {
    uSkyColor: uniform(new THREE.Color(0x8fb8ea)),
    uNoonBounceColor: uniform(new THREE.Color(0xffe7c2)),
    uDuskBounceColor: uniform(new THREE.Color(0xff9a54)),
    uLampColor: uniform(new THREE.Color(0xffc978)),
    uBakedMix: uniform(1.0),
  };
}

/**
 * Attach **1 single texture read** baked light indirect bounce onto a `MeshStandardNodeMaterial`.
 * Zero extra draw calls; setting `uBakedMix.value = 0` matches the unbaked look cleanly.
 */
export function applyBakedLightEmissive(
  mat: THREE.MeshStandardNodeMaterial,
  atlasTex: THREE.Texture,
  albedoHex: number,
  lu: BakedLightUniforms,
  /** Secondary UV index (`uv1`) — default `uv(1)` so base color maps keep `uv(0)`. */
  uvIndex = 1,
): void {
  const alb = new THREE.Color(albedoHex);
  const albNode = vec3(alb.r, alb.g, alb.b);
  mat.emissiveNode = Fn(() => {
    const lm = texture(atlasTex, uv(uvIndex));
    const sky = lu.uSkyColor.mul(lm.r).mul(0.82);
    const sunNoon = lu.uNoonBounceColor.mul(lm.g).mul(1.15);
    const sunDusk = lu.uDuskBounceColor.mul(lm.b).mul(1.25);
    const lamp = lu.uLampColor.mul(lm.a).mul(1.35);
    const total = sky.add(sunNoon).add(sunDusk).add(lamp).mul(albNode).mul(lu.uBakedMix);
    return clamp(total, 0, 2.5);
  })() as N;
  void positionWorld; void normalWorldGeometry; void max; void mix; void float; void vec4;
}
