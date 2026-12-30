/**
 * Interior cabin lighting with passing-lamp sweep through glass (`throughGlass`), cluster bounce light,
 * moon/sky ambient leak, and specular sheen on leather, dash trim, and steering wheel.
 * Adapted cleanly from `headstart/night/page/src/cabin.ts` (+Z forward vehicle convention).
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, dot, float, Fn, max, mix, normalLocal, positionLocal, positionWorld,
  reflect, smoothstep, step, uniform, uniformArray, vec3,
} from 'three/tsl';
import { HALF_MAX, uExposure } from './units';
import { ditherNight, MOON_TINT, nightState } from './nightShader';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export const CABIN_LAMPS = 4;

export const cabinLightState = {
  /** Lamp position in vehicle local space (`+X` left, `+Y` up, `+Z` forward); `w` = candela toward cabin. */
  at: uniformArray(Array.from({ length: CABIN_LAMPS }, () => new THREE.Vector4(0, 6, 30, 0)), 'vec4') as N,
  tint: uniformArray(Array.from({ length: CABIN_LAMPS }, () => new THREE.Vector4(1, 1, 1, 0)), 'vec4') as N,
  /** Instrument cluster glow intensity, cd/m2. */
  dashCd: uniform(6.5),
};

const invStep = (a: N, b: N, x: N): N => float(1.0).sub(smoothstep(a, b, x));
const between = (x: N, a: N, b: N, soft = 0.015): N =>
  smoothstep(float(a).sub(soft), float(a).add(soft), x).mul(invStep(float(b).sub(soft), float(b).add(soft), x));

/** Fraction of a passing external lamp reaching interior point `p` through windshield or side/rear windows (`+Z` forward). */
const throughGlass = Fn(([p, l]: [N, N]) => {
  const d = l.sub(p).toVar();
  const open = float(0).toVar();
  // Windshield sloping from (y=0.92, z=+1.06) up to (y=1.36, z=+0.40)
  const wn = vec3(0, 0.84, 0.54);
  const wk = dot(vec3(0, 0.92, 1.06).sub(p), wn).div(dot(d, wn).add(1e-5));
  const wa = p.add(d.mul(wk)).toVar();
  const wUp = wa.y.sub(0.92).div(0.44);
  open.addAssign(step(0, wk).mul(between(wUp, 0, 1, 0.02)).mul(between(wa.x.abs(), -1, mix(0.72, 0.56, clamp(wUp, 0, 1)))));
  // Side windows (left/right ±0.78)
  const sk = d.x.greaterThan(0).select(float(0.78), -0.78).sub(p.x).div(d.x.add(1e-5));
  const sa = p.add(d.mul(sk)).toVar();
  open.addAssign(step(0, sk).mul(between(sa.y, 0.94, 1.34)).mul(between(sa.z, -1.1, 0.68)));
  return clamp(open, 0, 1);
});

export function makeCabinMaterial(
  name: string,
  rgb: [number, number, number],
  gloss = 0.25,
  roughPow = 28,
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = name;
  mat.colorNode = Fn(() => {
    const p = positionLocal.toVar();
    const n = normalLocal.normalize().toVar();
    const v = cameraPosition.sub(positionWorld).normalize().toVar();
    const seen = reflect(v.negate(), n).toVar();
    const base = vec3(rgb[0], rgb[1], rgb[2]);
    const sum = vec3(0).toVar();

    for (let i = 0; i < CABIN_LAMPS; i++) {
      const at = cabinLightState.at.element(i);
      const col = cabinLightState.tint.element(i);
      const d = at.xyz.sub(p).toVar();
      const r2 = max(dot(d, d), 0.25).toVar();
      const l = d.div(r2.sqrt()).toVar();
      const lx = at.w.div(r2).mul(throughGlass(p, at.xyz)).mul(smoothstep(0.0, 1.0, at.w));
      const shine = max(dot(seen, l), 0.0).pow(roughPow).mul(gloss).mul(1.8);
      sum.addAssign(col.xyz.mul(lx).mul(base.div(Math.PI).mul(max(dot(n, l), 0.0).add(0.14)).add(shine)));
    }

    // Instrument cluster & center infotainment bounce light onto dash, wheel, hands, console & doors!
    // (Cluster/screen face -Z into the cabin, so light flows toward -Z: dot(dirFromScreenToP, (0,0,-1)) = l.z.)
    for (const [cx, cy, cz, area, cr, cg, cb] of [
      [0.36, 0.94, 0.44, 0.085, 0.58, 0.85, 1.30],
      [-0.06, 0.95, 0.43, 0.110, 0.65, 0.88, 1.25],
      [0.0, 0.81, 0.40, 0.040, 0.25, 0.95, 1.15], // cyan ambient dash piping bounce
    ] as const) {
      const d = vec3(cx, cy, cz).sub(p).toVar();
      const r2 = max(dot(d, d), 0.06).toVar();
      const l = d.div(r2.sqrt()).toVar();
      const facingCabin = max(l.z, 0.25);
      const ndl = max(dot(n, l), 0.0).add(0.28);
      sum.addAssign(
        vec3(cr, cg, cb)
          .mul(cabinLightState.dashCd.mul(area).mul(facingCabin).div(r2))
          .mul(base.div(Math.PI).mul(ndl).add(max(dot(seen, l), 0.0).pow(22).mul(gloss).mul(0.65))),
      );
    }

    // Faint moon/sky ambient leak only — cabin trim & left A-pillar stay night-dark until passing lamps sweep across!
    sum.addAssign(base.div(Math.PI).mul(
      vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(0.45))
      .add(nightState.skyLx.mul(2.4))
      .add(nightState.townGlow.mul(1.1))
      .add(0.032),
    ));
    return ditherNight(clamp(sum.mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}
