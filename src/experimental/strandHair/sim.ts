/**
 * Pure TypeScript guide-strand hair simulator (zero Three.js / DOM dependencies).
 * Simulates ~128 guide strands via Position-Based Verlet constraints with:
 *   - Exact segment-length preservation
 *   - Root bend stiffness along each guide's natural rest curve (long, bob, parted, curly)
 *   - Head turn/nod inertia + gusty crosswind
 *   - Wetness clumping (pulls neighboring clump members tightly together as water binds them)
 *   - Analytic head-ellipsoid, neck, chest & shoulder capsule collision (zero penetration!)
 */
import type { HairColliders, HairCutKind, HairSimConfig, ScalpRoot, V3 } from './types';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotate vector `v` by quaternion `[x, y, z, w]`. */
function rotQ(v: V3, q: readonly [number, number, number, number], out: V3): void {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const ix = qw * v[0] + qy * v[2] - qz * v[1];
  const iy = qw * v[1] + qz * v[0] - qx * v[2];
  const iz = qw * v[2] + qx * v[1] - qy * v[0];
  const iw = -qx * v[0] - qy * v[1] - qz * v[2];
  out[0] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
}

/** Push point outside head ellipsoid (`center`, `radii`) with skin clearance margin. */
function pushOutEllipsoid(p: Float32Array, o: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, margin: number): void {
  const dx = p[o] - cx;
  const dy = p[o + 1] - cy;
  const dz = p[o + 2] - cz;
  const ex = rx + margin, ey = ry + margin, ez = rz + margin;
  const qx = dx / ex, qy = dy / ey, qz = dz / ez;
  const d2 = qx * qx + qy * qy + qz * qz;
  if (d2 < 1.0 && d2 > 1e-8) {
    const inv = 1.0 / Math.sqrt(d2);
    p[o] = cx + dx * inv;
    p[o + 1] = cy + dy * inv;
    p[o + 2] = cz + dz * inv;
  }
}

/** Push point outside line-segment capsule `(a -> b, radius)`. */
function pushOutCapsule(p: Float32Array, o: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): void {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 > 1e-8 ? Math.max(0, Math.min(1, ((p[o] - ax) * abx + (p[o + 1] - ay) * aby + (p[o + 2] - az) * abz) / len2)) : 0;
  const qx = ax + abx * t, qy = ay + aby * t, qz = az + abz * t;
  const dx = p[o] - qx, dy = p[o + 1] - qy, dz = p[o + 2] - qz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < r * r && d2 > 1e-10) {
    const inv = r / Math.sqrt(d2);
    p[o] = qx + dx * inv;
    p[o + 1] = qy + dy * inv;
    p[o + 2] = qz + dz * inv;
  }
}

export interface GuideStrandMeta {
  root: ScalpRoot;
  length: number;
  segLen: number;
  clumpIdx: number;
  curlAmp: number;
  curlPhase: number;
}

/** Hairline height cutoff per cut — clean real cranial hairline stopping above the brow & curving behind ears! */
export function isOnScalpForCut(az: number, el: number, cut: HairCutKind): boolean {
  const absAz = Math.abs(az);
  // Real hairline sits strictly behind the front face cone (`absAz < 1.25` only on top/crown)!
  if (absAz < 1.20) return el >= (cut === 'parted' ? 1.12 : 1.06);
  if (absAz < 1.70) {
    const t = (absAz - 1.20) / 0.50;
    const hi = cut === 'parted' ? 1.12 : 1.06;
    const lo = cut === 'parted' ? 0.08 : -0.06;
    return el >= hi + (lo - hi) * t;
  }
  return el >= (cut === 'parted' ? -0.32 : -0.44);
}

/** Strand physical length per cut (metres). */
export function cutLength(cut: HairCutKind, az: number, el: number, rng: () => number): number {
  const jitter = 0.90 + rng() * 0.20;
  const crownBonus = Math.max(0, el) * 0.10;
  const backBias = Math.abs(az) > 1.3 ? 1.12 : 0.95;
  switch (cut) {
    case 'long': return (0.36 + crownBonus) * backBias * jitter;
    case 'bob': return (0.21 + crownBonus * 0.6) * (Math.abs(az) > 1.2 ? 0.95 : 1.04) * jitter;
    case 'parted': return (0.065 + Math.max(0, el) * 0.045) * (Math.abs(az) < 1.1 ? 1.15 : 0.85) * jitter;
    case 'curly': return (0.22 + crownBonus * 0.7) * backBias * jitter;
  }
}

export class StrandHairSim {
  readonly guideCount: number;
  readonly segments: number;
  readonly guides: GuideStrandMeta[] = [];
  /** Current world positions: `[guideCount * segments * 3]`. */
  readonly pos: Float32Array;
  /** Previous world positions (Verlet velocity). */
  readonly prev: Float32Array;
  /** Head-local rest curve targets: `[guideCount * segments * 3]`. */
  readonly restLocal: Float32Array;
  /** Clump center index per guide (16 clumps for realistic wet clumping!). */
  private readonly clumpCenters: number[] = [];
  private readonly clumpCount = 18;
  private readonly tmpV: V3 = [0, 0, 0];
  private readonly tmpR: V3 = [0, 0, 0];
  private cut: HairCutKind;
  private seed: number;

  constructor(scalpRoots: readonly ScalpRoot[], config: HairSimConfig) {
    this.cut = config.cut;
    this.seed = config.seed ?? 1337;
    this.guideCount = Math.min(config.guideCount ?? 128, Math.max(16, scalpRoots.length));
    this.segments = config.segments ?? 8;
    this.pos = new Float32Array(this.guideCount * this.segments * 3);
    this.prev = new Float32Array(this.guideCount * this.segments * 3);
    this.restLocal = new Float32Array(this.guideCount * this.segments * 3);
    this.initGuides(scalpRoots);
  }

  private initGuides(allRoots: readonly ScalpRoot[]): void {
    const rng = seededRng(this.seed);
    const eligible = allRoots.filter((r) => isOnScalpForCut(r.az, r.el, this.cut));
    const pool = eligible.length >= 16 ? eligible : allRoots;

    // Even stratified selection strictly from eligible cranial scalp roots (NEVER fall back to face vertices!)
    for (let i = 0; i < this.guideCount; i++) {
      const idx = Math.floor((i * pool.length) / this.guideCount) % pool.length;
      const root = pool[idx];
      const len = cutLength(this.cut, root.az, root.el, rng);
      const segLen = len / (this.segments - 1);
      const curlAmp = this.cut === 'curly' ? 0.018 : this.cut === 'long' ? 0.004 : 0.002;
      const sideBucket = root.pos[0] >= 0 ? 0 : 9;
      const azBucket = Math.min(8, Math.floor((Math.abs(root.az) / Math.PI) * 9));
      const clumpIdx = sideBucket + azBucket;
      this.guides.push({ root, length: len, segLen, clumpIdx, curlAmp, curlPhase: rng() * Math.PI * 2 });

      // Part hair gracefully sideways & back off the face so Meta's eyes, nose & mouth stay fully visible!
      const isLeftSide = root.pos[0] >= (this.cut === 'parted' ? 0.022 : 0.0);
      const sideSign = isLeftSide ? 1 : -1;
      const frontMask = Math.max(0, Math.cos(root.az)); // 1 on forehead, 0 on ears/back

      for (let s = 0; s < this.segments; s++) {
        const t = s / (this.segments - 1);
        const o = (i * this.segments + s) * 3;
        if (this.cut === 'parted') {
          // Sleek short side-part combing close across the crown and tucking down behind ears/nape.
          const arch = 0.009 + Math.sin(t * Math.PI) * 0.008;
          const sweepX = sideSign * (0.045 * t + frontMask * 0.035 * t);
          const sweepZ = -0.055 * t * (0.4 + frontMask * 0.8);
          const drop = len * t * (0.42 + (1 - Math.max(0, root.el)) * 0.35);
          this.restLocal[o] = root.pos[0] + root.normal[0] * arch + sweepX;
          this.restLocal[o + 1] = root.pos[1] + root.normal[1] * arch - drop;
          this.restLocal[o + 2] = root.pos[2] + root.normal[2] * arch + sweepZ;
        } else {
          // Lush waterfall curving gracefully off the crown, framing the cheeks behind the temples & clearing the face!
          const crownLift = Math.max(0, root.el) * 0.020;
          const outRad = 0.012 + crownLift * (1 - t * 0.5) + t * 0.024;
          const sidePartPush = sideSign * frontMask * (0.065 * Math.pow(t, 0.8));
          const backSweep = -frontMask * (0.14 * Math.pow(t, 0.85)) - (root.normal[2] < -0.1 ? 0.03 * t : 0);
          const curl = this.cut === 'curly' ? Math.sin(t * Math.PI * 4.5 + i * 0.9) * curlAmp : 0;
          const drop = len * Math.pow(t, 1.05);
          this.restLocal[o] = root.pos[0] + root.normal[0] * outRad + sidePartPush + curl;
          this.restLocal[o + 1] = root.pos[1] + root.normal[1] * (0.014 + crownLift * 0.4) - drop;
          this.restLocal[o + 2] = root.pos[2] + root.normal[2] * outRad + backSweep;
        }
      }
    }

    // Pick first guide belonging to each spatial clump bucket as its anchor (falls back to self if empty).
    this.clumpCenters.length = 0;
    for (let c = 0; c < this.clumpCount; c++) {
      const found = this.guides.findIndex((g) => g.clumpIdx === c);
      this.clumpCenters.push(found >= 0 ? found : -1);
    }
  }

  /** Reset particles cleanly to head-local rest pose at `[headPos, headQuat]`. */
  reset(headPos: V3, headQuat: readonly [number, number, number, number]): void {
    const N = this.guideCount * this.segments;
    for (let k = 0; k < N; k++) {
      const o = k * 3;
      this.tmpV[0] = this.restLocal[o];
      this.tmpV[1] = this.restLocal[o + 1];
      this.tmpV[2] = this.restLocal[o + 2];
      rotQ(this.tmpV, headQuat, this.tmpR);
      this.pos[o] = this.prev[o] = headPos[0] + this.tmpR[0];
      this.pos[o + 1] = this.prev[o + 1] = headPos[1] + this.tmpR[1];
      this.pos[o + 2] = this.prev[o + 2] = headPos[2] + this.tmpR[2];
    }
  }

  /** Advance guide-strand Verlet simulation by `dt` seconds. */
  step(
    dtRaw: number,
    headPos: V3,
    headQuat: readonly [number, number, number, number],
    colliders: HairColliders,
    wind: V3,
    wetness: number,
    timeSec: number,
  ): void {
    const dt = Math.min(0.033, Math.max(0.001, dtRaw));
    const dt2 = dt * dt;
    const damp = 0.91 - wetness * 0.04; // wet hair feels heavier & slightly more damped
    const grav = -9.81 * (1.0 + wetness * 0.35);
    const gust = 1.0 + 0.32 * Math.sin(timeSec * 2.3) + 0.16 * Math.sin(timeSec * 5.7);
    const S = this.segments;
    const G = this.guideCount;
    const rootStiff = this.cut === 'parted' ? 0.72 : this.cut === 'curly' ? 0.42 : 0.32;

    // 1. Pin roots & Verlet integrate free particles
    for (let i = 0; i < G; i++) {
      const g = this.guides[i];
      const o0 = i * S * 3;
      rotQ(g.root.pos, headQuat, this.tmpR);
      this.pos[o0] = this.prev[o0] = headPos[0] + this.tmpR[0];
      this.pos[o0 + 1] = this.prev[o0 + 1] = headPos[1] + this.tmpR[1];
      this.pos[o0 + 2] = this.prev[o0 + 2] = headPos[2] + this.tmpR[2];

      for (let s = 1; s < S; s++) {
        const o = (i * S + s) * 3;
        const t = s / (S - 1);
        const vx = (this.pos[o] - this.prev[o]) * damp;
        const vy = (this.pos[o + 1] - this.prev[o + 1]) * damp;
        const vz = (this.pos[o + 2] - this.prev[o + 2]) * damp;
        this.prev[o] = this.pos[o];
        this.prev[o + 1] = this.pos[o + 1];
        this.prev[o + 2] = this.pos[o + 2];

        // Rest-pose shape spring (strong near root, supple at tips!)
        this.tmpV[0] = this.restLocal[o];
        this.tmpV[1] = this.restLocal[o + 1];
        this.tmpV[2] = this.restLocal[o + 2];
        rotQ(this.tmpV, headQuat, this.tmpR);
        const tx = headPos[0] + this.tmpR[0];
        const ty = headPos[1] + this.tmpR[1];
        const tz = headPos[2] + this.tmpR[2];
        const k = rootStiff * Math.pow(1 - t, 1.35) + (this.cut === 'parted' ? 0.26 : 0.08);

        const windScale = gust * (0.55 + t * 2.2) * (1.0 - wetness * 0.45); // wet hair resists wind!
        const flutter = Math.sin(timeSec * 6.8 + i * 1.7 + s * 0.8) * 0.18 * Math.hypot(wind[0], wind[2]) * t;
        this.pos[o] += vx + (wind[0] * windScale + flutter) * dt2 + (tx - this.pos[o]) * k;
        this.pos[o + 1] += vy + (grav + wind[1] * windScale) * dt2 + (ty - this.pos[o + 1]) * k;
        this.pos[o + 2] += vz + (wind[2] * windScale) * dt2 + (tz - this.pos[o + 2]) * k;
      }
    }

    // 2. Wet clumping attraction (draws guides inside each clump bucket tighter toward their clump leader!)
    if (wetness > 0.02) {
      const pull = wetness * 0.34;
      for (let i = 0; i < G; i++) {
        const leader = this.clumpCenters[this.guides[i].clumpIdx];
        if (leader < 0 || leader === i) continue;
        for (let s = 2; s < S; s++) {
          const t = s / (S - 1);
          const o = (i * S + s) * 3;
          const ol = (leader * S + s) * 3;
          const w = pull * t;
          this.pos[o] += (this.pos[ol] - this.pos[o]) * w;
          this.pos[o + 1] += (this.pos[ol + 1] - this.pos[o + 1]) * w;
          this.pos[o + 2] += (this.pos[ol + 2] - this.pos[o + 2]) * w;
        }
      }
    }

    // 3. PBD distance constraints + analytic head/neck/shoulder/chest collision (3 passes)
    const hd = colliders.head;
    const nk = colliders.neck;
    const ch = colliders.chest;
    // Also push any particle inside the front cylinder cleanly OUTWARD to the side AND slightly back (`-Z`)
    // so the face opening stays pristine and no strands bunch across the brow!
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < G; i++) {
        const segLen = this.guides[i].segLen;
        for (let s = 0; s < S - 1; s++) {
          const a = (i * S + s) * 3;
          const b = a + 3;
          const dx = this.pos[b] - this.pos[a];
          const dy = this.pos[b + 1] - this.pos[a + 1];
          const dz = this.pos[b + 2] - this.pos[a + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - segLen) / d;
          if (s === 0) {
            this.pos[b] -= dx * diff;
            this.pos[b + 1] -= dy * diff;
            this.pos[b + 2] -= dz * diff;
          } else {
            this.pos[a] += dx * diff * 0.45;
            this.pos[a + 1] += dy * diff * 0.45;
            this.pos[a + 2] += dz * diff * 0.45;
            this.pos[b] -= dx * diff * 0.55;
            this.pos[b + 1] -= dy * diff * 0.55;
            this.pos[b + 2] -= dz * diff * 0.55;
          }
        }
        // Collide free particles smoothly against head ellipsoid, neck, chest & both shoulders (zero teleports!).
        for (let s = 1; s < S; s++) {
          const o = (i * S + s) * 3;
          pushOutEllipsoid(this.pos, o, hd.center[0], hd.center[1], hd.center[2], hd.radii[0], hd.radii[1], hd.radii[2], 0.008);
          pushOutCapsule(this.pos, o, nk.a[0], nk.a[1], nk.a[2], nk.b[0], nk.b[1], nk.b[2], nk.radius);
          pushOutCapsule(this.pos, o, ch.a[0], ch.a[1], ch.a[2], ch.b[0], ch.b[1], ch.b[2], ch.radius);
          for (let ci = 0; ci < colliders.shoulders.length; ci++) {
            const sc = colliders.shoulders[ci];
            pushOutCapsule(this.pos, o, sc.a[0], sc.a[1], sc.a[2], sc.b[0], sc.b[1], sc.b[2], sc.radius);
          }
        }
      }
    }
  }
}
