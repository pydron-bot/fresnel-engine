/**
 * Job 127 + 131 — Full physically-based night lighting shader (`cd/m2`, pre-exposed by `uExposure`).
 *   - Our car's two headlamps with `beamCandela` cut-off LUT, soft under-bumper/peripheral spill
 *     (zero knife-edge black line at the front bumper!), road-bounce indirect fill lighting the nose,
 *     rails, verge & lower forest branches, and analytical box shadows (`SHADOW_BOXES = 4`, zero pass!).
 *   - Up to `TRAFFIC_LIGHTS = 12` nearest oncoming/ahead vehicle lamps illuminating asphalt & verges.
 *   - Restrained red tail-lamp pool right behind the bumper (1/3 of Milestone 1 size/redness).
 *   - Optional rain wetness (`?rain=0..1`, `R` key): darkened wet asphalt + stretched specular streaks
 *     + heavier rain mist (with stars hidden in `main.ts` while raining).
 *   - Retroreflective glass-beaded lane paint & MUTCD Type XI highway sign sheeting (`prism`).
 *   - Shared `evalLights` night botanical material for `hyperTrees` / `hyperUndergrowth` / forest cards.
 *   - Subtle 8-bit gradient dithering eliminating dark-sky & fog banding cleanly.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, clamp, dot, exp, float, Fn, fract, length, Loop, max, min, mix,
  normalWorld, positionWorld, pow, reflect, screenCoordinate, screenUV, select, sin, smoothstep, texture, uniform,
  uniformArray, uv, vec2, vec3,
} from 'three/tsl';
import { beamCandela } from './beams';
import { AIR, HALF_MAX, uExposure } from './units';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const DEG = 180 / Math.PI;
const tint = (r: number, g: number, b: number) => {
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return new THREE.Vector3(r / l, g / l, b / l);
};
export const LED_TINT = tint(1, 0.97, 0.90);
export const RED_TINT = tint(1, 0.04, 0.02);
export const MOON_TINT = tint(0.86, 0.93, 1.0);
export const TOWN_TINT = tint(1.0, 0.66, 0.30);
export const SODIUM_TINT = tint(1.0, 0.44, 0.08);

export const SHADOW_BOXES = 4;
export const TRAFFIC_LIGHTS = 12;

export const nightState = {
  lampPos: uniform(new THREE.Vector3(0, 0.68, 0)),
  lampFwd: uniform(new THREE.Vector3(0, 0, -1)),
  lampRight: uniform(new THREE.Vector3(1, 0, 0)),
  highBeam: uniform(0),
  headlampsOn: uniform(1),
  moonDir: uniform(new THREE.Vector3(0.45, 0.55, -0.35).normalize()),
  moonLx: uniform(0.14),
  skyLx: uniform(0.026),
  wetness: uniform(0),
  townGlow: uniform(new THREE.Vector3(0, 0, 0)),
  /** Regional Missouri geology tints modulated smoothly along the 213-mile I-44 corridor. */
  rockTint: uniform(new THREE.Vector3(0.165, 0.148, 0.122)),
  vergeTint: uniform(new THREE.Vector3(0.045, 0.058, 0.028)),
  wallTint: uniform(new THREE.Vector3(0.24, 0.23, 0.21)),
  /** Analytical shadow boxes (`[center.xyz, 0], [halfExt.xyz, 0]` pairs) in floating-origin local space. */
  shadowBoxes: uniformArray(Array.from({ length: SHADOW_BOXES * 2 }, () => new THREE.Vector4(0, -999, 0, 0)), 'vec4') as N,
  /** Nearest traffic / exit lamps (`[pos.xyz, candela]`, `[tint.rgb, rangeFlag]` pairs). */
  lampAt: uniformArray(Array.from({ length: TRAFFIC_LIGHTS }, () => new THREE.Vector4(0, -999, 0, 0)), 'vec4') as N,
  lampCol: uniformArray(Array.from({ length: TRAFFIC_LIGHTS }, () => new THREE.Vector4(1, 1, 1, 0)), 'vec4') as N,
};

const invStep = (a: number, b: number, x: N): N => float(1.0).sub(smoothstep(a, b, x));

/** Subtle hash dither (±0.6 / 255 in post-exposed linear) to eliminate banding in dark night sky & fog. */
export const ditherNight = (col: N): N => {
  const h = fract(sin(dot(screenUV.mul(vec2(1298.7, 782.3)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  return max(col.add(h.mul(0.0022)), vec3(0));
};

/** 0 where any ahead vehicle shadow box blocks segment `p -> lamp` (zero shadow-map pass!). */
const reachesLamp = (p: N, lamp: N): N => {
  const open = float(1).toVar();
  const to = lamp.sub(p).toVar();
  const inv = vec3(1).div(to.add(vec3(1e-5))).toVar();
  Loop(SHADOW_BOXES, ({ i }: { i: N }) => {
    const c = nightState.shadowBoxes.element(i.mul(2));
    const h = nightState.shadowBoxes.element(i.mul(2).add(1));
    const a = c.xyz.sub(h.xyz).sub(p).mul(inv).toVar();
    const b = c.xyz.add(h.xyz).sub(p).mul(inv).toVar();
    const lo: N = min(a, b).toVar();
    const hi: N = max(a, b).toVar();
    const t0 = max(max(lo.x, lo.y), max(lo.z, 0.02));
    const t1 = min(min(hi.x, hi.y), min(hi.z, 0.98));
    open.mulAssign(smoothstep(0.0, 0.008, t0.sub(t1)));
  });
  return open;
};

export function evalLights(p: N, n: N, albedo: N, back: N, prism: N | null, flatRoad: boolean, fastFoliage = false): N {
  const sum = vec3(0).toVar();
  const right = nightState.lampRight;
  const ahead = nightState.lampFwd;
  const toEye = p.negate().toVar();
  const eyeD = max(length(toEye), 0.1).toVar();
  const vDir = toEye.div(eyeD).toVar();
  const wet = nightState.wetness;
  const led = vec3(LED_TINT.x, LED_TINT.y, LED_TINT.z);

  // 1. Our vehicle's two headlamps: exact LUT + smooth ramp across bumper + soft peripheral spill
  //    (eliminates the knife-edge black line on road & bridge walls beside the front bumper!).
  for (const side of [-0.76, 0.76]) {
    const lp = nightState.lampPos.add(right.mul(side)).toVar();
    const d = p.sub(lp).toVar();
    const r2 = max(dot(d, d), 1.0).toVar();
    const dist = r2.sqrt().toVar();
    const lToP = d.div(dist).toVar();
    const fwd = dot(d, ahead).toVar();
    const lat = abs(dot(d, right)).toVar();
    const hAng = atan(dot(d, right).div(max(fwd, 0.08))).mul(DEG);
    const vAng = atan(d.y.div(max(length(vec2(fwd, lat)), 0.08))).mul(DEG);
    const cd = beamCandela(hAng, vAng).toVar();
    const mainFade = smoothstep(-0.6, 3.6, fwd);
    const nearSpill = float(95.0)
      .div(r2.add(2.0))
      .mul(smoothstep(-0.8, 2.4, fwd))
      .mul(exp(dist.mul(-0.14)))
      .mul(exp(lat.mul(mix(float(-0.12), float(-0.055), nightState.highBeam))))
      .mul(nightState.headlampsOn);
    const lx = mix(cd.x, cd.y, nightState.highBeam)
      .div(r2)
      .mul(mainFade)
      .mul(nightState.headlampsOn)
      .mul(fastFoliage ? float(1.0) : reachesLamp(p, lp))
      .mul(exp(dist.mul(-AIR)))
      .add(nearSpill);
    const nDotL = max(dot(n, lToP.negate()), 0.07);
    const term = albedo.div(Math.PI).mul(nDotL).add(back).toVar();
    if (prism) {
      const retro = pow(max(dot(vDir, lToP.negate()), 0.0), 6.0).mul(max(dot(n, lToP.negate()), 0.0));
      term.addAssign(prism.mul(retro));
    }
    sum.addAssign(led.mul(lx).mul(term));
  }

  // 1b. Road-bounce indirect fill lighting the nose, bridge walls, rock cuts, verge grass & forest edge (80–100 m in high beam!).
  const bouncePos = nightState.lampPos.add(ahead.mul(10.5)).add(vec3(0, -0.35, 0)).toVar();
  const bd = p.sub(bouncePos).toVar();
  const br2 = max(dot(bd, bd), 2.5).toVar();
  const bDist = br2.sqrt().toVar();
  const bFwd = dot(bd, ahead);
  const bLx = mix(float(185.0), float(520.0), nightState.highBeam)
    .div(br2.add(6.5))
    .mul(exp(bDist.mul(mix(float(-0.042), float(-0.022), nightState.highBeam))))
    .mul(smoothstep(-9.2, 3.5, bFwd))
    .mul(nightState.headlampsOn);
  const bNdotL = max(dot(n, bd.negate().div(bDist)).mul(0.55).add(0.45), 0.18);
  sum.addAssign(led.mul(bLx).mul(albedo.div(Math.PI).mul(bNdotL).add(back.mul(0.55))));

  // 2. Nearby traffic headlamps, taillamps & exit sodium poles (with wet road specular streaks!).
  Loop(fastFoliage ? 3 : 8, ({ i }: { i: N }) => {
    const at = nightState.lampAt.element(i);
    const col = nightState.lampCol.element(i);
    const d = at.xyz.sub(p).toVar();
    const r2 = max(dot(d, d), 1.5).toVar();
    const dist = r2.sqrt().toVar();
    const l = d.div(dist).toVar();
    const lx = at.w.div(r2).mul(exp(dist.mul(-AIR))).mul(smoothstep(0.0, 1.0, at.w)).toVar();
    const nDotL = max(dot(n, l), 0.0);
    const term = albedo.div(Math.PI).mul(nDotL).toVar();
    if (flatRoad) {
      const refl = reflect(vDir.negate(), n);
      const specPow = mix(float(40.0), float(140.0), wet);
      const specGain = mix(float(0.03), float(0.28), wet);
      const aheadFade = smoothstep(2.0, 22.0, dist);
      term.addAssign(vec3(min(pow(max(dot(refl, l), 0.0), specPow).mul(specGain).mul(aheadFade).mul(smoothstep(0.02, 0.25, nDotL)), float(0.45))));
    }
    sum.addAssign(col.xyz.mul(lx).mul(term));
  });

  // 2b. Restrained red rear tail-lamp pool right behind our bumper (~1/3 of Milestone 1 size/redness).
  if (flatRoad) {
    for (const side of [-0.68, 0.68]) {
      const tp = nightState.lampPos.sub(ahead.mul(4.35)).add(right.mul(side)).add(vec3(0, 0.08, 0)).toVar();
      const td = p.sub(tp).toVar();
      const r2 = max(dot(td, td), 0.75).toVar();
      const dist = r2.sqrt().toVar();
      const backMask = smoothstep(-0.35, 0.55, dot(td.negate(), ahead));
      const tlx = float(0.95).div(r2).mul(exp(dist.mul(-0.58))).mul(backMask);
      const tnDotL = max(dot(n, td.negate().div(dist)), 0.05);
      sum.addAssign(vec3(RED_TINT.x, RED_TINT.y, RED_TINT.z).mul(tlx).mul(albedo.div(Math.PI).mul(tnDotL).add(vec3(wet.mul(0.014)))));
    }
  }

  // 3. Dark-adapted scotopic night vision + moonlight + restrained town glow floor (cool moonlit Ozark night, never flat orange wash!).
  const moonNdotL = max(dot(n, nightState.moonDir), 0.0);
  const scotopic = vec3(0.68, 0.82, 1.05).mul(nightState.skyLx);
  sum.addAssign(albedo.div(Math.PI).mul(
    vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(moonNdotL.add(0.32)))
    .add(scotopic)
    .add(nightState.townGlow.mul(0.62)),
  ));

  return sum;
}

export function makeRoadNightMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = 'night-drive-road';
  const aMeta: N = attribute('aRoadMeta', 'vec3');
  const aNormal: N = attribute('normal', 'vec3');

  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = aNormal.normalize().toVar();
    const u = aMeta.x;
    const s = aMeta.y;
    const kind = aMeta.z;
    const wet = nightState.wetness;

    // Never let linearly-interpolated `kind` (1 -> 7 across shoulder-to-grass quad!) fall to zero albedo or flash concrete!
    const isAsphalt = invStep(0.0, 0.45, abs(kind));
    const rawShoulder = invStep(0.0, 0.45, abs(kind.sub(1.0)));
    const isBridgeWall = invStep(0.0, 0.18, abs(kind.sub(5.0))).mul(invStep(9.0, 12.5, abs(u)));
    const isRock = invStep(0.0, 0.28, abs(kind.sub(6.0))).mul(smoothstep(10.0, 12.5, abs(u)));
    // Shoulder->grass transition quad seamlessly fades from shoulder edge into fescue grass (ZERO black band!).
    const isShoulder = max(rawShoulder, invStep(0.0, 0.55, abs(kind.sub(2.0))).mul(invStep(6.8, 8.6, abs(u))));
    const baseGrass = float(1.0).sub(clamp(isAsphalt.add(isShoulder).add(isBridgeWall).add(isRock), 0.0, 1.0));
    const isGrass = max(invStep(0.0, 0.45, abs(kind.sub(7.0))), baseGrass);
    const wNorm = max(float(0.001), isAsphalt.add(isShoulder).add(isBridgeWall).add(isRock).add(isGrass));

    const grain = sin(u.mul(19.3).add(s.mul(2.3))).mul(0.035)
      .add(sin(u.mul(47.1).sub(s.mul(6.7))).mul(0.025))
      .add(sin(u.mul(9.1).add(s.mul(0.7))).mul(0.03));
    const wheelTrack = max(
      invStep(0.18, 0.45, abs(abs(u.sub(1.83)).sub(0.82))),
      invStep(0.18, 0.45, abs(abs(u.add(1.83)).sub(0.82))),
    ).mul(isAsphalt);
    const joint = smoothstep(0.955, 0.995, fract(s.div(12.0))).mul(0.28);
    // Match `sound/pavement.ts` exactly: concrete slabs in St. Louis County (s < 46 km), ~25% rural 9 km stretches!
    const stretchIdx = s.div(9000.0).floor();
    const stretchHash = fract(sin(stretchIdx.mul(91.7).add(47.3)).mul(43758.5453));
    const isConcrete = max(invStep(45900.0, 46100.0, s), invStep(0.24, 0.26, stretchHash)).mul(isAsphalt);
    const slabJoint = smoothstep(0.945, 0.992, fract(s.div(4.572))).mul(0.36);
    const tining = sin(u.mul(36.0)).mul(0.032);
    const dashF = fract(s.div(12.2));
    const dashOn = smoothstep(0.22, 0.25, dashF).mul(invStep(0.47, 0.50, dashF));
    const centerDash = invStep(0.055, 0.088, abs(u)).mul(dashOn).mul(isAsphalt);
    const rightWhite = invStep(0.062, 0.098, abs(u.sub(3.56))).mul(isAsphalt);
    const leftYellow = invStep(0.062, 0.098, abs(u.add(3.56))).mul(isAsphalt);
    const rumbleBand = max(invStep(0.12, 0.32, abs(u.sub(4.02))), invStep(0.12, 0.32, abs(u.add(4.02))));
    const rumble = rumbleBand.mul(sin(s.mul(20.5)).mul(0.5).add(0.5)).mul(isShoulder);

    const wetDark = float(1.0).sub(wet.mul(0.34).mul(max(isAsphalt, isShoulder)));
    const darkAsphalt = vec3(0.043, 0.046, 0.054).mul(float(1.0).add(grain).sub(joint).sub(wheelTrack.mul(0.20)));
    const lightConcrete = vec3(0.088, 0.083, 0.075).mul(float(1.0).add(grain).add(tining).sub(slabJoint).sub(wheelTrack.mul(0.14)));
    const asphaltCol = mix(darkAsphalt, lightConcrete, isConcrete);
    const shoulderCol = vec3(0.044, 0.046, 0.052).mul(float(1.0).add(grain).sub(rumble.mul(0.32)));
    const wallCol = nightState.wallTint.mul(float(1.0).sub(smoothstep(0.94, 0.99, fract(s.div(6.0))).mul(0.20)));
    const strata = sin(p.y.mul(3.8).add(sin(s.mul(0.18)).mul(1.4))).mul(0.24)
      .add(sin(p.y.mul(11.3).add(s.mul(0.4))).mul(0.12));
    const seep = smoothstep(0.45, 0.85, sin(s.mul(0.27)).mul(0.5).add(0.5)).mul(0.32);
    const rockCol = nightState.rockTint.mul(float(1.0).add(strata).sub(seep));
    // Rich multi-scale verge turf breakup: dry roadside gravel/straw rim -> lush dark cool fescue grass -> deep woodland duff!
    const turfMacro = sin(u.mul(0.42).add(s.mul(0.14))).mul(0.24).add(sin(u.mul(1.35).sub(s.mul(0.48))).mul(0.14));
    const turfFine = sin(u.mul(6.4).add(s.mul(3.1))).mul(0.08).add(sin(u.mul(14.2).sub(s.mul(5.7))).mul(0.05));
    const shoulderRim = invStep(8.2, 11.4, abs(u));
    const deepWoods = smoothstep(20.0, 56.0, abs(u));
    const rimColor = vec3(0.068, 0.064, 0.044);
    const turfBase = mix(nightState.vergeTint, vec3(0.042, 0.070, 0.044), deepWoods);
    const grassCol = mix(turfBase, rimColor, shoulderRim.mul(0.42)).mul(float(1.0).add(turfMacro).add(turfFine));

    const albedo: N = asphaltCol.mul(isAsphalt).add(shoulderCol.mul(isShoulder)).add(wallCol.mul(isBridgeWall)).add(rockCol.mul(isRock)).add(grassCol.mul(isGrass)).div(wNorm).mul(wetDark).toVar();
    const back: N = vec3(0.014).add(vec3(wheelTrack.mul(0.018))).mul(isAsphalt)
      .add(vec3(0.011).add(vec3(rumble.mul(0.014))).mul(isShoulder))
      .add(vec3(0.032).mul(isBridgeWall))
      .add(vec3(0.042).mul(isRock))
      .add(vec3(0.024).mul(isGrass))
      .div(wNorm)
      .toVar();

    const whitePaint = max(centerDash, rightWhite);
    albedo.assign(mix(albedo, vec3(0.84, 0.86, 0.88), whitePaint));
    back.assign(mix(back, vec3(0.36, 0.37, 0.38), whitePaint));
    albedo.assign(mix(albedo, vec3(0.90, 0.63, 0.06), leftYellow));
    back.assign(mix(back, vec3(0.34, 0.24, 0.03), leftYellow));

    const sum = evalLights(p, n, albedo, back, null, true);
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), wet))));
    const horizonCol = vec3(0.042, 0.064, 0.108).add(vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(0.055))).add(nightState.townGlow.mul(1.1));
    const fogged = mix(sum, horizonCol, clamp(fogT.mul(mix(float(0.45), float(0.88), wet)), 0.0, 0.88));
    return ditherNight(clamp(fogged.mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}

export function makeNightLitMaterial(
  name: string,
  baseRgb: [number, number, number],
  backScale: number,
  prismScale = 0,
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = name;
  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const albedo = vec3(baseRgb[0], baseRgb[1], baseRgb[2]);
    const back = vec3(backScale);
    const prism = prismScale > 0 ? vec3(baseRgb[0] * prismScale, baseRgb[1] * prismScale, baseRgb[2] * prismScale) : null;
    const sum = evalLights(p, n, albedo, back, prism, false);
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
    return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}

/**
 * Night botanical material reusing Fresnel Engine's `hyperTrees` / `hyperUndergrowth` atlases:
 *   - `'tree'`: reads `aFoliage(leafMask, hFrac, branchBend, crownAO)` -> furrowed dark bark vs alpha-cutout sprigs!
 *   - `'undergrowth'`: alpha-cutout fern / shrub atlas cards!
 *   - `'grass'`: vertex-colored arching wild verge grass clumps!
 *   - `'card'`: distant Ozark ridge tree-line silhouette wall behind the 3D trees!
 */
/**
 * Where a plant is seen, in meters from our car: it dissolves in over `from`, and out over `to`. A dither, so two
 * models of one tree change places without a jump, and nothing has to be sorted.
 */
export interface SeenBetween {
  readonly from?: readonly [number, number];
  readonly to?: readonly [number, number];
}

/** 1 where the pixel stays, 0 where it is left out. */
function seenBetween(seen: SeenBetween): N {
  const d = length(positionWorld);
  const px = screenCoordinate.xy.floor();
  const noise = fract(fract(px.x.mul(0.06711056).add(px.y.mul(0.00583715))).mul(52.9829189));
  // Both sides of a change use the same threshold, one the other way round: together they always fill the tree.
  let keep: N = float(1);
  if (seen.from) keep = keep.mul(select(smoothstep(seen.from[0], seen.from[1], d).greaterThan(noise), float(1), float(0)));
  if (seen.to) keep = keep.mul(select(smoothstep(seen.to[0], seen.to[1], d).greaterThan(noise), float(0), float(1)));
  return keep;
}

export function makeNightForestMaterial(
  name: string,
  mode: 'tree' | 'undergrowth' | 'grass' | 'card',
  atlasTex: THREE.Texture | null,
  barkTex: THREE.Texture | null,
  opts?: { tint?: [number, number, number]; alphaCut?: number; backScale?: number; seen?: SeenBetween },
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = name;
  const tintRgb = opts?.tint ?? [1, 1, 1];
  const backScale = opts?.backScale ?? 0.014;
  if (mode !== 'grass') mat.alphaTest = opts?.alphaCut ?? 0.36;

  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const uvCoord = uv();
    const tCol = vec3(tintRgb[0], tintRgb[1], tintRgb[2]);
    let albedo: N;
    let back: N;

    if (mode === 'tree') {
      const fol: N = attribute('aFoliage', 'vec4');
      const isLeaf = fol.x.greaterThan(0.5);
      // Lift underside AO gently so crowns hold depth without turning pitch-black or chalky grey.
      const ao = mix(float(0.52), float(1.0), clamp(fol.w, 0.0, 1.0));
      const leafTex = texture(atlasTex!, uvCoord).rgb;
      const bTex = texture(barkTex!, uvCoord.mul(2.0)).rgb;
      const barkAlb = bTex.mul(vec3(0.66, 0.54, 0.40)).mul(ao);
      const leafAlb = leafTex.mul(tCol).mul(vec3(0.72, 1.15, 0.58)).mul(ao);
      albedo = select(isLeaf, leafAlb, barkAlb).toVar();
      // Tint backscatter by albedo so headlights light leaves deep green, never chalky grey-white!
      back = select(isLeaf, leafAlb.mul(backScale * 1.4), barkAlb.mul(backScale * 0.65)).toVar();
    } else if (mode === 'undergrowth') {
      const uTex = texture(atlasTex!, uvCoord).rgb;
      const vc: N = attribute('color', 'vec3');
      // Rich deep chlorophyll green under moonlight and headlights (fixes pale dusty grey bushes!).
      albedo = uTex.mul(tCol).mul(mix(vec3(0.42, 0.90, 0.34), vc.mul(vec3(0.58, 0.98, 0.46)), float(0.28))).mul(0.84).toVar();
      back = albedo.mul(backScale).toVar();
    } else if (mode === 'grass') {
      const vc: N = attribute('color', 'vec3');
      albedo = vc.mul(tCol).toVar();
      back = albedo.mul(backScale).toVar();
    } else {
      const cTex = texture(atlasTex!, uvCoord).rgb;
      albedo = cTex.mul(tCol).toVar();
      back = albedo.mul(backScale * 0.55).toVar();
    }

    const sum = evalLights(p, n, albedo, back, null, false, true);
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.30), float(2.8), nightState.wetness))));
    const horizonCol = vec3(0.042, 0.064, 0.108).add(vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(0.055))).add(nightState.townGlow.mul(1.1));
    return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.88)).mul(uExposure), 0.0, HALF_MAX));
  })();

  let cover: N = null;
  if (mode === 'tree') {
    const fol: N = attribute('aFoliage', 'vec4');
    cover = select(fol.x.greaterThan(0.5), texture(atlasTex!, uv()).a, float(1.0));
  } else if (mode !== 'grass') {
    cover = texture(atlasTex!, uv()).a;
  }
  if (opts?.seen) {
    cover = seenBetween(opts.seen).mul(cover ?? 1);
    if (mode === 'grass') mat.alphaTest = 0.5;
  }
  if (cover) mat.opacityNode = cover as never;
  return mat;
}

export function makeRetroSignMaterial(atlasTex: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = 'night-drive-retro-sign';
  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const tex = texture(atlasTex, uv()).rgb.toVar();
    const lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));
    const vivid = max(tex.sub(vec3(lum.mul(0.34))).mul(1.42), vec3(0.0));
    const right = nightState.lampRight;
    const ahead = nightState.lampFwd;
    const toEye = p.negate().toVar();
    const eyeD = max(length(toEye), 0.5).toVar();
    const vDir = toEye.div(eyeD).toVar();
    const sum = vec3(0).toVar();
    for (const side of [-0.76, 0.76]) {
      const lp = nightState.lampPos.add(right.mul(side)).toVar();
      const d = p.sub(lp).toVar();
      const r2 = max(dot(d, d), 2.0).toVar();
      const dist = r2.sqrt().toVar();
      const lToP = d.div(dist).toVar();
      const fwd = dot(d, ahead).toVar();
      const hAng = atan(dot(d, right).div(max(fwd, 0.1))).mul(DEG);
      const vAng = atan(d.y.div(max(length(vec2(fwd, dot(d, right))), 0.1))).mul(DEG);
      const cd = beamCandela(hAng, vAng).toVar();
      const lx = mix(cd.x, cd.y, nightState.highBeam)
        .div(r2).mul(smoothstep(0.0, 0.6, fwd)).mul(nightState.headlampsOn).mul(exp(dist.mul(-AIR * 0.7)));
      const retro = pow(max(dot(vDir, lToP.negate()), 0.0), 3.0).mul(max(dot(n, lToP.negate()), 0.25));
      const gain = mix(float(3.4), float(12.5), smoothstep(0.16, 0.62, lum));
      sum.addAssign(vec3(LED_TINT.x, LED_TINT.y, LED_TINT.z).mul(lx).mul(vivid.mul(gain.mul(retro).add(0.18))));
    }
    sum.addAssign(vivid.mul(nightState.moonLx.mul(0.35).add(0.014)));
    const fogT = float(1.0).sub(exp(eyeD.mul(-AIR * 0.75)));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.5));
    return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.68)).mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}
