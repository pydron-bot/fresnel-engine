/**
 * Rule-based, seeded per-head facial skin detail map baker (Job 187).
 *
 * Pure TypeScript CPU generator — ZERO painted tables, ZERO Nobody measured data,
 * zero browser globals (directly testable in Vitest).
 *
 * Bakes ONE combined mipmapped RGBA8 texture per head once while loading:
 *   - High/Ultra: `1024 × 1024` (4.0 MB)
 *   - Phone:      `512 × 512`   (1.0 MB, <= 2 MB budget, +1 texture read total)
 *
 * Cylindrical-face projection (matching MHR rest mm landmarks, nose at `u = 0.5`):
 *   - `u = atan2(xMm, zMm - 18) / (2 * PI) + 0.5`
 *   - `v = (yMm - (-195)) / (112 - (-195))`
 *
 * Channel packing (all signed fields centered at `128` = neutral):
 *   - R: Dynamic/age wrinkle & fold height (crow's feet, lid creases, under-eye bags/hollows,
 *        nasolabial fold, forehead lines, glabella "11", marionette lines, neck rings).
 *        In shader, `yMm` cleanly selects brow-raise (forehead) vs smile (eye/nasolabial)
 *        vs age (all + neck rings) with zero extra texture reads.
 *   - G: Redness & vascular unevenness (uneven blotches + thin branching veins at temples
 *        and nostril wings + subtle under-eye cool vascular shift).
 *   - B: Melanin spots & freckles (clustered organic freckles across nose/cheeks, a few
 *        distinct moles, uneven brown spots). Scaled live by `uFreckles` + `uAge`.
 *   - A: Static micro-relief (directional Langer cheek/jaw crosshatch, fine vertical lip lines,
 *        macro skin-roughness micro-grain breaking up highlights at 1 m).
 */
import * as THREE from 'three/webgpu';

export const DETAIL_MAP_SPEC = {
  zPivotMm: 18.0,
  yMinMm: -195.0,
  yMaxMm: 112.0,
  /** Radius in mm mapping cylindrical angle `ang` on the cheeks/temples smoothly into face arc mm. */
  arcRadiusMm: 92.0,
} as const;

export interface SkinDetailData {
  readonly size: number;
  readonly seed: number;
  readonly data: Uint8Array;
  readonly byteLength: number;
}

export interface SkinDetailOptions {
  readonly size?: 512 | 1024;
  readonly seed?: number;
  /** Males get slightly stronger brow/forehead/neck relief and fewer cheek-bridge freckles. */
  readonly isMale?: boolean;
}

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampSigned = (v: number): number => (v < -1 ? -1 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Fast deterministic 2D value noise returning `[-1, 1]`. */
function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

function fbm2(x: number, y: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq, y * freq, seed + i * 97);
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum;
}

/** Distance to a quadratic Bezier polyline sampled coarsely (fast stamping helper). */
function stampCurve(
  buf: Float32Array,
  size: number,
  pts: readonly [number, number][],
  halfWidthMm: number,
  strength: number,
  seed: number,
  taperEnds = true,
  jitterMm = 0.35,
): void {
  const { yMinMm, yMaxMm, arcRadiusMm } = DETAIL_MAP_SPEC;
  const spanY = yMaxMm - yMinMm;
  const twoPi = Math.PI * 2;
  const pxPerMmY = size / spanY;
  const stepMm = Math.max(0.45, halfWidthMm * 0.48);

  // Measure polyline segments and paint soft Gaussian dabs along the curve.
  const totalSegs = pts.length - 1;
  for (let s = 0; s < totalSegs; s++) {
    const [x0, y0] = pts[s];
    const [x1, y1] = pts[s + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(2, Math.ceil(len / stepMm));
    for (let k = 0; k <= steps; k++) {
      const lt = k / steps;
      const gt = (s + lt) / totalSegs;
      const env = taperEnds ? Math.sin(clamp01(gt) * Math.PI) ** 0.72 : 1.0;
      const w = halfWidthMm * (0.72 + 0.38 * env);
      const bx = x0 + (x1 - x0) * lt;
      const by = y0 + (y1 - y0) * lt;
      const jx = noise2(bx * 0.45, by * 0.45, seed + 13) * jitterMm;
      const jy = noise2(bx * 0.45 + 9.2, by * 0.45, seed + 29) * jitterMm;
      const xMm = bx + jx;
      const yMm = by + jy;

      const u = (xMm / arcRadiusMm) / twoPi + 0.5;
      const v = (yMm - yMinMm) / spanY;
      if (v < 0 || v > 1) continue;

      const cx = u * size;
      const cy = v * size;
      const rxPx = Math.max(1.2, (w * 2.1) * (size / (twoPi * arcRadiusMm)));
      const ryPx = Math.max(1.2, (w * 2.1) * pxPerMmY);
      const ix0 = Math.floor(cx - rxPx);
      const ix1 = Math.ceil(cx + rxPx);
      const iy0 = Math.max(0, Math.floor(cy - ryPx));
      const iy1 = Math.min(size - 1, Math.ceil(cy + ryPx));
      const val = strength * env;
      for (let py = iy0; py <= iy1; py++) {
        const dy = (py - cy) / ryPx;
        const dy2 = dy * dy;
        const row = py * size;
        for (let px = ix0; px <= ix1; px++) {
          const dx = (px - cx) / rxPx;
          const d2 = dx * dx + dy2;
          if (d2 >= 1) continue;
          const g = Math.exp(-d2 * 3.6);
          const wx = ((px % size) + size) % size;
          const o = row + wx;
          // Creases keep minimum depth smoothly; positive cheek mounds accumulate gently without erasing creases.
          const cand = val * g;
          if (strength < 0) buf[o] = Math.min(buf[o], cand);
          else buf[o] += cand * 0.55;
        }
      }
    }
  }
}

/** Paint a soft elliptical spot (freckle, mole, age spot, or under-eye bag/hollow). */
function stampSpot(
  buf: Float32Array,
  size: number,
  xMm: number,
  yMm: number,
  rxMm: number,
  ryMm: number,
  strength: number,
  sharpness = 2.6,
): void {
  const { yMinMm, yMaxMm, arcRadiusMm } = DETAIL_MAP_SPEC;
  const spanY = yMaxMm - yMinMm;
  const twoPi = Math.PI * 2;
  const cx = ((xMm / arcRadiusMm) / twoPi + 0.5) * size;
  const cy = ((yMm - yMinMm) / spanY) * size;
  const rxPx = Math.max(0.85, rxMm * 1.65 * (size / (twoPi * arcRadiusMm)));
  const ryPx = Math.max(0.85, ryMm * 1.65 * (size / spanY));
  const ix0 = Math.floor(cx - rxPx);
  const ix1 = Math.ceil(cx + rxPx);
  const iy0 = Math.max(0, Math.floor(cy - ryPx));
  const iy1 = Math.min(size - 1, Math.ceil(cy + ryPx));
  for (let py = iy0; py <= iy1; py++) {
    const dy = (py - cy) / ryPx;
    const dy2 = dy * dy;
    const row = py * size;
    for (let px = ix0; px <= ix1; px++) {
      const dx = (px - cx) / rxPx;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;
      const w = Math.exp(-d2 * sharpness);
      const wx = ((px % size) + size) % size;
      buf[row + wx] += strength * w;
    }
  }
}

/** Paint a discrete crisp elliptical spot (freckle or mole) using max-blending so neighbors stay distinct. */
function stampFreckle(
  buf: Float32Array,
  size: number,
  xMm: number,
  yMm: number,
  rxMm: number,
  ryMm: number,
  strength: number,
  sharpness = 5.0,
): void {
  const { yMinMm, yMaxMm, arcRadiusMm } = DETAIL_MAP_SPEC;
  const spanY = yMaxMm - yMinMm;
  const twoPi = Math.PI * 2;
  const cx = ((xMm / arcRadiusMm) / twoPi + 0.5) * size;
  const cy = ((yMm - yMinMm) / spanY) * size;
  // Support radius sized tightly to 1.25× so 1–3 mm freckles stay crisp discrete specks (never blurry blotches!).
  const rxPx = Math.max(0.75, rxMm * 1.28 * (size / (twoPi * arcRadiusMm)));
  const ryPx = Math.max(0.75, ryMm * 1.28 * (size / spanY));
  const ix0 = Math.floor(cx - rxPx);
  const ix1 = Math.ceil(cx + rxPx);
  const iy0 = Math.max(0, Math.floor(cy - ryPx));
  const iy1 = Math.min(size - 1, Math.ceil(cy + ryPx));
  for (let py = iy0; py <= iy1; py++) {
    const dy = (py - cy) / ryPx;
    const dy2 = dy * dy;
    const row = py * size;
    for (let px = ix0; px <= ix1; px++) {
      const dx = (px - cx) / rxPx;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;
      const w = Math.exp(-d2 * sharpness);
      const wx = ((px % size) + size) % size;
      const o = row + wx;
      const v = strength * w;
      if (v > buf[o]) buf[o] = v;
    }
  }
}

/**
 * Bake the deterministic per-head RGBA8 skin detail buffer (`size × size × 4`).
 * Pure CPU, zero DOM dependency (`512²` ≈ 18 ms, `1024²` ≈ 55 ms in V8).
 */
export function bakeSkinDetailData(opts: SkinDetailOptions = {}): SkinDetailData {
  const size = opts.size ?? 1024;
  const seed = opts.seed ?? 1701;
  const isMale = Boolean(opts.isMale);
  const rng = makeRng(seed);
  const pxCount = size * size;

  const dynH = new Float32Array(pxCount); // R: age & expression lines/folds
  const redC = new Float32Array(pxCount); // G: redness + temple/nostril veins
  const melC = new Float32Array(pxCount); // B: freckles + moles + spots
  const statH = new Float32Array(pxCount); // A: Langer cheek crosshatch + lip lines + micro-grain

  const { yMinMm, yMaxMm, arcRadiusMm } = DETAIL_MAP_SPEC;
  const spanY = yMaxMm - yMinMm;
  const twoPi = Math.PI * 2;
  const maleBoost = isMale ? 1.18 : 1.0;

  // --- 1. Forehead horizontal expression lines (y = +26..+68 mm, gently arched) ---
  const fhCount = 5;
  for (let i = 0; i < fhCount; i++) {
    const baseY = 26.5 + i * 8.6 + (rng() - 0.5) * 2.2;
    const halfSpan = (44 - i * 2.4) * (0.9 + rng() * 0.16);
    const pts: [number, number][] = [];
    for (let k = -5; k <= 5; k++) {
      const t = k / 5;
      const arch = -Math.cos(t * Math.PI * 0.5) * 3.0 + (t * t) * -2.2;
      const wave = Math.sin(t * 7.2 + i * 1.9) * 0.8 + (rng() - 0.5) * 0.4;
      pts.push([t * halfSpan, baseY + arch + wave]);
    }
    const str = -(0.68 + rng() * 0.26) * maleBoost * (i === 4 ? 0.72 : 1.0);
    stampCurve(dynH, size, pts, 1.45 + rng() * 0.45, str, seed + i * 31, true, 0.45);
  }

  // --- 2. Glabella "11" vertical frown lines ---
  for (const s of [-1, 1]) {
    const gx = s * (5.6 + rng() * 1.6);
    stampCurve(
      dynH, size,
      [[gx, 11.5], [gx + s * 0.6, 17.5], [gx + s * 1.2, 24.5]],
      1.25, -(0.62 + rng() * 0.18) * maleBoost, seed + (s > 0 ? 301 : 307), true, 0.28,
    );
  }

  // --- 3. Crow's feet (5 curved lines fanning from outer eye corners) + Lid creases + Under-eye bags/hollows ---
  for (const s of [-1, 1]) {
    const cx = s * 45.5;
    const cy = -1.5 + (rng() - 0.5) * 1.2;
    const angles = [-0.58, -0.26, 0.04, 0.36, 0.72];
    for (let i = 0; i < angles.length; i++) {
      const ang = angles[i] + (rng() - 0.5) * 0.08;
      const len = 16 + (i === 1 || i === 2 ? 11 : 5) + rng() * 6;
      const pts: [number, number][] = [
        [cx + s * 1.2, cy + Math.sin(ang) * 2.2],
        [cx + s * Math.cos(ang) * len * 0.52, cy + Math.sin(ang) * len * 0.55 + (i > 2 ? -1.4 : 0.8)],
        [cx + s * Math.cos(ang) * len, cy + Math.sin(ang) * len * 1.05 + (i > 2 ? -2.2 : 1.2)],
      ];
      stampCurve(dynH, size, pts, 1.05 + rng() * 0.30, -(0.72 + rng() * 0.22), seed + 400 + i * 17 + (s > 0 ? 9 : 0), true, 0.32);
    }

    // Upper & lower eyelid creases hugging real MHR eye centers (±32.1, 0).
    const ex = s * 32.1;
    stampCurve(
      dynH, size,
      [[ex - s * 13, 4.2], [ex - s * 4, 8.8], [ex + s * 6, 9.1], [ex + s * 14, 5.2]],
      0.95, -0.58, seed + 501 + s, true, 0.16,
    );
    stampCurve(
      dynH, size,
      [[ex - s * 12, -5.8], [ex - s * 2, -8.8], [ex + s * 7, -8.5], [ex + s * 14, -5.2]],
      0.90, -0.46, seed + 521 + s, true, 0.16,
    );

    // Soft under-eye bag puff (positive height) right above diagonal tear-trough hollow (negative height).
    stampSpot(dynH, size, ex + s * 1.5, -13.2, 13.5, 4.8, +0.48, 1.7);
    stampCurve(
      dynH, size,
      [[ex - s * 14, -10.2], [ex - s * 4, -18.5], [ex + s * 9, -21.2], [ex + s * 18, -17.5]],
      3.4, -0.74, seed + 561 + s, true, 0.30,
    );
    // Subtle cool under-eye vascular darkening/red-blue tint.
    stampSpot(redC, size, ex - s * 1.0, -14.0, 15.5, 7.0, -0.56, 1.7);

    // --- 4. Nasolabial fold (wing of nose sweeping gracefully outside mouth corner) ---
    stampCurve(
      dynH, size,
      [
        [s * (14.5 + rng() * 1.5), -35.5],
        [s * (23.5 + rng() * 1.8), -49.0],
        [s * (31.5 + rng() * 2.0), -64.5],
        [s * (34.0 + rng() * 2.2), -79.0],
      ],
      2.75, -(0.88 + rng() * 0.12) * maleBoost, seed + 610 + s, true, 0.35,
    );
    // Slight convex cheek mound directly outside the nasolabial crease catches side light realistically!
    stampCurve(
      dynH, size,
      [
        [s * 19.5, -35.0],
        [s * 29.0, -49.5],
        [s * 37.2, -64.0],
      ],
      3.8, +0.36, seed + 640 + s, true, 0.25,
    );

    // Marionette line below mouth corner.
    stampCurve(
      dynH, size,
      [
        [s * 25.5, -72.0],
        [s * 29.0, -83.5],
        [s * 31.5, -94.0],
      ],
      2.15, -(0.62 + rng() * 0.14), seed + 670 + s, true, 0.28,
    );

    // --- 5. Fine branching temple veins & broken nostril capillaries (G channel) ---
    const tvx = s * (56 + rng() * 8);
    const tvy = 18 + rng() * 16;
    stampCurve(redC, size, [[tvx, tvy - 18], [tvx + s * 4, tvy - 5], [tvx + s * 2, tvy + 9], [tvx + s * 8, tvy + 22]], 0.58, -0.58, seed + 701 + s, true, 0.6);
    stampCurve(redC, size, [[tvx + s * 4, tvy - 5], [tvx + s * 10, tvy + 3], [tvx + s * 14, tvy + 14]], 0.44, -0.45, seed + 721 + s, true, 0.5);
    // Broken red nostril capillaries.
    for (let c = 0; c < 4; c++) {
      const nx0 = s * (12.0 + rng() * 4.5);
      const ny0 = -36.5 - rng() * 6.5;
      stampCurve(redC, size, [[nx0, ny0], [nx0 + s * (2.2 + rng() * 2.5), ny0 + (rng() - 0.5) * 3.8]], 0.34, +0.52, seed + 750 + c * 7 + s, true, 0.25);
    }
  }

  // --- 6. Neck rings (soft horizontal creases kept lower so they never read as a sharp throat cut!) ---
  for (let r = 0; r < 3; r++) {
    const ny = -126 - r * 18 + (rng() - 0.5) * 3.0;
    const pts: [number, number][] = [];
    for (let k = -6; k <= 6; k++) {
      const t = k / 6;
      pts.push([t * 68, ny - Math.cos(t * Math.PI * 0.5) * 5.0 + Math.sin(t * 5.0 + r * 2.1) * 1.2]);
    }
    stampCurve(dynH, size, pts, 2.2 + r * 0.25, -(0.18 + r * 0.05), seed + 820 + r * 19, true, 0.5);
  }

  // --- 7. Crisp discrete freckles (1–3 mm diameter), clustered unevenly over nose bridge & cheekbones ---
  const freckleCount = isMale ? 560 : 920;
  // Seeded organic cluster centers so density varies naturally across nose and cheeks (never uniform dots).
  const clusters: { x: number; y: number; spreadX: number; spreadY: number }[] = [
    { x: 0, y: -24, spreadX: 11, spreadY: 11 },
    { x: -24, y: -22, spreadX: 14, spreadY: 11 },
    { x: 24, y: -22, spreadX: 14, spreadY: 11 },
    { x: -39, y: -17, spreadX: 12, spreadY: 10 },
    { x: 39, y: -17, spreadX: 12, spreadY: 10 },
  ];
  for (let i = 0; i < freckleCount; i++) {
    const band = rng();
    let fx: number, fy: number;
    if (band < 0.78) {
      const c = clusters[Math.floor(rng() * clusters.length)];
      // Two-sample triangular falloff concentrates specks inside the nose/cheekbone band.
      const gx = (rng() + rng() - 1) * c.spreadX;
      const gy = (rng() + rng() - 1) * c.spreadY;
      fx = c.x + gx;
      fy = c.y + gy;
    } else if (band < 0.92) {
      const s = rng() < 0.5 ? -1 : 1;
      fx = s * (18 + rng() * 38);
      fy = -34 + (rng() * 2 - 1) * 14;
    } else {
      fx = (rng() * 2 - 1) * 52;
      fy = 16 + rng() * 38;
    }
    // Real freckle diameter 1.0–2.6 mm -> radius 0.50–1.30 mm, max-blended for sharp individual specks.
    const rad = 0.50 + (rng() ** 1.35) * 0.76;
    const aspect = 0.78 + rng() * 0.44;
    stampFreckle(melC, size, fx, fy, rad, rad * aspect, 0.48 + rng() * 0.50, 4.4 + rng() * 1.8);
  }
  // 5–7 distinct dark beauty moles (crisp small spots, never fused patches).
  const moleCount = 5 + Math.floor(rng() * 3);
  for (let m = 0; m < moleCount; m++) {
    const s = m % 2 === 0 ? 1 : -1;
    const mx = s * (22 + rng() * 40);
    const my = -80 + rng() * 108;
    const mr = 0.85 + rng() * 0.48;
    stampFreckle(melC, size, mx, my, mr, mr * (0.85 + rng() * 0.3), 1.0, 5.2);
  }

  // Smooth `dynH` with a fast separable Gaussian `[1, 2, 1]` pass (twice) to eliminate
  // ANY sub-pixel stair-stepping along diagonal nasolabial / tear-trough / crow's-feet creases!
  const tmp = new Float32Array(pxCount);
  for (let pass = 0; pass < 2; pass++) {
    for (let py = 0; py < size; py++) {
      const row = py * size;
      for (let px = 0; px < size; px++) {
        const l = row + ((px - 1 + size) % size);
        const r = row + ((px + 1) % size);
        tmp[row + px] = (dynH[l] + dynH[row + px] * 2 + dynH[r]) * 0.25;
      }
    }
    for (let py = 0; py < size; py++) {
      const y0 = Math.max(0, py - 1) * size;
      const y1 = py * size;
      const y2 = Math.min(size - 1, py + 1) * size;
      for (let px = 0; px < size; px++) {
        dynH[y1 + px] = (tmp[y0 + px] + tmp[y1 + px] * 2 + tmp[y2 + px]) * 0.25;
      }
    }
  }

  // --- 8. Pixel pass: directional Langer cheek crosshatch, vertical lip lines, uneven tone ---
  const data = new Uint8Array(pxCount * 4);
  for (let py = 0; py < size; py++) {
    const v = py / size;
    const yMm = yMinMm + v * spanY;
    const lipEnv = smooth(-82, -74, yMm) * (1 - smooth(-60, -54, yMm));
    const cheekEnv = smooth(-102, -74, yMm) * (1 - smooth(10, 26, yMm));
    const fhEnv = smooth(18, 32, yMm) * (1 - smooth(72, 88, yMm));
    const row = py * size;

    for (let px = 0; px < size; px++) {
      const u = px / size;
      const ang = (u - 0.5) * twoPi;
      const xMm = ang * arcRadiusMm;
      const absX = Math.abs(xMm);
      const frontFade = 1 - smooth(78, 128, absX);
      const o = row + px;

      // Directional Langer tension crosshatch along cheek/jawline (slopes ~±32° outward-down).
      let hatch = 0;
      if (frontFade > 0.01) {
        const sgn = xMm >= 0 ? 1 : -1;
        const c1 = Math.cos(0.54), s1 = Math.sin(0.54) * sgn;
        const p1 = xMm * c1 - yMm * s1;
        const c2 = Math.cos(-0.62), s2 = Math.sin(-0.62) * sgn;
        const p2 = xMm * c2 - yMm * s2;
        const warp = noise2(xMm * 0.14, yMm * 0.14, seed + 911) * 1.4;
        const h1 = Math.abs(Math.sin((p1 + warp) * 1.65)) ** 6;
        const h2 = Math.abs(Math.sin((p2 - warp * 0.8) * 1.45)) ** 7;
        const cheekHatch = (0.55 - h1 * 0.55 - h2 * 0.35) * cheekEnv * smooth(12, 26, absX);
        const fhHatch = (0.4 - (Math.abs(Math.sin((yMm + warp * 0.5) * 1.8)) ** 5) * 0.65) * fhEnv;
        // Fine vertical lip furrows across vermilion (replaces expensive 3D shader noise!).
        const lipMask = lipEnv * (1 - smooth(19, 27, absX));
        const lipGroove = Math.sin(xMm * 2.1 + noise2(xMm * 0.7, yMm * 0.18, seed + 977) * 2.4) * 0.68 * lipMask;
        // Organic macro grain breaking up 1 m highlights.
        const grain = fbm2(xMm * 0.22, yMm * 0.22, seed + 991, 2) * 0.32;
        hatch = (cheekHatch * 0.52 + fhHatch * 0.25 + lipGroove + grain * 0.55) * frontFade;
      }

      // Low/mid-frequency uneven red & brown skin tone variation (age deepens tone unevenness in shader!).
      const redTone = fbm2(xMm * 0.055, yMm * 0.055, seed + 1201, 3) * 0.45 * frontFade;
      const brownTone = fbm2(xMm * 0.048 + 11.4, yMm * 0.048 - 3.7, seed + 1303, 3) * 0.48 * frontFade;

      const rVal = clampSigned(dynH[o]);
      const gVal = clampSigned(Math.tanh(redC[o] + redTone));
      // Keep melanin background light so discrete freckles never turn into muddy patches.
      const bVal = clampSigned(Math.max(melC[o], Math.max(0, brownTone * 0.14)));
      const aVal = clampSigned(statH[o] + hatch);

      const d4 = o * 4;
      data[d4] = Math.round(128 + rVal * 127);
      data[d4 + 1] = Math.round(128 + gVal * 127);
      data[d4 + 2] = Math.round(128 + bVal * 127);
      data[d4 + 3] = Math.round(128 + aVal * 127);
    }
  }

  return { size, seed, data, byteLength: data.byteLength };
}

/** Create the GPU-ready mipmapped `DataTexture` once per head (`512` Phone = 1 MB, `1024` High = 4 MB). */
export function bakeSkinDetailTexture(opts: SkinDetailOptions = {}): {
  texture: THREE.DataTexture;
  size: number;
  byteLength: number;
  bakeMs: number;
} {
  const t0 = performance.now();
  const baked = bakeSkinDetailData(opts);
  const tex = new THREE.DataTexture(baked.data, baked.size, baked.size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return {
    texture: tex,
    size: baked.size,
    byteLength: baked.byteLength,
    bakeMs: +(performance.now() - t0).toFixed(1),
  };
}
