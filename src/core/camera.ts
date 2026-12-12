/**
 * Multi-mode Spring-Damped Game Camera Rig (`chase` for vehicles, `thirdPerson` for characters,
 * `orbit` for inspection) with automatic terrain clearance clamping, dynamic speed FOV & trauma shake.
 */
import * as THREE from 'three';

export type CameraRigMode = 'chase' | 'thirdPerson' | 'orbit';

export interface CameraTargetState {
  position: THREE.Vector3;
  yaw: number;
  speed: number;
}

export class GameCameraRig {
  mode: CameraRigMode = 'chase';
  yaw = 0.45;
  pitch = 0.28;
  distance = 8.5;
  baseFov = 58;
  private trauma = 0;
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private initialized = false;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly groundHeightAt?: (x: number, z: number) => number,
  ) {}

  addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(
    dt: number,
    target: CameraTargetState,
    lookX: number,
    lookY: number,
    zoomDelta: number,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.yaw += lookX;
    this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, 0.06, 1.15);
    this.distance = THREE.MathUtils.clamp(this.distance + zoomDelta, 3.2, 26.0);

    // Gentle auto-align behind moving vehicle when player isn't actively orbiting
    if (this.mode === 'chase' && Math.abs(lookX) < 1e-4 && Math.abs(target.speed) > 1.2) {
      const behind = target.yaw + Math.PI;
      let diff = behind - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, safeDt * 2.8);
    }

    const dist = this.mode === 'thirdPerson' ? Math.min(this.distance, 6.2) : this.distance;
    const lookYOff = this.mode === 'chase' ? 1.35 : 1.55;
    const horiz = Math.cos(this.pitch) * dist;
    const vert = Math.sin(this.pitch) * dist;

    this.desiredPos.set(
      target.position.x + Math.sin(this.yaw) * horiz,
      target.position.y + lookYOff + vert,
      target.position.z + Math.cos(this.yaw) * horiz,
    );
    if (this.groundHeightAt) {
      const minY = this.groundHeightAt(this.desiredPos.x, this.desiredPos.z) + 0.65;
      if (this.desiredPos.y < minY) this.desiredPos.y = minY;
    }

    this.desiredLook.set(target.position.x, target.position.y + lookYOff, target.position.z);

    if (!this.initialized) {
      this.camera.position.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
      this.initialized = true;
    } else {
      const posK = 1 - Math.exp(-safeDt * 9.5);
      const lookK = 1 - Math.exp(-safeDt * 14.0);
      this.camera.position.lerp(this.desiredPos, posK);
      this.currentLook.lerp(this.desiredLook, lookK);
    }

    // Dynamic speed FOV (gives visceral acceleration feel in vehicles!)
    const speedFov = this.mode === 'chase' ? Math.min(14, Math.abs(target.speed) * 0.48) : 0;
    const nextFov = this.baseFov + speedFov;
    if (Math.abs(this.camera.fov - nextFov) > 0.05) {
      this.camera.fov += (nextFov - this.camera.fov) * Math.min(1, safeDt * 6);
      this.camera.updateProjectionMatrix();
    }

    // Trauma-squared micro camera shake
    if (this.trauma > 0.001) {
      const s = this.trauma * this.trauma * 0.25;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.trauma = Math.max(0, this.trauma - safeDt * 2.4);
    }

    this.camera.lookAt(this.currentLook);
  }
}
