/** What every shader of the planet shares: where the camera stands, the sun, and the depth all of them write. */
import * as THREE from 'three/webgpu';
import { cameraProjectionMatrix as projection, cameraViewMatrix as looking, log2, max, uniform, vec4 } from 'three/tsl';
import type { SkyView } from './air';
import { GROUND_KM } from './air';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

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
  webgl = false;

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
