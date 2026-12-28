/**
 * Shared physically-based night-lighting shader uniforms & TSL surface evaluator (candela / cd/m2 / pre-exposed).
 * Adapted from `headstart/night/page/src/nightLight.ts` with our real world `wb/eb` beam direction & forward axis.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, clamp, dot, exp, float, Fn, fract, length, max, min, mix,
  positionWorld, sin, smoothstep, uniform, vec2, vec3,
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

export const nightState = {
  /** Middle point between our vehicle's two headlamps in current **floating-origin local** space. */
  lampPos: uniform(new THREE.Vector3(0, 0.68, 0)),
  /** Unit forward direction of headlamps in world space (horizontal + grade). */
  lampFwd: uniform(new THREE.Vector3(0, 0, -1)),
  /** Unit right vector of headlamps in world space. */
  lampRight: uniform(new THREE.Vector3(1, 0, 0)),
  /** 0 = low beam, 1 = high beam. */
  highBeam: uniform(0),
  /** 0 = off, 1 = on. */
  headlampsOn: uniform(1),
  /** Moon directional light (normalized toward moon). */
  moonDir: uniform(new THREE.Vector3(0.45, 0.55, -0.35).normalize()),
  /** lx normal to moon; lx ambient sky/town glow. */
  moonLx: uniform(0.08),
  skyLx: uniform(0.004),
  wetness: uniform(0),
  townGlow: uniform(new THREE.Vector3(0, 0, 0)),
};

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

    // Surface classification colors (linear albedo) + retroreflection `back` (cd/m2 per lx)
    const invStep = (a: number, b: number, x: N): N => float(1.0).sub(smoothstep(a, b, x));
    const isAsphalt = invStep(0.0, 0.5, abs(kind));
    const isShoulder = invStep(0.0, 0.5, abs(kind.sub(1.0)));
    const isBridgeWall = invStep(0.0, 0.5, abs(kind.sub(5.0)));
    const isRock = invStep(0.0, 0.5, abs(kind.sub(6.0)));
    const isGrass = invStep(0.0, 0.5, abs(kind.sub(7.0)));

    // Lane markings on 2-lane carriageway (3.66 m lanes: -3.66 left edge, 0 dashed center, +3.66 right edge).
    const grain = sin(u.mul(17.3).add(s.mul(2.1))).mul(0.03).add(sin(u.mul(41.7).sub(s.mul(5.3))).mul(0.02));
    const joint = smoothstep(0.96, 1.0, fract(s.div(12.0))).mul(0.18);
    const dashOn = smoothstep(0.26, 0.30, fract(s.div(12.2))).mul(invStep(0.52, 0.56, fract(s.div(12.2))));
    const centerDash = invStep(0.055, 0.085, abs(u)).mul(dashOn).mul(isAsphalt);
    const rightWhite = invStep(0.060, 0.095, abs(u.sub(3.56))).mul(isAsphalt);
    const leftYellow = invStep(0.060, 0.095, abs(u.add(3.56))).mul(isAsphalt);

    // Subtle milled rumble strips on shoulders.
    const rumble = invStep(0.10, 0.30, abs(abs(u).sub(3.98))).mul(sin(s.mul(18.0)).mul(0.5).add(0.5)).mul(0.18).mul(isShoulder);

    const asphaltCol = vec3(0.055, 0.057, 0.062).mul(float(1.0).add(grain).sub(joint));
    const shoulderCol = vec3(0.048, 0.050, 0.054).mul(float(1.0).add(grain).sub(rumble));
    const wallCol = vec3(0.22, 0.21, 0.19);
    const rockCol = vec3(0.16, 0.145, 0.125).mul(float(1.0).add(sin(s.mul(0.4)).mul(0.15)));
    const grassCol = vec3(0.038, 0.052, 0.030).mul(float(1.0).add(sin(u.mul(0.6).add(s.mul(0.25))).mul(0.15)));

    let albedo: N = asphaltCol.mul(isAsphalt)
      .add(shoulderCol.mul(isShoulder))
      .add(wallCol.mul(isBridgeWall))
      .add(rockCol.mul(isRock))
      .add(grassCol.mul(isGrass))
      .toVar();
    let back: N = vec3(0.014).mul(isAsphalt)
      .add(vec3(0.010).mul(isShoulder))
      .add(vec3(0.025).mul(isBridgeWall))
      .add(vec3(0.016).mul(isRock))
      .add(vec3(0.008).mul(isGrass))
      .toVar();

    // High-retroreflectivity glass-beaded lane paint!
    const whitePaint = max(centerDash, rightWhite);
    albedo.assign(mix(albedo, vec3(0.82, 0.84, 0.86), whitePaint));
    back.assign(mix(back, vec3(0.32, 0.33, 0.34), whitePaint));
    albedo.assign(mix(albedo, vec3(0.88, 0.62, 0.06), leftYellow));
    back.assign(mix(back, vec3(0.30, 0.22, 0.03), leftYellow));

    const sum = vec3(0).toVar();
    const right = nightState.lampRight;
    const ahead = nightState.lampFwd;

    // Two headlamps (left & right +-0.76 m) with exact beamCandela LUT + atmospheric extinction.
    for (const side of [-0.76, 0.76]) {
      const lp = nightState.lampPos.add(right.mul(side)).toVar();
      const d = p.sub(lp).toVar();
      const r2 = max(dot(d, d), 1.0).toVar();
      const dist = r2.sqrt().toVar();
      const fwd = dot(d, ahead).toVar();
      const hAng = atan(dot(d, right).div(max(fwd, 0.08))).mul(DEG);
      const vAng = atan(d.y.div(max(length(vec2(fwd, dot(d, right))), 0.08))).mul(DEG);
      const cd = beamCandela(hAng, vAng).toVar();
      const lx = mix(cd.x, cd.y, nightState.highBeam)
        .div(r2)
        .mul(smoothstep(0.0, 0.5, fwd))
        .mul(nightState.headlampsOn)
        .mul(exp(dist.mul(-AIR)));
      const nDotL = max(dot(n, d.negate().div(dist)), 0.06);
      sum.addAssign(vec3(LED_TINT.x, LED_TINT.y, LED_TINT.z).mul(lx).mul(albedo.div(Math.PI).mul(nDotL).add(back)));
    }

    // Moon + dark sky dome + subtle town sky-glow so hills & road silhouette read cleanly without banding.
    const moonNdotL = max(dot(n, nightState.moonDir), 0.0);
    sum.addAssign(albedo.div(Math.PI).mul(
      vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(moonNdotL.add(0.18)))
      .add(nightState.skyLx)
      .add(nightState.townGlow),
    ));

    // Gentle aerial haze to 16 km range.
    const camD = length(p);
    const fogT = float(1.0).sub(exp(camD.mul(-AIR * 1.4)));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0022).add(nightState.townGlow.mul(0.6));
    const lit = mix(sum, horizonCol, clamp(fogT, 0.0, 0.85));

    return clamp(lit.mul(uExposure), 0.0, HALF_MAX);
  })();
  return mat;
}
