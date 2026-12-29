/**
 * Live GPU facial animation (Job 188):
 *   - Up to 8 simultaneous FACS expressions evaluated on the GPU from two small `128 × 416`
 *     RGBA16F data textures (`posDeltaTex` + `normDeltaTex`, ~0.85 MB total VRAM, 0 compiles!).
 *   - Shared TSL sampling helper drives BOTH `skinMaterial.ts` (positions + smooth normals)
 *     AND `fineHair.ts` (eyebrows, eyelashes & scalp roots stay glued to moving skin!).
 *   - Pure controller manages blinking (asymmetric L/R), smile, surprise, worry, squint,
 *     eye saccades, lid-follow, delayed head turn, breathing, and Job 187 expression wrinkles.
 *   - Zero voices, zero talking.
 */
import * as THREE from 'three/webgpu';
import { float, floor, mod, texture, uniform, vec2, vec3 } from 'three/tsl';
import type { MhrHeadModel } from './mhrHead';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export const EXPR_TEX_W = 128;
export const EXPR_SLOT_H = 52; // 128 * 52 = 6,656 >= 6,584 MHR verts
export const EXPR_MAX_SLOTS = 8;
export const EXPR_TEX_H = EXPR_SLOT_H * EXPR_MAX_SLOTS; // 416

export type LiveExpressionMood = 'neutral' | 'smile' | 'surprise' | 'worry' | 'squint';

/**
 * Target FACS expression weights (`<= 7` facial expressions + independent lid blink = `<= 8` active slots).
 * Intentionally asymmetric left vs right so faces feel genuinely alive.
 */
export const LIVE_EXPRESSION_PRESETS: Readonly<Record<LiveExpressionMood, Readonly<Record<string, number>>>> = {
  // Calm, approachable rest tonic (relaxed lids, soft friendly brows, mouth corners gently turned up).
  neutral: {
    lipCornerPuller_L: 0.34,
    lipCornerPuller_R: 0.32,
    cheekRaiser_L: 0.14,
    cheekRaiser_R: 0.12,
    outerBrowRaiser_L: 0.08,
    outerBrowRaiser_R: 0.08,
  },
  // Warm, natural real smile revealing ivory upper teeth cleanly with raised cheeks!
  smile: {
    lipCornerPuller_L: 0.88,
    lipCornerPuller_R: 0.86,
    cheekRaiser_L: 0.62,
    cheekRaiser_R: 0.60,
    jawDrop: 0.28,
    upperLipRaiser_L: 0.46,
    upperLipRaiser_R: 0.44,
    lowerLipDepressor_L: 0.22,
  },
  surprise: {
    innerBrowRaiser_L: 0.90,
    innerBrowRaiser_R: 0.80,
    outerBrowRaiser_L: 0.86,
    outerBrowRaiser_R: 0.74,
    upperLidRaiser_L: 0.72,
    upperLidRaiser_R: 0.64,
    jawDrop: 0.24,
  },
  worry: {
    innerBrowRaiser_L: 0.82,
    innerBrowRaiser_R: 0.68,
    browLowerer_L: 0.56,
    browLowerer_R: 0.46,
    lipCornerDepressor_L: 0.68,
    lipCornerDepressor_R: 0.54,
  },
  squint: {
    lidTightener_L: 0.66,
    lidTightener_R: 0.56,
    cheekRaiser_L: 0.54,
    cheekRaiser_R: 0.44,
    browLowerer_L: 0.62,
    browLowerer_R: 0.52,
  },
};

export interface GpuExpressionBankHandle {
  readonly posTex: THREE.DataTexture;
  readonly normTex: THREE.DataTexture;
  readonly uW0: N;
  readonly uW1: N;
  readonly slotNames: readonly (string | null)[];
  readonly vramBytes: number;
  /** Set weights for up to 8 named expressions smoothly (`0` compiles, CPU updates only changed slots!). */
  applyWeights(weights: Readonly<Record<string, number>>): void;
  /** Build shared TSL displacement + normal-delta nodes for a vertex index attribute (`0..6583`). */
  sampleAtVertex(vertIdxNode: N): { dPos: N; dNorm: N };
  dispose(): void;
}

/**
 * Creates a GPU 8-slot FACS delta bank for one identity's rest MHR head positions.
 * Uses precomputed vertex->triangle adjacency so swapping a slot computes smooth normal deltas
 * in ~0.2 ms CPU (0.00 ms when slots stay active!).
 */
export function createGpuExpressionBank(model: MhrHeadModel, restPositions: Float32Array): GpuExpressionBankHandle {
  const vn = model.vertexCount;
  const faces = model.getFaces();

  // Compute rest unit vertex normals & sparse vertex->face adjacency once at load.
  const restN = new Float32Array(vn * 3);
  const adjCount = new Uint16Array(vn);
  const faceN = new Float32Array((faces.length / 3) * 3);
  for (let f = 0; f < faces.length; f += 3) {
    const a = faces[f], b = faces[f + 1], c = faces[f + 2];
    const ax = restPositions[a * 3], ay = restPositions[a * 3 + 1], az = restPositions[a * 3 + 2];
    const e1x = restPositions[b * 3] - ax, e1y = restPositions[b * 3 + 1] - ay, e1z = restPositions[b * 3 + 2] - az;
    const e2x = restPositions[c * 3] - ax, e2y = restPositions[c * 3 + 1] - ay, e2z = restPositions[c * 3 + 2] - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const fi = f / 3;
    faceN[fi * 3] = nx; faceN[fi * 3 + 1] = ny; faceN[fi * 3 + 2] = nz;
    restN[a * 3] += nx; restN[a * 3 + 1] += ny; restN[a * 3 + 2] += nz;
    restN[b * 3] += nx; restN[b * 3 + 1] += ny; restN[b * 3 + 2] += nz;
    restN[c * 3] += nx; restN[c * 3 + 1] += ny; restN[c * 3 + 2] += nz;
    adjCount[a]++; adjCount[b]++; adjCount[c]++;
  }
  const adjOff = new Uint32Array(vn + 1);
  for (let v = 0; v < vn; v++) adjOff[v + 1] = adjOff[v] + adjCount[v];
  const adjFaces = new Uint32Array(adjOff[vn]);
  const cursor = adjOff.slice(0, vn);
  for (let f = 0; f < faces.length; f += 3) {
    const fi = f / 3;
    adjFaces[cursor[faces[f]]++] = fi;
    adjFaces[cursor[faces[f + 1]]++] = fi;
    adjFaces[cursor[faces[f + 2]]++] = fi;
  }
  // Keep raw unnormalized area-weighted rest normals length for accurate normal-delta scaling.
  const restLen = new Float32Array(vn);
  for (let v = 0; v < vn; v++) {
    restLen[v] = Math.hypot(restN[v * 3], restN[v * 3 + 1], restN[v * 3 + 2]) || 1e-6;
  }

  const totalTexels = EXPR_TEX_W * EXPR_TEX_H;
  const posHalf = new Uint16Array(totalTexels * 4);
  const normHalf = new Uint16Array(totalTexels * 4);

  const posTex = new THREE.DataTexture(posHalf, EXPR_TEX_W, EXPR_TEX_H, THREE.RGBAFormat, THREE.HalfFloatType);
  posTex.colorSpace = THREE.NoColorSpace;
  posTex.minFilter = THREE.NearestFilter;
  posTex.magFilter = THREE.NearestFilter;
  posTex.wrapS = THREE.ClampToEdgeWrapping;
  posTex.wrapT = THREE.ClampToEdgeWrapping;
  posTex.generateMipmaps = false;
  posTex.needsUpdate = true;

  const normTex = new THREE.DataTexture(normHalf, EXPR_TEX_W, EXPR_TEX_H, THREE.RGBAFormat, THREE.HalfFloatType);
  normTex.colorSpace = THREE.NoColorSpace;
  normTex.minFilter = THREE.NearestFilter;
  normTex.magFilter = THREE.NearestFilter;
  normTex.wrapS = THREE.ClampToEdgeWrapping;
  normTex.wrapT = THREE.ClampToEdgeWrapping;
  normTex.generateMipmaps = false;
  normTex.needsUpdate = true;

  const slotNames: (string | null)[] = new Array(EXPR_MAX_SLOTS).fill(null);
  const slotWeights = new Float32Array(EXPR_MAX_SLOTS);
  const uW0: N = uniform(new THREE.Vector4(0, 0, 0, 0));
  const uW1: N = uniform(new THREE.Vector4(0, 0, 0, 0));

  const touchedVerts = new Uint8Array(vn);
  const touchedFaces = new Uint8Array(faces.length / 3);
  const tmpPos = restPositions.slice();
  const dNormAcc = new Float32Array(vn * 3);

  function uploadSlot(slot: number, exprName: string | null): void {
    slotNames[slot] = exprName;
    const baseRow = slot * EXPR_SLOT_H;
    const slotStartTexel = baseRow * EXPR_TEX_W * 4;
    const slotEndTexel = (baseRow + EXPR_SLOT_H) * EXPR_TEX_W * 4;
    posHalf.fill(0, slotStartTexel, slotEndTexel);
    normHalf.fill(0, slotStartTexel, slotEndTexel);

    if (exprName) {
      const sparse = model.getExpressionDeltaMeters(exprName);
      if (sparse) {
        const affectedVerts: number[] = [];
        const affectedFaces: number[] = [];
        for (let i = 0; i < sparse.indices.length; i++) {
          const vi = sparse.indices[i];
          const dx = sparse.deltas[i * 3];
          const dy = sparse.deltas[i * 3 + 1];
          const dz = sparse.deltas[i * 3 + 2];
          tmpPos[vi * 3] = restPositions[vi * 3] + dx;
          tmpPos[vi * 3 + 1] = restPositions[vi * 3 + 1] + dy;
          tmpPos[vi * 3 + 2] = restPositions[vi * 3 + 2] + dz;
          touchedVerts[vi] = 1;
          affectedVerts.push(vi);

          const x = vi & 127;
          const y = baseRow + (vi >> 7);
          const o = (y * EXPR_TEX_W + x) * 4;
          posHalf[o] = THREE.DataUtils.toHalfFloat(dx);
          posHalf[o + 1] = THREE.DataUtils.toHalfFloat(dy);
          posHalf[o + 2] = THREE.DataUtils.toHalfFloat(dz);

          for (let ai = adjOff[vi]; ai < adjOff[vi + 1]; ai++) {
            const fi = adjFaces[ai];
            if (!touchedFaces[fi]) { touchedFaces[fi] = 1; affectedFaces.push(fi); }
          }
        }
        // Accumulate smooth vertex normal deltas strictly over affected faces!
        for (let k = 0; k < affectedFaces.length; k++) {
          const fi = affectedFaces[k];
          const f3 = fi * 3;
          const a = faces[f3], b = faces[f3 + 1], c = faces[f3 + 2];
          const ax = tmpPos[a * 3], ay = tmpPos[a * 3 + 1], az = tmpPos[a * 3 + 2];
          const e1x = tmpPos[b * 3] - ax, e1y = tmpPos[b * 3 + 1] - ay, e1z = tmpPos[b * 3 + 2] - az;
          const e2x = tmpPos[c * 3] - ax, e2y = tmpPos[c * 3 + 1] - ay, e2z = tmpPos[c * 3 + 2] - az;
          const dnx = (e1y * e2z - e1z * e2y) - faceN[f3];
          const dny = (e1z * e2x - e1x * e2z) - faceN[f3 + 1];
          const dnz = (e1x * e2y - e1y * e2x) - faceN[f3 + 2];
          for (const vi of [a, b, c]) {
            if (!touchedVerts[vi]) { touchedVerts[vi] = 2; affectedVerts.push(vi); }
            dNormAcc[vi * 3] += dnx;
            dNormAcc[vi * 3 + 1] += dny;
            dNormAcc[vi * 3 + 2] += dnz;
          }
          touchedFaces[fi] = 0;
        }
        for (let k = 0; k < affectedVerts.length; k++) {
          const vi = affectedVerts[k];
          const inv = 1 / restLen[vi];
          const x = vi & 127;
          const y = baseRow + (vi >> 7);
          const o = (y * EXPR_TEX_W + x) * 4;
          normHalf[o] = THREE.DataUtils.toHalfFloat(dNormAcc[vi * 3] * inv);
          normHalf[o + 1] = THREE.DataUtils.toHalfFloat(dNormAcc[vi * 3 + 1] * inv);
          normHalf[o + 2] = THREE.DataUtils.toHalfFloat(dNormAcc[vi * 3 + 2] * inv);
          dNormAcc[vi * 3] = 0; dNormAcc[vi * 3 + 1] = 0; dNormAcc[vi * 3 + 2] = 0;
          if (touchedVerts[vi] === 1) {
            tmpPos[vi * 3] = restPositions[vi * 3];
            tmpPos[vi * 3 + 1] = restPositions[vi * 3 + 1];
            tmpPos[vi * 3 + 2] = restPositions[vi * 3 + 2];
          }
          touchedVerts[vi] = 0;
        }
      }
    }
    posTex.needsUpdate = true;
    normTex.needsUpdate = true;
  }

  function applyWeights(weights: Readonly<Record<string, number>>): void {
    // Keep up to 8 strongest nonzero expressions active on GPU, zeroing stale slots cleanly.
    const active = Object.entries(weights)
      .filter(([, w]) => w > 0.001)
      .sort((a, b) => b[1] - a[1])
      .slice(0, EXPR_MAX_SLOTS);
    const want = new Map(active);

    for (let s = 0; s < EXPR_MAX_SLOTS; s++) {
      const name = slotNames[s];
      if (name && want.has(name)) {
        slotWeights[s] = want.get(name)!;
        want.delete(name);
      } else {
        slotWeights[s] = 0;
      }
    }
    for (const [name, w] of want) {
      let free = slotNames.indexOf(null);
      if (free < 0) free = slotWeights.findIndex((sw) => sw === 0);
      if (free < 0) break;
      uploadSlot(free, name);
      slotWeights[free] = w;
    }
    uW0.value.set(slotWeights[0], slotWeights[1], slotWeights[2], slotWeights[3]);
    uW1.value.set(slotWeights[4], slotWeights[5], slotWeights[6], slotWeights[7]);
  }

  function sampleAtVertex(vertIdxNode: N): { dPos: N; dNorm: N } {
    const col = mod(vertIdxNode, float(EXPR_TEX_W)).add(0.5).div(EXPR_TEX_W);
    const rowInSlot = floor(vertIdxNode.div(float(EXPR_TEX_W)));
    let dPos: N = vec3(0.0, 0.0, 0.0);
    let dNorm: N = vec3(0.0, 0.0, 0.0);
    for (let s = 0; s < EXPR_MAX_SLOTS; s++) {
      const v = rowInSlot.add(s * EXPR_SLOT_H + 0.5).div(EXPR_TEX_H);
      const uv = vec2(col, v);
      const w = s === 0 ? uW0.x : s === 1 ? uW0.y : s === 2 ? uW0.z : s === 3 ? uW0.w
        : s === 4 ? uW1.x : s === 5 ? uW1.y : s === 6 ? uW1.z : uW1.w;
      dPos = dPos.add(texture(posTex, uv).xyz.mul(w));
      dNorm = dNorm.add(texture(normTex, uv).xyz.mul(w));
    }
    return { dPos, dNorm };
  }

  return {
    posTex,
    normTex,
    uW0,
    uW1,
    slotNames,
    vramBytes: posHalf.byteLength + normHalf.byteLength,
    applyWeights,
    sampleAtVertex,
    dispose() {
      posTex.dispose();
      normTex.dispose();
    },
  };
}

/** Smooth living facial state: asymmetric expressions, blinking, saccades, lid-follow, delayed head turn & breathing. */
export interface LiveFaceFrame {
  readonly weights: Record<string, number>;
  readonly smileWrinkle: number;
  readonly browRaiseWrinkle: number;
  readonly eyeYaw: number;
  readonly eyePitch: number;
  readonly headLagYaw: number;
  readonly headLagPitch: number;
  readonly breathChestPitch: number;
  readonly breathShoulderLift: number;
}

export class LiveFaceController {
  private mood: LiveExpressionMood = 'neutral';
  private curW = new Map<string, number>();
  private time = 0;
  private nextBlinkAt = 2.1;
  private blinkStart = -10;
  private blinkDur = 0.24;
  private blinkLagR = 0.024;
  private nextSaccadeAt = 0.8;
  private sacYaw = 0;
  private sacPitch = 0;
  private eyeYaw = 0;
  private eyePitch = 0;
  private headYaw = 0;
  private headPitch = 0;
  private seed: number;
  private forcedWeight: number | null = null;

  constructor(seed = 1) {
    this.seed = seed;
    this.nextBlinkAt = 1.6 + (seed % 5) * 0.45;
  }

  private rand(n: number): number {
    const x = Math.sin(n * 127.1 + this.seed * 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  setMood(mood: LiveExpressionMood, forcedStrength: number | null = null): void {
    this.mood = mood;
    this.forcedWeight = forcedStrength;
  }

  getMood(): LiveExpressionMood {
    return this.mood;
  }

  /** Force an explicit blink phase (`0..1`) for deterministic film-strip captures. */
  setTime(tSec: number): void {
    this.time = tSec;
  }

  step(dt: number, targetYaw = 0, targetPitch = 0, explicitBlink = -1): LiveFaceFrame {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.time += safeDt;

    // 1. Spontaneous blinking (asymmetric L vs R timing!).
    let blinkL = 0;
    let blinkR = 0;
    if (explicitBlink >= 0) {
      blinkL = Math.max(0, Math.min(1, explicitBlink));
      blinkR = Math.max(0, Math.min(1, explicitBlink * 0.94));
    } else {
      if (this.time >= this.nextBlinkAt && this.time > this.blinkStart + this.blinkDur + 0.25) {
        this.blinkStart = this.time;
        this.blinkDur = 0.22 + this.rand(this.time * 3.1) * 0.08;
        this.blinkLagR = 0.015 + this.rand(this.time * 7.3) * 0.022;
        this.nextBlinkAt = this.time + 2.6 + this.rand(this.time * 5.7) * 3.2;
      }
      const bEnv = (el: number): number => {
        if (el < 0 || el > this.blinkDur) return 0;
        const closeT = this.blinkDur * 0.36;
        if (el < closeT) return Math.sin((el / closeT) * (Math.PI * 0.5));
        return Math.max(0, Math.cos(((el - closeT) / (this.blinkDur - closeT)) * (Math.PI * 0.5)));
      };
      blinkL = bEnv(this.time - this.blinkStart);
      blinkR = bEnv(this.time - this.blinkStart - this.blinkLagR);
    }

    // 2. Quick tiny eye saccades (`±1.8°` yaw, `±1.1°` pitch every `0.45–1.5 s`).
    if (this.time >= this.nextSaccadeAt) {
      this.sacYaw = (this.rand(this.time * 11.3) * 2 - 1) * 0.032;
      this.sacPitch = (this.rand(this.time * 17.9) * 2 - 1) * 0.020;
      this.nextSaccadeAt = this.time + 0.45 + this.rand(this.time * 23.1) * 1.15;
    }
    const wantEyeYaw = Math.max(-0.42, Math.min(0.42, targetYaw + this.sacYaw));
    const wantEyePitch = Math.max(-0.26, Math.min(0.26, targetPitch + this.sacPitch));
    const kEye = safeDt === 0 ? 0 : Math.min(1, safeDt * 18); // rapid saccade snap (hold still when dt=0)
    this.eyeYaw += (wantEyeYaw - this.eyeYaw) * kEye;
    this.eyePitch += (wantEyePitch - this.eyePitch) * kEye;

    // 3. Head follows gaze target slightly later (`tau ≈ 0.28 s` exponential lag; hold still when dt=0!).
    const kHead = safeDt === 0 ? 0 : Math.min(1, safeDt * 3.6);
    this.headYaw += (targetYaw - this.headYaw) * kHead;
    this.headPitch += (targetPitch - this.headPitch) * kHead;

    // Relative eye angle inside the orbit (clamped softly).
    const relEyeYaw = Math.max(-0.36, Math.min(0.36, this.eyeYaw - this.headYaw * 0.72));
    const relEyePitch = Math.max(-0.22, Math.min(0.22, this.eyePitch - this.headPitch * 0.72));

    // 4. Lids follow vertical gaze!
    const lidDown = Math.max(0, -relEyePitch * 1.15);
    const lidUp = Math.max(0, relEyePitch * 1.25);

    // 5. Smooth soft blend of active preset expressions (asymmetric L/R + alive breathing micro-motion).
    const preset = LIVE_EXPRESSION_PRESETS[this.mood];
    const breathWave = 0.5 + 0.5 * Math.sin(this.time * (Math.PI * 2 * 0.26) + this.seed * 1.3);
    const scale = this.forcedWeight !== null ? this.forcedWeight : (0.78 + 0.22 * breathWave);
    const targetMap = new Map<string, number>();
    for (const [k, v] of Object.entries(preset)) {
      targetMap.set(k, Math.max(0, Math.min(1, v * scale)));
    }
    // During a smile, keep eyes warm and relaxed without triggering wide-eyed upperLidRaiser.
    if (this.mood === 'smile') {
      targetMap.delete('innerBrowRaiser_L');
      targetMap.delete('innerBrowRaiser_R');
      targetMap.delete('outerBrowRaiser_L');
      targetMap.delete('outerBrowRaiser_R');
      targetMap.delete('upperLidRaiser_L');
      targetMap.delete('upperLidRaiser_R');
    }
    if (this.mood !== 'surprise') {
      targetMap.set('eyesClosed_L', Math.max(targetMap.get('eyesClosed_L') ?? 0, Math.min(1, blinkL + lidDown * 0.65)));
      targetMap.set('eyesClosed_R', Math.max(targetMap.get('eyesClosed_R') ?? 0, Math.min(1, blinkR + lidDown * 0.60)));
    } else if (lidUp > 0.02) {
      targetMap.set('upperLidRaiser_L', Math.min(1, (targetMap.get('upperLidRaiser_L') ?? 0) + lidUp * 0.3));
      targetMap.set('upperLidRaiser_R', Math.min(1, (targetMap.get('upperLidRaiser_R') ?? 0) + lidUp * 0.25));
    }

    const kExpr = safeDt === 0 ? 1 : Math.min(1, safeDt * 7.5);
    const weights: Record<string, number> = {};
    const keys = new Set([...this.curW.keys(), ...targetMap.keys()]);
    for (const k of keys) {
      const prev = this.curW.get(k) ?? 0;
      const goal = targetMap.get(k) ?? 0;
      const next = prev + (goal - prev) * kExpr;
      if (next > 0.002) {
        this.curW.set(k, next);
        weights[k] = next;
      } else {
        this.curW.delete(k);
      }
    }

    const smileWrinkle = Math.max(
      weights.lipCornerPuller_L ?? 0,
      weights.cheekRaiser_L ?? 0,
      weights.lidTightener_L ?? 0,
    );
    const browRaiseWrinkle = Math.max(
      weights.innerBrowRaiser_L ?? 0,
      weights.outerBrowRaiser_L ?? 0,
      (weights.browLowerer_L ?? 0) * 0.65,
    );

    return {
      weights,
      smileWrinkle,
      browRaiseWrinkle,
      eyeYaw: relEyeYaw,
      eyePitch: relEyePitch,
      headLagYaw: this.headYaw,
      headLagPitch: this.headPitch,
      breathChestPitch: (breathWave - 0.5) * 0.024,
      breathShoulderLift: (breathWave - 0.5) * 0.005,
    };
  }
}
