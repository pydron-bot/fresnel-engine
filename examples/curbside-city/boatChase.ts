/**
 * The view behind a boat (`BoatChase`): Rescue Seven's from Storm Rescue. It lags into turns, rides over the waves and
 * never through them, comes down and round when somebody waits in the water, and heels a little with the hull. Built for
 * her 9.4 m; a smaller boat is seen from nearer.
 */
import * as THREE from 'three';
import type { BuoyantHull } from '../../src/physics/buoyantHull';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class BoatChase {
  /** Where the view looks, rad; the bow's heading once it has swung round. */
  yaw = 0;
  /** The next frame is a new shot, not the last one gone on. */
  cut = true;
  private height = 5;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookHeld = 0;
  private near = 0;
  private side = 1;
  private trauma = 0;
  private clock = 0;
  private glide = 1;
  private readonly to = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly fromTurn = new THREE.Quaternion();

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly surface: (x: number, z: number) => number, private readonly ground: (x: number, z: number) => number) {}

  /** Aboard: over from wherever the camera is, in a second. */
  board(yaw: number): void {
    this.cut = true;
    this.glide = 0;
    this.yaw = yaw;
    this.lookYaw = this.lookPitch = this.near = 0;
    this.from.copy(this.camera.position);
    this.fromTurn.copy(this.camera.quaternion);
  }
  /** A slam or a crash, 0 … 1. */
  shake(amount: number): void { this.trauma = Math.min(1, this.trauma + amount); }
  /** Look around, rad: to the left, and up. It lets go by itself a moment after the last touch. */
  turn(dx: number, dy: number): void {
    if (Math.abs(dx) + Math.abs(dy) < 1e-6) return;
    this.lookYaw = wrap(this.lookYaw + dx);
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy, -0.35, 0.7);
    this.lookHeld = 1.4;
  }

  /** One drawn frame. `target`: somebody in the water to keep in the picture. `heel`: off for reduced motion. */
  update(dt: number, h: BuoyantHull, target: { x: number; z: number } | null, heel = true): void {
    const cam = this.camera, size = 0.45 + (0.55 * h.spec.length) / 9.4, tall = THREE.MathUtils.clamp((1.15 - cam.aspect) / 0.65, 0, 1), pace = Math.max(0, h.speed) / h.spec.boostSpeed, p = h.renderPosition;
    this.lookHeld -= dt;
    if (this.lookHeld < 0) {
      this.lookYaw *= Math.exp(-dt * 2.4);
      this.lookPitch *= Math.exp(-dt * 2.4);
    }
    const close = target ? THREE.MathUtils.smoothstep(34 - Math.hypot(target.x - p.x, target.z - p.z), 0, 20) : 0;
    this.near += (close - this.near) * (1 - Math.exp(-dt * 1.3));
    let want = h.renderYaw;
    if (target && this.near > 0.02) {
      const off = wrap(Math.atan2(target.x - p.x, target.z - p.z) - h.renderYaw);
      if (Math.abs(off) > 0.2) this.side = Math.sign(off);
      // Somebody dead ahead would be hidden by the cabin: look past one side of it.
      want += (THREE.MathUtils.clamp(off, -1.25, 1.25) * 0.62 + this.side * 0.6 * Math.max(0, 1 - Math.abs(off) / 0.8)) * this.near;
    }
    if (this.cut) this.yaw = want;
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * (1 - Math.exp(-dt * (1.7 + pace * 1.6))));
    const yaw = this.yaw + this.lookYaw, distance = (13.2 + pace * 2.6 + tall * 3.5) * (1 - this.near * 0.2) * size, rise = (4.7 + tall * 1.6 + this.near * 0.3 + this.lookPitch * 9) * size;
    this.to.set(p.x - Math.sin(yaw) * distance, 0, p.z - Math.cos(yaw) * distance);
    const floor = Math.max(this.surface(this.to.x, this.to.z), this.surface((this.to.x + p.x) / 2, (this.to.z + p.z) / 2) * 0.8) + 2 * size;
    const level = Math.max(p.y * 0.55 + rise, floor, this.ground(this.to.x, this.to.z) + 1.8);
    this.height = this.cut ? level : this.height + (level - this.height) * (1 - Math.exp(-dt * (level > this.height ? 4.5 : 2)));
    this.to.y = this.height;
    const ahead = (7 + pace * 7) * size;
    this.look.set(p.x + Math.sin(yaw) * ahead, p.y * 0.7 + (1.9 - this.lookPitch * 6 + tall * 0.5) * size, p.z + Math.cos(yaw) * ahead);
    cam.up.set(0, 1, 0);
    cam.position.copy(this.to);
    cam.lookAt(this.look);
    this.clock += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    if (this.trauma > 0) {
      const k = this.trauma * this.trauma, t = this.clock;
      cam.rotateX(Math.sin(t * 47) * 0.017 * k);
      cam.rotateY(Math.sin(t * 39 + 1) * 0.014 * k);
      cam.rotateZ(Math.sin(t * 33 + 2) * 0.026 * k);
    }
    if (heel) cam.rotateZ(-h.roll * 0.12);
    if (this.glide < 1) {
      this.glide = Math.min(1, this.glide + dt);
      const k = this.glide * this.glide * (3 - 2 * this.glide);
      cam.position.lerpVectors(this.from, this.to, k);
      cam.quaternion.slerpQuaternions(this.fromTurn, cam.quaternion.clone(), k);
    }
    const fov = 56 + tall * 13 + pace * 8;
    if (Math.abs(cam.fov - fov) > 0.02) {
      cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 3));
      cam.updateProjectionMatrix();
    }
    this.cut = false;
  }
}
