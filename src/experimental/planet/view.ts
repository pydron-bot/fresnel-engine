/** What every shader of the planet shares: where the camera stands, the sun, and the depth all of them write. */
import * as THREE from 'three/webgpu';
import { cameraProjectionMatrix as projection, cameraViewMatrix as looking, exp, float, log2, max, step, uniform, vec3, vec4 } from 'three/tsl';
import type { SkyView } from './air';
import { GROUND_KM } from './air';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Lamplight in the air of a town, over a stretch of so many metres. */
export const townHaze = (view: PlanetView, far: N): N => vec3(1, 0.64, 0.46).mul(float(1).sub(exp(far.div(-6500)))).mul(view.town.mul(view.lamps).mul(0.032));

export class PlanetView implements SkyView {
  /** The point under the camera (unit), and the camera's height above the sea, m and km. */
  readonly up: N = uniform(new THREE.Vector3(0, 1, 0));
  readonly altitude: N = uniform(2);
  readonly alt: N = uniform(0.002);
  /** Height of the ground under the camera, m. */
  readonly ground: N = uniform(0);
  readonly sun: N = uniform(new THREE.Vector3(1, 0, 0));
  readonly dip: N = uniform(0);
  readonly out: N = uniform(0);
  /** Seconds. */
  readonly time: N = uniform(0);
  /** The first of these is one over how far a picture's detail is to reach, by distance: see `SquarePicker.spread`. */
  readonly spread: N = uniform(6);
  /** One pixel as an angle. */
  readonly pixel: N = uniform(0.001);
  readonly depthEnd: N = uniform(1 / 40);
  /** What tone mapping multiplies by; shaders that glow by themselves divide by it. */
  readonly exposure: N = uniform(1);
  /** How much of the air in front of the ground is shown where one can see through it. */
  readonly haze: N = uniform(1);
  /** 0 to 1: how far the camera is in a town at night, under its haze. */
  readonly town: N = uniform(0);
  /** How bright a town's lamps are, before exposure. */
  readonly lamps: N = uniform(0.03);
  /** The middle of the picture as a direction, and what a step to its right and its top edge adds. */
  private readonly ahead: N = uniform(new THREE.Vector3());
  private readonly right: N = uniform(new THREE.Vector3());
  private readonly over: N = uniform(new THREE.Vector3());
  webgl = false;

  /** The way seen at a place in the picture (`uv` from its top left), not of unit length. */
  ray(uv: N): N {
    return this.ahead.add(this.right.mul(uv.x.mul(2).sub(1))).add(this.over.mul(uv.y.mul(-2).add(1)));
  }
  /** Where in the picture a direction is seen: `xy` as `uv`, `z` 1 in front of the camera. */
  seen(dir: N): N {
    const p = (projection as N).mul((looking as N).mul(vec4(dir, 0))).toVar(), w = max(p.w, 1e-4);
    return vec3(p.x.div(w).mul(0.5).add(0.5), p.y.div(w).mul(-0.5).add(0.5), step(0.02, p.w));
  }
  look(camera: THREE.PerspectiveCamera): void {
    const e = camera.projectionMatrixInverse.elements, turn = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => out.set(x, y, z).transformDirection(camera.matrixWorld).multiplyScalar(Math.hypot(x, y, z));
    // A picture may lie off the middle (`setViewOffset`): the last column holds that.
    turn(e[12], e[13], -1, this.ahead.value);
    turn(e[0], 0, 0, this.right.value);
    turn(0, e[5], 0, this.over.value);
  }

  /**
   * Clip position of a place given relative to the camera, metres. Depth goes by the logarithm of the distance, set at
   * the corners: from a hand's width to the far side of the planet in one buffer, on both backends. It holds because
   * no triangle here is large for its distance.
   */
  clip(rel: N): N {
    const p: N = (projection as N).mul((looking as N).mul(vec4(rel, 0))).toVar(), w = p.w;
    const z: N = log2(max(w, 1e-4).mul(16).add(1)).mul(this.depthEnd).clamp(0, 1);
    return vec4(p.xy, ((this.webgl ? z.mul(2).sub(1) : z) as N).mul(max(w, 1e-4)), w);
  }

  set(up: { x: number; y: number; z: number }, altitude: number, ground: number, sun: { x: number; y: number; z: number }): void {
    this.up.value.set(up.x, up.y, up.z);
    this.altitude.value = altitude;
    this.ground.value = ground;
    const km = Math.max(altitude, 0.5) / 1000;
    this.alt.value = km;
    this.sun.value.set(sun.x, sun.y, sun.z);
    this.dip.value = Math.acos(GROUND_KM / (GROUND_KM + km));
    this.out.value = km >= 90 ? 1 : 0;
    this.depthEnd.value = 1 / Math.log2(16 * (altitude + 2.2 * GROUND_KM * 1000) + 1);
  }
}
