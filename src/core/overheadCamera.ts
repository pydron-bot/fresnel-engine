/**
 * Level-Horizon Soft-Follow Overhead Camera Rig (`OverheadCameraRig`), sitting beside `GameCameraRig`
 * for top-down / isometric action games:
 *  - Strictly level horizon at all times (`up = (0, 1, 0)`, `lookAt.x === camera.position.x` — zero yaw roll/tilt).
 *  - Soft velocity lead (1.5–2 m ahead of movement direction) that eases smoothly to rest when standing still.
 *  - Clamped strictly inside room bounds so the camera never reveals empty void beyond the walls
 *    (when a room is narrower than the viewport, centers cleanly along that axis).
 *  - Ground-plane visibility bounds & screen-edge projection helpers for off-screen enemy markers and
 *    "nobody strikes from outside the picture" discipline.
 */
import * as THREE from 'three';

export interface OverheadRoomBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface OverheadTargetState {
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  shakeX?: number;
  shakeZ?: number;
}

export interface OverheadFraming {
  /** Camera height above the ground plane (`y = 0`). */
  height: number;
  /** Camera offset behind the look point along `+Z`. */
  offsetZ: number;
  /** Vertical height on the look axis (`y = 0` for flat arena, higher to show backdrop sky). */
  lookY?: number;
  /** How far ahead of movement direction the focus point softly leads (m). Default `1.75`. */
  leadDist?: number;
  /** Speed threshold below which lead gently fades out (m/s). Default `0.4`. */
  standDeadzone?: number;
  /** Exponential damping rate for focus follow (`1/s`). Default `5.5`. */
  followRate?: number;
  /** Extra horizontal/vertical world-space margin kept inside bounds (m). */
  boundsPadX?: number;
  boundsPadZ?: number;
}

export interface VisibleGroundBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface EdgeProjection {
  onScreen: boolean;
  /** CSS pixel coordinates inside `[padPx, vw - padPx] × [padPx, vh - padPx]`. */
  x: number;
  y: number;
  /** Arrow angle in radians (`0` = right, `PI/2` = down). */
  angle: number;
}

export class OverheadCameraRig {
  private focusX = 0;
  private focusZ = 0;
  private leadX = 0;
  private leadZ = 0;
  private initialized = false;
  private readonly tmpV = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {
    this.camera.up.set(0, 1, 0);
  }

  /** Jump straight to the next target position (room entry / teleport), never easing across rooms. */
  snap(): void {
    this.initialized = false;
  }

  update(
    dt: number,
    target: OverheadTargetState,
    bounds: OverheadRoomBounds,
    framing: OverheadFraming,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const leadDist = framing.leadDist ?? 1.75;
    const deadzone = framing.standDeadzone ?? 0.4;
    const followRate = framing.followRate ?? 5.5;
    const lookY = framing.lookY ?? 0;

    // Velocity-based soft lead (still when standing!)
    const vx = target.vx ?? 0;
    const vz = target.vz ?? 0;
    const spd = Math.hypot(vx, vz);
    let wantLeadX = 0;
    let wantLeadZ = 0;
    if (spd > deadzone) {
      const ramp = Math.min(1, (spd - deadzone) / 2.2);
      wantLeadX = (vx / spd) * leadDist * ramp;
      wantLeadZ = (vz / spd) * leadDist * ramp;
    }

    if (!this.initialized) {
      this.leadX = wantLeadX;
      this.leadZ = wantLeadZ;
      this.focusX = target.x + this.leadX;
      this.focusZ = target.z + this.leadZ;
      this.initialized = true;
    } else {
      const leadK = 1 - Math.exp(-safeDt * 4.2);
      const posK = 1 - Math.exp(-safeDt * followRate);
      this.leadX += (wantLeadX - this.leadX) * leadK;
      this.leadZ += (wantLeadZ - this.leadZ) * leadK;
      this.focusX += (target.x + this.leadX - this.focusX) * posK;
      this.focusZ += (target.z + this.leadZ - this.focusZ) * posK;
    }

    // Clamp focus strictly inside room bounds so the camera never drifts outside the room.
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * Math.hypot(framing.height - lookY, framing.offsetZ);
    const halfW = halfH * this.camera.aspect;
    const clampX = Math.max(0, halfW - (framing.boundsPadX ?? 0.8));
    const clampZ = Math.max(0, halfH * 0.62 - (framing.boundsPadZ ?? 0.6));

    const minFX = bounds.minX + clampX;
    const maxFX = bounds.maxX - clampX;
    const minFZ = bounds.minZ + clampZ;
    const maxFZ = bounds.maxZ - clampZ;

    const clampedX = minFX >= maxFX ? (bounds.minX + bounds.maxX) * 0.5 : THREE.MathUtils.clamp(this.focusX, minFX, maxFX);
    const clampedZ = minFZ >= maxFZ ? (bounds.minZ + bounds.maxZ) * 0.5 : THREE.MathUtils.clamp(this.focusZ, minFZ, maxFZ);

    const sx = target.shakeX ?? 0;
    const sz = target.shakeZ ?? 0;

    // Strictly level horizon: camera.up = (0,1,0) and lookAt.x === camera.position.x (ZERO yaw tilt!)
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(clampedX + sx, framing.height, clampedZ + framing.offsetZ + sz);
    this.camera.lookAt(clampedX + sx, lookY, clampedZ + sz);
    this.camera.updateMatrixWorld();
  }

  /** Intersect the 4 viewport corners with `y = 0` to get the exact visible world rectangle. */
  getVisibleBounds(inset = 0.6): VisibleGroundBounds {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const corners: Array<[number, number]> = [
      [-1, -1], [1, -1], [-1, 1], [1, 1],
    ];
    for (const [nx, ny] of corners) {
      this.tmpV.set(nx, ny, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      if (Math.abs(this.tmpV.y) < 1e-4) continue;
      const t = -this.camera.position.y / this.tmpV.y;
      if (t <= 0) continue;
      const wx = this.camera.position.x + this.tmpV.x * t;
      const wz = this.camera.position.z + this.tmpV.z * t;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    return {
      minX: minX + inset,
      maxX: maxX - inset,
      minZ: minZ + inset,
      maxZ: maxZ - inset,
    };
  }

  /** Project a world ground point onto viewport CSS pixels, clamping off-screen targets to the screen edge. */
  projectToEdge(wx: number, wy: number, wz: number, vw: number, vh: number, padPx = 22): EdgeProjection {
    this.tmpV.set(wx, wy, wz).project(this.camera);
    let nx = this.tmpV.x;
    let ny = this.tmpV.y;
    const behind = this.tmpV.z > 1;
    if (behind) {
      nx = -nx;
      ny = -ny;
    }
    const onScreen = !behind && nx >= -0.96 && nx <= 0.96 && ny >= -0.96 && ny <= 0.96;
    const sx = (nx * 0.5 + 0.5) * vw;
    const sy = (-ny * 0.5 + 0.5) * vh;
    if (onScreen) return { onScreen: true, x: sx, y: sy, angle: 0 };

    const cx = vw * 0.5;
    const cy = vh * 0.5;
    let dx = sx - cx;
    let dy = sy - cy;
    const maxW = Math.max(10, cx - padPx);
    const maxH = Math.max(10, cy - padPx);
    const scale = Math.max(Math.abs(dx) / maxW, Math.abs(dy) / maxH, 1e-4);
    dx /= scale;
    dy /= scale;
    return {
      onScreen: false,
      x: cx + dx,
      y: cy + dy,
      angle: Math.atan2(dy, dx),
    };
  }
}
