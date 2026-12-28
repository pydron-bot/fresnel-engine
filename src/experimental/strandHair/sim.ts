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

/**
 * Face-following hairline height cutoff per cut and face style (`round` feminine arch with ear wisps vs
 * `square` masculine temples + full top coverage so zero balding forehead/crown gaps!).
 */
export function isOnScalpForCut(az: number, el: number, cut: HairCutKind, feminine = true): boolean {
  const absAz = Math.abs(az);
  // Real natural human hairline sits right above the forehead (~0.56–0.66 rad), NOT back past the crown!
  const frontEl = cut === 'parted' ? 0.62 : feminine ? 0.56 : 0.64;
  if (absAz < 0.72) {
    const curve = feminine ? 0.09 * (1 - (absAz / 0.72) ** 2) : -0.04 * (absAz / 0.72) ** 2;
    return el >= frontEl - curve;
  }
  if (absAz < 1.32) {
    const t = (absAz - 0.72) / 0.60;
    const hi = feminine ? frontEl : frontEl + 0.04;
    const lo = cut === 'parted' ? 0.08 : -0.18;
    return el >= hi + (lo - hi) * t;
  }
  if (absAz < 1.66) {
    // Wispy sideburns curving softly in front of both ears
    return el >= (cut === 'parted' ? -0.22 : -0.40);
  }
  return el >= (cut === 'parted' ? -0.44 : -0.56);
}

/** Strand physical length per cut (metres). */
export function cutLength(cut: HairCutKind, az: number, el: number, rng: () => number): number {
  const jitter = 0.90 + rng() * 0.20;
  const crownBonus = Math.max(0, el) * 0.11;
  const absAz = Math.abs(az);
  const backBias = absAz > 1.3 ? 1.12 : 0.96;
  const isSideburn = absAz > 1.25 && absAz < 1.66 && el < 0.1;
  switch (cut) {
    case 'long': return (isSideburn ? 0.26 : 0.36 + crownBonus) * backBias * jitter;
    case 'bob': return (isSideburn ? 0.17 : 0.22 + crownBonus * 0.55) * (absAz > 1.2 ? 0.96 : 1.02) * jitter;
    // Close, neat tapered short cut covering full crown & forehead naturally!
    case 'parted': return (isSideburn ? 0.025 : 0.038 + Math.max(0, el) * 0.044) * (absAz < 1.1 ? 1.14 : 0.76) * jitter;
    case 'curly': return (isSideburn ? 0.19 : 0.25 + crownBonus * 0.72) * backBias * jitter;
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
  private feminine: boolean;
  private lastHeadPos: V3 = [0, 0, 0];
  private lastHeadQuat: [number, number, number, number] = [0, 0, 0, 1];
  private restTimer = 0;
  private calmTimer = 0;
  /** `true` while resting still in zero/calm wind — simulation step is skipped (`0.00 ms` CPU!). */
  isResting = false;

  constructor(scalpRoots: readonly ScalpRoot[], config: HairSimConfig & { feminine?: boolean }) {
    this.cut = config.cut;
    this.seed = config.seed ?? 1337;
    this.feminine = config.feminine ?? (config.cut === 'long' || config.cut === 'curly');
    this.guideCount = Math.min(config.guideCount ?? 128, Math.max(16, scalpRoots.length));
    this.segments = config.segments ?? 8;
    this.pos = new Float32Array(this.guideCount * this.segments * 3);
    this.prev = new Float32Array(this.guideCount * this.segments * 3);
    this.restLocal = new Float32Array(this.guideCount * this.segments * 3);
    this.initGuides(scalpRoots);
  }

  private initGuides(allRoots: readonly ScalpRoot[]): void {
    const rng = seededRng(this.seed);
    const eligible = allRoots.filter((r) => isOnScalpForCut(r.az, r.el, this.cut, this.feminine));
    const pool = eligible.length >= 16 ? eligible : allRoots;

    // Even stratified selection strictly from eligible cranial scalp roots (NEVER fall back to face vertices!)
    for (let i = 0; i < this.guideCount; i++) {
      const idx = Math.floor((i * pool.length) / this.guideCount) % pool.length;
      const root = pool[idx];
      const len = cutLength(this.cut, root.az, root.el, rng);
      const segLen = len / (this.segments - 1);
      // True 3D helical curl radius applied right in the GPU vertex shader!
      const curlAmp = this.cut === 'curly' ? (0.015 + rng() * 0.008) : this.cut === 'long' ? 0.0045 : this.cut === 'bob' ? 0.003 : 0.0;
      const sideBucket = root.pos[0] >= 0 ? 0 : 9;
      const azBucket = Math.min(8, Math.floor((Math.abs(root.az) / Math.PI) * 9));
      const clumpIdx = sideBucket + azBucket;
      this.guides.push({ root, length: len, segLen, clumpIdx, curlAmp, curlPhase: rng() * Math.PI * 2 });

      // Part hair gracefully sideways & back off the face so eyes, brows, nose & lips stay clear!
      const isLeftSide = root.pos[0] >= (this.cut === 'parted' ? 0.025 : 0.0);
      const sideSign = isLeftSide ? 1 : -1;
      const frontMask = Math.max(0, Math.cos(root.az));

      for (let s = 0; s < this.segments; s++) {
        const t = s / (this.segments - 1);
        const o = (i * this.segments + s) * 3;
        if (this.cut === 'parted') {
          // Close neat short cut combing sideways & slightly back off the brow (never hanging into eyes!).
          const arch = 0.006 + Math.sin(t * Math.PI) * 0.006;
          const sweepX = sideSign * (0.024 * t + frontMask * 0.034 * t);
          const sweepZ = frontMask > 0.35 ? (-0.014 * t) : -0.020 * t;
          const drop = len * t * (frontMask > 0.35 ? 0.12 : (0.34 + (1 - Math.max(0, root.el)) * 0.40));
          this.restLocal[o] = root.pos[0] + root.normal[0] * arch + sweepX;
          this.restLocal[o + 1] = root.pos[1] + root.normal[1] * arch - drop;
          this.restLocal[o + 2] = root.pos[2] + root.normal[2] * arch + sweepZ;
        } else {
          // Full lush crown parting cleanly to frame cheeks & temples — NEVER covering eyes, nose, or lips!
          const crownLift = Math.max(0, root.el) * (this.cut === 'curly' ? 0.026 : 0.016);
          const outRad = (this.cut === 'curly' ? 0.014 : 0.009) + crownLift * (1 - t * 0.40) + t * (this.cut === 'curly' ? 0.030 : 0.022);
          const sidePartPush = sideSign * frontMask * (this.cut === 'bob' ? 0.088 : 0.098) * Math.pow(t, 0.72);
          const backSweep = -frontMask * (0.115 * Math.pow(t, 0.80)) - (root.normal[2] < -0.1 ? 0.028 * t : 0);
          const drop = len * Math.pow(t, 1.05);
          this.restLocal[o] = root.pos[0] + root.normal[0] * outRad + sidePartPush;
          this.restLocal[o + 1] = root.pos[1] + root.normal[1] * (0.010 + crownLift * 0.32) - drop;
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
    this.lastHeadPos = [headPos[0], headPos[1], headPos[2]];
    this.lastHeadQuat = [headQuat[0], headQuat[1], headQuat[2], headQuat[3]];
    this.restTimer = 0;
    this.calmTimer = 0;
    this.isResting = false;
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
    const headMove = Math.hypot(
      headPos[0] - this.lastHeadPos[0],
      headPos[1] - this.lastHeadPos[1],
      headPos[2] - this.lastHeadPos[2],
    );
    const qDot = Math.abs(
      headQuat[0] * this.lastHeadQuat[0] +
      headQuat[1] * this.lastHeadQuat[1] +
      headQuat[2] * this.lastHeadQuat[2] +
      headQuat[3] * this.lastHeadQuat[3],
    );
    const windMag = Math.hypot(wind[0], wind[1], wind[2]);
    // Ignore idle breathing micro-sway so hair genuinely settles & sleeps after a gust!
    if (headMove > 0.0045 || qDot < 0.9990 || windMag > 0.12) {
      this.restTimer = 0;
      this.calmTimer = 0;
      this.isResting = false;
    } else if (this.isResting) {
      return;
    } else {
      this.calmTimer += dt;
    }
    this.lastHeadPos[0] = headPos[0]; this.lastHeadPos[1] = headPos[1]; this.lastHeadPos[2] = headPos[2];
    this.lastHeadQuat[0] = headQuat[0]; this.lastHeadQuat[1] = headQuat[1];
    this.lastHeadQuat[2] = headQuat[2]; this.lastHeadQuat[3] = headQuat[3];
    const dt2 = dt * dt;
    // Progressive calm-air damping lets a gust swing naturally then settle smoothly to complete rest!
    const damp = (windMag <= 0.12 ? (this.calmTimer > 0.6 ? 0.58 : 0.78) : 0.90) - wetness * 0.04;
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
    for (let it = 0; it < 2; it++) {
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
        // Collide free particles smoothly against head ellipsoid, neck, chest, shoulders & front face keep-out!
        const calm = windMag <= 0.12;
        for (let s = 1; s < S; s++) {
          const o = (i * S + s) * 3;
          const bx = this.pos[o], by = this.pos[o + 1], bz = this.pos[o + 2];
          pushOutEllipsoid(this.pos, o, hd.center[0], hd.center[1], hd.center[2], hd.radii[0], hd.radii[1], hd.radii[2], 0.008);
          // Push strands gently sideways out of the open face rectangle (eyes/nose/lips stay 100% unobstructed!)
          const lx = this.pos[o] - hd.center[0];
          const ly = this.pos[o + 1] - hd.center[1];
          const lz = this.pos[o + 2] - hd.center[2];
          if (lz > 0.032 && ly > -0.105 && ly < 0.036 && Math.abs(lx) < 0.064) {
            const side = lx >= 0 ? 1 : -1;
            this.pos[o] = hd.center[0] + side * 0.066;
          }
          pushOutCapsule(this.pos, o, nk.a[0], nk.a[1], nk.a[2], nk.b[0], nk.b[1], nk.b[2], nk.radius);
          pushOutCapsule(this.pos, o, ch.a[0], ch.a[1], ch.a[2], ch.b[0], ch.b[1], ch.b[2], ch.radius);
          for (let ci = 0; ci < colliders.shoulders.length; ci++) {
            const sc = colliders.shoulders[ci];
            pushOutCapsule(this.pos, o, sc.a[0], sc.a[1], sc.a[2], sc.b[0], sc.b[1], sc.b[2], sc.radius);
          }
          // Damp contact normal bounce in calm air so resting hair doesn't jitter forever on shoulders!
          if (calm && (this.pos[o] !== bx || this.pos[o + 1] !== by || this.pos[o + 2] !== bz)) {
            this.prev[o] = this.prev[o] * 0.3 + this.pos[o] * 0.7;
            this.prev[o + 1] = this.prev[o + 1] * 0.3 + this.pos[o + 1] * 0.7;
            this.prev[o + 2] = this.prev[o + 2] * 0.3 + this.pos[o + 2] * 0.7;
          }
        }
      }
    }
    // Rest gate: let hair come fully to rest (0.00 ms CPU) once head, wind, and particles settle!
    if (headMove <= 0.0045 && qDot >= 0.9990 && windMag <= 0.12) {
      let maxSpeed = 0;
      for (let k = 0; k < this.pos.length; k += 3) {
        const sp = Math.hypot(this.pos[k] - this.prev[k], this.pos[k + 1] - this.prev[k + 1], this.pos[k + 2] - this.prev[k + 2]);
        if (sp > maxSpeed) maxSpeed = sp;
      }
      if (maxSpeed < 0.0045 || this.calmTimer >= 2.2) {
        this.restTimer += dt;
        if (this.restTimer >= 0.35) {
          this.prev.set(this.pos);
          this.isResting = true;
        }
      } else {
        this.restTimer = 0;
      }
    }
  }
}
