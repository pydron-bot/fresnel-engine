/**
 * Pure TypeScript elastic-rod guide-hair simulator (`src/experimental/strandHair/sim.ts`).
 * Zero Three.js or DOM dependencies.
 *
 * - Default: ~220 elastic-rod guide hairs × 16 pieces each.
 * - Per-guide rest curve carries its own wave amplitude/wavelength, whorl drift, layering, or coils.
 * - Fixed 120 Hz substeps (capped per slow frame) so motion never depends on frame rate.
 * - Oil cohesion pulls neighboring lock guides together; slight charge repulsion keeps soft edges.
 * - Ponytail tie constraint smoothly gathers guides through the elastic ring while letting the tail swing.
 * - Comes cleanly to rest and sets `sleeping = true` (zero physics & zero GPU upload cost until moved!).
 */
import {
  HAIR_PRESETS, cutToPreset,
  type HairColliders, type HairPresetId, type HairSimConfig, type HairStyleParams, type ScalpRoot, type V3,
} from './types';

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
  curlTurns: number;
  curlPhase: number;
  waveAmp: number;
  waveLen: number;
  wavePhase: number;
  sideSign: number;
  /** Segment index gathered into the ponytail tie ring (`-1` if untied). */
  tieSeg: number;
  /** Local radial angle inside the elastic tie bundle. */
  tieAngle: number;
  /** Distance from center of tie ring (`0..ringRadius`). */
  tieRad: number;
  /** Outer vs deep inner guide (`0..1`). */
  depthBias: number;
}

/** Smooth feminine/masculine hairline cutoff in azimuth/elevation space. */
export function isOnScalpForStyle(az: number, el: number, style: HairStyleParams): boolean {
  const absAz = Math.abs(az);
  const frontEl = style.id === 'cropped' ? 0.62 : style.feminine ? 0.56 : 0.64;
  if (absAz < 0.72) {
    const curve = style.feminine ? 0.085 * (1 - (absAz / 0.72) ** 2) : -0.04 * (absAz / 0.72) ** 2;
    return el >= frontEl - curve;
  }
  if (absAz < 1.32) {
    const t = (absAz - 0.72) / 0.60;
    const hi = style.feminine ? frontEl : frontEl + 0.04;
    const lo = style.id === 'cropped' ? 0.08 : -0.18;
    return el >= hi + (lo - hi) * t;
  }
  if (absAz < 1.66) return el >= (style.id === 'cropped' ? -0.22 : -0.40);
  return el >= (style.id === 'cropped' ? -0.44 : -0.56);
}

/** Backward-compatible export for legacy callers. */
export function isOnScalpForCut(az: number, el: number, cut: 'long' | 'bob' | 'parted' | 'curly', feminine = true): boolean {
  return isOnScalpForStyle(az, el, { ...HAIR_PRESETS[cutToPreset(cut)], feminine });
}

function polylineLength(pts: readonly V3[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  }
  return len;
}

function resamplePolyline(pts: readonly V3[], count: number): V3[] {
  const cum = new Float32Array(pts.length);
  for (let i = 1; i < pts.length; i++) {
    cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  }
  const total = cum[pts.length - 1] || 1e-6;
  const out: V3[] = [];
  let k = 0;
  for (let s = 0; s < count; s++) {
    const target = (s / (count - 1)) * total;
    while (k + 1 < pts.length - 1 && cum[k + 1] < target) k++;
    const span = cum[k + 1] - cum[k];
    const f = span > 1e-8 ? Math.max(0, Math.min(1, (target - cum[k]) / span)) : 0;
    out.push([
      pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f,
      pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f,
      pts[k][2] + (pts[k + 1][2] - pts[k][2]) * f,
    ]);
  }
  return out;
}

const FIXED_SUBSTEP = 1 / 120;
const MAX_SUBSTEPS = 6;
const SLEEP_DISP_EPS = 8.0e-5;
const SLEEP_FRAMES = 8;

export class StrandHairSim {
  readonly guideCount: number;
  readonly segments: number;
  readonly style: HairStyleParams;
  readonly guides: GuideStrandMeta[] = [];
  /** Current world positions: `[guideCount * segments * 3]`. */
  readonly pos: Float32Array;
  /** Previous world positions (Verlet velocity). */
  readonly prev: Float32Array;
  /** Head-local elastic-rod rest curve targets: `[guideCount * segments * 3]`. */
  readonly restLocal: Float32Array;
  /** Neighbor pairs for oil cohesion & subtle charge repulsion (`[a0, b0, restD0, ...]`). */
  private readonly neighbors: Int32Array;
  private readonly neighborCount: number;
  private readonly tmpV: V3 = [0, 0, 0];
  private readonly tmpR: V3 = [0, 0, 0];
  private readonly tmpA: V3 = [0, 0, 0];
  private readonly tmpB: V3 = [0, 0, 0];
  private readonly tmpTie: V3 = [0, 0, 0];
  private readonly lastHeadPos: V3 = [Infinity, Infinity, Infinity];
  private readonly lastHeadQuat: [number, number, number, number] = [0, 0, 0, 2];
  private readonly lastWind: V3 = [Infinity, Infinity, Infinity];
  private lastWet = -1;
  private accumulator = 0;
  private quietSubsteps = 0;
  private stillSubsteps = 0;
  private _sleeping = false;
  private _needsUpload = true;
  private _substepsLastCall = 0;
  private readonly seed: number;
  private readonly skipHairlineFilter: boolean;
  private readonly headCenterLocal: V3;
  private readonly headRadiiLocal: V3;

  constructor(scalpRoots: readonly ScalpRoot[], config: HairSimConfig = {}) {
    const presetId: HairPresetId = config.preset ?? (config.cut ? cutToPreset(config.cut) : 'loose');
    const baseStyle = config.style ?? HAIR_PRESETS[presetId];
    this.style = config.feminine !== undefined ? { ...baseStyle, feminine: config.feminine } : baseStyle;
    this.seed = config.seed ?? 1337;
    this.skipHairlineFilter = Boolean(config.skipHairlineFilter);
    this.headCenterLocal = config.headCenter ? [...config.headCenter] : [0, 0.016, 0.022];
    this.headRadiiLocal = config.headRadii ? [...config.headRadii] : [0.073, 0.105, 0.097];
    this.guideCount = Math.min(config.guideCount ?? 220, Math.max(16, scalpRoots.length));
    this.segments = Math.max(4, config.segments ?? 16);
    this.pos = new Float32Array(this.guideCount * this.segments * 3);
    this.prev = new Float32Array(this.guideCount * this.segments * 3);
    this.restLocal = new Float32Array(this.guideCount * this.segments * 3);
    this.initGuides(scalpRoots);
    const built = this.buildNeighbors();
    this.neighbors = built.data;
    this.neighborCount = built.count;
  }

  get sleeping(): boolean { return this._sleeping; }
  get needsUpload(): boolean { return this._needsUpload; }
  get substepsLastCall(): number { return this._substepsLastCall; }
  clearUploadFlag(): void { this._needsUpload = false; }

  /** Force simulation awake (e.g. after teleporting or changing external forces). */
  wake(): void {
    this._sleeping = false;
    this.quietSubsteps = 0;
    this.stillSubsteps = 0;
  }

  private initGuides(allRoots: readonly ScalpRoot[]): void {
    const rng = seededRng(this.seed);
    const st = this.style;
    const eligible = this.skipHairlineFilter ? [...allRoots] : allRoots.filter((r) => isOnScalpForStyle(r.az, r.el, st));
    const pool = eligible.length >= 24 ? eligible : allRoots;
    const partX = st.part === null ? null : st.part * 0.082;
    const [whorlAz, whorlEl] = st.whorl;

    // Exact 1:1 pick when caller supplied exact guide count (prevents dropping hairline rim guides!).
    const picked: ScalpRoot[] = [];
    if (pool.length === this.guideCount) {
      for (let i = 0; i < this.guideCount; i++) picked.push(pool[i]);
    } else {
      const step = pool.length / this.guideCount;
      for (let i = 0; i < this.guideCount; i++) {
        const idx = Math.min(pool.length - 1, Math.floor((i + 0.35 + rng() * 0.3) * step));
        picked.push(pool[idx]);
      }
    }

    for (let i = 0; i < this.guideCount; i++) {
      const root = picked[i];
      const absAz = Math.abs(root.az);
      const frontMask = Math.max(0, Math.cos(root.az));
      const isSideburn = absAz > 1.25 && absAz < 1.66 && root.el < 0.05;
      const sideSign = root.sideSign !== undefined ? root.sideSign : (partX === null ? (root.pos[0] >= 0 ? 1 : -1) : (root.pos[0] >= partX ? 1 : -1));
      const hasCustom = Boolean(root.restCurve && root.restCurve.length >= 2);
      const customLen = hasCustom ? polylineLength(root.restCurve!) : 0;

      // Layered lengths: crown/front slightly shorter, nape longer, individualized tip scatter per guide!
      const jitter = 0.86 + rng() * 0.28;
      const crownLayer = Math.max(0, root.el) * st.layers * 0.26;
      const frontLayer = frontMask * st.layers * 0.14;
      const napeExtra = absAz > 1.9 ? 1.12 : 1.0;
      let len = hasCustom
        ? Math.max(0.008, customLen)
        : st.length * (1.0 - Math.min(0.45, crownLayer + frontLayer)) * napeExtra * jitter;
      if (!hasCustom && isSideburn && st.id !== 'cropped' && st.coily < 0.5) len *= 0.72;
      if (!hasCustom && st.coily > 0.5) {
        // Grouped soft curly tufts of varied heights (organic cloud outline, never spikes or a smooth helmet!).
        const clusterAngle = Math.sin(root.az * 5 + root.el * 4) * 0.5 + 0.5;
        const tuftBump = 0.78 + clusterAngle * 0.24 + rng() * 0.18 + (root.el > 0.6 ? 0.06 : 0);
        len = st.length * tuftBump;
      }
      // Tie-ring: compute per-guide `tieSeg` directly from curved skull arc vs tail length so BOTH forehead
      // and nape guides keep near-zero stretch on both sides of the elastic tie band!
      let tieSeg = st.tie ? Math.max(2, Math.min(this.segments - 4, Math.round(st.tie.gatherFrac * (this.segments - 1)))) : -1;
      if (st.tie) {
        const ddx = root.pos[0] - st.tie.localPos[0];
        const ddy = root.pos[1] - st.tie.localPos[1];
        const ddz = root.pos[2] - st.tie.localPos[2];
        const distToTie = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
        const arcToTie = Math.max(0.035, distToTie * 1.58);
        const tailLen = st.length * (0.58 + rng() * 0.18);
        const totalEst = arcToTie + tailLen;
        tieSeg = Math.max(2, Math.min(this.segments - 4, Math.round((arcToTie / totalEst) * (this.segments - 1))));
        const preSegLen = arcToTie / tieSeg;
        const postSegLen = tailLen / (this.segments - 1 - tieSeg);
        // Pick the longer segment length so neither side ever exceeds 100% slack or binds tight!
        len = Math.max(preSegLen, postSegLen) * (this.segments - 1);
      }

      const segLen = len / (this.segments - 1);
      const waveAmp = st.waveAmp * (0.65 + rng() * 0.7);
      const waveLen = st.waveLen * (0.85 + rng() * 0.3);
      const wavePhase = rng() * Math.PI * 2;
      const curlAmp = root.curlAmp !== undefined ? root.curlAmp : st.curlAmp * (0.65 + rng() * 0.75);
      const curlTurns = root.curlTurns !== undefined ? root.curlTurns : st.curlTurns * (0.85 + rng() * 0.35);
      const clumpIdx = root.clumpIdx !== undefined ? root.clumpIdx : ((sideSign > 0 ? 0 : 12) + Math.min(11, Math.floor((absAz / Math.PI) * 12)));
      const curlPhase = root.clumpPhase !== undefined ? root.clumpPhase : rng() * Math.PI * 2;
      const tieAngle = rng() * Math.PI * 2;
      const tieRad = st.tie ? Math.sqrt(rng()) * st.tie.ringRadius : 0;
      const depthBias = root.layer ?? (rng() * 0.75);

      this.guides.push({
        root, length: len, segLen, clumpIdx, curlAmp, curlTurns, curlPhase,
        waveAmp, waveLen, wavePhase, sideSign, tieSeg, tieAngle, tieRad, depthBias,
      });

      // Compute whorl-guided initial tangent nudge at the crown.
      const dAz = root.az - whorlAz;
      const dEl = root.el - whorlEl;
      const whorlDist = Math.hypot(dAz, dEl);
      const whorlPush = Math.exp(-whorlDist * whorlDist * 4.5) * 0.016;
      const swirlX = Math.cos(Math.atan2(dEl, dAz) + 1.1) * whorlPush;
      const swirlZ = Math.sin(Math.atan2(dEl, dAz) + 1.1) * whorlPush;

      // Build elastic-rod rest curve in head-local space, then normalize segment spacing cleanly!
      const raw: V3[] = hasCustom ? resamplePolyline(root.restCurve!, this.segments) : [];
      for (let s = 0; !hasCustom && s < this.segments; s++) {
        const t = s / (this.segments - 1);
        if (st.tie) {
          const tie = st.tie;
          const tFrac = tieSeg / (this.segments - 1);
          const tx = tie.localPos[0] + Math.cos(tieAngle) * tieRad;
          const ty = tie.localPos[1] + Math.sin(tieAngle) * tieRad;
          const tz = tie.localPos[2];
          if (t <= tFrac) {
            // Hug the curved skull ellipsoid smoothly from hairline/nape straight up into the tie ring!
            const u = t / tFrac;
            const [hcx, hcy, hcz] = this.headCenterLocal;
            const [hrx, hry, hrz] = this.headRadiiLocal;
            const px = root.pos[0] + (tx - root.pos[0]) * u;
            const py = root.pos[1] + (ty - root.pos[1]) * u;
            const pz = root.pos[2] + (tz - root.pos[2]) * u;
            const dx = px - hcx, dy = py - hcy, dz = pz - hcz;
            const q = Math.hypot(dx / hrx, dy / hry, dz / hrz) || 1;
            const lift = q < 1.008 ? 1.008 / q : 1.0;
            const arch = Math.sin(u * Math.PI) * (st.volume + 0.001);
            raw.push([
              hcx + dx * lift + root.normal[0] * arch * (1 - u * 0.5),
              hcy + dy * lift + root.normal[1] * arch * (1 - u * 0.5),
              hcz + dz * lift + root.normal[2] * arch * (1 - u * 0.5),
            ]);
          } else {
            const u = (t - tFrac) / (1 - tFrac);
            const tailLen = len * (1 - tFrac);
            const spread = 0.026 * Math.pow(u, 0.78) + tieRad * u * 1.3;
            const wave = Math.sin(u * tailLen * ((Math.PI * 2) / Math.max(0.05, waveLen)) + wavePhase) * waveAmp * u;
            const drop = tailLen * Math.pow(u, 1.15) - tie.tailLift * Math.sin(u * Math.PI * 0.68);
            raw.push([
              tx + Math.cos(tieAngle) * spread + wave,
              ty - drop,
              tz - 0.036 * Math.sin(u * Math.PI * 0.72) - 0.024 * u - Math.sin(tieAngle) * spread * 0.55,
            ]);
          }
        } else if (st.coily > 0.5) {
          // Soft arching rounded Afro-coil clusters (curve upward & gently bend under gravity — never straight spikes or pompadour!).
          const clusterPhi = Math.floor((root.az + Math.PI) * 3.5) * 1.3 + Math.floor((root.el + 0.5) * 3.5) * 2.1;
          const frontTame = root.normal[2] > 0.25 ? 0.65 : 1.0;
          const reach = (st.volume * Math.sin(t * Math.PI * 0.65) + len * Math.pow(t, 0.85) * 0.50) * frontTame;
          const bendSide = Math.cos(clusterPhi) * 0.012 * t * t;
          const bendZ = Math.sin(clusterPhi) * 0.010 * t * t - (root.normal[2] > 0.25 ? 0.022 * t * t : 0);
          const sag = len * t * t * (0.36 + Math.max(0, 0.45 - root.el) * 0.22);
          const coilPhi = t * Math.PI * 2 * 2.2 + clusterPhi;
          raw.push([
            root.pos[0] + root.normal[0] * reach + bendSide + Math.cos(coilPhi) * 0.007 * t,
            root.pos[1] + root.normal[1] * reach - sag + Math.sin(t * Math.PI) * 0.008,
            root.pos[2] + root.normal[2] * reach + bendZ + Math.sin(coilPhi) * 0.007 * t,
          ]);
        } else if (st.id === 'cropped') {
          const arch = Math.sin(t * Math.PI) * 0.0035;
          const sweepX = sideSign * (0.010 * t + frontMask * 0.016 * t) + swirlX * t;
          const sweepZ = frontMask > 0.35 ? -0.008 * t : -0.010 * t;
          const drop = len * t * (frontMask > 0.35 ? 0.14 : 0.42);
          raw.push([
            root.pos[0] + root.normal[0] * arch + sweepX,
            root.pos[1] + root.normal[1] * arch - drop,
            root.pos[2] + root.normal[2] * arch + sweepZ + swirlZ * t,
          ]);
        } else {
          // Graceful root arch parting cleanly from scalp skin sideways & back into cohesive waves!
          // Front hair routes strictly past the temples (behind cheeks, NEVER drifting straight forward past the nose).
          const crownArch = Math.sin(Math.min(1, t * 2.6) * Math.PI * 0.5) * (0.008 + Math.max(0, root.el) * st.volume);
          const flare = Math.pow(t, 1.15) * (st.curlAmp > 0.006 ? 0.028 : 0.018);
          const outRad = crownArch + flare;
          const isFront = root.normal[2] > 0.0;
          const isFrontPart = isFront && root.el > 0.18;
          const partPush = isFrontPart
            ? sideSign * Math.max(0, root.normal[2]) * (st.id === 'short' ? 0.044 : 0.056) * Math.pow(t, 0.50)
            : 0;
          const backSweep = -Math.max(0, root.normal[2]) * 0.095 * Math.pow(t, 0.52)
            - (root.normal[2] < -0.05 ? 0.012 * t : 0);
          // Coherent wave aligned gently by side & azimuth so locks flow together like real hair!
          const sharedPhase = sideSign * 0.6 + Math.floor(absAz * 2.5) * 0.75;
          const waveOffset = Math.sin(t * len * ((Math.PI * 2) / Math.max(0.05, waveLen)) + sharedPhase) * waveAmp * Math.pow(t, 0.85);
          const drop = len * Math.pow(t, 1.06);
          const rx = root.pos[0] + root.normal[0] * outRad + partPush + swirlX * t + waveOffset;
          const ry = root.pos[1] + root.normal[1] * (crownArch * 0.62) - drop;
          let rz = root.pos[2] + root.normal[2] * outRad + backSweep + swirlZ * t + waveOffset * 0.25;
          // Keep falling front/side hair draped neatly behind the cheek plane instead of over the nose/brows/throat.
          const cheekY = this.headCenterLocal[1] + 0.072;
          const cheekZ = this.headCenterLocal[2] + 0.034;
          if (ry < cheekY && rz > cheekZ) rz = cheekZ - (cheekY - ry) * 0.24;
          raw.push([rx, ry, rz]);
        }
      }

      // Copy restLocal (exact arc length preserved from root outward).
      this.restLocal[(i * this.segments) * 3] = root.pos[0];
      this.restLocal[(i * this.segments) * 3 + 1] = root.pos[1];
      this.restLocal[(i * this.segments) * 3 + 2] = root.pos[2];
      for (let s = 1; s < this.segments; s++) {
        const oPrev = (i * this.segments + s - 1) * 3;
        const o = (i * this.segments + s) * 3;
        const dx = raw[s][0] - this.restLocal[oPrev];
        const dy = raw[s][1] - this.restLocal[oPrev + 1];
        const dz = raw[s][2] - this.restLocal[oPrev + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        this.restLocal[o] = this.restLocal[oPrev] + (dx / d) * segLen;
        this.restLocal[o + 1] = this.restLocal[oPrev + 1] + (dy / d) * segLen;
        this.restLocal[o + 2] = this.restLocal[oPrev + 2] + (dz / d) * segLen;
      }
    }
  }

  /** Precompute up to 3 nearest same-side scalp neighbors per guide for oil cohesion & charge repulsion. */
  private buildNeighbors(): { data: Int32Array; count: number } {
    const G = this.guideCount;
    const maxPairs = G * 3;
    const data = new Int32Array(maxPairs * 2);
    let count = 0;
    for (let a = 0; a < G; a++) {
      const ga = this.guides[a];
      const pa = ga.root.pos;
      const cand: Array<[number, number]> = [];
      for (let b = a + 1; b < G; b++) {
        const gb = this.guides[b];
        if (Boolean(ga.root.hairline) !== Boolean(gb.root.hairline)) continue;
        if (this.style.part !== null && ga.root.normal[2] > -0.12 && ga.root.el > 0.05 && gb.root.normal[2] > -0.12 && ga.sideSign !== gb.sideSign) continue;
        const pb = gb.root.pos;
        const d2 = (pb[0] - pa[0]) ** 2 + (pb[1] - pa[1]) ** 2 + (pb[2] - pa[2]) ** 2;
        if (d2 < 0.0022) cand.push([d2, b]);
      }
      cand.sort((x, y) => x[0] - y[0]);
      const take = Math.min(3, cand.length);
      for (let k = 0; k < take && count < maxPairs; k++) {
        data[count * 2] = a;
        data[count * 2 + 1] = cand[k][1];
        count++;
      }
    }
    return { data, count };
  }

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
    this.lastHeadPos[0] = headPos[0]; this.lastHeadPos[1] = headPos[1]; this.lastHeadPos[2] = headPos[2];
    this.lastHeadQuat[0] = headQuat[0]; this.lastHeadQuat[1] = headQuat[1];
    this.lastHeadQuat[2] = headQuat[2]; this.lastHeadQuat[3] = headQuat[3];
    this.accumulator = 0;
    this.quietSubsteps = 0;
    this.stillSubsteps = 0;
    this._sleeping = false;
    this._needsUpload = true;
  }

  /** Advance simulation with fixed 120 Hz substeps. Sleeps cleanly at zero cost when at rest! */
  step(
    dtRaw: number,
    headPos: V3,
    headQuat: readonly [number, number, number, number],
    colliders: HairColliders,
    wind: V3,
    wetness: number,
    timeSec: number,
  ): void {
    const moved =
      Math.abs(headPos[0] - this.lastHeadPos[0]) +
      Math.abs(headPos[1] - this.lastHeadPos[1]) +
      Math.abs(headPos[2] - this.lastHeadPos[2]) +
      Math.abs(headQuat[0] - this.lastHeadQuat[0]) +
      Math.abs(headQuat[1] - this.lastHeadQuat[1]) +
      Math.abs(headQuat[2] - this.lastHeadQuat[2]) +
      Math.abs(headQuat[3] - this.lastHeadQuat[3]) +
      Math.abs(wind[0] - this.lastWind[0]) +
      Math.abs(wind[1] - this.lastWind[1]) +
      Math.abs(wind[2] - this.lastWind[2]) +
      Math.abs(wetness - this.lastWet);
    const windMag = Math.hypot(wind[0], wind[1], wind[2]);

    if (this._sleeping && moved < 1e-6 && windMag < 1e-4) {
      this._substepsLastCall = 0;
      this._needsUpload = false;
      return;
    }
    if (moved >= 1e-6 || windMag >= 1e-4) {
      this._sleeping = false;
      this.quietSubsteps = 0;
      this.stillSubsteps = 0;
    }

    this.lastHeadPos[0] = headPos[0]; this.lastHeadPos[1] = headPos[1]; this.lastHeadPos[2] = headPos[2];
    this.lastHeadQuat[0] = headQuat[0]; this.lastHeadQuat[1] = headQuat[1];
    this.lastHeadQuat[2] = headQuat[2]; this.lastHeadQuat[3] = headQuat[3];
    this.lastWind[0] = wind[0]; this.lastWind[1] = wind[1]; this.lastWind[2] = wind[2];
    this.lastWet = wetness;

    const clampedDt = Math.min(0.05, Math.max(0.0, dtRaw));
    this.accumulator = Math.min(this.accumulator + clampedDt, FIXED_SUBSTEP * MAX_SUBSTEPS);
    let ran = 0;
    let maxDisp = 0;
    while (this.accumulator >= FIXED_SUBSTEP && ran < MAX_SUBSTEPS) {
      this.accumulator -= FIXED_SUBSTEP;
      maxDisp = this.substep(FIXED_SUBSTEP, headPos, headQuat, colliders, wind, wetness, timeSec + ran * FIXED_SUBSTEP);
      ran++;
    }
    this._substepsLastCall = ran;
    if (ran > 0) {
      this._needsUpload = true;
      if (windMag < 1e-4 && moved < 1e-6) {
        this.stillSubsteps += ran;
      } else {
        this.stillSubsteps = 0;
      }
      if (windMag < 1e-4 && (maxDisp < SLEEP_DISP_EPS || this.stillSubsteps >= 150)) {
        this.quietSubsteps += ran;
        if (this.quietSubsteps >= SLEEP_FRAMES) {
          this._sleeping = true;
        }
      } else {
        this.quietSubsteps = 0;
      }
    } else {
      this._needsUpload = false;
    }
  }

  private substep(
    dt: number,
    headPos: V3,
    headQuat: readonly [number, number, number, number],
    colliders: HairColliders,
    wind: V3,
    wetness: number,
    timeSec: number,
  ): number {
    const dt2 = dt * dt;
    const S = this.segments;
    const G = this.guideCount;
    const st = this.style;
    const damp = 0.88 - wetness * 0.015; // crisp physical damping at 120 Hz so hair settles cleanly to sleep!
    const grav = -9.81 * (1.0 + wetness * 0.35);
    const windMag = Math.hypot(wind[0], wind[2]);
    const gust = 1.0 + 0.30 * Math.sin(timeSec * 2.2) + 0.14 * Math.sin(timeSec * 5.3);
    const tie = st.tie;
    if (tie) {
      rotQ(tie.localPos, headQuat, this.tmpTie);
      this.tmpTie[0] += headPos[0];
      this.tmpTie[1] += headPos[1];
      this.tmpTie[2] += headPos[2];
    }

    // 1. Pin roots & Verlet integrate + elastic-rod rest-curve bending resistance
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
        // Gently ramp rest damping after ~0.75 s without head/wind input (like PhysX/Rapier sleep damping).
        const restFade = windMag < 1e-4 ? Math.max(0, Math.min(1, (this.stillSubsteps - 90) / 50)) : 0;
        const dampEff = windMag < 1e-4 ? Math.min(damp, 0.84) * (1 - restFade * 0.65) : damp;
        const maxV = 0.012;
        const rawVx = (this.pos[o] - this.prev[o]) * dampEff;
        const rawVy = (this.pos[o + 1] - this.prev[o + 1]) * dampEff;
        const rawVz = (this.pos[o + 2] - this.prev[o + 2]) * dampEff;
        const vLen = Math.sqrt(rawVx * rawVx + rawVy * rawVy + rawVz * rawVz);
        const vScale = vLen > maxV ? maxV / vLen : 1;
        const vx = rawVx * vScale;
        const vy = rawVy * vScale;
        const vz = rawVz * vScale;
        this.prev[o] = this.pos[o];
        this.prev[o + 1] = this.pos[o + 1];
        this.prev[o + 2] = this.pos[o + 2];

        // Rest shape target in world space (stronger near root, softer toward tips for true elastic rod feel).
        this.tmpV[0] = this.restLocal[o];
        this.tmpV[1] = this.restLocal[o + 1];
        this.tmpV[2] = this.restLocal[o + 2];
        rotQ(this.tmpV, headQuat, this.tmpR);
        const tx = headPos[0] + this.tmpR[0];
        const ty = headPos[1] + this.tmpR[1];
        const tz = headPos[2] + this.tmpR[2];
        const hasCustom = Boolean(g.root.restCurve && g.root.restCurve.length >= 2);
        const stiff = hasCustom
          ? st.stiffness * (0.45 + 0.55 * Math.pow(1 - t, 1.2)) * 0.22
          : st.stiffness * (0.28 + 0.72 * Math.pow(1 - t, 1.45)) * 0.06;
        const airDrag = 0.75 + t * 1.9;
        const windScale = gust * airDrag * (1.0 - wetness * 0.42);
        const flutter = windMag > 0.01
          ? Math.sin(timeSec * 6.5 + i * 1.9 + s * 0.7) * 0.22 * windMag * t
          : 0;

        this.pos[o] += vx + (wind[0] * windScale + flutter) * dt2 + (tx - this.pos[o]) * stiff;
        this.pos[o + 1] += vy + (grav + wind[1] * windScale) * dt2 + (ty - this.pos[o + 1]) * stiff;
        this.pos[o + 2] += vz + (wind[2] * windScale + flutter * 0.5) * dt2 + (tz - this.pos[o + 2]) * stiff;
      }
    }

    // 2. Neighbor oil cohesion (pulls locks softly together) + slight charge repulsion (prevents wire collapse)
    const cohesionK = (st.cohesion * 0.045 + wetness * 0.14) * (tie ? 0.5 : 1.0);
    const repulseK = st.repulsion * 0.055 * (1.0 - wetness * 0.75);
    const minChargeDist = st.coily > 0.5 ? 0.018 : 0.011;
    const maxOilDist = 0.042;
    for (let pi = 0; pi < this.neighborCount; pi++) {
      const aIdx = this.neighbors[pi * 2];
      const bIdx = this.neighbors[pi * 2 + 1];
      for (let s = 2; s < S; s++) {
        const oa = (aIdx * S + s) * 3;
        const ob = (bIdx * S + s) * 3;
        const dx = this.pos[ob] - this.pos[oa];
        const dy = this.pos[ob + 1] - this.pos[oa + 1];
        const dz = this.pos[ob + 2] - this.pos[oa + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        const nx = dx / d, ny = dy / d, nz = dz / d;
        if (d < minChargeDist && repulseK > 0) {
          const push = (minChargeDist - d) * repulseK;
          this.pos[oa] -= nx * push; this.pos[oa + 1] -= ny * push; this.pos[oa + 2] -= nz * push;
          this.pos[ob] += nx * push; this.pos[ob + 1] += ny * push; this.pos[ob + 2] += nz * push;
        } else if (d < maxOilDist && cohesionK > 0) {
          const t = s / (S - 1);
          const pull = (d - minChargeDist) * cohesionK * t * 0.5;
          this.pos[oa] += nx * pull; this.pos[oa + 1] += ny * pull; this.pos[oa + 2] += nz * pull;
          this.pos[ob] -= nx * pull; this.pos[ob + 1] -= ny * pull; this.pos[ob + 2] -= nz * pull;
        }
      }
    }

    // 3. Elastic-rod constraints (bend -> collide -> exact length-preserving distance).
    const hd = colliders.head;
    const hcx = hd.center[0], hcy = hd.center[1], hcz = hd.center[2];
    const hrx = hd.radii[0], hry = hd.radii[1], hrz = hd.radii[2];
    const nk = colliders.neck;
    const nax = nk.a[0], nay = nk.a[1], naz = nk.a[2], nbx = nk.b[0], nby = nk.b[1], nbz = nk.b[2], nr = nk.radius;
    const ch = colliders.chest;
    const cax = ch.a[0], cay = ch.a[1], caz = ch.a[2], cbx = ch.b[0], cby = ch.b[1], cbz = ch.b[2], cr = ch.radius;
    const fk = colliders.faceKeepOut ?? { halfX: 0.064, minY: -0.105, maxY: 0.036, minZ: 0.032 };
    const fkHalfX = fk.halfX, fkMinY = fk.minY, fkMaxY = fk.maxY, fkMinZ = fk.minZ;
    const shArr = colliders.shoulders;
    const shLen = shArr.length;
    const bendGain = st.stiffness * (st.coily > 0.5 ? 0.30 : 0.12);
    const total = G * S * 3;
    const pos = this.pos;
    const restLocal = this.restLocal;
    const qx = headQuat[0], qy = headQuat[1], qz = headQuat[2], qw = headQuat[3];
    const hx = headPos[0], hy = headPos[1], hz = headPos[2];
    const exR = hrx + 0.002, eyR = hry + 0.002, ezR = hrz + 0.002;

    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < G; i++) {
        const g = this.guides[i];
        const segLen = g.segLen;
        const baseI = i * S;

        // Gather ponytail smoothly through the elastic tie ring.
        if (tie && g.tieSeg > 0) {
          const ot = (baseI + g.tieSeg) * 3;
          const vx0 = tie.localPos[0] + Math.cos(g.tieAngle) * g.tieRad;
          const vy0 = tie.localPos[1] + Math.sin(g.tieAngle) * g.tieRad;
          const vz0 = tie.localPos[2];
          const ix = qw * vx0 + qy * vz0 - qz * vy0;
          const iy = qw * vy0 + qz * vx0 - qx * vz0;
          const iz = qw * vz0 + qx * vy0 - qy * vx0;
          const iw = -qx * vx0 - qy * vy0 - qz * vz0;
          pos[ot] = hx + ix * qw - iw * qx - iy * qz + iz * qy;
          pos[ot + 1] = hy + iy * qw - iw * qy - iz * qx + ix * qz;
          pos[ot + 2] = hz + iz * qw - iw * qz - ix * qy + iy * qx;
        }

        // Elastic-rod bending correction on first pass.
        if (it === 0) {
          for (let s = 1; s < S - 1; s++) {
            if (tie && s === g.tieSeg) continue;
            const oPrev = (baseI + s - 1) * 3;
            const o = oPrev + 3;
            const vx0 = restLocal[o] - restLocal[oPrev];
            const vy0 = restLocal[o + 1] - restLocal[oPrev + 1];
            const vz0 = restLocal[o + 2] - restLocal[oPrev + 2];
            const ix = qw * vx0 + qy * vz0 - qz * vy0;
            const iy = qw * vy0 + qz * vx0 - qx * vz0;
            const iz = qw * vz0 + qx * vy0 - qy * vx0;
            const iw = -qx * vx0 - qy * vy0 - qz * vz0;
            const tx = pos[oPrev] + ix * qw - iw * qx - iy * qz + iz * qy;
            const ty = pos[oPrev + 1] + iy * qw - iw * qy - iz * qx + ix * qz;
            const tz = pos[oPrev + 2] + iz * qw - iw * qz - ix * qy + iy * qx;
            const hasCustom = Boolean(g.root.restCurve && g.root.restCurve.length >= 2);
            const w = (hasCustom ? st.stiffness * 0.36 : bendGain) * (1.0 - (s / (S - 1)) * (hasCustom ? 0.35 : 0.65));
            pos[o] += (tx - pos[o]) * w;
            pos[o + 1] += (ty - pos[o + 1]) * w;
            pos[o + 2] += (tz - pos[o + 2]) * w;
          }
        }

        // Analytic head & face keep-out rotated into HEAD-LOCAL space so turning the head never clips hair!
        for (let s = 1; s < S; s++) {
          if (tie && s === g.tieSeg) continue;
          const o = (baseI + s) * 3;
          // Transform (pos - headPos) by conjugate(headQuat) into head-local space.
          const wx = pos[o] - hx, wy = pos[o + 1] - hy, wz = pos[o + 2] - hz;
          const jx = qw * wx - qy * wz + qz * wy;
          const jy = qw * wy - qz * wx + qx * wz;
          const jz = qw * wz - qx * wy + qy * wx;
          const jw = qx * wx + qy * wy + qz * wz;
          let lpx = jx * qw + jw * qx + jy * qz - jz * qy;
          let lpy = jy * qw + jw * qy + jz * qx - jx * qz;
          let lpz = jz * qw + jw * qz + jx * qy - jy * qx;
          let dx = lpx - hcx, dy = lpy - hcy, dz = lpz - hcz;
          const q2 = (dx / exR) ** 2 + (dy / eyR) ** 2 + (dz / ezR) ** 2;
          let hitHead = false;
          if (q2 < 1.0 && q2 > 1e-8) {
            const inv = 1.0 / Math.sqrt(q2);
            lpx = hcx + dx * inv;
            lpy = hcy + dy * inv;
            lpz = hcz + dz * inv;
            dx = lpx - hcx; dy = lpy - hcy; dz = lpz - hcz;
            hitHead = true;
          }
          if (!g.root.hairline && dz > fkMinZ && dy > fkMinY && dy < fkMaxY && Math.abs(dx) < fkHalfX) {
            const edgeFadeY = Math.min(1, (fkMaxY - dy) / 0.014, (dy - fkMinY) / 0.014);
            const edgeFadeZ = Math.min(1, (dz - fkMinZ) / 0.012);
            const fade = Math.max(0, edgeFadeY * edgeFadeZ);
            const targetX = hcx + g.sideSign * (fkHalfX + 0.008);
            lpx += (targetX - lpx) * Math.min(1, fade * 0.65);
            lpz += (Math.min(lpz, hcz + fkMinZ - 0.004) - lpz) * (fade * 0.35);
            hitHead = true;
          }
          if (hitHead) {
            // Rotate corrected head-local point back to world space.
            const ix = qw * lpx + qy * lpz - qz * lpy;
            const iy = qw * lpy + qz * lpx - qx * lpz;
            const iz = qw * lpz + qx * lpy - qy * lpx;
            const iw = -qx * lpx - qy * lpy - qz * lpz;
            pos[o] = hx + ix * qw - iw * qx - iy * qz + iz * qy;
            pos[o + 1] = hy + iy * qw - iw * qy - iz * qx + ix * qz;
            pos[o + 2] = hz + iz * qw - iw * qz - ix * qy + iy * qx;
          }
          pushOutCapsule(pos, o, nax, nay, naz, nbx, nby, nbz, nr);
          if (!tie) {
            pushOutCapsule(pos, o, nax, nay + 0.02, naz + 0.042, nbx, nby, nbz + 0.042, nr + 0.018);
          }
          pushOutCapsule(pos, o, cax, cay, caz, cbx, cby, cbz, cr);
          for (let ci = 0; ci < shLen; ci++) {
            const sc = shArr[ci];
            pushOutCapsule(pos, o, sc.a[0], sc.a[1], sc.a[2], sc.b[0], sc.b[1], sc.b[2], sc.radius);
          }
        }

        // Exact PBD distance constraints (6 sweeps on final pass keeps stretch well under 8%!).
        const distPasses = it === 2 ? 6 : 2;
        for (let dp = 0; dp < distPasses; dp++) {
          for (let s = 0; s < S - 1; s++) {
            const a = (baseI + s) * 3;
            const b = a + 3;
            const dx = pos[b] - pos[a];
            const dy = pos[b + 1] - pos[a + 1];
            const dz = pos[b + 2] - pos[a + 2];
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
            const diff = (d - segLen) / d;
            const aPinned = s === 0 || (tie !== null && s === g.tieSeg);
            const bPinned = tie !== null && s + 1 === g.tieSeg;
            if (aPinned && bPinned) continue;
            if (aPinned) {
              pos[b] -= dx * diff; pos[b + 1] -= dy * diff; pos[b + 2] -= dz * diff;
            } else if (bPinned) {
              pos[a] += dx * diff; pos[a + 1] += dy * diff; pos[a + 2] += dz * diff;
            } else {
              pos[a] += dx * diff * 0.25; pos[a + 1] += dy * diff * 0.25; pos[a + 2] += dz * diff * 0.25;
              pos[b] -= dx * diff * 0.75; pos[b + 1] -= dy * diff * 0.75; pos[b + 2] -= dz * diff * 0.75;
            }
          }
        }
      }
    }

    // Track maximum particle movement for sleep detection; also apply light sleep-zone friction when nearly still.
    let maxDisp = 0;
    for (let k = 0; k < total; k += 3) {
      const dx = this.pos[k] - this.prev[k];
      const dy = this.pos[k + 1] - this.prev[k + 1];
      const dz = this.pos[k + 2] - this.prev[k + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > maxDisp) maxDisp = d;
    }
    return maxDisp;
  }

  /** Maximum relative segment stretch ratio across all guides (diagnostic / test helper). */
  maxSegmentStretch(): number {
    let worst = 0;
    const S = this.segments;
    for (let i = 0; i < this.guideCount; i++) {
      const segLen = this.guides[i].segLen;
      for (let s = 0; s < S - 1; s++) {
        const a = (i * S + s) * 3;
        const b = a + 3;
        const d = Math.hypot(this.pos[b] - this.pos[a], this.pos[b + 1] - this.pos[a + 1], this.pos[b + 2] - this.pos[a + 2]);
        const r = Math.abs(d - segLen) / Math.max(1e-6, segLen);
        if (r > worst) worst = r;
      }
    }
    return worst;
  }
}
