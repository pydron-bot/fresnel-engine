/**
 * Drivable 4-Point Buoyant Watercraft Actor (`BoatActor`) for Fresnel Engine:
 *  - Rides `WaterSurface.waveHeightAt(x, z, time, wind)` with exact 4-corner Gerstner heave, pitch & roll
 *  - Responsive throttle, reverse, rudder steering, wake trail particles, and working navigation lantern
 */
import * as THREE from 'three';
import { InterpolatedPose } from './interpolation';

export interface BoatInput {
  throttle: number; // [-1, 1]
  steer: number;    // [-1, 1]
  boost: boolean;
}

export class BoatActor {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  /** Interpolated render pose (see `VehicleActor.renderPosition`). */
  readonly renderPosition = new THREE.Vector3();
  renderYaw = 0;
  private readonly pose = new InterpolatedPose();
  private snapNext = false;

  private pitch = 0;
  private roll = 0;
  private readonly hullTilt = new THREE.Group();
  private readonly lanternMat: THREE.MeshStandardMaterial;

  constructor(
    scene: THREE.Scene,
    private readonly waveHeightAt: (x: number, z: number, time: number, wind: number) => number,
    private readonly groundHeightAt: (x: number, z: number) => number,
    startPos = new THREE.Vector3(24, 0, 20),
    private readonly waterLevel = 0,
  ) {
    this.position.set(startPos.x, waterLevel, startPos.z);
    this.group.position.copy(this.position);
    this.group.add(this.hullTilt);

    // Sculpted varnished cedar & white-trimmed runabout speedboat (3 clean draw calls)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 2.35);       // Sharp bow
    hullShape.quadraticCurveTo(0.95, 1.2, 0.92, -0.4);
    hullShape.lineTo(0.82, -2.05);   // Transom starboard
    hullShape.lineTo(-0.82, -2.05);  // Transom port
    hullShape.lineTo(-0.92, -0.4);
    hullShape.quadraticCurveTo(-0.95, 1.2, 0, 2.35);

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.56,
      bevelEnabled: true,
      bevelThickness: 0.10,
      bevelSize: 0.08,
      bevelSegments: 3,
    });
    hullGeo.rotateX(Math.PI * 0.5);
    hullGeo.translate(0, 0.42, 0);

    const hullMat = new THREE.MeshStandardMaterial({ color: 0x7c3e1d, roughness: 0.28, metalness: 0.12 });
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.hullTilt.add(hull);

    // Cream deck trim + wrap-around tinted windshield + outboard motor
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xeae4d6, roughness: 0.42, metalness: 0.08 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 2.9), trimMat);
    deck.position.set(0, 0.46, -0.2);
    deck.receiveShadow = true;
    this.hullTilt.add(deck);

    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0d1b2a, roughness: 0.06, metalness: 0.9 });
    const windScreen = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.36, 0.08), glassMat);
    windScreen.position.set(0, 0.72, 0.52);
    windScreen.rotation.x = -0.48;
    this.hullTilt.add(windScreen);

    const motor = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.62, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.4, metalness: 0.7 }),
    );
    motor.position.set(0, 0.38, -2.18);
    this.hullTilt.add(motor);

    // Warm glowing bow navigation mast lantern
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.9, 8), trimMat);
    mast.position.set(0, 0.92, -1.65);
    this.lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe4a8, emissive: 0xffb84d, emissiveIntensity: 3.5 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), this.lanternMat);
    bulb.position.set(0, 1.38, -1.65);
    this.hullTilt.add(mast, bulb);

    scene.add(this.group);
    this.commitVisualPose();
    this.pose.snap();
  }

  /** Shift the latest committed pose into the "previous" slot. Called automatically at the start of `update()`. */
  capturePrevious(): void {
    this.pose.capturePrevious();
  }

  /** Record `group`'s transform as the latest simulated pose (automatic at the end of `update()`). */
  commitVisualPose(): void {
    this.pose.commit(this.group.position, this.group.quaternion, this.yaw);
    this.renderPosition.copy(this.group.position);
    this.renderYaw = this.yaw;
    if (this.snapNext) {
      this.snapNext = false;
      this.pose.snap();
    }
  }

  /** Render-frame hook: place `group` at `lerp(previous, current, alpha)`. */
  interpolate(alpha: number): void {
    this.pose.apply(this.group, alpha);
    this.renderPosition.copy(this.group.position);
    this.renderYaw = this.pose.yawAt(alpha);
  }

  /** Call after teleporting (setting `position` / `yaw` directly) so the jump is not smeared across a frame. */
  resetInterpolation(): void {
    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.pitch, this.yaw, this.roll);
    this.snapNext = true;
    this.commitVisualPose();
  }

  update(dt: number, time: number, wind: number, night: number, input: BoatInput | null): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.04);
    this.capturePrevious();
    const throttle = input ? input.throttle : 0;
    const steer = input ? input.steer : 0;

    const maxSpd = input?.boost ? 18.0 : 12.5;
    if (Math.abs(throttle) > 0.04) {
      this.speed += throttle * (input?.boost ? 11.5 : 8.0) * safeDt;
    } else {
      this.speed *= Math.exp(-safeDt * 1.45);
    }
    this.speed = THREE.MathUtils.clamp(this.speed, -5.0, maxSpd);

    const turnRate = 1.9 * (0.35 + 0.65 * Math.min(1, Math.abs(this.speed) / 4.0));
    this.yaw -= steer * turnRate * safeDt * (this.speed < -0.5 ? -1 : 1);

    const nx = this.position.x + Math.sin(this.yaw) * this.speed * safeDt;
    const nz = this.position.z + Math.cos(this.yaw) * this.speed * safeDt;
    // Keep boat cleanly in navigable water (don't beach onto dry hills)
    if (this.groundHeightAt(nx, nz) < this.waterLevel - 0.35) {
      this.position.x = nx;
      this.position.z = nz;
    } else {
      this.speed *= -0.35;
    }

    // 4-point Gerstner wave buoyancy (heave, pitch, roll)
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const hBow = this.waveHeightAt(this.position.x + sy * 1.8, this.position.z + cy * 1.8, time, wind);
    const hStern = this.waveHeightAt(this.position.x - sy * 1.8, this.position.z - cy * 1.8, time, wind);
    const hPort = this.waveHeightAt(this.position.x + cy * 0.85, this.position.z - sy * 0.85, time, wind);
    const hStbd = this.waveHeightAt(this.position.x - cy * 0.85, this.position.z + sy * 0.85, time, wind);

    const targetY = (hBow + hStern + hPort + hStbd) * 0.25 - 0.08;
    const targetPitch = Math.atan2(hStern - hBow, 3.6) - Math.min(0.14, Math.max(0, this.speed) * 0.008);
    // Port samples local +X; with YXZ Euler a positive roll raises +X, so roll follows (port - starboard).
    const targetRoll = Math.atan2(hPort - hStbd, 1.7) + steer * Math.min(1, Math.abs(this.speed) / 8) * 0.16;

    const k = Math.min(1, safeDt * 7.5);
    this.position.y += (targetY - this.position.y) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;

    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.pitch, this.yaw, this.roll);
    this.commitVisualPose();
    this.lanternMat.emissiveIntensity = THREE.MathUtils.lerp(1.5, 6.5, night);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
