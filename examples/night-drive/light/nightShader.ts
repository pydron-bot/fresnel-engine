/**
 * Shared physically-based night-lighting shader uniforms & TSL materials (candela / cd/m2 / pre-exposed).
 *   - `makeRoadNightMaterial`: weathered asphalt aggregate, polished wheel tracks, transverse joints,
 *     glass-beaded retroreflective lane striping, milled shoulder rumble strips, bridge parapets,
 *     stratified Missouri dolomite rock cuts, and mottled grass verges.
 *   - `makeRetroSignMaterial`: true MUTCD prismatic retroreflection (`R_A` falloff with observation angle)
 *     using our real bundled federal sign fonts (`road-plain-*.woff2`).
 *   - `makeNightLitMaterial`: shared lit metal/concrete/wood/foliage shader for instanced roadside props.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, clamp, dot, exp, float, Fn, fract, length, max, mix,
  normalWorld, positionWorld, pow, sin, smoothstep, texture, uniform, uv, vec2, vec3,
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
export const MOON_TINT = tint(0.86, 0.93, 1.0);
export const TOWN_TINT = tint(1.0, 0.74, 0.46);
export const SODIUM_TINT = tint(1.0, 0.62, 0.25);

export const nightState = {
  /** Middle point between our vehicle's two headlamps in current **floating-origin local** space. */
  lampPos: uniform(new THREE.Vector3(0, 0.68, 0)),
  lampFwd: uniform(new THREE.Vector3(0, 0, -1)),
  lampRight: uniform(new THREE.Vector3(1, 0, 0)),
  highBeam: uniform(0),
  headlampsOn: uniform(1),
  moonDir: uniform(new THREE.Vector3(0.45, 0.55, -0.35).normalize()),
  moonLx: uniform(0.09),
  skyLx: uniform(0.0045),
  wetness: uniform(0),
  townGlow: uniform(new THREE.Vector3(0, 0, 0)),
};

const invStep = (a: number, b: number, x: N): N => float(1.0).sub(smoothstep(a, b, x));

function evalHeadlamps(p: N, n: N, albedo: N, back: N, prism: N | null): N {
  const sum = vec3(0).toVar();
  const right = nightState.lampRight;
  const ahead = nightState.lampFwd;
  const toEye = p.negate().toVar();
  const eyeD = max(length(toEye), 0.1).toVar();
  const vDir = toEye.div(eyeD).toVar();

  for (const side of [-0.76, 0.76]) {
    const lp = nightState.lampPos.add(right.mul(side)).toVar();
    const d = p.sub(lp).toVar();
    const r2 = max(dot(d, d), 1.0).toVar();
    const dist = r2.sqrt().toVar();
    const lToP = d.div(dist).toVar();
    const fwd = dot(d, ahead).toVar();
    const hAng = atan(dot(d, right).div(max(fwd, 0.08))).mul(DEG);
    const vAng = atan(d.y.div(max(length(vec2(fwd, dot(d, right))), 0.08))).mul(DEG);
    const cd = beamCandela(hAng, vAng).toVar();
    const lx = mix(cd.x, cd.y, nightState.highBeam)
      .div(r2)
      .mul(smoothstep(0.0, 0.5, fwd))
      .mul(nightState.headlampsOn)
      .mul(exp(dist.mul(-AIR)));
    const nDotL = max(dot(n, lToP.negate()), 0.05);
    const term = albedo.div(Math.PI).mul(nDotL).add(back).toVar();
    if (prism) {
      // Prismatic sheeting returns strongly when view vector aligns closely with lamp vector!
      const retro = pow(max(dot(vDir, lToP.negate()), 0.0), 6.0).mul(max(dot(n, lToP.negate()), 0.0));
      term.addAssign(prism.mul(retro));
    }
    sum.addAssign(vec3(LED_TINT.x, LED_TINT.y, LED_TINT.z).mul(lx).mul(term));
  }
  return sum;
}

/** Pre-exposed night surface shader for streamed road/bridge/cut/verge geometry (`aRoadMeta` = `[u, s, kind]`). */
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

    const isAsphalt = invStep(0.0, 0.5, abs(kind));
    const isShoulder = invStep(0.0, 0.5, abs(kind.sub(1.0)));
    const isBridgeWall = invStep(0.0, 0.5, abs(kind.sub(5.0)));
    const isRock = invStep(0.0, 0.5, abs(kind.sub(6.0)));
    const isGrass = invStep(0.0, 0.5, abs(kind.sub(7.0)));

    // Multi-frequency aggregate grain & polished tire wheel-tracks
    const grain = sin(u.mul(19.3).add(s.mul(2.3))).mul(0.035)
      .add(sin(u.mul(47.1).sub(s.mul(6.7))).mul(0.025))
      .add(sin(u.mul(9.1).add(s.mul(0.7))).mul(0.03));
    const wheelTrack = max(
      invStep(0.18, 0.45, abs(abs(u.sub(1.83)).sub(0.82))),
      invStep(0.18, 0.45, abs(abs(u.add(1.83)).sub(0.82))),
    ).mul(isAsphalt);
    // Concrete/asphalt slab expansion joints every 12 m + subtle tar seal bands
    const joint = smoothstep(0.955, 0.995, fract(s.div(12.0))).mul(0.28);
    // MUTCD dashed lane divider (10 ft / 3.05 m white stripe, 30 ft / 9.15 m gap -> 12.2 m cycle)
    const dashF = fract(s.div(12.2));
    const dashOn = smoothstep(0.22, 0.25, dashF).mul(invStep(0.47, 0.50, dashF));
    const centerDash = invStep(0.055, 0.088, abs(u)).mul(dashOn).mul(isAsphalt);
    const rightWhite = invStep(0.062, 0.098, abs(u.sub(3.56))).mul(isAsphalt);
    const leftYellow = invStep(0.062, 0.098, abs(u.add(3.56))).mul(isAsphalt);

    // Milled shoulder rumble strips (continuous sinusoidal grooves catching grazing beams!)
    const rumbleBand = max(invStep(0.12, 0.32, abs(u.sub(4.02))), invStep(0.12, 0.32, abs(u.add(4.02))));
    const rumble = rumbleBand.mul(sin(s.mul(20.5)).mul(0.5).add(0.5)).mul(isShoulder);

    const asphaltCol = vec3(0.052, 0.054, 0.060).mul(float(1.0).add(grain).sub(joint).sub(wheelTrack.mul(0.18)));
    const shoulderCol = vec3(0.044, 0.046, 0.052).mul(float(1.0).add(grain).sub(rumble.mul(0.32)));
    const wallCol = vec3(0.24, 0.23, 0.21).mul(float(1.0).sub(smoothstep(0.94, 0.99, fract(s.div(6.0))).mul(0.20)));

    // Missouri Ozark stratified dolomite/limestone rock cut (horizontal sedimentary beds + damp dark streaks)
    const strata = sin(p.y.mul(3.8).add(sin(s.mul(0.18)).mul(1.4))).mul(0.24)
      .add(sin(p.y.mul(11.3).add(s.mul(0.4))).mul(0.12));
    const seep = smoothstep(0.45, 0.85, sin(s.mul(0.27)).mul(0.5).add(0.5)).mul(0.32);
    const rockCol = vec3(0.165, 0.148, 0.122).mul(float(1.0).add(strata).sub(seep));

    // Mottled Ozark roadside grass verge fading to darker forest floor beyond ~20 m
    const verge = sin(u.mul(0.55).add(s.mul(0.22))).mul(0.18).add(sin(u.mul(1.7).sub(s.mul(0.6))).mul(0.10));
    const forestDark = smoothstep(18.0, 52.0, abs(u));
    const grassCol = mix(vec3(0.042, 0.056, 0.028), vec3(0.015, 0.022, 0.012), forestDark).mul(float(1.0).add(verge));

    let albedo: N = asphaltCol.mul(isAsphalt)
      .add(shoulderCol.mul(isShoulder))
      .add(wallCol.mul(isBridgeWall))
      .add(rockCol.mul(isRock))
      .add(grassCol.mul(isGrass))
      .toVar();
    let back: N = vec3(0.014).add(vec3(wheelTrack.mul(0.018))).mul(isAsphalt)
      .add(vec3(0.011).add(vec3(rumble.mul(0.014))).mul(isShoulder))
      .add(vec3(0.032).mul(isBridgeWall))
      .add(vec3(0.018).mul(isRock))
      .add(vec3(0.008).mul(isGrass))
      .toVar();

    // Glass-beaded lane paint retroreflection!
    const whitePaint = max(centerDash, rightWhite);
    albedo.assign(mix(albedo, vec3(0.84, 0.86, 0.88), whitePaint));
    back.assign(mix(back, vec3(0.36, 0.37, 0.38), whitePaint));
    albedo.assign(mix(albedo, vec3(0.90, 0.63, 0.06), leftYellow));
    back.assign(mix(back, vec3(0.34, 0.24, 0.03), leftYellow));

    const sum = evalHeadlamps(p, n, albedo, back, null).toVar();
    const moonNdotL = max(dot(n, nightState.moonDir), 0.0);
    sum.addAssign(albedo.div(Math.PI).mul(
      vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(moonNdotL.add(0.20)))
      .add(nightState.skyLx)
      .add(nightState.townGlow),
    ));

    const fogT = float(1.0).sub(exp(length(p).mul(-AIR * 1.35)));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
    return clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX);
  })();
  return mat;
}

/** Shared material for instanced roadside hardware (guardrails, cable barrier, bridge piers, dark Ozark forest). */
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
    const sum = evalHeadlamps(p, n, albedo, back, prism).toVar();
    const moonNdotL = max(dot(n, nightState.moonDir), 0.0);
    sum.addAssign(albedo.div(Math.PI).mul(
      vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(moonNdotL.add(0.22)))
      .add(nightState.skyLx)
      .add(nightState.townGlow),
    ));
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR * 1.35)));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
    return clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX);
  })();
  return mat;
}

/** Retroreflective MUTCD highway sign material (`R_A` sheeting returns crisp bright legend to the driver!). */
export function makeRetroSignMaterial(atlasTex: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = 'night-drive-retro-sign';
  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const tex = texture(atlasTex, uv()).rgb.toVar();
    // White legends reflect ~6x stronger than green retroreflective background (MUTCD Type XI sheeting ratio).
    const lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));
    const prism = tex.mul(mix(float(0.65), float(3.8), smoothstep(0.18, 0.65, lum)));
    const sum = evalHeadlamps(p, n, tex, vec3(0.01), prism).toVar();
    const moonNdotL = max(dot(n, nightState.moonDir), 0.0);
    sum.addAssign(tex.div(Math.PI).mul(
      vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(moonNdotL.add(0.20)))
      .add(nightState.skyLx)
      .add(nightState.townGlow),
    ));
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR * 1.2)));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
    return clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.85)).mul(uExposure), 0.0, HALF_MAX);
  })();
  return mat;
}
