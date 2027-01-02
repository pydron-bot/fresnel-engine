/**
 * Keyframe tracks as evenly spaced samples (`bakeTrack`): any time is found by a division, without searching for keys
 * and without garbage. `CharacterBatch` and `Animator` both play these.
 */
import * as THREE from 'three';

export const BAKE_FPS = 30;
const MAX_STEP_ANGLE = (10 * Math.PI) / 180;

export interface BakedTrack {
  readonly dim: number;
  readonly frames: number;
  readonly step: number;
  readonly values: Float32Array;
}

function maxStepCos(v: Float32Array): number {
  let worst = 1;
  for (let i = 4; i < v.length; i += 4) {
    const d = Math.abs(v[i] * v[i - 4] + v[i + 1] * v[i - 3] + v[i + 2] * v[i - 2] + v[i + 3] * v[i - 1]);
    if (d < worst) worst = d;
  }
  return worst;
}

/** Whether the keys lie evenly over the whole clip already. */
export function evenKeys(t: THREE.KeyframeTrack, duration: number): boolean {
  const k = t.times;
  const n = k.length;
  if (n < 2 || t.getInterpolation() !== THREE.InterpolateLinear || k[0] !== 0 || Math.abs(k[n - 1] - duration) > 1e-5) {
    return false;
  }
  const gap = duration / (n - 1);
  for (let i = 1; i < n; i++) {
    if (Math.abs(k[i] - i * gap) > 1e-5) return false;
  }
  return true;
}

export function bakeTrack(t: THREE.KeyframeTrack, duration: number, dim: number): BakedTrack {
  const sampler = (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
  let frames = evenKeys(t, duration) ? t.times.length : Math.max(2, Math.ceil(duration * BAKE_FPS) + 1);
  let step = 0;
  let values: Float32Array;
  for (let tries = 0; ; tries++) {
    step = duration / (frames - 1);
    values = new Float32Array(frames * dim);
    for (let f = 0; f < frames; f++) {
      const v = sampler.evaluate(Math.min(duration, f * step)) as unknown as ArrayLike<number>;
      for (let c = 0; c < dim; c++) values[f * dim + c] = v[c];
    }
    if (dim !== 4 || tries >= 4 || maxStepCos(values) >= Math.cos(MAX_STEP_ANGLE / 2)) break;
    frames = frames * 2 - 1;
  }
  for (let i = dim; i < values.length; i++) {
    if (Math.abs(values[i] - values[i % dim]) > 1e-6) return { dim, frames, step, values };
  }
  return { dim, frames: 1, step, values: values.slice(0, dim) };
}
