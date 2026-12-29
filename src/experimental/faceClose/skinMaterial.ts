/**
 * Physical skin material (`MeshPhysicalNodeMaterial` + TSL):
 *   - Two-layer Kubelka-Munk spectral LUT lookup (melanin, blood, oxygen) in `HalfFloatType`
 *   - Anatomical regional chromophore & sebum oil rules (pure functions of face mm — ZERO measured tables)
 *   - Seamless baked soft-minimum Voronoi cellular domes & real-mm pore pits (`kubbe.wgsl` concept),
 *     sampled via head-space triplanar mm coordinates (`aLocalMm`) — zero UV stretching and < 1.5 ms on P1000!
 *   - Pre-integrated Burley SSS curvature terminator + backlit thin-slab red transmission (`feat/subsurface`)
 *   - NO painted hairline, NO painted brow strokes, NO painted lash line — all real strand geometry!
 *
 * Adapted from EddizEge/nobody (`src/cizici/renk.ts`, `src/hucre/kubbe.wgsl`).
 * Copyright (c) 2026 Ediz Ege Mercan (MIT License; see LICENSE-nobody.txt).
 * Uses `pcg3d`-style integer hash (Jarzynski & Olano, JCGT 2020) and smooth-min cellular relief (Inigo Quilez, MIT).
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, cross, dot, exp, float, fwidth, length, log, max, min, mix,
  modelViewMatrix, modelWorldMatrix, mx_noise_float, normalLocal, normalView, normalWorld, normalize,
  positionLocal, positionView, positionWorld, pow, select,
  sign, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { FACE_AT, FACE_PART } from '../../assets/humanoid/face';
import { DETAIL_MAP_SPEC } from './skinDetail';
import type { GpuExpressionBankHandle } from './liveExpressions';
import { SKIN_LUT_SPEC, SKIN_TONE_PRESETS, bakeBurleySssLut, bakeSkinLut, type SkinToneId } from './skinLut';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface SkinResources {
  readonly lutTex: THREE.DataTexture;
  readonly sssLutTex: THREE.DataTexture;
  readonly cellTex: THREE.DataTexture;
  readonly neutralDetailTex: THREE.DataTexture;
  dispose(): void;
}

let cachedResources: SkinResources | null = null;

/** Hash integer cell `(ix, iy)` wrapped mod `period` into `[0, 1)^3` for perfectly tileable cellular domes. */
function hashCell2(ix: number, iy: number, period: number, seed: number): [number, number, number] {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let a = (Math.imul(x, 1664525) ^ Math.imul(y, 1013904223) ^ Math.imul(seed, 374761393)) >>> 0;
  let b = (Math.imul(y, 2246822519) ^ Math.imul(x, 3266489917) ^ Math.imul(seed + 17, 668265263)) >>> 0;
  a = Math.imul(a ^ (a >>> 15), 2246822519) >>> 0;
  b = Math.imul(b ^ (b >>> 13), 3266489917) >>> 0;
  const c = ((a ^ b) >>> 0) / 4294967296;
  return [(a >>> 8) / 16777216, (b >>> 8) / 16777216, c];
}

/**
 * Bake a seamless `256 × 256` RGBA8 cellular skin micro-relief tile (representing ~`9 × 9 mm` real skin!)
 * once on CPU in ~12 ms using the exact `kubbe.wgsl` soft-minimum Voronoi dome formula:
 *   - R: soft-min cellular dome height (subtle V-grooves, zero sharp reptile ridges)
 *   - G: real-mm pore pit mask
 *   - B: dome peak highlight mask (micro-glints on raised cell tops)
 */
function bakeCellularSkinTile(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const domePeriod = 14; // ~0.64 mm per cellular dome across 9 mm tile
  const porePeriod = 9; // ~1.0 mm average pore spacing
  const k = 11.5;

  for (let py = 0; py < size; py++) {
    const uy = py / size;
    for (let px = 0; px < size; px++) {
      const ux = px / size;

      // Soft-minimum Voronoi domes slightly elongated horizontally along Langer tension lines.
      const gx = ux * domePeriod;
      const gy = uy * domePeriod * 1.18;
      const pY = Math.round(domePeriod * 1.18);
      const ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = gx - ix, fy = gy - iy;
      let sw = 1e-6;
      let d1 = 9.0;
      let peakHash = 0.5;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [rx, ry, rz] = hashCell2(ix + dx, iy + dy, Math.max(domePeriod, pY), 91);
          // Wrap y cleanly across `pY`
          const wrappedRy = ((iy + dy) % pY + pY) % pY;
          const [rx2, ry2, rz2] = hashCell2(ix + dx, wrappedRy, domePeriod * 2, 91);
          const vx = dx + 0.14 + 0.72 * rx2 - fx;
          const vy = dy + 0.14 + 0.72 * ry2 - fy;
          const d2 = vx * vx + vy * vy;
          const w = Math.exp(-k * (d2 - 0.12 * rz2));
          sw += w;
          if (d2 < d1) { d1 = d2; peakHash = rx * 0.5 + rz * 0.5; void ry; }
        }
      }
      const dome = Math.max(0, Math.min(1, 0.78 + 1.4 * Math.log(sw) / k));

      // Sparser pore pits (~0.10–0.22 mm diameter).
      const pgx = ux * porePeriod, pgy = uy * porePeriod;
      const pix = Math.floor(pgx), piy = Math.floor(pgy);
      const pfx = pgx - pix, pfy = pgy - piy;
      let pd = 9.0, pr = 0.0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [rx, ry, rz] = hashCell2(pix + dx, piy + dy, porePeriod, 271);
          const vx = dx + 0.2 + 0.6 * rx - pfx;
          const vy = dy + 0.2 + 0.6 * ry - pfy;
          const dd = vx * vx + vy * vy;
          if (dd < pd) { pd = dd; pr = rz; }
        }
      }
      const poreRad = 0.12 + 0.14 * pr;
      const pit = pr > 0.30 ? Math.exp(-pd / (poreRad * poreRad)) : 0;

      const o = (py * size + px) * 4;
      data[o] = Math.round(dome * 255);
      data[o + 1] = Math.round(Math.min(1, pit) * 255);
      data[o + 2] = Math.round(Math.max(0, Math.min(1, dome * (0.72 + 0.28 * peakHash))) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Upload the shared `64 × 256` RGBA16F Kubelka-Munk skin LUT + `128 × 64` Burley SSS LUT + `256 × 256` cellular tile once. */
export function getSharedSkinResources(): SkinResources {
  if (cachedResources) return cachedResources;
  const km = bakeSkinLut();
  const half = new Uint16Array(km.data.length);
  for (let i = 0; i < km.data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(km.data[i]);
  const lutTex = new THREE.DataTexture(half, km.width, km.height, THREE.RGBAFormat, THREE.HalfFloatType);
  lutTex.colorSpace = THREE.NoColorSpace;
  lutTex.minFilter = THREE.LinearFilter;
  lutTex.magFilter = THREE.LinearFilter;
  lutTex.wrapS = THREE.ClampToEdgeWrapping;
  lutTex.wrapT = THREE.ClampToEdgeWrapping;
  lutTex.generateMipmaps = false;
  lutTex.needsUpdate = true;

  const sssData = bakeBurleySssLut(128, 64);
  const sssLutTex = new THREE.DataTexture(sssData, 128, 64, THREE.RGBAFormat);
  sssLutTex.colorSpace = THREE.NoColorSpace;
  sssLutTex.minFilter = THREE.LinearFilter;
  sssLutTex.magFilter = THREE.LinearFilter;
  sssLutTex.wrapS = THREE.ClampToEdgeWrapping;
  sssLutTex.wrapT = THREE.ClampToEdgeWrapping;
  sssLutTex.generateMipmaps = false;
  sssLutTex.needsUpdate = true;

  const cellTex = bakeCellularSkinTile(256);
  const neutralDetailTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, THREE.RGBAFormat);
  neutralDetailTex.colorSpace = THREE.NoColorSpace;
  neutralDetailTex.needsUpdate = true;

  cachedResources = {
    lutTex,
    sssLutTex,
    cellTex,
    neutralDetailTex,
    dispose() {
      lutTex.dispose();
      sssLutTex.dispose();
      cellTex.dispose();
      neutralDetailTex.dispose();
      cachedResources = null;
    },
  };
  return cachedResources;
}

/**
 * Sample the stacked 4-slice Kubelka-Munk LUT (`64 × 256`, bilinear inside slice + linear between oxygen slices).
 * Works identically on WebGPU and WebGL 2 without requiring `float32-filterable` or 3D textures.
 */
function sampleKmLutTsl(lutNode: N, mel: N, blood: N, oxy: N): N {
  const { melMin, melMax, bloodMin, bloodMax, oxyMin, oxyMax, oxygenSlices } = SKIN_LUT_SPEC;
  const u = clamp(log(max(mel, float(melMin)).div(melMin)).div(Math.log(melMax / melMin)), 0.008, 0.992);
  const v = clamp(log(max(blood, float(bloodMin)).div(bloodMin)).div(Math.log(bloodMax / bloodMin)), 0.008, 0.992);
  const w = clamp(oxy.sub(oxyMin).div(oxyMax - oxyMin), 0.0, 1.0).mul(oxygenSlices - 1);
  const s0 = min(float(oxygenSlices - 2), w.floor());
  const f = w.sub(s0);
  const sliceV = v.mul(62 / 64).add(1 / 64);
  const v0 = s0.add(sliceV).div(oxygenSlices);
  const v1 = s0.add(1.0).add(sliceV).div(oxygenSlices);
  const c0 = texture(lutNode, vec2(u, v0)).rgb;
  const c1 = texture(lutNode, vec2(u, v1)).rgb;
  return mix(c0, c1, f);
}

export interface CloseSkinMaterialHandle {
  readonly material: THREE.MeshPhysicalNodeMaterial;
  readonly bodyMaterial: THREE.MeshStandardNodeMaterial;
  setTone(tone: SkinToneId): void;
  setLight(dir: THREE.Vector3, color: THREE.ColorRepresentation): void;
  setReliefStrength(v: number): void;
  setOilStrength(v: number): void;
  setAge(age: number): void;
  setFreckles(v: number): void;
  setStubble(v: number): void;
  setMakeup(v: number): void;
  setDetailEnabled(on: boolean): void;
  setExpressionWrinkles(smile: number, browRaise: number): void;
  dispose(): void;
}

export interface CloseSkinMaterialOptions {
  readonly tone?: SkinToneId;
  readonly useCellularWgsl?: boolean;
  /** Use MHR LOD 1 vertex anatomical masks (`aRegion`: lip/ear/nostril/lid) and mm coordinates. */
  readonly useMhrRegions?: boolean;
  readonly lightDir?: THREE.Vector3;
  readonly lightColor?: THREE.ColorRepresentation;
  readonly topColor?: THREE.ColorRepresentation;
  /** Per-head baked RGBA8 skin detail texture (`skinDetail.ts`, 1024 High / 512 Phone). */
  readonly detailTex?: THREE.Texture;
  /** Age in years (`20..75`, default `28`). */
  readonly age?: number;
  /** Freckles strength (`0..1`, default `0.35`). */
  readonly freckles?: number;
  /** Male stubble shading (`0..1`, default `0`). */
  readonly stubble?: number;
  /** Subtle natural makeup strength (`0..1`, default `0.12` = barely visible lip/cheek warmth). */
  readonly makeup?: number;
  /** Toggle all Job 187 detail map/fuzz/stubble/handover features (`true` default). */
  readonly detailOn?: boolean;
  /** Optional smooth alpha cut below eye midpoint (mm) to tuck the head cleanly into a full body's neck. */
  readonly neckCutMm?: number;
  /** Optional cylindrical neck clip radius in X (mm) used when `neckCutMm` is set to strip MHR shoulder wings. */
  readonly neckRadiusMm?: number;
  /** Optional GPU 8-slot live FACS expression bank (`liveExpressions.ts`, Job 188). */
  readonly exprBank?: GpuExpressionBankHandle;
}

/**
 * Creates both the close-up head `MeshPhysicalNodeMaterial` and a matching Kubelka-Munk
 * neck/shoulders `MeshStandardNodeMaterial` so the head-to-neck seam vanishes cleanly.
 */
export function createCloseSkinMaterials(opts: CloseSkinMaterialOptions = {}): CloseSkinMaterialHandle {
  const res = getSharedSkinResources();
  const initTone = SKIN_TONE_PRESETS[opts.tone ?? 'brown'];

  const uMel = uniform(initTone.melanin);
  const uBlood = uniform(initTone.blood);
  const uOxy = uniform(initTone.oxygen);
  const uLipBlood = uniform(initTone.lipBlood);
  const uLipMelScale = uniform(initTone.lipMelaninScale);
  const uMfpMm = uniform(new THREE.Vector3(initTone.sssMfpMm[0], initTone.sssMfpMm[1], initTone.sssMfpMm[2]));
  const uLightDir: N = uniform((opts.lightDir ?? new THREE.Vector3(-0.55, 0.45, 0.7)).clone().normalize());
  const uLightColor: N = uniform(new THREE.Color(opts.lightColor ?? 0xfff5e8));
  const uReliefAmp = uniform(1.0);
  const uOilAmp = uniform(1.0);
  const uAge = uniform(Math.max(20, Math.min(75, opts.age ?? 28)));
  const uFreckles = uniform(Math.max(0, Math.min(1, opts.freckles ?? 0.35)));
  const uStubble = uniform(Math.max(0, Math.min(1, opts.stubble ?? 0)));
  const uMakeup = uniform(Math.max(0, Math.min(1, opts.makeup ?? 0.12)));
  const uDetailOn = uniform(opts.detailOn === false ? 0.0 : 1.0);
  const uExprSmile = uniform(0.0);
  const uExprBrowRaise = uniform(0.0);
  const uTopColor = uniform(new THREE.Color(opts.topColor ?? 0xd9d2c3));
  const detailTex = opts.detailTex ?? res.neutralDetailTex;

  const atMm: N = varying(attribute('aAtMm', 'vec2'));
  const localMm: N = varying(attribute('aLocalMm', 'vec3'));
  const partAttr: N = varying(attribute('aPart', 'vec2'));
  const thickAttr: N = varying(attribute('aThickness', 'float'));
  const isMhr = Boolean(opts.useMhrRegions);
  const regionAttr: N = isMhr ? varying(attribute('aRegion', 'vec4')) : vec4(0.0);

  const isPart = (k: number): N => float(1).sub(smoothstep(0.35, 0.5, abs(partAttr.x.sub(k))));
  const skinK = isMhr ? float(1.0) : isPart(FACE_PART.SKIN);
  const earK = isMhr ? regionAttr.y : isPart(FACE_PART.EAR);
  const rimK = isMhr ? regionAttr.w.mul(0.35) : isPart(FACE_PART.RIM);
  const teethK = isMhr ? float(0.0) : isPart(FACE_PART.TEETH);
  const mouthK = isMhr ? float(0.0) : isPart(FACE_PART.MOUTH);
  const isSkinAny = isMhr ? float(1.0) : clamp(skinK.add(earK).add(rimK), 0.0, 1.0);

  const ax = atMm.x;
  const ay = atMm.y;
  const u = abs(ax);
  const bell = (dx: N, dy: N, sx: number, sy: number): N => exp(float(dx).div(sx).pow2().add(float(dy).div(sy).pow2()).mul(-0.5));
  const fall = (hi: N, lo: N, v: N): N => float(1).sub(smoothstep(lo, hi, v));

  const isFront = fall(float(120), float(88), u);

  // Lips: MHR reads exact FACS vermilion mask (`aRegion.r`) sharpened delicately onto Cupid's bow (-68.0 mm parting seam!).
  const mx = u.div(FACE_AT.mouth.half);
  const mWide = max(float(1).sub(mx.mul(mx)), 0.0);
  const mDy = ay.sub(isMhr ? -68.0 : FACE_AT.mouth.y);
  const lipTop = mWide.sqrt().mul(5.8).add(bell(u.sub(5.6), 0, 4.2, 1.0).mul(1.8)).sub(bell(u, 0, 2.2, 1.0).mul(0.8));
  const lipLow = mWide.sqrt().mul(9.2);
  const procLipMask = fall(lipTop.add(1.2), lipTop.sub(1.2), mDy)
    .mul(smoothstep(lipLow.negate().sub(1.5), lipLow.negate().add(1.8), mDy))
    .mul(fall(1.00, 0.86, mx))
    .mul(skinK).mul(isFront).clamp(0.0, 1.0);
  // Exact MHR lip contour: midline parting seam at y=-68.0 mm, upper crest -61.2 mm, lower crest -76.0 mm.
  const mhrMx = u.div(24.0);
  const mhrMWide = max(float(1).sub(mhrMx.mul(mhrMx)), 0.0);
  const mhrTop = mhrMWide.sqrt().mul(8.2).add(bell(u.sub(5.0), 0, 3.8, 1.0).mul(1.6)).sub(bell(u, 0, 2.2, 1.0).mul(0.9));
  const mhrLow = mhrMWide.sqrt().mul(10.6);
  const mhrLipGeo = fall(mhrTop.add(1.4), mhrTop.sub(1.2), mDy)
    .mul(smoothstep(mhrLow.negate().sub(1.6), mhrLow.negate().add(1.8), mDy))
    .mul(fall(1.02, 0.84, mhrMx))
    .mul(isFront);
  const lipMask = isMhr
    ? clamp(mhrLipGeo.mul(0.78).add(regionAttr.x.mul(0.45).mul(mhrLipGeo)), 0.0, 1.0)
    : procLipMask;

  // Single combined RGBA8 detail map read (+1 texture read total on Phone, <= 2 budget!).
  const dAng = localMm.x.atan(localMm.z.sub(DETAIL_MAP_SPEC.zPivotMm));
  const dU = dAng.div(Math.PI * 2).add(0.5);
  const dV = clamp(localMm.y.sub(DETAIL_MAP_SPEC.yMinMm).div(DETAIL_MAP_SPEC.yMaxMm - DETAIL_MAP_SPEC.yMinMm), 0.002, 0.998);
  const detailTap = texture(detailTex, vec2(dU, dV));
  const dynLine = detailTap.r.sub(0.5).mul(2.0);
  const redShift = detailTap.g.sub(0.5).mul(2.0);
  const melSpot = detailTap.b.sub(0.5).mul(2.0);
  const staticRelief = detailTap.a.sub(0.5).mul(2.0);

  const ageT = clamp(uAge.sub(20.0).div(55.0), 0.0, 1.0);
  const isForeheadZone = smoothstep(14.0, 26.0, ay);
  const isSmileZone = smoothstep(-90.0, -70.0, ay).mul(float(1.0).sub(smoothstep(10.0, 22.0, ay)));
  const isNeckZone = float(1.0).sub(smoothstep(-122.0, -104.0, ay));
  const creaseMask = smoothstep(float(0.05), float(0.24), abs(dynLine));
  // Clearly legible age progression even at 1 m portrait distance (balanced, fresh on 25–38 adults!).
  const lineWeight = float(0.03)
    .add(ageT.mul(1.05))
    .add(uExprBrowRaise.mul(isForeheadZone).mul(0.55).mul(creaseMask))
    .add(uExprSmile.mul(isSmileZone).mul(0.62).mul(creaseMask))
    .add(ageT.mul(isNeckZone).mul(0.20));
  const activeDynH = dynLine.mul(lineWeight).mul(uDetailOn);
  const activeStaticH = staticRelief.mul(uDetailOn);

  // Subtle regional chromophore maps (cheeks, nose, ears, eyelids, freckles, veins, age mottling).
  const mottle: N = mx_noise_float(localMm.mul(0.075)).mul(0.55).add(mx_noise_float(localMm.mul(0.24)).mul(0.45));
  const cheekFlush = bell(u.sub(isMhr ? 39 : 36), ay.add(isMhr ? 28 : 16), 19, 14).mul(0.68);
  const noseFlush = isMhr
    ? regionAttr.z.mul(0.75).add(bell(u, ay.add(37), 12, 9).mul(0.65))
    : bell(u, ay.add(25), 11, 8).mul(0.82).add(bell(u.sub(11), ay.add(31), 6, 5).mul(0.48));
  const chinFlush = bell(u, ay.add(isMhr ? 95 : 90), 14, 9).mul(0.28);
  const underEyeCool = bell(u.sub(32), ay.add(isMhr ? 11 : -6), 13, 5.5).mul(isFront);
  const browWarm = bell(u.sub(28), ay.sub(isMhr ? 22 : 34), 17, 6).mul(0.18);
  const foreheadPale = bell(u, ay.sub(isMhr ? 56 : 66), 36, 22).mul(isFront);
  const lidTint = bell(u.sub(32), ay.sub(isMhr ? 2 : 16), 15, 7.0).mul(isFront);

  // Additive melanin freckles so fair skin shows crisp sun-freckles at 1 m while brown skin stays clean!
  const isMole = smoothstep(0.62, 0.86, melSpot);
  const frecklePos = max(melSpot, float(0.0));
  const freckleAmp = max(uFreckles.mul(1.65).add(ageT.mul(0.32)), isMole.mul(0.95)).mul(uDetailOn);
  const detailRed = redShift.mul(float(0.38).add(ageT.mul(0.54))).mul(uDetailOn);
  const detailMelAdd = frecklePos.mul(freckleAmp).mul(0.044).mul(float(1.0).sub(lipMask));
  const veinMask = max(redShift.negate(), float(0.0)).mul(uDetailOn);

  const regionalBloodBoost = cheekFlush.mul(float(1.0).add(uMakeup.mul(0.55)))
    .add(noseFlush.mul(1.05))
    .add(chinFlush)
    .add(browWarm)
    .add(earK.mul(0.78))
    .add(rimK.mul(1.2))
    .sub(foreheadPale.mul(0.14))
    .sub(underEyeCool.mul(0.32));
  const localBlood = mix(
    uBlood.mul(float(1.0).add(regionalBloodBoost.mul(0.65)).add(mottle.mul(0.13)).add(detailRed)).clamp(0.002, 0.145),
    uLipBlood,
    lipMask.mul(0.86),
  );
  const localMel = mix(
    uMel.mul(float(1.0).add(mottle.mul(0.14)).add(lidTint.mul(0.16)).sub(foreheadPale.mul(0.05))).add(detailMelAdd).clamp(0.005, 0.148),
    uMel.mul(uLipMelScale),
    lipMask.mul(0.82),
  );
  const localOxy = clamp(
    uOxy.add(cheekFlush.mul(0.08)).add(noseFlush.mul(0.05)).sub(underEyeCool.mul(0.15)).sub(veinMask.mul(0.26)).add(lipMask.mul(0.08)),
    0.26,
    0.94,
  );

  // Subtle ambient occlusion ONLY deep inside the crown (> 22 mm behind hairline).
  // Leaves 100% pure bare pored skin across the ENTIRE front hairline!
  const zShift = isMhr ? float(-16.0) : float(8.0);
  const hairZoneAz = abs(localMm.x).atan(max(localMm.z.add(zShift), float(-40.0))).mul(180 / Math.PI);
  const lineH = isMhr
    ? mix(
      mix(float(0.62), float(0.49), smoothstep(0.0, 52.0, hairZoneAz)),
      mix(float(0.08), float(-0.46), smoothstep(88.0, 175.0, hairZoneAz)),
      smoothstep(52.0, 88.0, hairZoneAz),
    )
    : mix(
      mix(float(0.58), float(0.47), smoothstep(0.0, 50.0, hairZoneAz)),
      mix(float(0.06), float(-0.46), smoothstep(86.0, 175.0, hairZoneAz)),
      smoothstep(50.0, 86.0, hairZoneAz),
    );
  const relH = isMhr ? localMm.y.sub(15.0).div(88.0) : localMm.y.div(118.0);
  const deepScalpAO = smoothstep(lineH.add(0.08), lineH.add(0.26), relH).mul(skinK).mul(isMhr ? 0.68 : 0.68);

  // Soft anatomical cavity occlusion (nostrils, lip parting line, soft eyelid crease).
  // NO painted lash line, NO painted brow strokes, NO painted hairline edge!
  const nostrilAO = isMhr
    ? fall(float(1.0), float(0.35), length(vec2(u.sub(7.4).div(3.6), ay.add(40.9).div(2.1)))).mul(isFront).mul(0.38)
    : fall(float(1.05), float(0.45), length(vec2(u.sub(6.8).div(3.4), ay.add(35.8).div(2.0)))).mul(isFront).mul(0.76);
  const mhrSmileLift = mhrMx.mul(mhrMx).mul(2.4);
  const lipPartAO = isMhr
    ? fall(float(1.15), float(0.0), abs(mDy.sub(mhrSmileLift))).mul(fall(float(0.95), float(0.55), mhrMx)).mul(isFront).mul(0.22)
    : fall(float(1.15), float(0.0), abs(mDy)).mul(fall(float(1.08), float(0.92), mx)).mul(isFront).mul(0.36);
  const eNorm = u.sub(FACE_AT.eye.x).div(FACE_AT.eye.half);
  const lidCreaseAO = isMhr
    ? bell(ay.sub(float(6.5).sub(eNorm.mul(eNorm).mul(1.8))), 0, 1.5, 1.0).mul(fall(float(1.1), float(0.75), abs(eNorm))).mul(isFront).mul(0.24)
    : bell(ay.sub(float(19.6).sub(eNorm.mul(eNorm).mul(1.5))), 0, 1.3, 1.0).mul(fall(float(1.12), float(0.78), abs(eNorm))).mul(isFront).mul(0.22);
  // Subtle analytical hair-mass & fringe shadow cast onto forehead, temples & upper cheeks (soft warm SSS penumbra!).
  const uHairShadow = uniform(isMhr ? 1.0 : 0.0);
  const shAz = abs(localMm.x).atan(max(localMm.z.add(zShift), float(-40.0))).mul(180 / Math.PI);
  const lightSide = max(float(0.0), dot(normalize(normalWorld), normalize(uLightDir).negate()));
  const lOffX = uLightDir.x.negate().mul(16.0);
  const lOffY = uLightDir.y.negate().mul(14.0);
  const shAzShift = abs(localMm.x.sub(lOffX)).atan(max(localMm.z.add(zShift), float(-40.0))).mul(180 / Math.PI);
  const shLine = isMhr
    ? mix(
      mix(float(0.50), float(0.36), smoothstep(0.0, 50.0, shAzShift)),
      mix(float(0.05), float(-0.48), smoothstep(86.0, 175.0, shAzShift)),
      smoothstep(50.0, 86.0, shAzShift),
    )
    : lineH;
  const shRelH = localMm.y.sub(15.0).add(lOffY).div(88.0);
  const hairlineShadow = smoothstep(shLine.sub(0.16), shLine.add(0.05), shRelH)
    .mul(float(1.0).sub(smoothstep(shLine.add(0.18), shLine.add(0.36), shRelH)))
    .mul(float(0.28).add(lightSide.mul(0.20)))
    .mul(smoothstep(0.0, 26.0, shAz.add(10.0)))
    .mul(uHairShadow);
  // Subtle drape shadow beneath ears & jaw-side hair when wearing long hair.
  const templeShadow = smoothstep(54.0, 84.0, abs(localMm.x))
    .mul(smoothstep(-85.0, 48.0, localMm.y))
    .mul(float(1.0).sub(smoothstep(48.0, 75.0, localMm.y)))
    .mul(0.18)
    .mul(uHairShadow);
  const hairFaceShade = clamp(hairlineShadow.add(templeShadow), 0.0, 0.44);

  const vertAO = isMhr ? float(1.0) : mix(float(1.0), partAttr.y.clamp(0.45, 1.0), 0.34);
  const baseAO = vertAO.mul(float(1.0).sub(nostrilAO)).mul(float(1.0).sub(lipPartAO)).mul(float(1.0).sub(lidCreaseAO)).mul(float(1.0).sub(deepScalpAO)).mul(float(1.0).sub(hairFaceShade));

  // Real-mm triplanar sampling of baked seamless cellular Voronoi dome + pore tile (ZERO UV stretch, < 1 ms!).
  const tileMm = float(opts.useCellularWgsl === false ? 14.0 : 9.0);
  const nAbs = abs(normalize(normalWorld));
  const triW = pow(nAbs, vec3(3.0));
  const triSum = max(triW.x.add(triW.y).add(triW.z), float(1e-4));
  const cXY = texture(res.cellTex, localMm.xy.div(tileMm)).rgb;
  const cZY = texture(res.cellTex, localMm.zy.div(tileMm)).rgb;
  const cXZ = texture(res.cellTex, localMm.xz.div(tileMm)).rgb;
  const cellMix = cXY.mul(triW.z).add(cZY.mul(triW.x)).add(cXZ.mul(triW.y)).div(triSum);

  const poreZone = isMhr
    ? clamp(
      bell(u, ay.add(37), 14, 11).mul(1.0)
        .add(bell(u.sub(25), ay.add(22), 16, 12).mul(0.65))
        .add(bell(u, ay.add(92), 15, 9).mul(0.30))
        .add(bell(u, ay.sub(48), 24, 14).mul(0.24))
        .mul(isFront)
        .mul(float(1.0).sub(lipMask)),
      0.015,
      1.0,
    )
    : clamp(
      bell(u, ay.add(25), 14, 11).mul(0.95)
        .add(bell(u.sub(24), ay.add(10), 17, 13).mul(0.62))
        .add(bell(u, ay.add(85), 15, 9).mul(0.28))
        .add(bell(u, ay.sub(58), 26, 14).mul(0.22))
        .mul(isFront)
        .mul(float(1.0).sub(lipMask)),
      0.015,
      1.0,
    );
  const mmFootprint = fwidth(localMm.x).add(fwidth(localMm.y)).add(fwidth(localMm.z));
  // Keep pores legible closer & wider, then HAND OVER unresolved variance into roughness (zero wax!).
  const detailFade = float(1.0).sub(smoothstep(0.65, 3.0, mmFootprint));
  const poreUnresolved = float(1.0).sub(detailFade);

  // Male stubble mask (shading only, zero strands, zero 1 m aliasing moire!).
  const mustache = bell(u, ay.add(52), 19, 6.5).mul(float(1.0).sub(lipMask));
  const chinBeard = bell(u, ay.add(91), 24, 15).mul(float(1.0).sub(lipMask));
  const jawBeard = smoothstep(14.0, 28.0, u)
    .mul(float(1.0).sub(smoothstep(60.0, 74.0, u)))
    .mul(smoothstep(-122.0, -96.0, ay))
    .mul(float(1.0).sub(smoothstep(-38.0, -18.0, ay)));
  const stubbleNeckFade = smoothstep(-132.0, -108.0, ay);
  const stubbleZone = clamp(mustache.add(chinBeard).add(jawBeard.mul(0.92)), 0.0, 1.0)
    .mul(stubbleNeckFade).mul(isFront).mul(uStubble).mul(uDetailOn);
  // High-frequency organic follicle stipple fades cleanly into even shadow pigment beyond 0.45 mm/px!
  const stubbleDetailFade = float(1.0).sub(smoothstep(0.32, 0.95, mmFootprint));
  const stubbleDot = sin(localMm.x.mul(7.3).add(staticRelief.mul(6.8)).add(cellMix.r.mul(4.2)))
    .mul(sin(localMm.y.mul(6.7).sub(staticRelief.mul(5.9)).add(cellMix.g.mul(3.5))))
    .mul(0.5).add(0.5);
  const stubbleFollicle = mix(float(0.38), smoothstep(0.28, 0.86, stubbleDot), stubbleDetailFade).mul(stubbleZone);

  const porePit: N = cellMix.g.mul(poreZone).mul(detailFade).toVar();
  const cellDome: N = cellMix.r.sub(0.5).mul(0.24).mul(detailFade);
  // Detail map supplies wrinkles, under-eye bags/hollows, Langer cheek crosshatch, and vertical lip lines!
  const cellHeight: N = cellDome
    .sub(porePit.mul(0.88))
    .add(activeDynH.mul(1.55))
    .add(activeStaticH.mul(0.28))
    .add(stubbleFollicle.mul(stubbleDetailFade).mul(0.24))
    .mul(uReliefAmp).toVar();
  const cellPeak: N = cellMix.b;

  // Spectral Kubelka-Munk color lookup + natural feathered lip pigment (plus subtle makeup slider!).
  const kmSkinRaw = sampleKmLutTsl(res.lutTex, localMel, localBlood, localOxy);
  const lipTint = mix(vec3(0.95, 0.80, 0.78), vec3(0.84, 0.48, 0.50), uMakeup);
  const kmSkinBase = mix(kmSkinRaw, kmSkinRaw.mul(lipTint), lipMask.mul(float(0.50).add(uMakeup.mul(0.32))));
  const underEyeLift = underEyeCool.mul(0.06).mul(float(1.0).sub(lipMask));
  const kmSkin = kmSkinBase.mul(float(1.0).add(underEyeLift));
  const penumbraTint = mix(vec3(1.0), vec3(1.04, 0.86, 0.78), hairFaceShade.mul(1.6));
  const lineAO = clamp(activeDynH.negate().mul(float(0.24).add(ageT.mul(0.18))), 0.0, 0.44);
  const veinTint = mix(vec3(1.0), vec3(0.80, 0.86, 0.96), clamp(veinMask.mul(float(0.75).add(ageT.mul(0.35))), 0.0, 0.48));
  const ageToneShift = mix(vec3(1.0), vec3(0.94, 0.91, 0.86), ageT.mul(0.65));
  const stubbleCol = kmSkin.mul(vec3(0.46, 0.44, 0.42)).add(vec3(0.015, 0.014, 0.014));
  const preStubble = kmSkin.mul(ageToneShift).mul(penumbraTint).mul(veinTint).mul(float(1.0).sub(porePit.mul(0.18)).sub(lineAO)).mul(baseAO);
  const skinBase = mix(preStubble, stubbleCol, clamp(stubbleZone.mul(0.18).add(stubbleFollicle.mul(0.46)), 0.0, 0.68));

  const teethCol = vec3(0.76, 0.72, 0.64).mul(partAttr.y.clamp(0.4, 1.0));
  const mouthCol = vec3(0.16, 0.025, 0.028).mul(partAttr.y.clamp(0.2, 1.0));
  const albedo = select(teethK.greaterThan(0.5), teethCol, select(mouthK.greaterThan(0.5), mouthCol, skinBase));

  // Soft matte skin: gentle sheen strictly on nose bridge & upper cheekbones (never damp/shiny!).
  const oilZone = isMhr
    ? clamp(
      bell(u, ay.sub(48), 22, 12).mul(0.22)
        .add(bell(u, ay.add(20), 5.5, 22).mul(0.82))
        .add(bell(u, ay.add(37), 7.0, 6.5).mul(0.76))
        .add(bell(u.sub(40), ay.add(20), 13, 8).mul(0.62))
        .mul(isFront).mul(uOilAmp),
      0.0,
      1.0,
    )
    : clamp(
      bell(u, ay.sub(58), 22, 12).mul(0.22)
        .add(bell(u, ay.add(10), 5.5, 20).mul(0.82))
        .add(bell(u, ay.add(25), 7.0, 6.5).mul(0.76))
        .add(bell(u.sub(36), ay.add(8), 13, 8).mul(0.60))
        .mul(isFront).mul(uOilAmp),
      0.0,
      1.0,
    );

  // Unresolved pores + macro relief + crease depth + stubble feed GGX roughness directly (matte dry skin!).
  const handoverRough = poreUnresolved.mul(poreZone.mul(0.20).add(0.06)).mul(uDetailOn);
  const macroRoughBreak = activeStaticH.mul(0.14).add(redShift.mul(0.06).mul(uDetailOn));
  const skinRough = clamp(
    float(0.70)
      .sub(oilZone.mul(0.21))
      .sub(lipMask.mul(0.18))
      .sub(cellPeak.mul(detailFade).mul(0.04))
      .add(porePit.mul(0.12))
      .add(handoverRough)
      .add(macroRoughBreak)
      .add(lineAO.mul(0.38))
      .add(stubbleZone.mul(0.14)),
    0.44,
    0.90,
  );
  const roughness = select(teethK.greaterThan(0.5), float(0.28), select(mouthK.greaterThan(0.5), float(0.68), skinRough));
  const clearcoat = clamp(oilZone.mul(0.055).add(lipMask.mul(0.12).mul(float(0.6).add(uMakeup.mul(0.8)))).mul(float(1.0).sub(poreUnresolved.mul(0.32))).mul(isSkinAny), 0.0, 0.22);
  const clearcoatRough = clamp(mix(0.46, 0.34, lipMask).sub(oilZone.mul(0.05)).add(handoverRough.mul(0.35)), 0.26, 0.68);

  // Optional GPU live FACS expression displacement & smooth deformed vertex normals (Job 188).
  // Evaluate strictly PER VERTEX via `varying()` (never interpolate `aVertIdx` across triangles!).
  const exprRes = isMhr && opts.exprBank ? opts.exprBank.sampleAtVertex(attribute('aVertIdx', 'float')) : null;
  const vExprLocalN: N = exprRes ? varying(normalize(normalLocal.add(exprRes.dNorm))) : null;
  const defViewN: N = vExprLocalN
    ? normalize(modelViewMatrix.mul(vec4(vExprLocalN, 0.0)).xyz)
    : normalView;
  const defWorldN: N = vExprLocalN
    ? normalize(modelWorldMatrix.mul(vec4(vExprLocalN, 0.0)).xyz)
    : normalWorld;

  // Screen-space derivative normal perturbation recalibrated for velvety real side-lit skin & crisp folds!
  const dx: N = positionView.dFdx();
  const dy: N = positionView.dFdy();
  const r1 = cross(dy, defViewN);
  const r2 = cross(defViewN, dx);
  const det = dot(dx, r1).toVar();
  const slope = r1.mul(cellHeight.dFdx()).add(r2.mul(cellHeight.dFdy())).mul(sign(det));
  const most = abs(det).add(1e-10);
  const rawTilt = slope.div(most).mul(mix(float(0.00024), float(0.00038), uDetailOn)).mul(isSkinAny);
  const tiltLen = length(rawTilt);
  const clampedTilt = rawTilt.div(max(tiltLen, float(1.0))).mul(min(tiltLen, float(0.40)));
  const bumpedNormal = normalize(defViewN.sub(clampedTilt));

  // Subsurface scattering: pre-integrated Burley curvature LUT + subtle backlit thin-slab glow.
  const Nn = normalize(defWorldN);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uLightDir);
  const ndl = dot(Nn, L);
  const ndv = clamp(dot(Nn, V), 0.0, 1.0);
  const mfpW = clamp(uMfpMm.mul(1 / 16.0), vec3(0.0), vec3(1.2));
  const curv = clamp(length(fwidth(Nn)).div(max(length(fwidth(positionWorld)), float(0.002))).mul(0.095), 0.08, 0.94);
  const sssLut = texture(res.sssLutTex, vec2(clamp(ndl.mul(0.5).add(0.5), 0.01, 0.99), curv)).rgb.div(2.4);
  const wrapSss = sssLut.mul(mfpW).mul(kmSkin).mul(0.82);

  const thinness = float(1.0).sub(clamp(thickAttr, 0.10, 1.0));
  const backDot = pow(max(dot(V, L.negate()), float(0.0001)), 3.2);
  const graze = pow(max(float(1.0).sub(ndv), float(0.0001)), 2.5);
  const wrapBack = smoothstep(-0.35, 0.85, ndl.negate());
  const transSss = mfpW.mul(pow(max(thinness, float(0.06)), 2.2)).mul(backDot.mul(1.15).add(graze.mul(0.14).mul(wrapBack))).mul(0.62);

  // Vellus peach-fuzz down on cheeks & jawline — visible ONLY against the light!
  const vellusZone = smoothstep(20.0, 38.0, u)
    .mul(smoothstep(-104.0, -78.0, ay))
    .mul(float(1.0).sub(smoothstep(10.0, 26.0, ay)))
    .mul(isFront).mul(isSkinAny).mul(float(1.0).sub(lipMask))
    .mul(float(1.0).sub(stubbleZone.mul(0.85)))
    .mul(float(0.65).add(abs(staticRelief).mul(0.35)))
    .mul(uDetailOn);
  const backlitRim = pow(max(float(1.0).sub(ndv), float(0.0001)), 3.0)
    .mul(pow(max(dot(V, L.negate()), float(0.0001)), 1.6))
    .mul(smoothstep(-0.18, 0.68, ndl.negate()));
  const fuzz = backlitRim.mul(vellusZone).mul(0.24).mul(uLightColor.mul(0.85).add(vec3(0.15)));
  const sssEmissive = clamp(uLightColor.mul(wrapSss.add(transSss)).mul(isSkinAny).add(fuzz), vec3(0.0), vec3(0.55));

  // Smooth curved bust fade edge (eliminates jagged raw triangle teeth on MHR bust bottom/shoulders).
  const bustCut = float(-218.0).add(pow(abs(localMm.x).div(220.0), float(2.0)).mul(48.0)).add(localMm.z.mul(-0.08));
  const bustKeep = isMhr ? float(1.0).sub(smoothstep(bustCut.sub(2.0), bustCut.add(1.0), localMm.y.negate())) : float(1.0);
  const material = new THREE.MeshPhysicalNodeMaterial();
  material.name = 'face-close-skin';
  if (exprRes) {
    material.positionNode = positionLocal.add(exprRes.dPos);
  }
  material.colorNode = vec4(albedo, 1.0);
  if (isMhr) {
    if (opts.neckCutMm !== undefined) {
      // Keep the entire head/jaw/chin intact while stripping wide trapezius shoulder wings
      // above the crew collar (start lateral clip at 112..126 mm, preserving front chin!).
      const cut = opts.neckCutMm;
      const neckRx = opts.neckRadiusMm ?? 64.0;
      const dropY = localMm.y.negate();
      const belowChin = smoothstep(float(108.0), float(124.0), dropY);
      const isRearOrSide = smoothstep(float(68.0), float(42.0), localMm.z);
      const belowJaw = belowChin.mul(isRearOrSide);
      const neckZCenter = mix(float(14.0), float(-4.0), clamp(dropY.sub(108.0).div(50.0), 0.0, 1.0));
      const neckDist = length(vec2(localMm.x.div(neckRx), localMm.z.sub(neckZCenter).div(74.0)));
      const radialKeep = mix(float(1.0), float(1.0).sub(smoothstep(0.90, 1.02, neckDist)), belowJaw);
      const bottomKeep = float(1.0).sub(smoothstep(float(cut - 8), float(cut + 2), dropY));
      material.opacityNode = bottomKeep.mul(radialKeep);
    } else {
      // Tuck raw bust bottom & outer deltoids strictly inside the tailored shirt (ZERO shoulder poke-through!).
      const dropY = localMm.y.negate();
      const underOuterShoulder = smoothstep(float(160.0), float(168.0), dropY)
        .mul(smoothstep(float(104.0), float(116.0), abs(localMm.x)));
      const bottomKeep = float(1.0).sub(smoothstep(float(232.0), float(244.0), dropY));
      material.opacityNode = bottomKeep.mul(float(1.0).sub(underOuterShoulder));
    }
    material.alphaTest = 0.5;
  }
  void bustKeep;
  material.roughnessNode = roughness;
  material.metalnessNode = float(0.0);
  material.ior = 1.44;
  material.clearcoatNode = clearcoat;
  material.clearcoatRoughnessNode = clearcoatRough;
  material.normalNode = bumpedNormal;
  material.emissiveNode = sssEmissive;
  material.side = THREE.DoubleSide;

  // Matching neck/shoulders body material so `MeasuredSkin` matches Kubelka-Munk skin seamlessly.
  const bodyRest: N = varying(attribute('rest', 'vec4'));
  const bodyColAttr: N = varying(attribute('color', 'vec3'));
  const clothMask = clamp(bodyRest.w, 0.0, 1.0);
  const bodyKm = sampleKmLutTsl(res.lutTex, uMel, uBlood, uOxy);
  const fabricWeave = mx_noise_float(bodyRest.xyz.mul(vec3(380, 60, 380))).add(mx_noise_float(bodyRest.xyz.mul(vec3(60, 380, 60)).add(7.0))).mul(0.05).mul(clothMask);
  const bodyColor = mix(bodyKm, mix(bodyColAttr, uTopColor, 0.85).mul(float(1.0).add(fabricWeave)), clothMask);
  const bodyMaterial = new THREE.MeshStandardNodeMaterial();
  bodyMaterial.name = 'face-close-body-match';
  bodyMaterial.colorNode = vec4(bodyColor, 1.0);
  bodyMaterial.roughnessNode = mix(float(0.60), float(0.92), clothMask);
  bodyMaterial.metalnessNode = float(0.0);
  bodyMaterial.emissiveNode = uLightColor.mul(mfpW).mul(bodyKm).mul(clamp(float(1.0).sub(clothMask), 0.0, 1.0)).mul(0.03);

  return {
    material,
    bodyMaterial,
    setTone(toneId: SkinToneId) {
      const p = SKIN_TONE_PRESETS[toneId];
      uMel.value = p.melanin;
      uBlood.value = p.blood;
      uOxy.value = p.oxygen;
      uLipBlood.value = p.lipBlood;
      uLipMelScale.value = p.lipMelaninScale;
      uMfpMm.value.set(p.sssMfpMm[0], p.sssMfpMm[1], p.sssMfpMm[2]);
    },
    setLight(dir: THREE.Vector3, color: THREE.ColorRepresentation) {
      uLightDir.value.copy(dir).normalize();
      uLightColor.value.set(color);
    },
    setReliefStrength(v: number) {
      uReliefAmp.value = v;
    },
    setOilStrength(v: number) {
      uOilAmp.value = v;
    },
    setAge(age: number) {
      uAge.value = Math.max(20, Math.min(75, age));
    },
    setFreckles(v: number) {
      uFreckles.value = Math.max(0, Math.min(1, v));
    },
    setStubble(v: number) {
      uStubble.value = Math.max(0, Math.min(1, v));
    },
    setMakeup(v: number) {
      uMakeup.value = Math.max(0, Math.min(1, v));
    },
    setDetailEnabled(on: boolean) {
      uDetailOn.value = on ? 1.0 : 0.0;
    },
    setExpressionWrinkles(smile: number, browRaise: number) {
      uExprSmile.value = Math.max(0, Math.min(1, smile));
      uExprBrowRaise.value = Math.max(0, Math.min(1, browRaise));
    },
    dispose() {
      material.dispose();
      bodyMaterial.dispose();
    },
  };
}
