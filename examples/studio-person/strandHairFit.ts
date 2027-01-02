/**
 * Fits Real Strand Hair v2 (`src/experimental/strandHair/`) directly onto Chestnut's
 * exact sculpted `scalp(s, y, back)` surface (`examples/studio-person/head.ts`).
 * Roots and feathered scalp shadow cap ride strictly outside the true skull mesh
 * (zero ellipsoid-forehead clipping, zero ear-seam gap).
 */
import * as T from 'three/webgpu';
import {
  HAIR_PRESETS, StrandHairMesh, StrandHairSim, createHairDepthShadowPass, melaninToLinearRgb,
  type HairColliders, type HairDepthShadowPass, type HairLod, type HairMelanin,
  type HairPresetId, type ScalpRoot, type StrandHairMeshOptions, type V3,
} from '../../src/experimental/strandHair';
import { bobLockGuides, type BobLockGuide } from './hair';
import { scalp } from './head';
import { Surface, xyz } from './mesh';

const SKULL_CENTER = new T.Vector3(0, 0.016, 0.022);
/** Exact head rotation pivot from `examples/studio-person/mesh.ts` (`xyz(0, 590, 1170)`). */
const HEAD_PIVOT: V3 = [0, -0.0515625, 0.009375];
const HEAD_PIVOT_VEC = new T.Vector3(HEAD_PIVOT[0], HEAD_PIVOT[1], HEAD_PIVOT[2]);

/** Deterministic PRNG for Poisson scalp roots, wandering hairline, and root lift angles. */
function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lower hairline `y` coordinate in `head.ts` ruler space (43 = crown, 174 = forehead, 665 = nape).
 * Includes a deterministic **4–8 mm** wandering edge (`13–26` ruler units) and **receding temples**.
 */
export function frontEdgeY(sNorm: number): number {
  const a = Math.abs(sNorm); // 0 = center forehead, 1 = ear line
  const fh = 166 + 22 * a * a;
  // Recede both temples clearly upward (lower `y` = higher on forehead) around |sNorm| ∈ [0.42, 0.85].
  const templeRecede = -38 * Math.exp(-(((a - 0.56) / 0.16) ** 2));
  const earDrop = 196 * Math.max(0, (a - 0.40) / 0.60) ** 1.45;
  // 4–8 mm organic hairline wander (1 mm = 3.2 ruler units → ±14..22 units).
  const wander =
    11 * Math.sin(sNorm * 13.7 + 0.4) +
    7 * Math.cos(sNorm * 29.3 - 1.1) +
    4 * Math.sin(sNorm * 53.1 + 2.3);
  return Math.min(380, Math.max(122, fh + templeRecede + earDrop + wander));
}

function backEdgeY(sNorm: number): number {
  const a = Math.abs(sNorm); // 0 = center nape, 1 = behind/above ear line
  const wander = 9 * Math.sin(sNorm * 17.3 + 0.8) + 5 * Math.cos(sNorm * 37.1);
  return 665 - 295 * Math.pow(a, 1.35) + wander;
}

/** Sample a point directly on Chestnut's true `scalp()` surface plus `outOffset` metres along outward normal. */
function pointOnTrueScalp(back: boolean, sNorm: number, v: number, outOffset: number): { pos: T.Vector3; normal: T.Vector3 } {
  const edge = back ? backEdgeY(sNorm) : frontEdgeY(sNorm);
  // Smooth mapping down to the exact crown pole (`v = 1.0`) so zero oval gap forms at the top.
  const y = 43 + (edge - 43) * Math.pow(Math.max(0, 1 - v), 1.06);
  const p = scalp(back ? sNorm : 230 * Math.sin((Math.PI * sNorm) / 2), y, back);
  const n = p.clone().sub(SKULL_CENTER).normalize();
  p.addScaledVector(n, outOffset);
  return { pos: p, normal: n };
}

/**
 * 3D Poisson-disk sampling across Chestnut's ENTIRE true `scalp()` mesh (including the crown pole!).
 * Guarantees minimum spacing between roots with zero bare oval at the crown.
 */
export function samplePoissonScalp(targetCount = 150, seed = 358): ScalpRoot[] {
  const rng = seededRng(seed);
  // Generate dense uniform candidate darts over front & back scalp, weighted toward full crown fill.
  const candidates: Array<{ pos: T.Vector3; normal: T.Vector3; back: boolean; sNorm: number; v: number }> = [];
  for (let i = 0; i < 4200; i++) {
    const back = rng() < 0.56;
    const sNorm = rng() * 2 - 1;
    // Slight sqrt bias puts even 3D area density right over the crown dome (`v → 1`) with zero hole!
    const v = 0.03 + 0.97 * Math.pow(rng(), 0.72);
    const { pos, normal } = pointOnTrueScalp(back, sNorm, v, 0.0022);
    candidates.push({ pos, normal, back, sNorm, v });
  }
  const picked: typeof candidates = [];
  let minDist = 0.022;
  for (let attempt = 0; attempt < 6 && picked.length < targetCount; attempt++) {
    const minD2 = minDist * minDist;
    for (let i = 0; i < candidates.length && picked.length < targetCount; i++) {
      const c = candidates[i];
      let ok = true;
      for (let j = 0; j < picked.length; j++) {
        if (picked[j].pos.distanceToSquared(c.pos) < minD2) {
          ok = false;
          break;
        }
      }
      if (ok) picked.push(c);
    }
    minDist *= 0.84;
  }
  // Ensure the exact crown apex is always filled.
  const crown = pointOnTrueScalp(false, 0.02, 0.992, 0.0022);
  if (!picked.some((p) => p.pos.distanceTo(crown.pos) < 0.015)) {
    picked[0] = { pos: crown.pos, normal: crown.normal, back: false, sNorm: 0.02, v: 0.992 };
  }
  return picked.map((p) => {
    const el = Math.asin(Math.max(-1, Math.min(1, p.normal.y)));
    const az = Math.atan2(p.normal.x, p.normal.z);
    return {
      pos: [p.pos.x - HEAD_PIVOT[0], p.pos.y - HEAD_PIVOT[1], p.pos.z - HEAD_PIVOT[2]],
      normal: [p.normal.x, p.normal.y, p.normal.z],
      az,
      el,
      layer: 1 - p.v * 0.65,
      sideSign: p.pos.x >= 0.0056 ? 1 : -1,
    };
  });
}

/**
 * Outer **10 mm** hairline transition roots at **1/3 density** carrying short fine baby hairs
 * sweeping organically along the wandering hairline and receding temples.
 */
function sampleHairlineBabyRoots(count = 30, seed = 359): ScalpRoot[] {
  const rng = seededRng(seed);
  const out: ScalpRoot[] = [];
  for (let i = 0; i < count; i++) {
    const back = i >= Math.round(count * 0.72);
    const sNorm = back
      ? ((i - Math.round(count * 0.72)) / Math.max(1, count - Math.round(count * 0.72))) * 1.9 - 0.95
      : (i / Math.max(1, Math.round(count * 0.72) - 1)) * 1.92 - 0.96;
    // Outer 10 mm band (`v ∈ [0.012, 0.072]`) sweeping softly upward/backward into the temples.
    const v = 0.012 + rng() * 0.060;
    const { pos, normal } = pointOnTrueScalp(back, sNorm, v, 0.0012);
    const side = sNorm >= 0 ? 1 : -1;
    const tangent = new T.Vector3(side * 0.82, back ? -0.78 : 0.24, back ? -0.35 : -0.58).normalize();
    tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
    const liftAngle = (25 + rng() * 14) * (Math.PI / 180);
    const len = 0.009 + rng() * 0.013;
    const restCurve: V3[] = [];
    for (let s = 0; s < 16; s++) {
      const t = s / 15;
      const lift = Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5) * Math.sin(liftAngle) * len * 0.30;
      const along = t * len;
      const px = pos.x + tangent.x * along + normal.x * lift;
      const py = pos.y + tangent.y * along + normal.y * lift - t * t * len * 0.22;
      const pz = pos.z + tangent.z * along + normal.z * lift;
      restCurve.push([px - HEAD_PIVOT[0], py - HEAD_PIVOT[1], pz - HEAD_PIVOT[2]]);
    }
    out.push({
      pos: [pos.x - HEAD_PIVOT[0], pos.y - HEAD_PIVOT[1], pos.z - HEAD_PIVOT[2]],
      normal: [normal.x, normal.y, normal.z],
      az: Math.atan2(normal.x, normal.z),
      el: Math.asin(Math.max(-1, Math.min(1, normal.y))),
      layer: 0.9,
      clumpIdx: 100 + i,
      clumpRx: 0.0025,
      clumpRy: 0.002,
      clumpPhase: i * 1.7,
      curlAmp: 0.0012,
      curlTurns: 0.5,
      sideSign: pos.x >= 0.0056 ? 1 : -1,
      restCurve,
      hairline: true,
    });
  }
  return out;
}

/** Legacy sampler retained for non-bob preset compatibility on `studio-person`. */
export function sampleChestnutScalp(targetCount = 220): ScalpRoot[] {
  return samplePoissonScalp(targetCount, 353);
}

/** Seamless continuous feathered hairline cap built strictly outside Chestnut's true `scalp()` surface! */
function buildScalpCap(melanin: HairMelanin, withMantle = false): T.Group {
  const grp = new T.Group();
  const cap = new Surface();
  for (const back of [false, true]) {
    cap.grid(40, 18, (u, v) => {
      const sNorm = u * 2 - 1;
      // Tuck scalp cap gently behind the front baby-hair rim so no blurry painted edge peeks across the forehead.
      const vTuck = back ? v : 0.14 + v * 0.86;
      const { pos } = pointOnTrueScalp(back, sNorm, vTuck, 0.0001 + 0.00025 * v);
      return { p: pos, uv: [u, v] };
    }, back);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(64, 128);
  for (let py = 0; py < 128; py++) {
    const v = 1 - py / 127;
    for (let px = 0; px < 64; px++) {
      const u = px / 63;
      const edgeNoise = 0.045 * Math.sin(u * 38.0) + 0.028 * Math.cos(u * 91.0 + 1.3);
      // Soft feather across the outer 10 mm baby-hair zone (no crisp wig-lid edge!).
      const fv = Math.max(0, Math.min(1, (v + edgeNoise) / 0.24));
      const a = fv * fv * (3 - 2 * fv);
      const idx = (py * 64 + px) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = Math.round(a * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const alphaMap = new T.CanvasTexture(canvas);
  const [r, g, b] = melaninToLinearRgb(melanin[0], melanin[1], 1.56);
  const mat = new T.MeshStandardMaterial({
    color: new T.Color().setRGB(r * 0.62, g * 0.62, b * 0.62),
    alphaMap,
    transparent: true,
    depthWrite: false,
    roughness: 0.96,
    metalness: 0.0,
    side: T.DoubleSide,
  });
  const built = cap.build(mat, 'Hair scalp base');
  built.mesh.castShadow = false;
  built.mesh.receiveShadow = true;
  grp.add(built.mesh);

  if (withMantle) {
    // Inner dark under-mantle matching `hair.ts` strictly beneath the outer locks so the far side
    // of the neck/collar never peeks through between waves.
    const mantleRows = [
      [42, 102, 92], [60, 149, 152], [122, 212, 216], [274, 253, 280],
      [420, 275, 304], [588, 265, 294], [702, 248, 268], [758, 212, 228],
    ];
    const mSurf = new Surface();
    mSurf.grid(32, mantleRows.length - 1, (u, v, _i, j) => {
      const [y, rx, rz] = mantleRows[j];
      const angle = (u - 0.5) * 3.68;
      const ripple = 6 * Math.sin(37 * u + v * 6);
      const x = (rx + ripple) * Math.sin(angle);
      const z = 1172 + (rz + ripple) * Math.cos(angle);
      return { p: xyz(x, y + 12 * Math.sin(25 * u) * v, z), uv: [u, 1 - v] };
    });
    const mMat = new T.MeshStandardMaterial({
      color: new T.Color().setRGB(r * 0.36, g * 0.36, b * 0.36),
      roughness: 0.94,
      metalness: 0.0,
      side: T.DoubleSide,
    });
    const mBuilt = mSurf.build(mMat, 'Hair inner mantle');
    mBuilt.mesh.castShadow = false;
    mBuilt.mesh.receiveShadow = true;
    grp.add(mBuilt.mesh);
  }
  return grp;
}

/** Build the 220 bob guides strictly from `hair.ts`'s exact 40 sculpted locks + Poisson scalp fill + 10 mm baby hairs. */
export function buildChestnutBobGuides(seed = 358): { roots: ScalpRoot[]; lockCount: number; poissonCount: number; babyCount: number } {
  const rng = seededRng(seed);
  const locks: BobLockGuide[] = bobLockGuides(16);
  const roots: ScalpRoot[] = [];

  const toLocal = (v: T.Vector3): V3 => [v.x - HEAD_PIVOT[0], v.y - HEAD_PIVOT[1], v.z - HEAD_PIVOT[2]];
  const keepOutsideHead = (pt: T.Vector3, margin = 1.015): T.Vector3 => {
    const out = pt.clone();
    const dx = out.x - SKULL_CENTER.x;
    const dy = out.y - SKULL_CENTER.y;
    const dz = out.z - SKULL_CENTER.z;
    const rx = 0.073 * margin, ry = 0.105 * margin, rz = 0.097 * margin;
    const q = Math.hypot(dx / rx, dy / ry, dz / rz);
    if (q < 1.0 && q > 1e-6) {
      out.set(SKULL_CENTER.x + dx / q, SKULL_CENTER.y + dy / q, SKULL_CENTER.z + dz / q);
    }
    return out;
  };

  // 1) Exact 40 sculpted bob lock centerlines (`clumpIdx = 0..39`) with their real `(rx, ry)` clump radii.
  for (const lk of locks) {
    // Push buried `hair.ts` tube roots cleanly onto the outer skull surface so `head` collision never stretches seg 0!
    const p0 = keepOutsideHead(lk.center[0], 1.02);
    const n0 = p0.clone().sub(SKULL_CENTER).normalize();
    // Apply subtle 25–40° root lift off the scalp tangent on segment 1..2 while preserving the lock curve.
    const tDir = lk.center[2].clone().sub(p0).normalize();
    const tProj = tDir.clone().addScaledVector(n0, -tDir.dot(n0));
    if (tProj.lengthSq() > 1e-6) tProj.normalize();
    else tProj.set(lk.sideSign, -0.3, -0.2).normalize();
    const liftRad = (26 + rng() * 13) * (Math.PI / 180);
    const segLen0 = Math.max(0.008, lk.center[1].distanceTo(p0));
    const liftedP1 = keepOutsideHead(p0.clone()
      .addScaledVector(tProj, Math.cos(liftRad) * segLen0)
      .addScaledVector(n0, Math.sin(liftRad) * segLen0), 1.02);
    const restCurve: V3[] = lk.center.map((pt, j) => {
      if (j === 0) return toLocal(p0);
      if (j === 1) return toLocal(liftedP1);
      if (j === 2) return toLocal(keepOutsideHead(pt.clone().lerp(liftedP1, 0.25), 1.02));
      return toLocal(j <= 5 ? keepOutsideHead(pt, 1.015) : pt);
    });
    // Helical curl radius in [4 mm, 12 mm], deterministic phase per clump (zero strand noise!).
    // Keep bob curl right at the gentle 4.0–4.6 mm floor so sculpted `hair.ts` S-waves stay razor clean.
    const curlAmp = 0.0040 + Math.min(0.0006, (lk.rx + lk.ry) * 0.015);
    const curlTurns = 0.45 + (lk.index % 4) * 0.07;
    const clumpPhase = lk.index * 2.39996;
    roots.push({
      pos: toLocal(p0),
      normal: [n0.x, n0.y, n0.z],
      az: Math.atan2(n0.x, n0.z),
      el: Math.asin(Math.max(-1, Math.min(1, n0.y))),
      layer: lk.index < 11 ? 0.2 : lk.index >= 32 ? 0.85 : 0.65,
      clumpIdx: lk.index,
      clumpRx: lk.rx,
      clumpRy: lk.ry,
      clumpPhase,
      curlAmp,
      curlTurns,
      sideSign: lk.sideSign,
      restCurve,
    });
  }

  // 2) 150 Poisson-disk scalp roots covering the entire scalp (crown, part, forehead, temples, behind ears, nape).
  const poisson = samplePoissonScalp(150, seed + 17);
  for (let i = 0; i < poisson.length; i++) {
    const pr = poisson[i];
    const rw = new T.Vector3(pr.pos[0] + HEAD_PIVOT[0], pr.pos[1] + HEAD_PIVOT[1], pr.pos[2] + HEAD_PIVOT[2]);
    const rn = new T.Vector3(pr.normal[0], pr.normal[1], pr.normal[2]);
    // Snap to nearest SAME-SIDE sculpted bob lock (respecting the exposed side part!).
    let best = locks[0];
    let bestJ = 0;
    let bestD2 = Infinity;
    for (const lk of locks) {
      if (lk.sideSign !== pr.sideSign && rn.z > -0.15) continue;
      for (let j = 0; j <= 8; j++) {
        const d2 = rw.distanceToSquared(lk.center[j]);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = lk;
          bestJ = j;
        }
      }
    }
    const liftRad = (25 + rng() * 15) * (Math.PI / 180);
    // Offset from the MATCHED sample `best.center[bestJ]` (NOT `center[0]`!) so lower crown/nape roots
    // join the wave cleanly and terminate right at the sculpted chin-length hem (never hanging past shoulders!).
    const rootDelta = rw.clone().sub(best.center[bestJ]);
    const restCurve: V3[] = [];
    for (let j = 0; j < 16; j++) {
      const t = j / 15;
      if (j === 0) {
        restCurve.push(pr.pos);
        continue;
      }
      const lockF = bestJ + t * (15 - bestJ);
      const jA = Math.min(15, Math.floor(lockF));
      const jB = Math.min(15, jA + 1);
      const lockPt = best.center[jA].clone().lerp(best.center[jB], lockF - jA);
      const followPt = lockPt.addScaledVector(rootDelta, Math.pow(1 - t, 1.35));
      const lift = Math.sin(Math.min(1, t * 2.8) * Math.PI * 0.5) * Math.sin(liftRad) * 0.008 * (1 - t * 0.65);
      const p = followPt.addScaledVector(rn, lift);
      restCurve.push(toLocal(keepOutsideHead(p, 1.022)));
    }
    const curlAmp = 0.0040 + Math.min(0.0006, (best.rx + best.ry) * 0.015);
    const curlTurns = 0.45 + (best.index % 4) * 0.07;
    roots.push({
      ...pr,
      clumpIdx: best.index,
      // Weight Poisson fill roots (`0.82×`) so the crown dome stays completely covered with zero scalp gaps
      // while the 40 real sculpted `hair.ts` locks still drive the outer S-waves & hem!
      clumpRx: best.rx * 0.82,
      clumpRy: best.ry * 0.82,
      clumpPhase: best.index * 2.39996,
      curlAmp,
      curlTurns,
      sideSign: best.sideSign,
      restCurve,
    });
  }

  // 3) 30 sparse short fine baby-hair roots inside the outer 10 mm wandering hairline (1/3 density).
  const babies = sampleHairlineBabyRoots(30, seed + 41);
  roots.push(...babies);
  return { roots, lockCount: locks.length, poissonCount: poisson.length, babyCount: babies.length };
}

/** Colliders in `HEAD_PIVOT`-local space (head/face) & world space (neck/chest/shoulders) matching `mesh.ts`. */
export const CHESTNUT_COLLIDERS: HairColliders = {
  head: { center: [0, 0.016 - HEAD_PIVOT[1], 0.022 - HEAD_PIVOT[2]], radii: [0.073, 0.105, 0.097] },
  neck: { a: [0, -0.078, 0.014], b: [0, -0.185, 0.010], radius: 0.048 },
  chest: { a: [-0.075, -0.25, -0.005], b: [0.075, -0.25, -0.005], radius: 0.088 },
  shoulders: [
    { a: [-0.06, -0.20, -0.015], b: [-0.195, -0.235, -0.018], radius: 0.048 },
    { a: [0.06, -0.20, -0.015], b: [0.195, -0.235, -0.018], radius: 0.048 },
  ],
  faceKeepOut: { halfX: 0.052, minY: -0.130, maxY: 0.025, minZ: 0.058 },
};

export interface ChestnutHairRig {
  readonly group: T.Group;
  sim: StrandHairSim;
  mesh: StrandHairMesh;
  readonly scalpCap: T.Group;
  readonly shadowPass: HairDepthShadowPass | null;
  tieBand: T.Mesh | null;
  headCenter: V3;
  readonly counts: { guides: number; body: number; flyaways: number; babyHairs: number; total: number };
  step(dt: number, headYawRad: number, wind: V3, wetness: number, timeSec: number): void;
  updateShadow(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.PerspectiveCamera, lightDir: T.Vector3, headMeshes: readonly T.Mesh[]): void;
  setMelanin(eu: number, pheo: number): void;
  setViewport(fovDeg: number, heightPx: number): void;
  dispose(): void;
}

const HEAD_QUAT: [number, number, number, number] = [0, 0, 0, 1];
const tmpQ = new T.Quaternion();
const tmpY = new T.Vector3(0, 1, 0);
const tmpTieLocal = new T.Vector3();
const tmpPivotOff = new T.Vector3();

function makeChestnutRig(
  roots: ScalpRoot[],
  preset: HairPresetId,
  tier: 'high' | 'ultra' | 'phone',
  melaninOverride: HairMelanin | undefined,
  seed: number,
  meshOpts: StrandHairMeshOptions,
  withMantle: boolean,
  styleOverride?: Partial<(typeof HAIR_PRESETS)['short']>,
  sharedShadowPass?: HairDepthShadowPass | null,
): ChestnutHairRig {
  const rawStyle = HAIR_PRESETS[preset];
  const merged = styleOverride ? { ...rawStyle, ...styleOverride } : rawStyle;
  const style = merged.tie
    ? {
        ...merged,
        tie: {
          ...merged.tie,
          localPos: [
            merged.tie.localPos[0] - HEAD_PIVOT[0],
            merged.tie.localPos[1] - HEAD_PIVOT[1],
            merged.tie.localPos[2] - HEAD_PIVOT[2],
          ] as V3,
        },
      }
    : { ...merged };
  const sim = new StrandHairSim(roots, {
    style,
    guideCount: roots.length,
    segments: 16,
    seed,
    skipHairlineFilter: true,
    headCenter: CHESTNUT_COLLIDERS.head.center,
    headRadii: CHESTNUT_COLLIDERS.head.radii,
  });
  sim.reset(HEAD_PIVOT, [0, 0, 0, 1]);

  for (let i = 0; i < 45; i++) {
    sim.step(1 / 60, HEAD_PIVOT, [0, 0, 0, 1], CHESTNUT_COLLIDERS, [0, 0, 0], 0, i / 60);
  }

  const ownsShadowPass = sharedShadowPass === undefined && tier !== 'phone';
  const shadowPass = tier === 'phone' ? null : (sharedShadowPass ?? createHairDepthShadowPass(256));
  const lod: HairLod = tier === 'ultra' ? 'ultra' : tier === 'phone' ? 'phone' : 'high';
  const melanin: HairMelanin = melaninOverride ?? style.melanin;
  const hairMesh = new StrandHairMesh(sim, lod, melanin, seed, shadowPass, meshOpts);
  const scalpCap = buildScalpCap(melanin, withMantle);

  const group = new T.Group();
  group.name = `chestnut-strand-hair-${withMantle ? 'bob' : preset}-${tier}`;
  scalpCap.renderOrder = 1;
  hairMesh.mesh.renderOrder = 2;
  group.add(scalpCap);
  group.add(hairMesh.mesh);

  let tieBand: T.Mesh | null = null;
  if (style.tie) {
    const bandGeo = new T.TorusGeometry(style.tie.ringRadius + 0.004, 0.0055, 10, 24);
    const bandMat = new T.MeshStandardMaterial({ color: 0x241d1c, roughness: 0.72, metalness: 0.0 });
    tieBand = new T.Mesh(bandGeo, bandMat);
    tieBand.name = 'hair-tie-band';
    tieBand.position.set(rawStyle.tie!.localPos[0], rawStyle.tie!.localPos[1], rawStyle.tie!.localPos[2]);
    group.add(tieBand);
  }

  const headCenter: V3 = [0, 0.016, 0.022];
  hairMesh.sync(sim, 0, headCenter, true, 0, 0);

  const tmpHc = new T.Vector3();
  const counts = {
    guides: roots.length,
    body: hairMesh.strandCount - hairMesh.flyawayCount - hairMesh.babyHairCount,
    flyaways: hairMesh.flyawayCount,
    babyHairs: hairMesh.babyHairCount,
    total: hairMesh.strandCount,
  };
  return {
    group,
    sim,
    mesh: hairMesh,
    scalpCap,
    shadowPass,
    tieBand,
    headCenter,
    counts,
    step(dt, headYawRad, wind, wetness, timeSec) {
      tmpQ.setFromAxisAngle(tmpY, headYawRad);
      HEAD_QUAT[0] = tmpQ.x; HEAD_QUAT[1] = tmpQ.y; HEAD_QUAT[2] = tmpQ.z; HEAD_QUAT[3] = tmpQ.w;
      const windAmp = Math.hypot(wind[0], wind[1], wind[2]);
      sim.step(dt, HEAD_PIVOT, HEAD_QUAT, CHESTNUT_COLLIDERS, wind, wetness, timeSec);
      tmpPivotOff.copy(HEAD_PIVOT_VEC).sub(tmpHc.copy(HEAD_PIVOT_VEC).applyQuaternion(tmpQ));
      scalpCap.position.copy(tmpPivotOff);
      scalpCap.quaternion.copy(tmpQ);
      tmpHc.set(CHESTNUT_COLLIDERS.head.center[0], CHESTNUT_COLLIDERS.head.center[1], CHESTNUT_COLLIDERS.head.center[2]).applyQuaternion(tmpQ).add(HEAD_PIVOT_VEC);
      headCenter[0] = tmpHc.x; headCenter[1] = tmpHc.y; headCenter[2] = tmpHc.z;
      hairMesh.sync(sim, wetness, headCenter, false, windAmp, timeSec);
      if (tieBand && style.tie) {
        tmpTieLocal.set(style.tie.localPos[0], style.tie.localPos[1], style.tie.localPos[2]).applyQuaternion(tmpQ).add(HEAD_PIVOT_VEC);
        tieBand.position.copy(tmpTieLocal);
        tieBand.quaternion.copy(tmpQ);
      }
    },
    updateShadow(renderer, scene, camera, lightDir, headMeshes) {
      if (!shadowPass) return;
      shadowPass.update(renderer as never, scene as never, camera as never, lightDir, [hairMesh.mesh], headMeshes);
    },
    setMelanin(eu, pheo) {
      hairMesh.setMelanin(eu, pheo);
      const [r, g, b] = melaninToLinearRgb(eu, pheo, 1.56);
      scalpCap.traverse((o) => {
        const m = o as T.Mesh;
        if (m.isMesh && m.material) {
          const k = m.name === 'Hair inner mantle' ? 0.36 : 0.62;
          (m.material as T.MeshStandardMaterial).color.setRGB(r * k, g * k, b * k);
        }
      });
    },
    setViewport(fovDeg, heightPx) {
      hairMesh.setViewport(fovDeg, heightPx);
    },
    dispose() {
      hairMesh.dispose();
      if (ownsShadowPass) shadowPass?.dispose();
      scalpCap.traverse((o) => {
        const m = o as T.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mat = m.material as T.MeshStandardMaterial;
          mat.alphaMap?.dispose();
          mat.dispose();
        }
      });
      if (tieBand) {
        tieBand.geometry.dispose();
        (tieBand.material as T.Material).dispose();
      }
    },
  };
}

/** Job 358: Chestnut's exact chin-length bob as strands (guides taken directly from `hair.ts`). */
export function createChestnutBobStrandHair(
  tier: 'high' | 'ultra' | 'phone',
  melaninOverride?: HairMelanin,
  seed = 358,
  sharedShadowPass?: HairDepthShadowPass | null,
): ChestnutHairRig {
  const { roots } = buildChestnutBobGuides(seed);
  return makeChestnutRig(
    roots,
    'short',
    tier,
    melaninOverride ?? [3.35, 0.88],
    seed,
    {
      fullCover: true,
      taperFrom: 0.85,
      lockClump: true,
      curlPhaseLocked: true,
      ribbonWidth: tier === 'ultra' ? 0.00052 : tier === 'phone' ? 0.00160 : 0.00074,
      segs: tier === 'ultra' ? 14 : tier === 'phone' ? 8 : 12,
      ultraCount: 19_200,
      highCount: 11_400,
      phoneCount: 2_560,
      babyHairCount: tier === 'phone' ? 80 : 240,
    },
    true,
    {
      stiffness: 0.96, // Hold sculpted chin-length S-waves closely under gravity while swaying cleanly in wind.
      cohesion: 0.14,
      repulsion: 0.02,
      flyawayCount: 360,
    },
    sharedShadowPass,
  );
}

export function createChestnutStrandHair(
  preset: HairPresetId | 'bob',
  tier: 'high' | 'ultra' | 'phone',
  melaninOverride?: HairMelanin,
  seed = 353,
  sharedShadowPass?: HairDepthShadowPass | null,
): ChestnutHairRig {
  if (preset === 'bob') return createChestnutBobStrandHair(tier, melaninOverride, seed, sharedShadowPass);
  const roots = sampleChestnutScalp(220);
  return makeChestnutRig(roots, preset, tier, melaninOverride, seed, {}, false, undefined, sharedShadowPass);
}
