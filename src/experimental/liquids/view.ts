/**
 * The camera on the tank, shared by both versions of the liquid: it frames the tank inside the part of the picture that
 * no panel covers, and turns a point of the picture into a point in the tank.
 */
import { BASIN_DIMS } from './types';

export type Vec3 = [number, number, number];

/** Shares of the picture (0 to 1) covered by panels. The tank is framed in what is left. */
export interface LiquidInset { top: number; right: number; bottom: number; left: number }

export interface LiquidCamera { camYaw: number; camPitch: number; camDist: number; inset: LiquidInset }

export interface BasinView { eye: Vec3; target: Vec3; right: Vec3; up: Vec3; back: Vec3; dist: number; scaleX: number; scaleY: number; shiftX: number; shiftY: number }

const FOCAL = 1 / Math.tan((40 * Math.PI) / 360);
const NEAR = 0.1, FAR = 40;

export function basinView(cam: LiquidCamera, width: number, height: number): BasinView {
  const { top, right, bottom, left } = cam.inset;
  const freeW = Math.max(0.2, 1 - left - right), freeH = Math.max(0.2, 1 - top - bottom);
  const aspect = width / height;
  const dist = (cam.camDist * Math.max(1, 1.38 / Math.max(0.38, (aspect * freeW) / freeH))) / freeH;
  const sy = Math.sin(cam.camYaw), cy = Math.cos(cam.camYaw), sp = Math.sin(cam.camPitch), cp = Math.cos(cam.camPitch);
  const target: Vec3 = [0, 0.38, 0];
  const back: Vec3 = [sy * cp, sp, cy * cp];
  return {
    eye: [target[0] + back[0] * dist, target[1] + back[1] * dist, target[2] + back[2] * dist],
    target, back, dist,
    right: [cy, 0, -sy],
    up: [-sy * sp, cp, -cy * sp],
    scaleX: FOCAL / aspect, scaleY: FOCAL,
    // Where the middle of the free part lies, -1 to 1, up and right positive.
    shiftX: left - right, shiftY: bottom - top,
  };
}

export function viewMatrix({ eye, right: r, up: u, back: b }: BasinView, out: Float32Array): Float32Array {
  const dot = (a: Vec3) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  out.set([r[0], u[0], b[0], 0, r[1], u[1], b[1], 0, r[2], u[2], b[2], 0, dot(r), dot(u), dot(b), 1]);
  return out;
}

/** The projection and its inverse. Depth runs from 0 to 1 on WebGPU and from -1 to 1 on WebGL. */
export function projection(v: BasinView, backend: 'webgpu' | 'webgl', out: Float32Array, inverse: Float32Array): void {
  const nf = 1 / (NEAR - FAR);
  const z = backend === 'webgpu' ? FAR * nf : (FAR + NEAR) * nf;
  const w = backend === 'webgpu' ? FAR * NEAR * nf : 2 * FAR * NEAR * nf;
  out.set([v.scaleX, 0, 0, 0, 0, v.scaleY, 0, 0, -v.shiftX, -v.shiftY, z, -1, 0, 0, w, 0]);
  inverse.set([1 / v.scaleX, 0, 0, 0, 0, 1 / v.scaleY, 0, 0, 0, 0, 0, 1 / w, -v.shiftX / v.scaleX, -v.shiftY / v.scaleY, -1, z / w]);
}

export function multiply(a: Float32Array, b: Float32Array, out: Float32Array): Float32Array {
  for (let c = 0; c < 16; c += 4) {
    for (let r = 0; r < 4; r++) out[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3];
  }
  return out;
}

/**
 * The point in the tank under a point of the picture (`x` and `y` from 0 to 1, from the top left), on the upright plane
 * through the middle of the tank that faces the camera.
 */
export function pointInBasin(v: BasinView, x: number, y: number): Vec3 {
  const a = ((x * 2 - 1 - v.shiftX) / v.scaleX) * v.dist, b = ((1 - y * 2 - v.shiftY) / v.scaleY) * v.dist;
  const hold = (k: 0 | 1 | 2, least: number, most: number) => Math.max(least, Math.min(most, v.target[k] + v.right[k] * a + v.up[k] * b));
  return [hold(0, 0.08 - BASIN_DIMS.halfW, BASIN_DIMS.halfW - 0.08), hold(1, 0.08, BASIN_DIMS.height - 0.1), hold(2, 0.08 - BASIN_DIMS.halfD, BASIN_DIMS.halfD - 0.08)];
}
