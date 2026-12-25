/**
 * Multi-mode Spring-Damped Game Camera Rig (`chase` for vehicles, `thirdPerson` for characters,
 * `firstPerson` for cockpit / FPS eye-level look, `orbit` for inspection) with automatic terrain
 * clearance clamping, dynamic speed/ADS FOV & trauma shake.
 */
import * as THREE from 'three';

export type CameraRigMode = 'chase' | 'thirdPerson' | 'firstPerson' | 'orbit';

export interface CameraTargetState {
  /**
   * Target position. The rig runs at render rate, so pass the actor's INTERPOLATED render pose
   * (`actor.renderPosition` / `actor.renderYaw` after `actor.interpolate(alpha)`), not the raw fixed-step
   * `position` — `firstPerson` mode places the eye directly on it, so a raw sim pose judders whenever a
   * frame runs 0 or 2 fixed steps.
   */
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  /** Optional eye height override for `firstPerson` mode (default `1.62` m). */
  eyeHeight?: number;
  /** Optional forward cockpit offset along target yaw for vehicles in `firstPerson` mode. */
  cockpitForward?: number;
  /** Optional ADS (Aim-Down-Sights) zoom factor `0..1`. */
  ads?: number;
  /**
   * `chase` mode framing for the vehicle followed (v6.6.1: scale it to the vehicle, so a bus stays in frame): the
   * distance multiplier (default 1), the height looked at above its origin (default 1.35 m) and how far ahead of it
   * (default 0). The rig eases between framings (switching vehicles never jumps).
   */
  chaseScale?: number;
  /** Optional signed anticipation in radians. Only affects automatic chase alignment. */
  chaseYawLead?: number;
  lookHeight?: number;
  lookAhead?: number;
  /** `firstPerson`: the eye's full world position (overrides `position` + `eyeHeight` / `cockpitForward`). */
  eye?: THREE.Vector3;
}

/** How strongly a chase camera answers to the drive (each 1 as designed, 0 off). Set `GameCameraRig.feel`. */
export interface ChaseFeel {
  /** Falls back under power and closes in under braking. */
  surge: number;
  /** The view opens and sinks toward the road at speed. */
  speed: number;
  /** Rolls into a turn. */
  lean: number;
  /** Road buzz at speed, and the jolt of {@link GameCameraRig.kick}. Turn off for reduced motion. */
  shake: number;
}

/** A spring at rest at 0, critically damped enough to settle in about half a second. */
class Jolt {
  value = 0;
  private speed = 0;
  kick(v: number): void {
    this.speed += v;
  }
  step(dt: number): number {
    // Two half steps keep it stable at 20 frames a second.
    for (let i = 0; i < 2; i++) {
      this.speed += (-190 * this.value - 15 * this.speed) * dt * 0.5;
      this.value += this.speed * dt * 0.5;
    }
    return this.value;
  }
}

/** Smooth noise about 0, for a shake that reads as mass and not static. */
const waver = (t: number, seed: number): number =>
  Math.sin(t * 27.3 + seed * 11.7) * 0.5 + Math.sin(t * 41.1 + seed * 23.3) * 0.3 + Math.cos(t * 63.9 + seed * 7.1) * 0.2;

export class GameCameraRig {
  mode: CameraRigMode = 'chase';
  yaw = 0.45;
  pitch = 0.28;
  distance = 8.5;
  baseFov = 58;
  adsFov = 46;
  eyeHeight = 1.62;
  /** `chase` answers to acceleration, speed, turns and knocks. Null (the default) keeps the plain follow. */
  feel: ChaseFeel | null = null;
  private lastSpeed = 0;
  private lastYaw = 0;
  private push = 0;
  private lean = 0;
  private clock = 0;
  private readonly joltX = new Jolt();
  private readonly joltY = new Jolt();
  private readonly joltZ = new Jolt();
  private readonly offset = new THREE.Vector3();
  private trauma = 0;
  private bobPhase = 0;
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private initialized = false;
  /** The chase framing now (eased toward the target's). */
  private frameScale = 1;
  private frameLookH = 1.35;
  private frameAhead = 0;
  private framed = false;
  /**
   * `chase` swing-round rate, 1/s (how fast the view turns to sit behind the vehicle). Scale it with
   * `chaseFollowStiffness` (a player setting, 6.6.2: 1 is the rig's own feel; any other value swings exponentially,
   * the same at any frame rate).
   */
  chaseFollowRate = 2.8;
  chaseFollowStiffness = 1;
  /** While true `chase` doesn't swing round behind the vehicle by itself (the player is orbiting the view). */
  holdFollow = false;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly groundHeightAt?: (x: number, z: number) => number,
  ) {}

  /** Jump straight to the next framing instead of easing there (a teleport, a respawn). */
  snap(): void {
    this.initialized = false;
  }

  /**
   * The view goes on where `from`'s is, `dx`, `dz` away: the same framing, still easing the same way (a road that
   * carries on in another world, a floating origin). `from` may be this rig itself.
   */
  carryOn(from: GameCameraRig, dx = 0, dz = 0): void {
    if (from !== this) {
      for (const k of ['mode', 'yaw', 'pitch', 'distance', 'lastSpeed', 'lastYaw', 'push', 'lean', 'clock', 'trauma', 'bobPhase', 'initialized', 'frameScale', 'frameLookH', 'frameAhead', 'framed', 'holdFollow'] as const) (this as Record<typeof k, unknown>)[k] = from[k];
      for (const k of ['joltX', 'joltY', 'joltZ'] as const) Object.assign(this[k], from[k]);
      this.offset.copy(from.offset);
      this.currentLook.copy(from.currentLook);
      this.camera.position.copy(from.camera.position);
      this.camera.quaternion.copy(from.camera.quaternion);
      this.camera.up.copy(from.camera.up);
      this.camera.fov = from.camera.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.x += dx;
    this.camera.position.z += dz;
    this.currentLook.x += dx;
    this.currentLook.z += dz;
  }

  addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Knock the chase camera along (x, y, z) by about `metres`: it springs back (a crash, a landing). Needs `feel`. */
  kick(x: number, y: number, z: number, metres: number): void {
    const length = Math.hypot(x, y, z);
    if (!this.feel || length < 1e-6 || !(metres > 0)) return;
    const v = (metres * 24 * this.feel.shake) / length;
    this.joltX.kick(x * v);
    this.joltY.kick(y * v);
    this.joltZ.kick(z * v);
  }

  /** Forward unit vector on XZ plane matching the current camera look direction. */
  getForwardXZ(out = new THREE.Vector3()): THREE.Vector3 {
    out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return out;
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
    // The last frame's shake comes off before the follow, or it would be followed.
    this.camera.position.sub(this.offset);
    this.offset.set(0, 0, 0);

    if (this.mode === 'firstPerson') {
      this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -1.35, 1.35);
      const eyeH = target.eyeHeight ?? this.eyeHeight;
      const speedAbs = Math.abs(target.speed);
      this.bobPhase += safeDt * (2.6 + speedAbs * 1.15);
      const bobAmp = target.cockpitForward ? 0.008 : Math.min(0.055, speedAbs * 0.006);
      const bobY = Math.sin(this.bobPhase * 2) * bobAmp;

      const fwdOff = target.cockpitForward ?? 0;
      if (target.eye) this.camera.position.set(target.eye.x, target.eye.y + bobY, target.eye.z);
      else {
        this.camera.position.set(
          target.position.x + Math.sin(target.yaw) * fwdOff,
          target.position.y + eyeH + bobY,
          target.position.z + Math.cos(target.yaw) * fwdOff,
        );
      }

      // Trauma-squared micro shake
      let shakeYaw = 0;
      let shakePitch = 0;
      if (this.trauma > 0.001) {
        const s = this.trauma * this.trauma;
        shakeYaw = (Math.random() - 0.5) * s * 0.05;
        shakePitch = (Math.random() - 0.5) * s * 0.05;
        this.trauma = Math.max(0, this.trauma - safeDt * 2.6);
      }

      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch + shakePitch, this.yaw + shakeYaw, 0);

      // Smooth FOV zoom (ADS vs dynamic speed)
      const ads = THREE.MathUtils.clamp(target.ads ?? 0, 0, 1);
      const speedFov = Math.min(10, speedAbs * 0.32) * (1 - ads);
      const nextFov = THREE.MathUtils.lerp(this.baseFov + speedFov, this.adsFov, ads);
      if (Math.abs(this.camera.fov - nextFov) > 0.05) {
        this.camera.fov += (nextFov - this.camera.fov) * Math.min(1, safeDt * 12);
        this.camera.updateProjectionMatrix();
      }
      this.initialized = false;
      return;
    }

    this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, 0.06, 1.15);
    this.distance = THREE.MathUtils.clamp(this.distance + zoomDelta, 3.2, 26.0);

    // Gentle auto-align behind moving vehicle when player isn't actively orbiting
    if (this.mode === 'chase' && !this.holdFollow && Math.abs(lookX) < 1e-4 && Math.abs(target.speed) > 1.2) {
      const behind = target.yaw + Math.PI + (target.chaseYawLead ?? 0);
      let diff = behind - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const rate = this.chaseFollowRate * this.chaseFollowStiffness;
      // 1 - e^(-rate·dt) (frame-rate independent); the rig's own linear step kept bit-exact at stiffness 1.
      this.yaw += diff * (this.chaseFollowStiffness !== 1 ? 1 - Math.exp(-safeDt * rate) : Math.min(1, safeDt * rate));
    }

    // Chase framing, eased (a vehicle swap glides over ~1 s instead of jumping).
    const chase = this.mode === 'chase';
    const wantScale = chase ? target.chaseScale ?? 1 : 1;
    const wantLookH = chase ? target.lookHeight ?? 1.35 : 1.55;
    const wantAhead = chase ? target.lookAhead ?? 0 : 0;
    if (!this.framed || !this.initialized) {
      this.frameScale = wantScale;
      this.frameLookH = wantLookH;
      this.frameAhead = wantAhead;
      this.framed = true;
    } else {
      const fk = 1 - Math.exp(-safeDt * 2.6);
      this.frameScale += (wantScale - this.frameScale) * fk;
      this.frameLookH += (wantLookH - this.frameLookH) * fk;
      this.frameAhead += (wantAhead - this.frameAhead) * fk;
    }
    const dist = this.mode === 'thirdPerson' ? Math.min(this.distance, 6.2) : this.distance * this.frameScale;
    const lookYOff = this.frameLookH;
    const aheadX = Math.sin(target.yaw) * this.frameAhead;
    const aheadZ = Math.cos(target.yaw) * this.frameAhead;
    const feel = chase ? this.feel : null;
    let pace = 0;
    let back = 0;
    if (feel) {
      const pull = this.initialized ? THREE.MathUtils.clamp((target.speed - this.lastSpeed) / safeDt, -22, 14) : 0;
      this.push += (pull - this.push) * (1 - Math.exp(-safeDt * 4));
      let turn = target.yaw - this.lastYaw;
      turn = this.initialized ? Math.atan2(Math.sin(turn), Math.cos(turn)) / safeDt : 0;
      const side = THREE.MathUtils.clamp((turn * target.speed) / 22, -1, 1);
      this.lean += (side * 0.05 * feel.lean - this.lean) * (1 - Math.exp(-safeDt * 5));
      this.clock += safeDt;
      const p = THREE.MathUtils.clamp((Math.abs(target.speed) - 12) / 30, 0, 1);
      pace = p * p * (3 - 2 * p) * feel.speed;
      back = (this.push > 0 ? this.push * 0.06 : this.push * 0.05) * feel.surge * this.frameScale;
      // The follow trails further the faster it goes, and the lens opens: come in by as much, so the car keeps its size.
      back -= pace * dist * 0.3;
    }
    this.lastSpeed = target.speed;
    this.lastYaw = target.yaw;
    const pitch = this.pitch * (1 - 0.3 * pace);
    const horiz = Math.cos(pitch) * (dist + back);
    const vert = Math.sin(pitch) * (dist + back);

    this.desiredPos.set(
      target.position.x + aheadX + Math.sin(this.yaw) * horiz,
      target.position.y + lookYOff + vert,
      target.position.z + aheadZ + Math.cos(this.yaw) * horiz,
    );
    if (this.groundHeightAt) {
      const minY = this.groundHeightAt(this.desiredPos.x, this.desiredPos.z) + 0.65;
      if (this.desiredPos.y < minY) this.desiredPos.y = minY;
    }

    this.desiredLook.set(target.position.x + aheadX, target.position.y + lookYOff, target.position.z + aheadZ);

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
    const nextFov = this.baseFov + speedFov + pace * 6;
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

    if (feel) {
      const buzz = pace * pace * 0.022 * feel.shake;
      this.offset.set(
        this.joltX.step(safeDt) + waver(this.clock, 1) * buzz,
        this.joltY.step(safeDt) + waver(this.clock, 2) * buzz,
        this.joltZ.step(safeDt) + waver(this.clock, 3) * buzz,
      );
      this.camera.position.add(this.offset);
    }
    this.camera.lookAt(this.currentLook);
    if (feel && Math.abs(this.lean) > 1e-5) this.camera.rotateZ(this.lean);
  }
}
