/**
 * Phase 4 Dynamic Motion Synthesis — Data-Driven / Learned Tracking & Latent Motion Manifolds
 * (`src/physics/dmsLearnedPolicy.ts`):
 *
 * Lightweight, deterministic neural policy & low-dimensional latent manifold runtime for
 * acrobatic transitions (`diveRoll`, `vault`, `spinRecovery`) that are tedious to hand-tune
 * as pure state machines:
 *  1. **`TinyMlpPolicy`**: Zero-allocation `Float32Array` multi-layer perceptron (`obs -> hidden -> action`)
 *     with `tanh` / `relu` activations, input normalization, deterministic inference (`< 0.05 ms`),
 *     and compact binary weight serialization (`< 100 KB`).
 *  2. **`distillMlpPolicy`**: Zero-dependency deterministic offline teacher-to-student distillation
 *     (full-batch gradient descent with momentum) so policies can be trained or distilled right inside
 *     TypeScript / Vitest.
 *  3. **`LatentMotionManifold`**: hand-authored, phase-parameterized pose curves with artist-tunable
 *     style weights (`athleticism`, `tuck`, `speed`), shaped after the Ye & Liu (Eurographics 2010)
 *     `q(phi, z) = q_mean(phi) + sum_k z_k * u_k(phi)` form. The basis is not learned from data.
 *
 * Note on the built-in policy: `buildDefaultResidualPolicy` distills a small hand-written analytic
 * stabilizer into the MLP, so by itself it adds no capability beyond that formula. Its value is as a
 * working runtime, file format and training path for policies distilled from richer teachers.
 *  4. **`DmsLearnedTracker`**: Combines `LatentMotionManifold` nominal trajectories with a `TinyMlpPolicy`
 *     residual feedback controller on top of `ArticulatedHumanoid` (15-body XPBD), including automatic
 *     hand-plant pin latching during `vault` and clean completion handoff back to `BalanceController`.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
} from './articulatedBody';
import { FixedStepClock } from './dmsCore';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

export type MlpActivation = 'tanh' | 'relu';

export interface TinyMlpLayerSpec {
  readonly inDim: number;
  readonly outDim: number;
  readonly activation: MlpActivation | 'linear';
  /** Row-major `[outDim * inDim]`. */
  readonly weights: Float32Array;
  /** Length `[outDim]`. */
  readonly biases: Float32Array;
}

export interface TinyMlpSpec {
  readonly obsDim: number;
  readonly actionDim: number;
  /** Optional per-feature normalization mean (`obsDim`). */
  readonly obsMean?: Float32Array;
  /** Optional per-feature normalization inverse std (`obsDim`). */
  readonly obsInvStd?: Float32Array;
  readonly layers: readonly TinyMlpLayerSpec[];
}

/**
 * Zero-allocation deterministic `Float32Array` MLP policy runtime.
 * Typical size: `16 -> 32 -> 42` = ~1.9k floats (`7.8 KB`), `< 0.03 ms` per forward pass.
 */
export class TinyMlpPolicy {
  readonly obsDim: number;
  readonly actionDim: number;
  readonly obsMean: Float32Array;
  readonly obsInvStd: Float32Array;
  readonly layers: readonly TinyMlpLayerSpec[];
  private readonly bufA: Float32Array;
  private readonly bufB: Float32Array;
  readonly weightBytes: number;

  constructor(spec: TinyMlpSpec) {
    this.obsDim = spec.obsDim;
    this.actionDim = spec.actionDim;
    this.obsMean = spec.obsMean ? new Float32Array(spec.obsMean) : new Float32Array(spec.obsDim);
    this.obsInvStd = spec.obsInvStd
      ? new Float32Array(spec.obsInvStd)
      : new Float32Array(spec.obsDim).fill(1);
    this.layers = spec.layers;

    let maxWidth = Math.max(spec.obsDim, spec.actionDim);
    let bytes = (this.obsMean.length + this.obsInvStd.length) * 4;
    for (const l of spec.layers) {
      if (l.outDim > maxWidth) maxWidth = l.outDim;
      bytes += (l.weights.length + l.biases.length) * 4;
    }
    this.weightBytes = bytes;
    this.bufA = new Float32Array(maxWidth);
    this.bufB = new Float32Array(maxWidth);
  }

  /** Deterministic, zero-allocation forward pass: `obs -> outAction`. */
  forward(obs: Float32Array, outAction: Float32Array): Float32Array {
    if (this.layers.length === 0) {
      outAction.fill(0, 0, Math.min(this.actionDim, outAction.length));
      return outAction;
    }
    let cur = this.bufA;
    let nxt = this.bufB;
    const nObs = this.obsDim;
    for (let i = 0; i < nObs; i++) {
      cur[i] = (obs[i] - this.obsMean[i]) * this.obsInvStd[i];
    }

    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li];
      const inDim = layer.inDim;
      const outDim = layer.outDim;
      const W = layer.weights;
      const b = layer.biases;
      const act = layer.activation;
      const dst = li === this.layers.length - 1 ? outAction : nxt;

      for (let o = 0; o < outDim; o++) {
        let sum = b[o];
        const rowOff = o * inDim;
        for (let k = 0; k < inDim; k++) {
          sum += W[rowOff + k] * cur[k];
        }
        if (act === 'tanh') dst[o] = Math.tanh(sum);
        else if (act === 'relu') dst[o] = sum > 0 ? sum : 0;
        else dst[o] = sum;
      }

      const tmp = cur;
      cur = nxt;
      nxt = tmp;
    }
    return outAction;
  }

  /** Serialize the policy into a compact binary `Uint8Array` (magic `FMLP`, v1). */
  serialize(): Uint8Array {
    // Header: 4 magic + 4 version + 4 obsDim + 4 actionDim + 4 numLayers = 20 bytes
    // Per layer meta: 12 bytes (inDim, outDim, actCode)
    const headerBytes = 20 + this.layers.length * 12;
    const totalBytes = headerBytes + this.weightBytes;
    const buf = new ArrayBuffer(totalBytes);
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    // 'FMLP'
    u8[0] = 70; u8[1] = 77; u8[2] = 76; u8[3] = 80;
    dv.setUint32(4, 1, true);
    dv.setUint32(8, this.obsDim, true);
    dv.setUint32(12, this.actionDim, true);
    dv.setUint32(16, this.layers.length, true);

    let off = 20;
    for (const l of this.layers) {
      dv.setUint32(off, l.inDim, true);
      dv.setUint32(off + 4, l.outDim, true);
      dv.setUint32(off + 8, l.activation === 'tanh' ? 1 : l.activation === 'relu' ? 2 : 0, true);
      off += 12;
    }

    const writeF32 = (arr: Float32Array) => {
      for (let i = 0; i < arr.length; i++) {
        dv.setFloat32(off, arr[i], true);
        off += 4;
      }
    };
    writeF32(this.obsMean);
    writeF32(this.obsInvStd);
    for (const l of this.layers) {
      writeF32(l.weights);
      writeF32(l.biases);
    }
    return u8;
  }

  /** Deserialize a policy produced by `serialize()`. */
  static deserialize(bytes: Uint8Array): TinyMlpPolicy {
    if (bytes.byteLength < 20) {
      throw new Error('TinyMlpPolicy.deserialize: buffer too small for header');
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes[0] !== 70 || bytes[1] !== 77 || bytes[2] !== 76 || bytes[3] !== 80) {
      throw new Error('TinyMlpPolicy.deserialize: invalid magic header');
    }
    const version = dv.getUint32(4, true);
    if (version !== 1) {
      throw new Error(`TinyMlpPolicy.deserialize: unsupported version ${version}`);
    }
    const obsDim = dv.getUint32(8, true);
    const actionDim = dv.getUint32(12, true);
    const numLayers = dv.getUint32(16, true);
    const headerBytes = 20 + numLayers * 12;
    if (bytes.byteLength < headerBytes) {
      throw new Error('TinyMlpPolicy.deserialize: buffer truncated in layer metadata');
    }
    let off = 20;
    const meta: { inDim: number; outDim: number; activation: MlpActivation | 'linear' }[] = [];
    let weightFloats = obsDim * 2;
    for (let i = 0; i < numLayers; i++) {
      const inDim = dv.getUint32(off, true);
      const outDim = dv.getUint32(off + 4, true);
      const code = dv.getUint32(off + 8, true);
      if (inDim === 0 || outDim === 0) {
        throw new Error(`TinyMlpPolicy.deserialize: layer ${i} has zero dimension`);
      }
      if (code > 2) {
        throw new Error(`TinyMlpPolicy.deserialize: layer ${i} has unknown activation code ${code}`);
      }
      const expectedIn = i === 0 ? obsDim : meta[i - 1].outDim;
      if (inDim !== expectedIn) {
        throw new Error(`TinyMlpPolicy.deserialize: layer ${i} inDim (${inDim}) does not match expected (${expectedIn})`);
      }
      const activation: MlpActivation | 'linear' = code === 1 ? 'tanh' : code === 2 ? 'relu' : 'linear';
      meta.push({ inDim, outDim, activation });
      weightFloats += outDim * inDim + outDim;
      off += 12;
    }
    if (numLayers > 0 && meta[numLayers - 1].outDim !== actionDim) {
      throw new Error(
        `TinyMlpPolicy.deserialize: final layer outDim (${meta[numLayers - 1].outDim}) does not match actionDim (${actionDim})`,
      );
    }
    const expectedBytes = headerBytes + weightFloats * 4;
    if (bytes.byteLength < expectedBytes) {
      throw new Error(
        `TinyMlpPolicy.deserialize: buffer truncated (${bytes.byteLength} < ${expectedBytes} bytes)`,
      );
    }
    const readF32 = (len: number) => {
      const out = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        out[i] = dv.getFloat32(off, true);
        off += 4;
      }
      return out;
    };
    const obsMean = readF32(obsDim);
    const obsInvStd = readF32(obsDim);
    const layers: TinyMlpLayerSpec[] = meta.map((m) => ({
      ...m,
      weights: readF32(m.outDim * m.inDim),
      biases: readF32(m.outDim),
    }));
    return new TinyMlpPolicy({ obsDim, actionDim, obsMean, obsInvStd, layers });
  }
}

/** Deterministic xorshift32 PRNG for reproducible weight initialization & distillation. */
function makePrng(seed: number): () => number {
  let s = seed | 0 || 1337;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0x100000000) * 2 - 1;
  };
}

export interface DistillOptions {
  hiddenDim?: number;
  epochs?: number;
  learningRate?: number;
  seed?: number;
}

/**
 * Deterministic offline teacher-to-student distillation for a compact 2-layer `tanh` MLP
 * (`obsDim -> hiddenDim -> actionDim`), using backprop with momentum. Zero external dependencies.
 */
export function distillMlpPolicy(
  samples: readonly { readonly obs: Float32Array; readonly action: Float32Array }[],
  obsDim: number,
  actionDim: number,
  opts: DistillOptions = {},
): { policy: TinyMlpPolicy; initialMse: number; finalMse: number } {
  const hiddenDim = opts.hiddenDim ?? 24;
  const epochs = opts.epochs ?? 120;
  const lr = opts.learningRate ?? 0.04;
  const rand = makePrng(opts.seed ?? 42);

  // Compute input normalization
  const mean = new Float32Array(obsDim);
  const invStd = new Float32Array(obsDim).fill(1);
  if (samples.length > 0) {
    for (const s of samples) for (let i = 0; i < obsDim; i++) mean[i] += s.obs[i];
    for (let i = 0; i < obsDim; i++) mean[i] /= samples.length;
    const varAcc = new Float32Array(obsDim);
    for (const s of samples) {
      for (let i = 0; i < obsDim; i++) {
        const d = s.obs[i] - mean[i];
        varAcc[i] += d * d;
      }
    }
    for (let i = 0; i < obsDim; i++) {
      const std = Math.sqrt(varAcc[i] / samples.length);
      invStd[i] = std > 1e-4 ? 1 / std : 1;
    }
  }

  // Xavier initialization
  const w1 = new Float32Array(hiddenDim * obsDim);
  const b1 = new Float32Array(hiddenDim);
  const w2 = new Float32Array(actionDim * hiddenDim);
  const b2 = new Float32Array(actionDim);
  const s1 = Math.sqrt(2 / (obsDim + hiddenDim));
  const s2 = Math.sqrt(2 / (hiddenDim + actionDim));
  for (let i = 0; i < w1.length; i++) w1[i] = rand() * s1;
  for (let i = 0; i < w2.length; i++) w2[i] = rand() * s2;

  const gw1 = new Float32Array(w1.length);
  const gb1 = new Float32Array(b1.length);
  const gw2 = new Float32Array(w2.length);
  const gb2 = new Float32Array(b2.length);
  const mw1 = new Float32Array(w1.length);
  const mb1 = new Float32Array(b1.length);
  const mw2 = new Float32Array(w2.length);
  const mb2 = new Float32Array(b2.length);

  const xNorm = new Float32Array(obsDim);
  const hAct = new Float32Array(hiddenDim);
  const yPred = new Float32Array(actionDim);
  const dOut = new Float32Array(actionDim);
  const dHid = new Float32Array(hiddenDim);

  const evalMse = (): number => {
    if (samples.length === 0) return 0;
    let err = 0;
    for (const s of samples) {
      for (let i = 0; i < obsDim; i++) xNorm[i] = (s.obs[i] - mean[i]) * invStd[i];
      for (let h = 0; h < hiddenDim; h++) {
        let sum = b1[h];
        const off = h * obsDim;
        for (let i = 0; i < obsDim; i++) sum += w1[off + i] * xNorm[i];
        hAct[h] = Math.tanh(sum);
      }
      for (let o = 0; o < actionDim; o++) {
        let sum = b2[o];
        const off = o * hiddenDim;
        for (let h = 0; h < hiddenDim; h++) sum += w2[off + h] * hAct[h];
        const d = sum - s.action[o];
        err += d * d;
      }
    }
    return err / (samples.length * actionDim);
  };

  const initialMse = evalMse();
  const invN = samples.length > 0 ? 1 / samples.length : 1;
  const beta = 0.85;

  for (let ep = 0; ep < epochs; ep++) {
    gw1.fill(0); gb1.fill(0); gw2.fill(0); gb2.fill(0);

    for (const s of samples) {
      for (let i = 0; i < obsDim; i++) xNorm[i] = (s.obs[i] - mean[i]) * invStd[i];
      for (let h = 0; h < hiddenDim; h++) {
        let sum = b1[h];
        const off = h * obsDim;
        for (let i = 0; i < obsDim; i++) sum += w1[off + i] * xNorm[i];
        hAct[h] = Math.tanh(sum);
      }
      for (let o = 0; o < actionDim; o++) {
        let sum = b2[o];
        const off = o * hiddenDim;
        for (let h = 0; h < hiddenDim; h++) sum += w2[off + h] * hAct[h];
        yPred[o] = sum;
        dOut[o] = (2 * (sum - s.action[o])) * invN;
        gb2[o] += dOut[o];
        for (let h = 0; h < hiddenDim; h++) gw2[off + h] += dOut[o] * hAct[h];
      }
      for (let h = 0; h < hiddenDim; h++) {
        let g = 0;
        for (let o = 0; o < actionDim; o++) g += w2[o * hiddenDim + h] * dOut[o];
        const dtanh = 1 - hAct[h] * hAct[h];
        dHid[h] = g * dtanh;
        gb1[h] += dHid[h];
        const off = h * obsDim;
        for (let i = 0; i < obsDim; i++) gw1[off + i] += dHid[h] * xNorm[i];
      }
    }

    for (let i = 0; i < w1.length; i++) { mw1[i] = beta * mw1[i] + gw1[i]; w1[i] -= lr * mw1[i]; }
    for (let i = 0; i < b1.length; i++) { mb1[i] = beta * mb1[i] + gb1[i]; b1[i] -= lr * mb1[i]; }
    for (let i = 0; i < w2.length; i++) { mw2[i] = beta * mw2[i] + gw2[i]; w2[i] -= lr * mw2[i]; }
    for (let i = 0; i < b2.length; i++) { mb2[i] = beta * mb2[i] + gb2[i]; b2[i] -= lr * mb2[i]; }
  }

  const finalMse = evalMse();
  const policy = new TinyMlpPolicy({
    obsDim,
    actionDim,
    obsMean: mean,
    obsInvStd: invStd,
    layers: [
      { inDim: obsDim, outDim: hiddenDim, activation: 'tanh', weights: w1, biases: b1 },
      { inDim: hiddenDim, outDim: actionDim, activation: 'linear', weights: w2, biases: b2 },
    ],
  });
  return { policy, initialMse, finalMse };
}

export type AcrobaticManeuver = 'diveRoll' | 'vault' | 'spinRecovery';

export interface LearnedStyleParams {
  /** Athletic extension / snap [0..1]. Default `0.7`. */
  athleticism: number;
  /** Ball-tuck tightness during rolls/spins [0..1]. Default `0.75`. */
  tuck: number;
  /** Playback tempo multiplier [0.6..1.5]. Default `1.0`. */
  speed: number;
}

export const DEFAULT_LEARNED_STYLE: LearnedStyleParams = {
  athleticism: 0.7,
  tuck: 0.75,
  speed: 1.0,
};

/**
 * Ye & Liu (2010)-style motion manifold with a hand-authored basis:
 * evaluates nominal 14-joint Euler pose targets `q(phi, style)` for acrobatic maneuvers
 * (`diveRoll`, `vault`, `spinRecovery`) with smooth phase interpolation.
 */
export class LatentMotionManifold {
  /** Write 14 joint Euler triplets `[rx, ry, rz]` into `outAngles` (length 42). */
  evaluate(maneuver: AcrobaticManeuver, phase: number, style: LearnedStyleParams, outAngles: Float32Array): void {
    outAngles.fill(0);
    const p = THREE.MathUtils.clamp(phase, 0, 1);
    const ath = THREE.MathUtils.clamp(style.athleticism, 0, 1);
    const tuck = THREE.MathUtils.clamp(style.tuck, 0, 1);

    const setJ = (j: number, rx: number, ry: number, rz: number) => {
      const o = j * 3;
      outAngles[o] = rx;
      outAngles[o + 1] = ry;
      outAngles[o + 2] = rz;
    };

    if (maneuver === 'diveRoll') {
      // Phase 0..0.28: forward dive reach -> 0.28..0.72: shoulder tuck roll -> 0.72..1.0: crouched rise
      const diveW = Math.sin(THREE.MathUtils.clamp(p / 0.3, 0, 1) * Math.PI);
      const tuckW = Math.sin(THREE.MathUtils.clamp((p - 0.22) / 0.54, 0, 1) * Math.PI);
      const riseW = THREE.MathUtils.smoothstep(p, 0.7, 1.0);

      const spinePitch = (0.35 * diveW + (0.68 + 0.25 * tuck) * tuckW) * (1 - 0.75 * riseW);
      const shoulderRoll = 0.28 * tuckW;
      setJ(J.SPINE, spinePitch * 0.55, 0, shoulderRoll * 0.5);
      setJ(J.CHEST, spinePitch * 0.55, 0.18 * tuckW, shoulderRoll * 0.5);
      setJ(J.NECK, 0.32 * tuckW, -0.15 * tuckW, 0);
      setJ(J.HEAD, 0.38 * tuckW, 0, 0);

      // Arms reach forward on dive, wrap across chest on tuck, spread for balance on rise
      const armFwd = -(1.55 + 0.35 * ath) * diveW - 0.85 * tuckW - 0.25 * riseW;
      setJ(J.SHOULDER_L, armFwd, 0, 0.25 * riseW - 0.35 * tuckW);
      setJ(J.SHOULDER_R, armFwd, 0, -0.25 * riseW + 0.35 * tuckW);
      const elbowBend = -0.35 * diveW - (1.45 + 0.35 * tuck) * tuckW - 0.3 * riseW;
      setJ(J.ELBOW_L, elbowBend, 0, 0);
      setJ(J.ELBOW_R, elbowBend, 0, 0);

      // Legs extend on dive, pull tight to chest on tuck, plant in crouch on rise
      const hipBend = 0.35 * diveW - (1.25 + 0.4 * tuck) * tuckW - 0.45 * (1 - riseW) * THREE.MathUtils.smoothstep(p, 0.55, 0.85);
      const kneeBend = 0.25 * diveW + (1.65 + 0.4 * tuck) * tuckW + 0.55 * Math.sin(riseW * Math.PI);
      setJ(J.HIP_L, hipBend, 0, 0.06);
      setJ(J.HIP_R, hipBend, 0, -0.06);
      setJ(J.KNEE_L, kneeBend, 0, 0);
      setJ(J.KNEE_R, kneeBend, 0, 0);
      setJ(J.ANKLE_L, -0.25 * tuckW, 0, 0);
      setJ(J.ANKLE_R, -0.25 * tuckW, 0, 0);
    } else if (maneuver === 'vault') {
      // Phase 0..0.3: approach & right-hand plant -> 0.3..0.72: lateral leg sweep over obstacle -> 0.72..1.0: landing
      const plantW = Math.sin(THREE.MathUtils.clamp(p / 0.55, 0, 1) * Math.PI);
      const sweepW = Math.sin(THREE.MathUtils.clamp((p - 0.18) / 0.62, 0, 1) * Math.PI);
      const landW = THREE.MathUtils.smoothstep(p, 0.72, 1.0);

      setJ(J.SPINE, 0.28 * plantW, 0.25 * sweepW, -0.32 * sweepW);
      setJ(J.CHEST, 0.22 * plantW, 0.2 * sweepW, -0.24 * sweepW);
      setJ(J.HEAD, -0.18 * plantW, -0.2 * sweepW, 0.15 * sweepW);

      // Right arm plants down onto obstacle; left arm counter-swings high
      setJ(J.SHOULDER_R, -1.15 * plantW, 0, -0.35 * plantW);
      setJ(J.ELBOW_R, -0.22 * plantW, 0, 0);
      setJ(J.SHOULDER_L, -0.55 * sweepW - 0.35 * ath * sweepW, 0, 0.85 * sweepW);
      setJ(J.ELBOW_L, -0.75 * sweepW, 0, 0);

      // Legs tuck & kick sideways to clear obstacle, then open to land
      const legKick = -(0.95 + 0.4 * ath) * sweepW;
      const sideKick = (0.45 + 0.35 * ath) * sweepW;
      setJ(J.HIP_L, legKick, 0, sideKick);
      setJ(J.HIP_R, legKick * 0.85, 0, sideKick * 0.75);
      setJ(J.KNEE_L, (1.1 + 0.45 * tuck) * sweepW + 0.45 * Math.sin(landW * Math.PI), 0, 0);
      setJ(J.KNEE_R, (1.25 + 0.45 * tuck) * sweepW + 0.45 * Math.sin(landW * Math.PI), 0, 0);
    } else {
      // 'spinRecovery': aerial tuck + twist unwind + wide-stance landing
      const airW = Math.sin(THREE.MathUtils.clamp(p / 0.72, 0, 1) * Math.PI);
      const landW = THREE.MathUtils.smoothstep(p, 0.68, 1.0);

      setJ(J.SPINE, 0.25 * airW, 0.35 * airW * (1 - landW), 0);
      setJ(J.CHEST, 0.25 * airW, -0.35 * airW * (1 - landW), 0);
      setJ(J.HEAD, 0.18 * airW, 0, 0);
      setJ(J.SHOULDER_L, -0.65 * airW, 0, 0.75 * landW + 0.2 * ath);
      setJ(J.SHOULDER_R, -0.65 * airW, 0, -0.75 * landW - 0.2 * ath);
      setJ(J.ELBOW_L, -(1.1 + 0.4 * tuck) * airW - 0.35 * landW, 0, 0);
      setJ(J.ELBOW_R, -(1.1 + 0.4 * tuck) * airW - 0.35 * landW, 0, 0);
      setJ(J.HIP_L, -0.75 * airW - 0.3 * landW, 0, 0.18 * landW);
      setJ(J.HIP_R, -0.55 * airW - 0.3 * landW, 0, -0.18 * landW);
      setJ(J.KNEE_L, (1.2 + 0.35 * tuck) * airW + 0.5 * landW, 0, 0);
      setJ(J.KNEE_R, (1.0 + 0.35 * tuck) * airW + 0.5 * landW, 0, 0);
    }
  }
}

/** Observation dimension for the built-in residual stabilization MLP policy. */
export const LEARNED_OBS_DIM = 12;
/** Action dimension: 14 joints × 3 residual axis-angle corrections = 42. */
export const LEARNED_ACTION_DIM = J.COUNT * 3;

/**
 * Build a compact, deterministic residual feedback MLP (`12 -> 24 -> 42`, ~`5.5 KB` serialized)
 * distilled from an analytical momentum-stabilizing teacher so it runs in `< 0.03 ms` with zero
 * external weight downloads.
 */
export function buildDefaultResidualPolicy(seed = 770): TinyMlpPolicy {
  const rand = makePrng(seed);
  const samples: { obs: Float32Array; action: Float32Array }[] = [];
  // Teacher: maps (phaseSin, phaseCos, upX, upY, upZ, vx, vy, vz, wx, wy, wz, athleticism)
  // to bounded stabilizing residual corrections on spine/chest/head/shoulders/hips.
  for (let i = 0; i < 160; i++) {
    const obs = new Float32Array(LEARNED_OBS_DIM);
    const phi = rand() * Math.PI;
    obs[0] = Math.sin(phi);
    obs[1] = Math.cos(phi);
    obs[2] = rand() * 0.6; // local up X (lean)
    // Cover inverted poses too (diveRoll takes localUp.y down to -1)
    obs[3] = rand(); // local up Y in [-1, 1]
    obs[4] = rand() * 0.6; // local up Z (pitch)
    obs[5] = rand() * 3.0; // vx
    obs[6] = rand() * 3.0; // vy
    obs[7] = rand() * 3.0; // vz
    obs[8] = rand() * 4.0; // wx
    // wy covers the spinRecovery launch (5.5–8 rad/s yaw) so the network sees those inputs in training
    obs[9] = rand() * 9.0; // wy
    obs[10] = rand() * 4.0; // wz
    obs[11] = 0.5 + rand() * 0.5; // athleticism

    const act = new Float32Array(LEARNED_ACTION_DIM);
    const gain = 0.14 * obs[11];
    // Counter-pitch & counter-roll torso and arms against angular velocity & tilt
    act[J.SPINE * 3 + 0] = THREE.MathUtils.clamp(-obs[4] * 0.25 - obs[8] * 0.04, -0.22, 0.22);
    act[J.SPINE * 3 + 2] = THREE.MathUtils.clamp(obs[2] * 0.25 - obs[10] * 0.04, -0.22, 0.22);
    act[J.CHEST * 3 + 0] = act[J.SPINE * 3 + 0] * 0.75;
    act[J.CHEST * 3 + 2] = act[J.SPINE * 3 + 2] * 0.75;
    // Head stabilization toward horizon
    act[J.HEAD * 3 + 0] = THREE.MathUtils.clamp(-obs[4] * 0.3, -0.25, 0.25);
    // Arm counter-momentum windmill residual
    act[J.SHOULDER_L * 3 + 0] = THREE.MathUtils.clamp(-obs[8] * gain, -0.25, 0.25);
    act[J.SHOULDER_R * 3 + 0] = THREE.MathUtils.clamp(obs[8] * gain, -0.25, 0.25);
    act[J.SHOULDER_L * 3 + 2] = THREE.MathUtils.clamp(obs[10] * gain, -0.25, 0.25);
    act[J.SHOULDER_R * 3 + 2] = THREE.MathUtils.clamp(-obs[10] * gain, -0.25, 0.25);
    // Landing knee absorption when descending
    const desc = Math.max(0, -obs[6]) * 0.08;
    act[J.KNEE_L * 3 + 0] = THREE.MathUtils.clamp(desc, 0, 0.25);
    act[J.KNEE_R * 3 + 0] = THREE.MathUtils.clamp(desc, 0, 0.25);
    samples.push({ obs, action: act });
  }

  return distillMlpPolicy(samples, LEARNED_OBS_DIM, LEARNED_ACTION_DIM, {
    hiddenDim: 24,
    epochs: 90,
    learningRate: 0.045,
    seed,
  }).policy;
}

const defaultPolicyCache = new Map<number, TinyMlpPolicy>();

/**
 * Shared, lazily built `buildDefaultResidualPolicy(seed)` instance. Distillation runs once per seed
 * instead of once per tracker. Safe to share: `forward()` is synchronous and only reuses its own
 * scratch buffers within a call.
 */
export function getDefaultResidualPolicy(seed = 770): TinyMlpPolicy {
  let policy = defaultPolicyCache.get(seed);
  if (!policy) {
    policy = buildDefaultResidualPolicy(seed);
    defaultPolicyCache.set(seed, policy);
  }
  return policy;
}

export interface LearnedTrackerTelemetry {
  active: boolean;
  maneuver: AcrobaticManeuver;
  phase: number;
  inferenceMs: number;
  weightBytes: number;
  done: boolean;
}

/** Dedicated XPBD pin slot for vault hand-plant (leaves 0–1 for grab and 3 for the inspector). */
const VAULT_PIN_SLOT = 2;
/** Max distance from the right hand to `pinTarget` before the vault pin can latch (m). */
const VAULT_LATCH_REACH = 0.65;
/** Hard clamp on MLP residual Euler corrections (rad) to prevent OOD blowups. */
const MAX_RESIDUAL_RAD = 0.45;

/**
 * Phase 4 controller: executes acrobatic transitions (`diveRoll`, `vault`, `spinRecovery`)
 * on `ArticulatedHumanoid` by fusing a Ye & Liu `LatentMotionManifold` with a `TinyMlpPolicy`
 * residual feedback stabilizer.
 */
export class DmsLearnedTracker {
  /**
   * Fixed-step clock: `step(dt)` runs whole 1/60 s steps so a maneuver plays out the same at any frame rate
   * (`clock.fixedStep = 0` steps by `dt`). Pose with `rig.poseHumanoidRig(bones, clock.alpha)` between steps.
   */
  readonly clock = new FixedStepClock();
  readonly manifold = new LatentMotionManifold();
  readonly policy: TinyMlpPolicy;
  readonly style: LearnedStyleParams;

  private active = false;
  private maneuver: AcrobaticManeuver = 'diveRoll';
  private phase = 0;
  private duration = 0.95;
  private lastInferMs = 0;
  private readonly obs = new Float32Array(LEARNED_OBS_DIM);
  private readonly manifoldAngles = new Float32Array(LEARNED_ACTION_DIM);
  private readonly residualAngles = new Float32Array(LEARNED_ACTION_DIM);
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly qInv = new THREE.Quaternion();
  private readonly pinTarget = new THREE.Vector3();
  private hasVaultPin = false;
  /** The vault hand-plant latches at most once per maneuver, so a grip broken by overload stays broken. */
  private vaultPinLatched = false;
  private sensors?: ArticulatedSensors;

  constructor(policy?: TinyMlpPolicy, style?: Partial<LearnedStyleParams>) {
    this.policy = policy ?? getDefaultResidualPolicy();
    this.style = { ...DEFAULT_LEARNED_STYLE, ...style };
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Start an acrobatic maneuver with an initial physical launch impulse matching the maneuver. */
  start(
    rig: ArticulatedHumanoid,
    maneuver: AcrobaticManeuver,
    headingYaw = 0,
    vaultAnchor?: THREE.Vector3,
  ): void {
    this.active = true;
    this.maneuver = maneuver;
    this.phase = 0;
    this.clock.reset();
    this.hasVaultPin = false;
    this.vaultPinLatched = false;
    rig.clearPin(VAULT_PIN_SLOT);

    const fx = Math.sin(headingYaw);
    const fz = Math.cos(headingYaw);
    const ath = THREE.MathUtils.clamp(this.style.athleticism, 0, 1);

    if (maneuver === 'diveRoll') {
      this.duration = 0.95;
      const fwd = 140 + 45 * ath;
      const up = 75 + 25 * ath;
      rig.applyImpulseAtBody(B.CHEST, this.v1.set(fx * fwd, up * 0.5, fz * fwd));
      rig.applyImpulseAtBody(B.PELVIS, this.v1.set(fx * (fwd * 0.7), up, fz * (fwd * 0.7)));
    } else if (maneuver === 'vault') {
      this.duration = 0.85;
      const fwd = 155 + 40 * ath;
      const up = 135 + 35 * ath;
      rig.applyImpulseAtBody(B.PELVIS, this.v1.set(fx * fwd, up, fz * fwd));
      rig.applyImpulseAtBody(B.CHEST, this.v1.set(fx * (fwd * 0.65), up * 0.65, fz * (fwd * 0.65)));
      if (vaultAnchor) {
        this.pinTarget.copy(vaultAnchor);
        this.hasVaultPin = true;
      }
    } else {
      this.duration = 0.8;
      const up = 150 + 40 * ath;
      rig.applyImpulseAtBody(B.PELVIS, this.v1.set(fx * 55, up, fz * 55));
      // Impart clean yaw spin momentum
      rig.bodies[B.PELVIS].angVel.y += 5.5 + 2.5 * ath;
      rig.bodies[B.CHEST].angVel.y += 5.5 + 2.5 * ath;
    }
  }

  stop(rig: ArticulatedHumanoid): void {
    this.active = false;
    this.hasVaultPin = false;
    this.vaultPinLatched = false;
    rig.clearPin(VAULT_PIN_SLOT);
  }

  /**
   * Advance by `dt` of frame time (whole fixed steps of manifold + MLP residual control + XPBD physics). Returns
   * `true` once the maneuver is complete.
   */
  step(rig: ArticulatedHumanoid, dt: number, env: ArticulatedEnvironment = {}): boolean {
    if (!this.active) return true;
    let done = false;
    this.clock.advance(dt, (h) => (done = this.simulate(rig, h, env)));
    return done;
  }

  /** One fixed step. Returns `true` when the maneuver completes. */
  private simulate(rig: ArticulatedHumanoid, dt: number, env: ArticulatedEnvironment): boolean {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    const speed = THREE.MathUtils.clamp(this.style.speed, 0.5, 1.6);
    this.phase = Math.min(1, this.phase + (safeDt * speed) / this.duration);

    this.sensors = rig.computeSensors(this.sensors, env.heightAt);
    const pelvis = rig.bodies[B.PELVIS];

    // 1. Pack 12D local biomechanical observation
    this.qInv.copy(pelvis.quat).invert();
    const localUp = this.v1.set(0, 1, 0).applyQuaternion(this.qInv);
    const localVel = this.v2.copy(this.sensors.comVel).applyQuaternion(this.qInv);
    const phiRad = this.phase * Math.PI * 2;
    this.obs[0] = Math.sin(phiRad);
    this.obs[1] = Math.cos(phiRad);
    this.obs[2] = localUp.x;
    this.obs[3] = localUp.y;
    this.obs[4] = localUp.z;
    this.obs[5] = localVel.x;
    this.obs[6] = localVel.y;
    this.obs[7] = localVel.z;
    const localAngVel = this.v1.copy(pelvis.angVel).applyQuaternion(this.qInv);
    this.obs[8] = localAngVel.x;
    this.obs[9] = localAngVel.y;
    this.obs[10] = localAngVel.z;
    this.obs[11] = this.style.athleticism;

    // 2. Evaluate low-D manifold + TinyMlpPolicy residual stabilization (timed)
    this.manifold.evaluate(this.maneuver, this.phase, this.style, this.manifoldAngles);
    const t0 = performance.now();
    this.policy.forward(this.obs, this.residualAngles);
    this.lastInferMs = performance.now() - t0;

    // 3. Apply combined motor targets to all 14 joints (clamping residual for OOD safety)
    for (let i = 0; i < J.COUNT; i++) {
      const m = rig.motors[i];
      const o = i * 3;
      const rx = this.manifoldAngles[o] + THREE.MathUtils.clamp(this.residualAngles[o], -MAX_RESIDUAL_RAD, MAX_RESIDUAL_RAD);
      const ry = this.manifoldAngles[o + 1] + THREE.MathUtils.clamp(this.residualAngles[o + 1], -MAX_RESIDUAL_RAD, MAX_RESIDUAL_RAD);
      const rz = this.manifoldAngles[o + 2] + THREE.MathUtils.clamp(this.residualAngles[o + 2], -MAX_RESIDUAL_RAD, MAX_RESIDUAL_RAD);
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(rx, ry, rz, 'YXZ'));
      m.strength = 0.68;
      m.damping = 0.42;
    }

    // 4. Vault hand-plant pin during contact window [0.14..0.52] (only latches within reach)
    if (this.maneuver === 'vault' && this.hasVaultPin) {
      if (this.phase >= 0.14 && this.phase <= 0.52) {
        if (!this.vaultPinLatched) {
          const armR = rig.bodies[B.LOWER_ARM_R];
          const handAnchorY = -rig.dims.lowerArm * 0.55;
          const handWorld = this.v2.set(0, handAnchorY, 0).applyQuaternion(armR.quat).add(armR.pos);
          if (handWorld.distanceTo(this.pinTarget) <= VAULT_LATCH_REACH) {
            rig.setPin(VAULT_PIN_SLOT, B.LOWER_ARM_R, this.v1.set(0, handAnchorY, 0), this.pinTarget, 850, 0.0005, true);
            this.vaultPinLatched = true;
          }
        }
      } else if (this.vaultPinLatched) {
        rig.clearPin(VAULT_PIN_SLOT);
      }
    }

    // 5. Step XPBD physics
    rig.step(safeDt, env);

    const done = this.phase >= 1;
    if (done) {
      rig.clearPin(VAULT_PIN_SLOT);
      this.active = false;
    }
    return done;
  }

  getTelemetry(): LearnedTrackerTelemetry {
    return {
      active: this.active,
      maneuver: this.maneuver,
      phase: this.phase,
      inferenceMs: this.lastInferMs,
      weightBytes: this.policy.weightBytes,
      done: !this.active && this.phase >= 1,
    };
  }
}
