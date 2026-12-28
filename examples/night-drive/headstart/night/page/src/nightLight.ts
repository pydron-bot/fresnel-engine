/**
 * What a surface looks like at night, in cd/m2 times the exposure: its own car's two lamps worked out exactly (with the
 * cars ahead throwing shadows as boxes), everybody else's from the light strip, and moon, sky and town glow.
 *
 * Paint, signs and even plain asphalt send a lamp's light BACK to it. A road of plain (Lambert) grey is 25 times too
 * dark under one's own headlamps: the measured figure for that geometry is R_L, cd/m2 for each lx, and is used here.
 */
import * as THREE from 'three/webgpu';
import { atan, cameraPosition, clamp, dot, exp, float, Fn, length, Loop, max, min, mix, positionWorld, smoothstep, uniform, uniformArray, vec3 } from 'three/tsl';
import { beamCandela } from './beams';
import type { LightStrip } from './lightStrip';
import { roadSpace } from './road';
import { AIR, HALF_MAX, uExposure } from './units';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DEG = 180 / Math.PI;
/** Colours of light, linear, luminance 1: LED headlamp, sodium lamp (or its LED heir), tail lamp, moon, town. */
const tint = (r: number, g: number, b: number) => { const l = 0.2126 * r + 0.7152 * g + 0.0722 * b; return new THREE.Vector3(r / l, g / l, b / l); };
export const LED = tint(1, 0.97, 0.9), HALOGEN = tint(1, 0.84, 0.6), RED = tint(1, 0.03, 0.02), AMBER = tint(1, 0.42, 0.03), SODIUM = tint(1, 0.62, 0.25), MOON = tint(0.86, 0.93, 1), TOWN = tint(1, 0.74, 0.46);

export const SHADOW_BOXES = 4;
/** Our car's lamps and the night around it. */
export const night = {
  /** Middle between our lamps, world; and which way they point (unit, level with the road there). */
  lamp: uniform(new THREE.Vector3(0, 0.66, 0)),
  yaw: uniform(0),
  /** 0 low, 1 high, and all of it on or off. */
  high: uniform(0),
  on: uniform(1),
  /** 1: the wrong way, to compare: asphalt and signs as plain Lambert surfaces. */
  lambert: uniform(0),
  wet: uniform(0),
  moonDir: uniform(new THREE.Vector3(0.4, 0.55, 0.3).normalize()),
  /** lx square to the moon; lx on the ground from sky and town. */
  moon: uniform(0.1),
  sky: uniform(0.002),
  boxes: uniformArray(Array.from({ length: SHADOW_BOXES * 2 }, () => new THREE.Vector4(0, -99, 0, 0)), 'vec4') as N,
};

/** 0 where one of the boxes (the nearest cars) stands between `p` and `lamp`. No pass, no texture. */
const reaches = (p: N, lamp: N): N => {
  const open = float(1).toVar(), to = lamp.sub(p).toVar(), inv = vec3(1).div(to.add(vec3(1e-5))).toVar();
  Loop(SHADOW_BOXES, ({ i }: { i: N }) => {
    const c = night.boxes.element(i.mul(2)), h = night.boxes.element(i.mul(2).add(1));
    const a = c.xyz.sub(h.xyz).sub(p).mul(inv).toVar(), b = c.xyz.add(h.xyz).sub(p).mul(inv).toVar();
    const lo = min(a, b).toVar(), hi = max(a, b).toVar();
    const t0 = max(max(lo.x, lo.y), max(lo.z, 0.02)), t1 = min(min(hi.x, hi.y), min(hi.z, 0.98));
    open.mulAssign(smoothstep(0, 0.004, t0.sub(t1)));
  });
  return open;
};

export interface NightSurface {
  normal: N;
  /** Diffuse colour, linear. */
  albedo: N;
  /** Sent back to the lamp's side, cd/m2 per lx: 0.012 asphalt, 0.25 fresh paint; a colour (vec3) or a number. */
  back?: N;
  /** Prisms (signs, plates, posts): R_A in cd/m2 per lx right beside the lamp, as a colour. Falls with the angle. */
  prism?: N;
  /** The road or level ground: others' beams graze it. */
  flat?: boolean;
  /** Its own light, cd/m2 (a lit sign). */
  glow?: N;
}

/** Radiance toward the eye, pre-exposed. `surface` is called inside the shader's function: it may use `toVar`. */
export function nightLight(strip: LightStrip, surface: () => NightSurface): N {
  return Fn(() => {
    const m = surface();
    const p = positionWorld.toVar(), n = vec3(m.normal).toVar(), albedo = vec3(m.albedo).toVar();
    const eye = cameraPosition.sub(p).toVar(), far = length(eye).toVar(), v = eye.div(far).toVar();
    const sum = vec3(0).toVar();
    const back = m.back === undefined ? null : vec3(m.back).toVar(), prism = m.prism === undefined ? null : vec3(m.prism).toVar();
    // Our own two lamps.
    const right = vec3(night.yaw.cos(), 0, night.yaw.sin()), ahead = vec3(night.yaw.sin(), 0, night.yaw.cos().negate());
    for (const side of [-0.62, 0.62]) {
      const lamp = night.lamp.add(right.mul(side)).toVar();
      const d = p.sub(lamp).toVar(), r2 = dot(d, d).toVar(), l = d.div(r2.sqrt()).toVar();
      const fwd = dot(d, ahead).toVar();
      const cd = beamCandela(atan(dot(d, right).div(max(fwd, 0.05))).mul(DEG), atan(d.y.div(length(d.xz))).mul(DEG)).toVar();
      const lx = mix(cd.x, cd.y, night.high).div(max(r2, 1)).mul(smoothstep(0, 0.4, fwd)).mul(night.on).mul(reaches(p, lamp)).mul(exp(r2.sqrt().mul(-AIR))).toVar();
      const facing = max(dot(n, l.negate()), 0).toVar();
      const give = albedo.mul(facing).div(Math.PI).toVar();
      // Observation angle between lamp and eye, degrees. Stone and glass beads: whole at 1, half at 3, a tenth right
      // before the bumper, where one looks steeply down on what the lamp only grazes.
      const apart = length(v.add(l)).mul(DEG).toVar();
      if (back) give.addAssign(back.mul(float(1).div(float(1).add(apart.div(3).pow(2)))).mul(mix(1, 0, night.lambert)).mul(mix(1, 0.3, night.wet)));
      if (prism) {
        // Prisms: whole within 0.3, half at 0.6, a tenth at 1.5.
        const spread = float(1).div(float(1).add(apart.div(0.6).pow(2.4)));
        give.addAssign(prism.mul(spread).mul(facing).mul(mix(1, 0, night.lambert)));
      }
      sum.addAssign(give.mul(lx).mul(vec3(LED)));
    }
    // Everybody else's.
    const other = strip.at(p).toVar(), up = roadSpace(p).up;
    if (m.flat) {
      const c = clamp(v.z, -1, 1);
      const dry = albedo.mul(0.14);
      sum.addAssign(vec3(LED).mul(dry).mul(other.x.mul(float(1.6).sub(c)).add(other.y.mul(float(1.6).add(c)))));
      sum.addAssign(vec3(SODIUM).mul(other.z).mul(albedo).mul(0.32));
    } else {
      const low = mix(1, 0.03, smoothstep(0.55, 1.4, up)).toVar();
      sum.addAssign(vec3(LED).mul(albedo).mul(1 / Math.PI).mul(low).mul(other.x.mul(max(n.z, 0)).add(other.y.mul(max(n.z.negate(), 0)))));
      sum.addAssign(vec3(SODIUM).mul(other.z).mul(albedo).mul(n.y.mul(0.5).add(0.5)).mul(0.32));
    }
    sum.addAssign(vec3(RED).mul(other.w).mul(albedo).mul(m.flat ? 0.32 : 0.2));
    // Moon, stars and town.
    sum.addAssign(albedo.div(Math.PI).mul(vec3(MOON).mul(night.moon).mul(max(dot(n, night.moonDir), 0)).add(vec3(0.95, 1, 1.05).mul(night.sky).mul(n.y.mul(0.5).add(0.5)))));
    if (m.glow !== undefined) sum.addAssign(m.glow);
    // The air between: takes a little, and gives back the sky's own glow.
    const air = exp(far.mul(-AIR));
    return clamp(sum.mul(air).mul(uExposure), 0, HALF_MAX);
  })();
}
