/**
 * Fresnel Engine — car wear, damage and charring on TSL (`src/assets/carWear.ts`): 1:1 port of Original Curbside's
 * `CAR_WEAR_GLSL` (`curbside/src/render/vehicleBatch.ts`: `carNoise`, `carWear`, the `carDent` normal crumple), the
 * burnt shell (`aState.z` charred: matte soot, no decals, lights or wear) and the retroreflective livery of its car
 * shader, on `CarPartMaterial`s (traffic batches, single-draw hero cars).
 *
 * A car's wear input is a vec4 `(wear, damage, seed, charred)`: `wear` its age and grime (rolled per car,
 * `physics/vehicleDamage.ts` `carWear`: one in ten a rusting beater), `damage` the bodywork's knocks (`bodyworkDamage`,
 * from its health), `seed` per car (`wearSeed`), `charred` 1 once it has blown up. On paint (full) and trim (half):
 * road grime rising from the sills, dust on the roof, rust round the arches on the beaters (wear > 0.55), and with
 * damage scuffs and scratches down to primer plus dents (the normal crumpled by 3D noise) toward the bumpers.
 *
 * The original's `ubNoise` (a 256² hashed value-noise texture read with one bilinear tap) is ported with its texture.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  dot,
  float,
  floor,
  materialEmissive,
  materialMetalness,
  materialRoughness,
  fract,
  max,
  mix,
  normalize,
  normalView,
  normalWorldGeometry,
  positionGeometry,
  positionWorld,
  pow,
  select,
  smoothstep,
  step,
  texture,
  uniform,
  varying,
  attribute,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { isPart, PART, partKind } from './carShading';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The noise texture's size (the original's `NOISE_SIZE`). */
export const CAR_NOISE_SIZE = 256;

/** The original's hashed value-noise bytes (`shaderLib.ts` `makeNoiseTexture`), row-major. */
export function carNoiseBytes(): Uint8Array {
  const data = new Uint8Array(CAR_NOISE_SIZE * CAR_NOISE_SIZE);
  for (let y = 0; y < CAR_NOISE_SIZE; y++) {
    for (let x = 0; x < CAR_NOISE_SIZE; x++) {
      let state = (Math.imul(x + 1048576, 1597334677) ^ Math.imul(y + 1048576, 3812015801)) >>> 0;
      state = (Math.imul(state, 747796405) + 2891336453) >>> 0;
      const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
      data[y * CAR_NOISE_SIZE + x] = (((word >>> 22) ^ word) >>> 24) & 255;
    }
  }
  return data;
}

let noiseTex: THREE.DataTexture | null = null;
/** The shared tileable noise texture (one for every car material). */
export function carNoiseTexture(): THREE.DataTexture {
  if (!noiseTex) {
    const tex = new THREE.DataTexture(carNoiseBytes(), CAR_NOISE_SIZE, CAR_NOISE_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = false;
    tex.name = 'fe-car-noise';
    tex.userData.keepCpuData = true;
    tex.needsUpdate = true;
    noiseTex = tex;
  }
  return noiseTex;
}

/** Smooth value noise, 0..1 (original `ubNoise`: one bilinear tap at the cubic-smoothstepped cell offset). */
export function ubNoise(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec2(3).sub(f.mul(2)));
  return texture(carNoiseTexture(), i.add(u).add(0.5).mul(1 / CAR_NOISE_SIZE)).r;
}

/** Original `carNoise`: three planar noises of `p` (model space) at frequency `k`, offset by `seed`, averaged. */
export function carNoise(p: N, k: number | N, seed: N): N {
  const s = float(seed);
  return ubNoise(p.xy.mul(k).add(s))
    .add(ubNoise(p.zy.mul(k).add(s.mul(1.7)).add(5.0)))
    .add(ubNoise(p.xz.mul(k).add(s.mul(2.3)).add(11.0)))
    .div(3.0);
}

/**
 * Original `carWear(col, p, w, out dent)`: `col` the base colour (vec3), `p` model space (y up, z along the car),
 * `w` = (wear, damage, seed, how much: 1 paint, 0.5 trim). Returns the worn colour and the dent strength (0..0.9).
 */
export function carWearColor(col: N, p: N, w: N): { color: N; dent: N } {
  const wear = w.x.mul(w.w);
  const dmg = w.y.mul(w.w);
  const seed = fract(w.z).mul(40.0);
  // Grime: a brown-grey film thickest low down, in blotches.
  const low = float(1.0).sub(smoothstep(0.25, 0.95, p.y));
  const blotch = carNoise(p, 1.6, seed);
  const grime = clamp(wear.mul(low.mul(0.9).add(0.35)).mul(blotch.mul(0.9).add(0.55)), 0.0, 0.85);
  const dirt = vec3(0.16, 0.13, 0.1);
  let c: N = mix(col, dirt.mul(blotch.mul(0.4).add(0.8)), grime.mul(0.75));
  // Dust settles on the roof and bonnet: lighter, flatter.
  c = mix(c, vec3(0.42, 0.39, 0.34), wear.mul(0.25).mul(smoothstep(1.0, 1.4, p.y)).mul(blotch));
  // Rust: orange-brown eating out from the sills and arches on the oldest cars.
  const rustAt = carNoise(p, 7.0, seed.add(3.0)).add(low.mul(0.3)).sub(float(1.0).sub(wear).mul(0.4).add(0.72));
  const rust = smoothstep(0.0, 0.03, rustAt).mul(step(0.55, wear));
  c = mix(c, vec3(0.2, 0.06, 0.02).mul(carNoise(p, 11.0, seed).mul(0.6).add(0.7)), rust);
  // Damage shows all over (the camera sees the bonnet and roof), worst toward the ends (|z|) where cars hit.
  const ends = smoothstep(0.2, 1.0, abs(p.z).div(2.4));
  const hit = dmg.mul(ends.mul(0.4).add(0.6)).mul(carNoise(p, 0.9, seed.add(7.0)).mul(0.8).add(0.6));
  // Scratches: bold scrapes along noise contours, down to bright primer.
  const line = float(1.0).sub(smoothstep(0.02, 0.05, abs(carNoise(p.mul(vec3(0.35, 3.0, 0.35)), 3.0, seed.add(13.0)).sub(0.5))));
  const scratch = line.mul(smoothstep(0.2, 0.55, hit));
  c = mix(c, vec3(0.62, 0.62, 0.6), scratch.mul(0.85));
  // Dents: dark creased patches, and scuffed, dulled paint where it's been hit hardest.
  const crease = smoothstep(0.54, 0.6, carNoise(p, 2.2, seed.add(17.0))).mul(smoothstep(0.25, 0.7, hit));
  c = c.mul(float(1.0).sub(crease.mul(0.5))).mul(float(1.0).sub(smoothstep(0.45, 1.0, hit).mul(0.3)));
  const dent = smoothstep(0.3, 0.9, hit).mul(0.9);
  return { color: c, dent };
}

/** Shared lighting the cars' retroreflective livery reads: the sun's direction (towards the sun) and night (0..1). */
export const carLookUniforms = {
  sunDir: uniform(new THREE.Vector3(0.35, 0.8, 0.45)),
  night: uniform(0),
  /** How wet the streets are, 0..1 (a weather cycle's wetness): the cars glossier and a touch darker. */
  wetness: uniform(0),
};

/**
 * Wet cars (Curbside's `vehicleBatch.ts`: `uWetness`): everything but the tyres 55 % less rough and 12 % darker at
 * full wetness. A uniform: set once a frame, no compiles.
 */
export function setCarWetness(wetness: number): void {
  carLookUniforms.wetness.value = Math.max(0, Math.min(1, wetness));
}

/** Set the sun and night the car shading reads (once a frame). */
export function setCarLookLight(sunDir: { x: number; y: number; z: number }, night: number): void {
  carLookUniforms.sunDir.value.set(sunDir.x, sunDir.y, sunDir.z);
  carLookUniforms.night.value = night;
}

/** Soot black of a burnt-out shell, and its surface (roughness, metalness). */
export const CHARRED_COLOUR = [0.012, 0.011, 0.01] as const;
export const CHARRED_ROUGHNESS = 0.95;

/** What `applyCarWear` patches: a `CarPartMaterial`'s slots (any `MeshStandardNodeMaterial` with them set). */
export interface CarWearTarget {
  colorNode: N;
  roughnessNode: N;
  metalnessNode: N;
  emissiveNode: N;
  normalNode: N;
}

/**
 * Wear, damage, dents, charring and retroreflective livery on a car material whose slots are already set
 * (`colorNode` from `carPartColor`, per-part roughness / metalness / emissive). `wear`: vec4 (wear, damage, seed,
 * charred), per instance (an attribute) or per car (a uniform). `decals`: the material's geometry carries decal
 * UVs worth reflecting (`aDecalUv`, `-1` where none).
 */
export function applyCarWear(mat: CarWearTarget, wear: N, decals = true): void {
  const kind = partKind();
  const charred = wear.w;
  const live = float(1.0).sub(charred);
  // How much wear shows (1 paint, 0.5 trim, none elsewhere), none on a burnt shell.
  const how = select(isPart(kind, PART.paint), float(1.0), select(isPart(kind, PART.trim), float(0.5), float(0.0))).mul(live);
  const w = vec4(wear.x, wear.y, wear.z, how);
  // The car's own (geometry) space: on an InstancedMesh (traffic, civic fleets) three r186 assigns the instance
  // transform to `positionLocal` (Instance.js `positionLocal.assign(instancePosition)`), so a pattern keyed on it
  // stays fixed in the world and slides over a moving car. `positionGeometry` is the untransformed vertex (on the
  // single-draw hero car it differs only on steered wheels, which carry no wear).
  const p = positionGeometry;
  const base = mat.colorNode;
  const worn = carWearColor(base.rgb, p, w);
  // Wet (not the tyres): a touch darker, and glossier below.
  const wet = select(isPart(kind, PART.tyre), float(0.0), carLookUniforms.wetness);
  const col = mix(select(how.greaterThan(0.0), worn.color, base.rgb).mul(float(1).sub(wet.mul(0.12))), vec3(...CHARRED_COLOUR), charred);
  mat.colorNode = vec4(col, 1);
  const dent = select(how.greaterThan(0.0), worn.dent, float(0.0));
  // Dents: the normal crumpled where the damage is (glints and shading break up).
  const crumple = vec3(ubNoise(p.xy.mul(2.6).add(9.0)), ubNoise(p.zy.mul(2.6).add(3.0)), ubNoise(p.xz.mul(2.6))).sub(0.5);
  mat.normalNode = select(dent.greaterThan(0.0), normalize(normalView.add(crumple.mul(dent))), normalView);
  mat.roughnessNode = mix((mat.roughnessNode ?? materialRoughness).mul(float(1).sub(wet.mul(0.55))), float(CHARRED_ROUGHNESS), charred);
  mat.metalnessNode = mix(mat.metalnessNode ?? materialMetalness, float(0.0), charred);
  // Optical corner-cube retroreflection on livery decals (pops sharply at dusk and night), gone on a burnt shell.
  let emissive: N = (mat.emissiveNode ?? materialEmissive).mul(live);
  if (decals) {
    const duv = varying(attribute('aDecalUv', 'vec2'), 'vCarDecalUv');
    const marked = isPart(kind, PART.paint).and(duv.x.greaterThanEqual(0.0)).and(charred.lessThan(0.5));
    const retroMask = select(marked, smoothstep(0.45, 0.85, max(col.r, max(col.g, col.b))), float(0.0));
    const cV = normalize(cameraPosition.sub(positionWorld));
    const cNdv = clamp(dot(normalWorldGeometry, cV), 0.0, 1.0);
    const night = carLookUniforms.night;
    const vdl = max(dot(cV, normalize(carLookUniforms.sunDir)), 0.0);
    const retro = retroMask.mul(pow(vdl, 42.0).mul(float(1.0).sub(night)).mul(1.8).add(smoothstep(0.22, 0.72, cNdv).mul(night.mul(0.55).add(0.14))));
    emissive = emissive.add(col.mul(retro));
  }
  mat.emissiveNode = emissive;
}
