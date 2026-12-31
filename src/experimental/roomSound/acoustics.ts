/**
 * Pure TypeScript acoustic ray probe, Sabine RT60 estimator, flutter detector & doorway occlusion
 * (`src/experimental/roomSound/acoustics.ts`).
 * Zero Three.js / DOM / Web Audio imports — safe in Node tests, workers, and headless pipelines.
 */
import type {
  AcousticBox,
  AcousticMaterialId,
  AcousticZoneId,
  EarlyEcho,
  RayHitInfo,
  RoomAcousticEstimate,
} from './types';

export const SPEED_OF_SOUND_MS = 343;

export const MATERIAL_ABSORPTION: Readonly<Record<AcousticMaterialId, number>> = {
  concrete: 0.04,
  tile: 0.02,
  wood: 0.16,
  plaster: 0.10,
  rug: 0.45,
  foliage: 0.58,
  snow: 0.78,
  open_sky: 1.0,
};

/** 4 connected acoustic environments laid out along X so you can literally walk straight through doorways! */
export function buildDemoAcousticWorld(): AcousticBox[] {
  const boxes: AcousticBox[] = [];
  const wall = (id: string, min: [number, number, number], max: [number, number, number], material: AcousticMaterialId, transmission = 0.05) =>
    boxes.push({ id, min, max, material, transmission });

  // 1. Concrete Garage (`x ∈ [-18, -6], z ∈ [-5, 5], y ∈ [0, 4.2]`) — booming 2.4 s concrete tail!
  wall('g_floor', [-18, -0.4, -5], [-6, 0, 5], 'concrete');
  wall('g_ceil', [-18, 4.2, -5], [-6, 4.6, 5], 'concrete');
  wall('g_west', [-18.4, 0, -5], [-18, 4.2, 5], 'concrete');
  wall('g_north', [-18, 0, -5.4], [-6, 4.2, -5], 'concrete');
  wall('g_south', [-18, 0, 5], [-6, 4.2, 5.4], 'concrete');
  // East partition with WIDE open doorway (`z ∈ [-1.4, 1.4]`) into Tunnel!
  wall('g_east_n', [-6.2, 0, -5], [-5.8, 4.2, -1.4], 'concrete');
  wall('g_east_s', [-6.2, 0, 1.4], [-5.8, 4.2, 5], 'concrete');

  // 2. Highway Tunnel (`x ∈ [-6, 12], z ∈ [-2.7, 2.7], y ∈ [0, 4.4]`) — hard parallel walls => flutter echo!
  wall('t_floor', [-6, -0.4, -2.7], [12, 0, 2.7], 'concrete');
  wall('t_ceil', [-6, 4.4, -2.7], [12, 4.8, 2.7], 'tile');
  wall('t_north', [-6, 0, -3.1], [12, 4.4, -2.7], 'tile');
  wall('t_south', [-6, 0, 2.7], [12, 4.4, 3.1], 'tile');

  // 3. Pine Forest (`x ∈ [12, 26], z ∈ [-9, 9]`) — OPEN SKY + absorbent ground/trunks!
  wall('f_ground', [12, -0.4, -9], [26, 0, 9], 'snow', 0.8);
  // Sparse absorbent foliage clusters (no ceiling -> ~50%+ sky rays escape!)
  wall('f_tree1', [15, 0, -4.5], [16.8, 5.5, -2.8], 'foliage', 0.65);
  wall('f_tree2', [20, 0, 3.2], [22.0, 5.8, 5.0], 'foliage', 0.65);
  wall('f_tree3', [17, 0, 4.2], [18.6, 5.2, 5.8], 'foliage', 0.65);
  wall('f_tree4', [22, 0, -5.2], [23.8, 6.0, -3.4], 'foliage', 0.65);

  // 4. Small Furnished Room (`x ∈ [26, 31], z ∈ [-2.6, 2.6], y ∈ [0, 2.75]`) — crisp intimate decay!
  wall('r_floor', [26, -0.4, -2.6], [31, 0, 2.6], 'rug');
  wall('r_ceil', [26, 2.75, -2.6], [31, 3.1, 2.6], 'plaster');
  wall('r_east', [31, 0, -2.6], [31.4, 2.75, 2.6], 'wood');
  wall('r_north', [26, 0, -3.0], [31, 2.75, -2.6], 'plaster');
  wall('r_south', [26, 0, 2.6], [31, 2.75, 3.0], 'plaster');
  // West partition with open doorway (`z ∈ [-0.9, 0.9]`) from Forest!
  wall('r_west_n', [25.8, 0, -2.6], [26.2, 2.75, -0.9], 'wood');
  wall('r_west_s', [25.8, 0, 0.9], [26.2, 2.75, 2.6], 'wood');

  return boxes;
}

export function classifyZoneAt(x: number): AcousticZoneId {
  if (x < -6) return 'garage';
  if (x < 12) return 'tunnel';
  if (x < 26) return 'forest';
  return 'small_room';
}

/** Slab ray-AABB intersection returning closest positive hit distance `t`, or `Infinity`. */
function intersectRayAabb(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  b: AcousticBox,
): number {
  let tmin = -Infinity, tmax = Infinity;
  const axes: [number, number, number, number][] = [
    [ox, dx, b.min[0], b.max[0]],
    [oy, dy, b.min[1], b.max[1]],
    [oz, dz, b.min[2], b.max[2]],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return Infinity;
    } else {
      let t1 = (lo - o) / d;
      let t2 = (hi - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin > 0.05 ? tmin : tmax > 0.05 ? tmax : Infinity;
}

/** Deterministic 20-ray probe distribution covering horizon, diagonal up, and straight sky! */
const PROBE_DIRS: readonly (readonly [number, number, number])[] = (() => {
  const list: [number, number, number][] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  const n = 20;
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 1.82; // biased slightly upward to catch open sky cleanly
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = golden * i;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    const l = Math.hypot(x, y, z);
    list.push([x / l, y / l, z / l]);
  }
  return list;
})();

/** Test direct line-of-sight occlusion between listener & sound source (through doorways vs solid walls!). */
export function testLineOcclusion(
  listener: readonly [number, number, number],
  source: readonly [number, number, number],
  boxes: readonly AcousticBox[],
): { occluded: boolean; occlusionHz: number } {
  const dx = source[0] - listener[0];
  const dy = source[1] - listener[1];
  const dz = source[2] - listener[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return { occluded: false, occlusionHz: 18000 };
  const ux = dx / dist, uy = dy / dist, uz = dz / dist;

  let minTrans = 1.0;
  for (const b of boxes) {
    const t = intersectRayAabb(listener[0], listener[1], listener[2], ux, uy, uz, b);
    if (t > 0.05 && t < dist - 0.12) {
      minTrans = Math.min(minTrans, b.transmission ?? 0.05);
    }
  }
  const occluded = minTrans < 0.5;
  const occlusionHz = occluded ? 420 + minTrans * 2800 : 18000;
  return { occluded, occlusionHz };
}

/**
 * Trace 20 rays from `listener` against `boxes`, computing Sabine RT60, open-sky ratio,
 * directional early echoes, flutter period, and occlusion cutoff toward `source`.
 */
export function estimateRoomAcoustics(
  listener: readonly [number, number, number],
  source: readonly [number, number, number],
  boxes: readonly AcousticBox[],
  maxDistM = 28,
): RoomAcousticEstimate {
  const rays: RayHitInfo[] = [];
  const echoes: EarlyEcho[] = [];
  let skyCount = 0;
  let distSum = 0;
  let enclosedDistSum = 0;
  let enclosedHits = 0;
  let absSum = 0;
  let hardPairCount = 0;

  for (let i = 0; i < PROBE_DIRS.length; i++) {
    const d = PROBE_DIRS[i];
    let bestT = maxDistM;
    let bestMat: AcousticMaterialId = 'open_sky';
    for (const b of boxes) {
      const t = intersectRayAabb(listener[0], listener[1], listener[2], d[0], d[1], d[2], b);
      if (t < bestT) { bestT = t; bestMat = b.material; }
    }
    const escaped = bestT >= maxDistM - 0.01;
    if (escaped) { skyCount++; bestMat = 'open_sky'; }
    else { enclosedDistSum += bestT; enclosedHits++; }
    distSum += bestT;
    absSum += MATERIAL_ABSORPTION[bestMat];
    rays.push({
      dir: d,
      distanceM: bestT,
      point: [listener[0] + d[0] * bestT, listener[1] + d[1] * bestT, listener[2] + d[2] * bestT],
      material: bestMat,
      escapedToSky: escaped,
    });
    if (!escaped && bestMat !== 'foliage') {
      const refl = 1 - MATERIAL_ABSORPTION[bestMat];
      const delayMs = ((bestT * 2) / SPEED_OF_SOUND_MS) * 1000;
      const gain = Math.max(0.05, Math.min(0.95, (refl * 1.45) / (1 + bestT * 0.22)));
      // Stereo pan from horizontal Z component (assuming listener faces +X down corridor)
      const pan = Math.max(-1, Math.min(1, d[2]));
      echoes.push({ delayMs, gain, pan, distanceM: bestT, material: bestMat });
    }
  }

  // Parallel hard wall flutter check along ±Z (identifies Tunnel vs Garage vs Forest vs Small Room!)
  const probeAxis = (dz: number) => {
    let bestT = maxDistM, bestM: AcousticMaterialId = 'open_sky';
    for (const b of boxes) {
      const t = intersectRayAabb(listener[0], listener[1], listener[2], 0, 0, dz, b);
      if (t < bestT) { bestT = t; bestM = b.material; }
    }
    return { t: bestT, abs: MATERIAL_ABSORPTION[bestM] };
  };
  const hPos = probeAxis(1);
  const hNeg = probeAxis(-1);
  const widthZ = hPos.t + hNeg.t;
  let flutterMs = 0;
  let flutterFeedback = 0;
  if (hPos.abs <= 0.06 && hNeg.abs <= 0.06 && widthZ > 2.5 && widthZ < 8.0) {
    hardPairCount = 1;
    flutterMs = Math.max(12, Math.min(60, (widthZ / SPEED_OF_SOUND_MS) * 1000 * 2));
    flutterFeedback = Math.max(0, Math.min(0.66, 0.72 - (hPos.abs + hNeg.abs) * 2.5));
  }

  const openSkyFraction = skyCount / PROBE_DIRS.length;
  const avgDistanceM = distSum / PROBE_DIRS.length;
  const avgAbsorption = Math.max(0.06, absSum / PROBE_DIRS.length);
  const zone = classifyZoneAt(listener[0]);

  // Sabine-style RT60 scaled directly by enclosed non-sky mean free path & absorption!
  const enclosedAvgM = enclosedHits > 0 ? enclosedDistSum / enclosedHits : 1.0;
  const enclosedFactor = Math.max(0.08, 1 - openSkyFraction * 1.45);
  const rawRt60 = (0.161 * Math.max(0.8, enclosedAvgM * 0.65) * enclosedFactor) / avgAbsorption;
  const rt60Sec = Math.max(0.18, Math.min(2.8, Number(rawRt60.toFixed(2))));

  // Tail brightness: garage booms warm/dark (`1800 Hz`), tunnel rings metallic (`4200 Hz`), forest muted (`1400 Hz`)
  const tailLowpassHz = hardPairCount > 0 ? 4200 : openSkyFraction > 0.25 ? 1400 : avgDistanceM > 4.2 ? 1850 : 2850;
  const reverbSend = Math.max(0.10, Math.min(0.92, (1 - openSkyFraction * 0.78) * (0.36 + (1 - avgAbsorption) * 0.58)));

  const occ = testLineOcclusion(listener, source, boxes);
  echoes.sort((a, b) => a.delayMs - b.delayMs);

  return {
    zone,
    openSkyFraction: Number(openSkyFraction.toFixed(2)),
    avgDistanceM: Number(avgDistanceM.toFixed(2)),
    avgAbsorption: Number(avgAbsorption.toFixed(2)),
    rt60Sec,
    tailLowpassHz,
    flutterMs: Number(flutterMs.toFixed(1)),
    flutterFeedback: Number(flutterFeedback.toFixed(2)),
    reverbSend: Number(reverbSend.toFixed(2)),
    occlusionHz: Math.round(occ.occlusionHz),
    occluded: occ.occluded,
    earlyEchoes: echoes.slice(0, 6),
    rays,
  };
}
