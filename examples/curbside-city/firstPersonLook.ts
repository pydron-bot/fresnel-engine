/**
 * v6.6.1: the demo's first-person camera (Fresnel's own view: the original only had its high top-down camera).
 *
 * `FirstPersonLook` gathers look input and turns it into yaw / pitch changes:
 *  - mouse: pointer lock on a click (`requestLock`), its movement looks; without the lock (refused, or before the
 *    first click) dragging with the left button held looks instead;
 *  - touch: a finger dragged on the look half of the screen (the right half; the left half left-handed) over the
 *    game itself, the bare screen between the touch controls, or the aim pad (not over the buttons or the pedals);
 *  - gamepad: the right stick (`stick`, at {@link PAD_LOOK_SPEED} rad/s full over);
 *  - `sensitivity` scales all of it, `invertY` flips up and down.
 *
 * `viewLimits` / `stepLook` keep the view where it belongs: on foot free yaw and pitch within ±{@link FOOT_PITCH};
 * in a vehicle a look round within ±{@link CAR_YAW} of straight ahead and {@link CAR_PITCH_DOWN} down /
 * {@link CAR_PITCH_UP} up, easing back ahead once left alone for {@link RECENTRE_AFTER} s.
 *
 * `hoodEye` puts a vehicle's first-person eye at its nose (the hood / bumper view: the vehicle itself is hidden
 * from the camera, so nothing of its unmodelled inside shows), or over the bars of a bike, quad or snowmobile.
 */
import { eventTime } from '../../src/core/eventTime';
import type { CarDims } from '../../src/kits/vehicles/index';

/** Mouse look, rad per pixel at sensitivity 1. */
export const MOUSE_LOOK = 0.0022;
/** Touch look, rad per pixel at sensitivity 1. */
export const TOUCH_LOOK = 0.005;
/** Gamepad right stick look at full deflection, rad/s at sensitivity 1. */
export const PAD_LOOK_SPEED = 2.6;
/** On foot: pitch limit either way, rad. */
export const FOOT_PITCH = 1.35;
/** In a vehicle: how far round from straight ahead (rad), down and up. */
export const CAR_YAW = 1.9;
export const CAR_PITCH_DOWN = 0.55;
export const CAR_PITCH_UP = 0.35;
/** In a vehicle, left alone this long (s), the view eases back ahead (at {@link RECENTRE_RATE} /s). */
export const RECENTRE_AFTER = 1.2;
export const RECENTRE_RATE = 3;

export interface LookState {
  /** Camera yaw (GameCameraRig convention: looking along (−sin yaw, −cos yaw)). */
  yaw: number;
  pitch: number;
  /** Seconds since the last look input. */
  idle: number;
}

function wrap(a: number): number {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**
 * Apply one frame's look (`dx`, `dy` rad; dy up) to `s`. `heading`: the vehicle's (nose along (sin, cos)), or null
 * on foot. In a vehicle the view stays within the limits round straight ahead and eases back there when left alone.
 */
export function stepLook(s: LookState, dx: number, dy: number, dt: number, heading: number | null): void {
  const moved = Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6;
  s.idle = moved ? 0 : s.idle + dt;
  if (heading === null) {
    s.yaw = wrap(s.yaw + dx);
    s.pitch = Math.min(FOOT_PITCH, Math.max(-FOOT_PITCH, s.pitch + dy));
    return;
  }
  const ahead = heading + Math.PI;
  let off = wrap(s.yaw - ahead) + dx;
  let pitch = s.pitch + dy;
  if (s.idle > RECENTRE_AFTER) {
    const k = Math.min(1, dt * RECENTRE_RATE);
    off -= off * k;
    pitch -= pitch * k;
  }
  off = Math.min(CAR_YAW, Math.max(-CAR_YAW, off));
  s.yaw = wrap(ahead + off);
  s.pitch = Math.min(CAR_PITCH_UP, Math.max(-CAR_PITCH_DOWN, pitch));
}

/**
 * 6.7.2: the chase / third-person view orbits on the same look input as first person (a drag on the look half or
 * the aim pad, the pointer-locked mouse, the right stick). Pitch here is the rig's (the camera's height angle: up
 * the screen lowers it), held within {@link CHASE_PITCH_MIN}..{@link CHASE_PITCH_MAX}. Left alone
 * {@link ORBIT_EASE_AFTER} s while moving, the view eases back (at {@link ORBIT_EASE_RATE} /s) behind the player
 * (`behind`: the yaw that sits behind them) and to the home pitch; standing still it stays where it was put. In a
 * vehicle pass `behind` null: the rig's own chase follow swings it round once {@link orbitHoldsFollow} lets go.
 */
export const CHASE_PITCH_MIN = 0.06;
export const CHASE_PITCH_MAX = 0.9;
export const CHASE_PITCH_HOME = 0.24;
export const ORBIT_EASE_AFTER = 3.6;
export const ORBIT_EASE_RATE = 2.2;

/**
 * Nonlinear touch look response curve: gentle precision at slow thumb speeds (0.65×),
 * smoothly accelerating up to 2.2× on crisp swipes for effortless 180° turns.
 */
export function touchLookCurve(pxDelta: number): number {
  const abs = Math.abs(pxDelta);
  const gain = 0.65 + Math.min(1.55, Math.pow(abs / 10, 0.85) * 0.62);
  return pxDelta * gain;
}

export function stepChaseOrbit(
  s: LookState,
  dx: number,
  dy: number,
  dt: number,
  behind: number | null,
  moving: boolean,
  holdRecenter = false,
): void {
  const moved = Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6;
  s.idle = moved ? 0 : s.idle + dt;
  let yaw = s.yaw + dx;
  let pitch = s.pitch - dy;
  if (!moved && moving && !holdRecenter && s.idle > ORBIT_EASE_AFTER) {
    const k = 1 - Math.exp(-dt * ORBIT_EASE_RATE);
    if (behind !== null) yaw += wrap(behind - yaw) * k;
    pitch += (CHASE_PITCH_HOME - pitch) * k;
  }
  s.yaw = wrap(yaw);
  s.pitch = Math.min(CHASE_PITCH_MAX, Math.max(CHASE_PITCH_MIN, pitch));
}

/** While true the chase rig's own swing-round waits (the player orbited less than {@link ORBIT_EASE_AFTER} s ago). */
export function orbitHoldsFollow(s: LookState): boolean {
  return s.idle < ORBIT_EASE_AFTER;
}

/** A vehicle's first-person eye in its own space (x across, y up, z forward), m. */
export interface EyeOffset {
  x: number;
  y: number;
  z: number;
}

/**
 * Where the eye sits in a vehicle (its model space): at the nose, a little up the front (the hood / bumper view),
 * or, on anything ridden (`seat`: its `<arch>_seat` anchor), over the bars at the rider's eye.
 */
export function hoodEye(dims: CarDims, seat: { x: number; y: number; z: number } | null, out: EyeOffset): EyeOffset {
  if (seat) {
    out.x = seat.x;
    out.y = seat.y + 0.82;
    out.z = seat.z + 0.32;
    return out;
  }
  out.x = 0;
  out.y = Math.min(2.4, Math.max(0.85, dims.height * 0.62));
  out.z = dims.front + 0.08;
  return out;
}

/**
 * The chase camera's framing for a vehicle (v6.6.1: from its size, so a bus or a truck stays in frame and a bike
 * isn't a speck): distance (× the rig's), look height and look-ahead, m. A 4.4 m, 1.5 m tall sedan is 1 / 1.35 / 1.3.
 */
export function chaseFraming(dims: CarDims): { scale: number; lookHeight: number; lookAhead: number } {
  const length = dims.front + dims.rear;
  const tall = Math.max(0, dims.height / 1.5 - 1);
  return {
    scale: Math.min(2.4, Math.max(0.72, 0.5 + 0.5 * (length / 4.4) + 0.45 * tall)),
    lookHeight: Math.min(3.4, Math.max(1.1, dims.height * 0.9)),
    lookAhead: Math.min(4, Math.max(0.6, length * 0.3)),
  };
}

/** Look input: pointer-locked mouse (or a left-button drag), touch drags on the look half, the gamepad's right stick. */
export class FirstPersonLook {
  sensitivity = 1;
  invertY = false;
  /** Mirror the look half to the left (left-handed touch layout). */
  leftHanded = false;
  /** Only while true does any input count (the first-person view is up and nothing's paused). */
  active = false;
  private dx = 0;
  private dy = 0;
  private dragging = false;
  private touchId: number | null = null;
  private tx = 0;
  private ty = 0;
  private downX = 0;
  private downY = 0;
  private downAt = 0;
  private lastTapAt = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private coastVx = 0;
  private coastVy = 0;
  /** Fired on a crisp double-tap on the look surface (e.g. snap camera behind player). */
  onDoubleTap: (() => void) | null = null;
  private readonly cleanups: (() => void)[] = [];

  /**
   * `lookZone`: the aim pad (a drag over it looks too); `openSurface`: the touch layer itself, so a drag on the bare
   * screen between its controls (in a vehicle, beside the pedals and buttons) looks; its controls never do.
   */
  constructor(
    private readonly canvas: HTMLElement,
    private readonly lookZone: () => Element | null = () => null,
    private readonly openSurface: () => Element | null = () => null,
  ) {}

  get locked(): boolean {
    return typeof document !== 'undefined' && document.pointerLockElement === this.canvas;
  }

  /** Ask for pointer lock (from a click on the game). */
  requestLock(): void {
    if (this.locked || typeof this.canvas.requestPointerLock !== 'function') return;
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      // Refused (not a user gesture, an iframe): dragging still looks.
    }
  }

  releaseLock(): void {
    if (this.locked && typeof document.exitPointerLock === 'function') document.exitPointerLock();
  }

  attach(): void {
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, h: (e: WindowEventMap[K]) => void) => {
      t.addEventListener(type, h as EventListener, { passive: true });
      this.cleanups.push(() => t.removeEventListener(type, h as EventListener));
    };
    on(this.canvas, 'pointerdown', (e) => {
      if (!this.active || e.pointerType !== 'mouse' || e.button !== 0) return;
      if (!this.locked) this.dragging = true;
      this.requestLock();
    });
    on(window, 'pointerdown', (e) => {
      if (!this.active || e.pointerType !== 'touch') return;
      const t = e.target as Element | null;
      if (t !== this.canvas && !(t && t === this.openSurface()) && !(t && this.lookZone()?.contains(t))) return;
      // Relaxed split (38%/62% instead of hard 50%) so right-thumb reaches comfortably without dead-zones.
      const split = this.leftHanded ? window.innerWidth * 0.62 : window.innerWidth * 0.38;
      if (this.leftHanded ? e.clientX > split : e.clientX < split) return;
      // Seamless handoff: if previous finger was somehow still tracked, hand over cleanly instead of freezing.
      this.touchId = e.pointerId;
      this.tx = this.downX = e.clientX;
      this.ty = this.downY = e.clientY;
      this.downAt = eventTime(e);
      this.coastVx = 0;
      this.coastVy = 0;
    });
    on(window, 'pointermove', (e) => {
      if (!this.active) return;
      if (e.pointerType === 'mouse') {
        if (this.locked) this.add(e.movementX * MOUSE_LOOK, e.movementY * MOUSE_LOOK);
        else if (this.dragging && (e.buttons & 1)) this.add(e.movementX * MOUSE_LOOK * 1.6, e.movementY * MOUSE_LOOK * 1.6);
      } else if (e.pointerId === this.touchId) {
        const rawX = e.clientX - this.tx;
        const rawY = e.clientY - this.ty;
        const rx = touchLookCurve(rawX) * TOUCH_LOOK;
        const ry = touchLookCurve(rawY) * TOUCH_LOOK;
        this.add(rx, ry);
        // Smooth inertial velocity estimate for brief coast on release
        this.coastVx = this.coastVx * 0.45 + rx * 0.55;
        this.coastVy = this.coastVy * 0.45 + ry * 0.55;
        this.tx = e.clientX;
        this.ty = e.clientY;
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.dragging = false;
      if (e.pointerId === this.touchId) {
        const now = eventTime(e);
        const travel = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
        if (now - this.downAt < 230 && travel < 16) {
          // Suppress coast on taps and check for crisp double-tap recenter
          this.coastVx = 0;
          this.coastVy = 0;
          if (now - this.lastTapAt < 280 && Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) < 32) {
            this.lastTapAt = 0;
            this.onDoubleTap?.();
          } else {
            this.lastTapAt = now;
            this.lastTapX = e.clientX;
            this.lastTapY = e.clientY;
          }
        }
        this.touchId = null;
      }
    };
    on(window, 'pointerup', up);
    on(window, 'pointercancel', up);
  }

  /** Screen pixels × rad/px (x right, y down) into the pending look. */
  private add(rx: number, ry: number): void {
    this.dx -= rx * this.sensitivity;
    this.dy -= ry * this.sensitivity * (this.invertY ? -1 : 1);
  }

  /**
   * This frame's look (rad: x turns left, y looks up), with the right stick (`stickX`, `stickY`: −1..1, y up) over
   * `dt`. Clears what was pending.
   */
  consume(dt: number, stickX: number, stickY: number, out: { x: number; y: number }): { x: number; y: number } {
    out.x = this.dx;
    out.y = this.dy;
    this.dx = this.dy = 0;
    if (this.active) {
      // Brief exponential inertial coast (~0.18 s) after lifting a fast touch swipe
      if (this.touchId === null && (Math.abs(this.coastVx) > 1e-4 || Math.abs(this.coastVy) > 1e-4)) {
        out.x -= this.coastVx * this.sensitivity;
        out.y -= this.coastVy * this.sensitivity * (this.invertY ? -1 : 1);
        const decay = Math.exp(-dt * 11);
        this.coastVx *= decay;
        this.coastVy *= decay;
      }
      out.x -= stickX * PAD_LOOK_SPEED * this.sensitivity * dt;
      out.y += stickY * PAD_LOOK_SPEED * 0.8 * this.sensitivity * dt * (this.invertY ? -1 : 1);
    } else {
      out.x = out.y = 0;
      this.coastVx = this.coastVy = 0;
    }
    return out;
  }

  /** Drop whatever was pending (leaving the view, a pause). */
  reset(): void {
    this.dx = this.dy = 0;
    this.coastVx = this.coastVy = 0;
    this.dragging = false;
    this.touchId = null;
  }

  dispose(): void {
    for (const c of this.cleanups) c();
    this.cleanups.length = 0;
  }
}
