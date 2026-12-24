/** Behind the boat in play, drifting round the harbour on the title, and on the jetty in the morning. */
import * as THREE from 'three/webgpu';
import type { Boat } from './boat';
import type { Spot } from './layout';
import type { World } from './world';

export type Shot = 'title' | 'chase' | 'ashore' | 'dawn' | 'dawnLight';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Rig {
  readonly camera = new THREE.PerspectiveCamera(56, 1, 0.55, 4200);
  shot: Shot = 'title';
  shakeOn = true;
  private yaw = 0;
  private height = 5;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookHeld = 0;
  private trauma = 0;
  private clock = 0;
  private near = 0;
  private side = 1;
  private cut = true;
  private readonly at = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly toLook = new THREE.Vector3();
  private readonly prev = new THREE.Vector3();
  private readonly prevLook = new THREE.Vector3();
  private blend = 1;

  /** Change shot. `glide` seconds to move there, or 0 to cut. */
  set(shot: Shot, glide = 0): void {
    if (shot === this.shot && !this.cut) return;
    this.shot = shot;
    this.clock = 0;
    this.cut = glide === 0;
    this.blend = glide === 0 ? 1 : 0;
    this.glide = glide;
    this.prev.copy(this.at);
    this.prevLook.copy(this.look);
    if (glide === 0) this.lookYaw = this.lookPitch = 0;
  }
  private glide = 0;

  shake(amount: number): void {
    if (this.shakeOn) this.trauma = Math.min(1, this.trauma + amount);
  }
  /** Look around: radians. Lets go by itself a moment after the last touch. */
  turn(dx: number, dy: number): void {
    this.lookYaw = wrap(this.lookYaw - dx);
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch + dy, -0.35, 0.7);
    this.lookHeld = 1.4;
  }

  update(dt: number, aspect: number, boat: Boat, world: World, target: Spot | null): void {
    this.clock += dt;
    const h = boat.hull;
    // Upright screens see a narrow slice, so they stand further back and look wider.
    const tall = THREE.MathUtils.clamp((1.15 - aspect) / 0.65, 0, 1);
    let fov = 56 + tall * 13;
    if (this.shot === 'chase') {
      const pace = Math.max(0, h.speed) / h.spec.boostSpeed;
      this.lookHeld -= dt;
      if (this.lookHeld < 0) {
        this.lookYaw *= Math.exp(-dt * 2.4);
        this.lookPitch *= Math.exp(-dt * 2.4);
      }
      // Alongside somebody, come down and round so both boat and person are in the picture.
      const close = target ? THREE.MathUtils.smoothstep(34 - Math.hypot(target.x - h.renderPosition.x, target.z - h.renderPosition.z), 0, 20) : 0;
      this.near += (close - this.near) * (1 - Math.exp(-dt * 1.3));
      let want = h.renderYaw;
      if (target && this.near > 0.02) {
        const to = Math.atan2(target.x - h.renderPosition.x, target.z - h.renderPosition.z);
        const off = wrap(to - h.renderYaw);
        if (Math.abs(off) > 0.2) this.side = Math.sign(off);
        // Somebody dead ahead would be hidden by the cabin: look past one side of it.
        const past = this.side * 0.6 * Math.max(0, 1 - Math.abs(off) / 0.8);
        want += (THREE.MathUtils.clamp(off, -1.25, 1.25) * 0.62 + past) * this.near;
      }
      if (this.cut) this.yaw = want;
      this.yaw += wrap(want - this.yaw) * (1 - Math.exp(-dt * (1.7 + pace * 1.6)));
      const yaw = this.yaw + this.lookYaw;
      const distance = (13.2 + pace * 2.6 + tall * 3.5) * (1 - this.near * 0.2);
      const rise = 4.7 + tall * 1.6 + this.near * 0.3 + this.lookPitch * 9;
      this.to.set(h.renderPosition.x - Math.sin(yaw) * distance, 0, h.renderPosition.z - Math.cos(yaw) * distance);
      // Ride over the waves, never through them.
      const floor = Math.max(world.sea.heightAt(this.to.x, this.to.z), world.sea.heightAt((this.to.x + h.renderPosition.x) / 2, (this.to.z + h.renderPosition.z) / 2) * 0.8) + 2;
      const level = Math.max(h.renderPosition.y * 0.55 + rise, floor, world.terrain.heightAt(this.to.x, this.to.z) + 1.8);
      this.height = this.cut ? level : this.height + (level - this.height) * (1 - Math.exp(-dt * (level > this.height ? 4.5 : 2)));
      this.to.y = this.height;
      const ahead = 7 + pace * 7;
      this.toLook.set(h.renderPosition.x + Math.sin(yaw) * ahead, h.renderPosition.y * 0.7 + 1.9 - this.lookPitch * 6 + tall * 0.5, h.renderPosition.z + Math.cos(yaw) * ahead);
      fov += pace * 8;
    } else {
      this.scenic(tall);
      if (this.shot !== 'title') this.to.y = Math.max(this.to.y, world.sea.heightAt(this.to.x, this.to.z) + 1.1);
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.glide);
      const k = this.blend * this.blend * (3 - 2 * this.blend);
      this.at.lerpVectors(this.prev, this.to, k);
      // Up and over what lies between, as on a crane.
      this.at.y += Math.sin(k * Math.PI) * Math.min(5, this.prev.distanceTo(this.to) * 0.16);
      this.look.lerpVectors(this.prevLook, this.toLook, k);
    } else {
      this.at.copy(this.to);
      this.look.copy(this.toLook);
    }
    this.cut = false;
    const cam = this.camera;
    cam.position.copy(this.at);
    cam.lookAt(this.look);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    if (this.trauma > 0) {
      const k = this.trauma * this.trauma, t = performance.now() / 1000;
      cam.rotateX(Math.sin(t * 47) * 0.017 * k);
      cam.rotateY(Math.sin(t * 39 + 1) * 0.014 * k);
      cam.rotateZ(Math.sin(t * 33 + 2) * 0.026 * k);
    }
    // She heels a little with the boat.
    if (this.shot === 'chase') cam.rotateZ(-h.roll * 0.12);
    if (Math.abs(cam.fov - fov) > 0.02 || cam.aspect !== aspect) {
      cam.fov += (fov - cam.fov) * (this.blend < 1 || this.clock < 0.1 ? 1 : 1 - Math.exp(-dt * 3));
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  private scenic(tall: number): void {
    const t = this.clock;
    switch (this.shot) {
      case 'title': {
        // Low over the water, the boat close by and the village behind her.
        const a = -0.16 + Math.sin(t * 0.045) * 0.13;
        this.to.set(20 + Math.sin(a) * 19, 2.9 + Math.sin(t * 0.1) * 0.25, 178 + Math.cos(a) * 19);
        // Upright, the title covers the lower half: the boat sits in the middle of the upper one.
        this.toLook.set(8 + tall * 14, 6.4 - tall * 8.4, 140);
        break;
      }
      case 'ashore':
        this.to.set(4 - t * 0.12, 4.3, 205 - t * 0.2);
        this.toLook.set(27, 3, 180);
        break;
      case 'dawn':
        this.to.set(15 - t * 0.35, 3.1 + t * 0.09, 203 + t * 0.5);
        this.toLook.set(30, 3.2 + t * 0.02, 188);
        break;
      case 'dawnLight':
        this.to.set(300 - t * 1.2, 11 + t * 0.12, -236 - t * 0.5);
        this.toLook.set(474, 21, -122);
        break;
      case 'chase':
        break;
    }
  }
}
