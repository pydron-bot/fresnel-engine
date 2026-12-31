/**
 * Pure TypeScript physical modal acoustics database & offline PCM renderer (`src/experimental/materialSound/`).
 * Zero Three.js / Web Audio / DOM dependencies — safe in Node tests and workers.
 *
 * Keyed directly to 12 real recipes from `src/experimental/materialsShelf/recipes.ts`:
 *   glass_clear, steel, brushed_aluminum, copper_patina, ceramic_tile, wood_raw,
 *   wood_old_planks, concrete, brick, marble, plastic_glossy, tire_rubber.
 */
import type {
  ComputedModalVoice,
  MaterialAcousticProfile,
  MaterialSize,
  ObjectShape,
} from './types';

export const MAX_MATERIAL_VOICES = 24;

export const MATERIAL_ACOUSTICS: readonly MaterialAcousticProfile[] = [
  {
    recipeId: 'glass_clear', label: 'Clear Glass', defaultShape: 'plate',
    densityKgM3: 2500, soundSpeedMS: 5100, damping: 0.0022,
    modes: [1.0, 2.32, 3.85, 5.42, 7.18], modeWeights: [1.0, 0.72, 0.48, 0.30, 0.16],
    brightness: 0.96, grit: 0.25, brittle: true, pitchBias: 1.55,
  },
  {
    recipeId: 'steel', label: 'Rolled Steel', defaultShape: 'drum',
    densityKgM3: 7850, soundSpeedMS: 5100, damping: 0.0045,
    modes: [1.0, 1.58, 2.13, 2.91, 3.74], modeWeights: [1.0, 0.80, 0.62, 0.44, 0.28],
    brightness: 0.86, grit: 0.40, brittle: false, pitchBias: 0.42,
  },
  {
    recipeId: 'brushed_aluminum', label: 'Brushed Aluminum', defaultShape: 'drum',
    densityKgM3: 2700, soundSpeedMS: 5000, damping: 0.0052,
    modes: [1.0, 1.71, 2.63, 3.89, 5.10], modeWeights: [1.0, 0.76, 0.54, 0.36, 0.22],
    brightness: 0.92, grit: 0.32, brittle: false, pitchBias: 0.78,
  },
  {
    recipeId: 'copper_patina', label: 'Patina Copper', defaultShape: 'drum',
    densityKgM3: 8960, soundSpeedMS: 3750, damping: 0.0028,
    modes: [1.0, 1.98, 2.94, 4.12, 5.65], modeWeights: [1.0, 0.78, 0.52, 0.32, 0.20],
    brightness: 0.84, grit: 0.30, brittle: false, pitchBias: 0.64,
  },
  {
    recipeId: 'ceramic_tile', label: 'Ceramic Tile', defaultShape: 'plate',
    densityKgM3: 2400, soundSpeedMS: 4900, damping: 0.0085,
    modes: [1.0, 1.62, 2.45, 3.68, 4.92], modeWeights: [1.0, 0.68, 0.42, 0.24, 0.14],
    brightness: 0.90, grit: 0.58, brittle: true, pitchBias: 1.28,
  },
  {
    recipeId: 'wood_raw', label: 'Raw Oak', defaultShape: 'bar',
    densityKgM3: 720, soundSpeedMS: 3800, damping: 0.042,
    modes: [1.0, 2.756, 5.404, 8.93], modeWeights: [1.0, 0.54, 0.24, 0.10],
    brightness: 0.46, grit: 0.55, brittle: false, pitchBias: 0.52,
  },
  {
    recipeId: 'wood_old_planks', label: 'Old Barn Planks', defaultShape: 'bar',
    densityKgM3: 540, soundSpeedMS: 3100, damping: 0.056,
    modes: [1.0, 2.58, 4.72, 7.60], modeWeights: [1.0, 0.46, 0.22, 0.08],
    brightness: 0.38, grit: 0.72, brittle: false, pitchBias: 0.45,
  },
  {
    recipeId: 'concrete', label: 'Cast Concrete', defaultShape: 'block',
    densityKgM3: 2350, soundSpeedMS: 3400, damping: 0.068,
    modes: [1.0, 1.48, 2.19, 3.05], modeWeights: [1.0, 0.42, 0.22, 0.10],
    brightness: 0.42, grit: 0.92, brittle: true, pitchBias: 0.28,
  },
  {
    recipeId: 'brick', label: 'Red Brick Bond', defaultShape: 'block',
    densityKgM3: 1920, soundSpeedMS: 3200, damping: 0.048,
    modes: [1.0, 1.78, 2.86, 4.15], modeWeights: [1.0, 0.52, 0.28, 0.14],
    brightness: 0.58, grit: 0.88, brittle: true, pitchBias: 0.56,
  },
  {
    recipeId: 'marble', label: 'Carrara Marble', defaultShape: 'plate',
    densityKgM3: 2710, soundSpeedMS: 4400, damping: 0.014,
    modes: [1.0, 1.54, 2.31, 3.44, 4.65], modeWeights: [1.0, 0.62, 0.36, 0.20, 0.11],
    brightness: 0.76, grit: 0.48, brittle: true, pitchBias: 0.92,
  },
  {
    recipeId: 'plastic_glossy', label: 'Glossy ABS', defaultShape: 'drum',
    densityKgM3: 1050, soundSpeedMS: 1850, damping: 0.036,
    modes: [1.0, 1.66, 2.52, 3.60], modeWeights: [1.0, 0.50, 0.24, 0.11],
    brightness: 0.55, grit: 0.22, brittle: false, pitchBias: 0.62,
  },
  {
    recipeId: 'tire_rubber', label: 'Tire Rubber', defaultShape: 'block',
    densityKgM3: 1180, soundSpeedMS: 620, damping: 0.16,
    modes: [1.0, 1.42, 1.96], modeWeights: [1.0, 0.28, 0.08],
    brightness: 0.18, grit: 0.82, brittle: false, pitchBias: 0.24,
  },
];

export const MATERIAL_ACOUSTIC_MAP = new Map<string, MaterialAcousticProfile>(
  MATERIAL_ACOUSTICS.map((a) => [a.recipeId, a]),
);

const SIZE_LENGTH_M: Record<MaterialSize, number> = {
  small: 0.14,
  medium: 0.36,
  large: 0.82,
};

const SHAPE_MULT: Record<ObjectShape, { freq: number; decay: number; mass: number }> = {
  plate: { freq: 1.28, decay: 1.05, mass: 0.48 },
  bar: { freq: 1.08, decay: 0.85, mass: 0.62 },
  drum: { freq: 0.68, decay: 1.45, mass: 0.38 },
  block: { freq: 0.92, decay: 0.62, mass: 1.65 },
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function getMaterialAcoustic(recipeId: string): MaterialAcousticProfile {
  return MATERIAL_ACOUSTIC_MAP.get(recipeId) ?? MATERIAL_ACOUSTICS[0];
}

/**
 * Compute physically scaled modal synthesis parameters from material recipe, size, shape,
 * and normalized hit location (`0` = edge, `0.5` = center).
 * `lengthScale` allows cutting a plank in half (`0.5` -> frequency shifts up cleanly ~`1.75×`!).
 */
export function computeModalSpec(
  recipeId: string,
  size: MaterialSize,
  shapeOverride?: ObjectShape,
  hitNormPos = 0.35,
  lengthScale = 1.0,
): ComputedModalVoice {
  const mat = getMaterialAcoustic(recipeId);
  const shape = shapeOverride ?? mat.defaultShape;
  const sm = SHAPE_MULT[shape];
  const L = Math.max(0.03, SIZE_LENGTH_M[size] * lengthScale);
  // Bending/shell waves scale inversely with length (~L^-1.1 across plates/bars/hollow drums)
  const rawF0 = (mat.soundSpeedMS / (2 * L * 8.2)) * mat.pitchBias * sm.freq;
  const f0 = clamp(rawF0 * Math.pow(0.36 / L, 0.08), 52, 5200);

  const pos = clamp(hitNormPos, 0.04, 0.96);
  const freqsHz: number[] = [];
  const amps: number[] = [];
  const decaysSec: number[] = [];
  let ampSum = 0;

  for (let i = 0; i < mat.modes.length; i++) {
    const f = f0 * mat.modes[i];
    if (f > 14500) break;
    freqsHz.push(f);
    // Strike location shapes modal balance: center emphasizes fundamental, edge excites ringy overtones!
    const modalSpatial = 0.28 + 0.72 * Math.abs(Math.sin((i + 1) * Math.PI * pos));
    const a = mat.modeWeights[i] * modalSpatial;
    amps.push(a);
    ampSum += a;
    // Higher modes decay faster than the fundamental (natural internal friction)
    const decayRate = mat.damping * (1 + i * 0.65) * (f / 260) * 0.42;
    const tau = clamp(sm.decay / Math.max(0.28, decayRate * 6.5), 0.025, 2.8);
    decaysSec.push(tau);
  }
  const inv = ampSum > 1e-6 ? 1 / ampSum : 1;
  for (let i = 0; i < amps.length; i++) amps[i] *= inv;

  const volM3 = L * L * L * 0.12 * sm.mass;
  return {
    recipeId: mat.recipeId,
    size,
    shape,
    fundamentalHz: f0,
    freqsHz,
    amps,
    decaysSec,
    clickCutoffHz: clamp(900 + mat.brightness * 6800 + f0 * 0.5, 650, 11500),
    clickGain: 0.18 + mat.brightness * 0.45,
    grit: mat.grit,
    massKg: Math.max(0.04, volM3 * mat.densityKgM3),
  };
}

/** Generate `shardCount` higher-pitched smaller piece voices when a brittle or wooden object breaks! */
export function computeShardSpecs(
  recipeId: string,
  size: MaterialSize,
  shapeOverride?: ObjectShape,
  shardCount = 5,
  seed = 101,
): ComputedModalVoice[] {
  const out: ComputedModalVoice[] = [];
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const n = Math.max(2, Math.min(8, shardCount));
  for (let i = 0; i < n; i++) {
    const pieceScale = 0.28 + rnd() * 0.34;
    out.push(computeModalSpec(recipeId, size, shapeOverride, 0.12 + rnd() * 0.76, pieceScale));
  }
  return out;
}

/**
 * Pure deterministic offline PCM hit synthesizer (used by Node tests & spectrum analyzers).
 * When `materialAware === false`, emits a generic uniform thud ignoring material & size!
 */
export function renderHitToPcm(
  spec: ComputedModalVoice,
  sampleRate = 48000,
  durationSec = 0.45,
  materialAware = true,
): Float32Array {
  const n = Math.max(64, Math.floor(sampleRate * durationSec));
  const out = new Float32Array(n);
  if (!materialAware) {
    // "Before" baseline: identical generic dull thud for every object!
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 24) * (1 - Math.exp(-t * 900));
      out[i] = Math.sin(2 * Math.PI * 165 * t) * env * 0.65;
    }
    return out;
  }
  let s = 918273;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s / 0xffffffff) * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const attack = 1 - Math.exp(-t * 1400);
    let sample = 0;
    for (let k = 0; k < spec.freqsHz.length; k++) {
      const f = spec.freqsHz[k];
      const tau = spec.decaysSec[k];
      sample += Math.sin(2 * Math.PI * f * t) * Math.exp(-t / tau) * spec.amps[k];
    }
    const click = t < 0.008 ? rnd() * Math.exp(-t / 0.0022) * spec.clickGain * 0.45 : 0;
    out[i] = clamp((sample * 0.78 + click) * attack, -1, 1);
  }
  return out;
}

/** Find dominant spectral peak (Hz) via exact Goertzel magnitude sweep (pure TS, zero deps). */
export function measurePeakHz(pcm: Float32Array, sampleRate = 48000): number {
  const len = Math.min(pcm.length, Math.floor(sampleRate * 0.25));
  let bestHz = 0, bestMag = -1;
  // Logarithmic sweep from 50 Hz to 10 kHz (~140 bins, sub-millisecond in Node)
  for (let bi = 0; bi < 140; bi++) {
    const f = 50 * Math.pow(200, bi / 139);
    const omega = (2 * Math.PI * f) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < len; i++) {
      s0 = pcm[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const mag = s1 * s1 + s2 * s2 - coeff * s1 * s2;
    if (mag > bestMag) { bestMag = mag; bestHz = f; }
  }
  return bestHz;
}
