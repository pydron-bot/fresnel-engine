/**
 * Fresnel Engine — unified per-device action layer (`src/input/actions.ts`), Original Curbside's
 * `core/input.ts` made generic: a game declares its held actions (`fire`, `handbrake`, …), its press
 * actions (`punch`, `pause`, …) and the default bindings for each device; `ActionInput` does the rest.
 *
 *  - Every device writes into its own `ControlSource` slot (`keyboard`, `mouse`, `touch`, `gamepad`);
 *    reads merge them, so whichever device is in use wins (the strongest steer / throttle, the
 *    most-deflected move vector, any held action).
 *  - Presses are counters, consumed once (`consume`, `consumeOnce`); keyboard auto-repeat never
 *    counts, gamepad buttons count on the press edge.
 *  - `lastDevice` follows the device the player last used (prompts: "tap" vs "press P"); a drifting
 *    stick resting off centre doesn't steal it back.
 *  - Menu navigation (`consumeNav`): keys and the D-pad / left stick (with hold-to-repeat), A/B
 *    confirm/back. After a reset a stick or D-pad still held from play must return to centre first.
 *  - A context (`'foot'` / `'car'`, …) gates context-only bindings (Space fires on foot but is the
 *    handbrake in a car); `resetContextActions()` on a switch drops pending presses and makes held
 *    action keys / buttons need a fresh press.
 *  - `resetAll()` (blur, pause, resume) forgets everything held and runs the reset hooks (on-screen
 *    controls release their buttons); keys still physically held must be pressed afresh.
 *  - `readVehicle(car, dt)` merges driving controls, turning the touch stick into point-to-steer for
 *    `car` when `steering === 'point'` (`pointSteering.ts`); `readMove()`, `readAim()` likewise.
 *  - Mouse (`attachMouse`): the cursor aims while the mouse is the device in use and was moved or
 *    clicked lately; buttons and the wheel map to actions.
 */
import { len2, type VehicleControls, type VehicleKinematics } from '../core/math2d';
import type { AimState } from './aim';
import {
  POINT_STEER_DEFAULTS,
  createDirectionalState,
  directionalControls,
  resetDirectionalState,
  type DirectionalInput,
  type PointSteerTuning,
} from './pointSteering';
import { KeySteer, padSteerCurve, type SteerShaping } from './steerShaping';

export type InputDevice = 'keyboard' | 'touch' | 'gamepad';

/** Menu navigation, from the keyboard or a gamepad (pointer input goes to the DOM directly). */
export type NavCommand = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

/** Touch steering: the stick points where to go (`'point'`) or steers left/right (`'classic'`). */
export type TouchSteering = 'point' | 'classic';

/** Changes since the last driving step. Rendering can read the live state without spending taps. */
class VehicleTaps<H extends string> {
  throttle = 0;
  readonly held = new Set<H>();

  clear(): void {
    this.throttle = 0;
    if (this.held.size) this.held.clear();
  }
}

/** One device's slot. Analog channels are built in; held and press actions are the game's. */
export interface ControlSource<H extends string = string, P extends string = string> {
  /** Driving: analog steer −1..1. */
  steer: number;
  /** Driving: analog throttle −1..1 (negative = brake / reverse). */
  throttle: number;
  /** Touch controller only. Keeps a brief pedal or boost press until the next simulation step. */
  vehicleTaps?: VehicleTaps<H>;
  /** Screen-relative movement, −1..1 each (y = screen-up). In a car, touch's directional stick. */
  moveX: number;
  moveY: number;
  /** Screen-relative aim (y = screen-up), length 0..1; (0, 0) = not aiming. */
  aimX: number;
  aimY: number;
  /** Twin-stick fire: the aim stick is pushed far enough to shoot. */
  aimFire: boolean;
  /** The aim stick was let go while aiming a throwable: throw along the last aim (read once by `readAim`). */
  aimRelease: boolean;
  /** Held actions. */
  held: Record<H, boolean>;
  /** Press actions not yet consumed. */
  presses: Record<P, number>;
}

/** Standard-mapping gamepad button indices. */
export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  SELECT: 8,
  START: 9,
  L3: 10,
  R3: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

const PAD_BUTTONS = 17;

export interface KeyBinding<H extends string, P extends string> {
  /** Physical key codes (`KeyboardEvent.code`). */
  codes: readonly string[];
  /** Held while any of the codes is down. */
  hold?: H | readonly H[];
  /** Counted once per fresh key-down (never on auto-repeat). */
  press?: P;
  /** Counted instead of `press` when Shift is held (Shift+Tab: previous weapon). */
  shiftPress?: P;
  /** Only in this context (`setContext`). */
  context?: string;
}

export interface PadButtonBinding<H extends string, P extends string> {
  button: number;
  hold?: H | readonly H[];
  /** Counted on the press edge. */
  press?: P;
  /** Menu command pushed on the press edge. */
  nav?: NavCommand;
  context?: string;
}

export interface ActionBindings<H extends string, P extends string> {
  /** Every held action the game reads. */
  holds: readonly H[];
  /** Every press action the game consumes. */
  presses: readonly P[];
  keyboard: {
    /** Movement keys: they drive `steer`/`moveX` (left/right) and `throttle`/`moveY` (up/down). */
    up: readonly string[];
    down: readonly string[];
    left: readonly string[];
    right: readonly string[];
    bindings: readonly KeyBinding<H, P>[];
    /** Menu navigation keys (held arrows repeat; confirm / back only on a fresh press). */
    nav?: Readonly<Record<string, NavCommand>>;
    /** Codes whose browser default is cancelled (scrolling arrows / Space, focus-moving Tab). */
    preventDefault?: readonly string[];
    /** Held action keys that must be pressed afresh after a context switch (Space: fire on foot, handbrake in a car). */
    contextResetKeys?: readonly string[];
  };
  mouse?: {
    /** Left button: a press, and held while down (released anywhere). */
    primary?: { press?: P; hold?: H };
    /** Right button. */
    secondary?: { press?: P };
    /** Wheel notches (down / up), at most one per `wheelEveryMs`. */
    wheelNext?: P;
    wheelPrev?: P;
    wheelEveryMs?: number;
    /** Mouse aim stays live this long after the mouse last moved or clicked, ms. */
    aimMs?: number;
    /** The mouse must travel this far (px) to take the device back from a pad or touch. */
    claimPx?: number;
  };
  gamepad?: {
    buttons: readonly PadButtonBinding<H, P>[];
    /** Analog triggers that drive `throttle` (gas − brake). Default RT / LT. */
    gas?: number;
    brake?: number;
    /** Left (move) and right (aim) stick radial deadzones. */
    stickDeadzone?: number;
    aimDeadzone?: number;
    /** Buttons that must read released before they count again after a context switch. */
    contextResetButtons?: readonly number[];
  };
  /** Which held actions `readVehicle` reads as the handbrake and nitro. */
  vehicle?: { handbrake?: H; boost?: H };
  /** Which held action `readMove` reads as sprint. */
  move?: { sprint?: H };
  /** Dropped on every source by `resetContextActions()`. */
  contextResetHolds?: readonly H[];
  contextResetPresses?: readonly P[];
}

export interface ActionInputOptions {
  /** Live point-to-steer gain / deadzone (e.g. a `TuningRegistry`'s `values`). */
  tuning?: PointSteerTuning;
  /**
   * Driving-input shaping (`steerShaping.ts`: the keys' steer ramp and speed limit, the stick's response curve), read
   * live on every `readVehicle`; none (the default) hands keys and sticks to the car as they are (1:1).
   */
  steerShaping?: SteerShaping;
  /** Initial context. */
  context?: string;
}

/** Stick deadzone, as a fraction of full deflection (radial, then rescaled). */
export const STICK_DEADZONE = 0.15;
/** The right (aim) stick rests less precisely: a larger deadzone. */
export const AIM_DEADZONE = 0.2;

/**
 * Radial deadzone with rescale: inside `dz` reads 0, and the output ramps from
 * 0 at the deadzone edge to 1 at full deflection, so there's no jump. Writes
 * into `out` (no allocation).
 */
export function radialStickDeadzone(x: number, y: number, dz: number, out: { x: number; y: number }): void {
  const mag = len2(x, y);
  if (mag <= dz) {
    out.x = out.y = 0;
    return;
  }
  const scaled = (Math.min(1, mag) - dz) / (1 - dz);
  out.x = (x / mag) * scaled;
  out.y = (y / mag) * scaled;
}

/**
 * How far the sticks/triggers must move (summed) to count as using the pad.
 * Measured from where they were last time, so a drifting stick resting off
 * centre doesn't keep claiming the player is on the pad.
 */
const PAD_ACTIVITY = 0.25;
/** Menu navigation with the stick: how far to push, and the hold-to-repeat timing (ms). */
const NAV_STICK = 0.6;
const NAV_REPEAT_DELAY = 380;
const NAV_REPEAT_EVERY = 110;
const NAV_QUEUE_MAX = 8;

/** The default menu keys: arrows / WASD, Enter / Space confirm, Backspace back. */
export const DEFAULT_NAV_KEYS: Readonly<Record<string, NavCommand>> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Space: 'confirm',
  Backspace: 'back',
};

export function emptyControlSource<H extends string, P extends string>(holds: readonly H[], presses: readonly P[]): ControlSource<H, P> {
  const held = {} as Record<H, boolean>;
  for (const h of holds) held[h] = false;
  const p = {} as Record<P, number>;
  for (const k of presses) p[k] = 0;
  return { steer: 0, throttle: 0, moveX: 0, moveY: 0, aimX: 0, aimY: 0, aimFire: false, aimRelease: false, held, presses: p };
}

/** Clear a source back to "nothing held, nothing pending". */
export function clearControlSource(s: ControlSource): void {
  s.steer = s.throttle = s.moveX = s.moveY = s.aimX = s.aimY = 0;
  s.aimFire = s.aimRelease = false;
  s.vehicleTaps?.clear();
  for (const k in s.held) s.held[k] = false;
  for (const k in s.presses) s.presses[k] = 0;
}

const asList = <T extends string>(v: T | readonly T[] | undefined): readonly T[] => (v === undefined ? [] : typeof v === 'string' ? [v as T] : (v as readonly T[]));

export class ActionInput<H extends string = string, P extends string = string> {
  readonly keyboard: ControlSource<H, P>;
  readonly mouse: ControlSource<H, P>;
  readonly touch: ControlSource<H, P>;
  readonly gamepad: ControlSource<H, P>;
  /** Touch steering mode for `readVehicle` (the game's setting). */
  steering: TouchSteering = 'point';
  /** Live point-to-steer tuning (gain, deadzone). */
  tuning: PointSteerTuning;
  /** Driving-input shaping, live (`ActionInputOptions.steerShaping`); null: keys and sticks as they are (1:1). */
  steerShaping: SteerShaping | null;
  private readonly keySteer = new KeySteer();
  readonly bindings: ActionBindings<H, P>;
  private readonly sources: ControlSource<H, P>[];
  private readonly keys = new Set<string>();
  /** Keys held through a reset: their auto-repeat is ignored until released and pressed afresh. */
  private readonly suppressedKeys = new Set<string>();
  private readonly padWasDown: boolean[] = new Array<boolean>(PAD_BUTTONS).fill(false);
  /** Buttons that must read "released" once before they count again. */
  private readonly padLatched: boolean[] = new Array<boolean>(PAD_BUTTONS).fill(false);
  private readonly padByButton: PadButtonBinding<H, P>[][] = Array.from({ length: PAD_BUTTONS }, () => []);
  private readonly resetHooks: Array<() => void> = [];
  private readonly stick = { x: 0, y: 0 };
  private readonly aimStick = { x: 0, y: 0 };
  private readonly vehicleOut: VehicleControls = { steer: 0, throttle: 0, handbrake: false, boost: false };
  private readonly directionalOut: VehicleControls = { steer: 0, throttle: 0, handbrake: false };
  private readonly directionalIn: DirectionalInput = { x: 0, y: 0, gas: false, brake: false, handbrake: false };
  private readonly directional = createDirectionalState();
  private readonly moveOut = { x: 0, y: 0, sprint: false };
  private readonly aimOut: AimState = { x: 0, y: 0, active: false, fire: false, release: false };
  private readonly padAnchor = { x: 0, y: 0, ax: 0, ay: 0, throttle: 0 };
  private readonly navQueue: NavCommand[] = [];
  private padNav: NavCommand | null = null;
  private padNavRepeatAt = 0;
  /** After a reset a stick or D-pad still held from play must come back to centre before it navigates. */
  private padNavLatched = false;
  private device: InputDevice;
  private readonly mousePos = { x: 0, y: 0 };
  private mouseOver = false;
  private mouseUsedAt = -Infinity;
  private mouseTravel = 0;
  private wheelAt = -Infinity;
  private _context: string;
  private readonly navKeys: Readonly<Record<string, NavCommand>>;
  private readonly preventCodes: ReadonlySet<string>;
  private readonly cleanups: Array<() => void> = [];

  constructor(bindings: ActionBindings<H, P>, target: Window = window, opts: ActionInputOptions = {}) {
    this.bindings = bindings;
    const mk = () => emptyControlSource(bindings.holds, bindings.presses);
    this.keyboard = mk();
    this.mouse = mk();
    this.touch = mk();
    this.touch.vehicleTaps = new VehicleTaps<H>();
    this.gamepad = mk();
    this.sources = [this.keyboard, this.mouse, this.touch, this.gamepad];
    this.tuning = opts.tuning ?? POINT_STEER_DEFAULTS;
    this.steerShaping = opts.steerShaping ?? null;
    this._context = opts.context ?? '';
    this.navKeys = bindings.keyboard.nav ?? DEFAULT_NAV_KEYS;
    this.preventCodes = new Set(bindings.keyboard.preventDefault ?? []);
    for (const b of bindings.gamepad?.buttons ?? []) if (b.button >= 0 && b.button < PAD_BUTTONS) this.padByButton[b.button].push(b);
    this.device = initialDevice(target);

    this.listen(target, 'keydown', (e: KeyboardEvent) => {
      if (isTextEntry(e.target)) return;
      this.device = 'keyboard';
      if (this.preventCodes.has(e.code)) e.preventDefault();
      if (e.repeat && this.suppressedKeys.has(e.code)) return;
      this.suppressedKeys.delete(e.code);
      const nav = this.navKeys[e.code];
      // Held arrows auto-repeat through menus; confirm/back only on a fresh press.
      if (nav && (!e.repeat || (nav !== 'confirm' && nav !== 'back'))) this.pushNav(nav);
      if (!e.repeat) {
        const kb = this.keyboard;
        for (const b of this.bindings.keyboard.bindings) {
          if (!b.codes.includes(e.code) || !this.inContext(b.context)) continue;
          const p = e.shiftKey && b.shiftPress ? b.shiftPress : b.press;
          if (p) kb.presses[p]++;
        }
      }
      this.keys.add(e.code);
      this.updateKeyboard();
    });
    this.listen(target, 'keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      this.suppressedKeys.delete(e.code);
      // macOS sends no keyup for keys released while Cmd is held, so they'd stick.
      if (e.code === 'MetaLeft' || e.code === 'MetaRight') this.keys.clear();
      this.updateKeyboard();
    });
    // Losing focus while a key is held would otherwise leave it stuck.
    this.listen(target, 'blur', () => this.resetAll());
    this.listen(
      target,
      'pointerdown',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch') this.device = 'touch';
      },
      { capture: true },
    );
    // A mouse button released anywhere (even off the canvas) stops the firing.
    this.listen(target, 'pointerup', (e: PointerEvent) => {
      const hold = this.bindings.mouse?.primary?.hold;
      if (e.pointerType === 'mouse' && e.button === 0 && hold) this.mouse.held[hold] = false;
    });
    this.listen(target, 'gamepaddisconnected', () => {
      clearControlSource(this.gamepad);
      this.padWasDown.fill(false);
      this.padLatched.fill(false);
      this.padNav = null;
    });
  }

  /** The device the player used last, for prompts ("tap" vs "press P"). Mouse counts as keyboard. */
  get lastDevice(): InputDevice {
    return this.device;
  }

  /** The current context (`'foot'`, `'car'`, …): context-only bindings apply only in it. */
  get context(): string {
    return this._context;
  }

  setContext(context: string): void {
    this._context = context;
    this.updateKeyboard();
  }

  /** Run `fn` on every `resetAll()`, e.g. to release on-screen buttons. */
  addResetHook(fn: () => void): void {
    this.resetHooks.push(fn);
  }

  /**
   * Mouse play on `el` (the game canvas): the cursor aims, the buttons and the wheel map to the
   * `mouse` bindings. `now` is injectable for tests.
   */
  attachMouse(el: HTMLElement, now: () => number = () => performance.now()): void {
    const m = this.bindings.mouse ?? {};
    const claimPx = m.claimPx ?? 24;
    const wheelEvery = m.wheelEveryMs ?? 140;
    this.listen(el, 'pointermove', (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      this.mouseTravel += Math.abs(e.clientX - this.mousePos.x) + Math.abs(e.clientY - this.mousePos.y);
      this.mousePos.x = e.clientX;
      this.mousePos.y = e.clientY;
      this.mouseOver = true;
      this.mouseUsedAt = now();
      if (this.mouseTravel > claimPx) {
        this.mouseTravel = 0;
        this.device = 'keyboard';
      }
    });
    this.listen(el, 'pointerleave', (e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.mouseOver = false;
    });
    this.listen(el, 'pointerdown', (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      this.device = 'keyboard';
      this.mouseOver = true;
      this.mousePos.x = e.clientX;
      this.mousePos.y = e.clientY;
      this.mouseUsedAt = now();
      if (e.button === 0) {
        if (m.primary?.press) this.mouse.presses[m.primary.press]++;
        if (m.primary?.hold) this.mouse.held[m.primary.hold] = true;
      } else if (e.button === 2 && m.secondary?.press) this.mouse.presses[m.secondary.press]++;
    });
    this.listen(el, 'contextmenu', (e: Event) => e.preventDefault());
    this.listen(
      el,
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault();
        const t = now();
        if (t - this.wheelAt < wheelEvery || e.deltaY === 0) return;
        this.wheelAt = t;
        this.device = 'keyboard';
        const p = e.deltaY > 0 ? m.wheelNext : m.wheelPrev;
        if (p) this.mouse.presses[p]++;
      },
      { passive: false },
    );
  }

  /** Cursor position (client px), for mouse aim. */
  get mousePosition(): Readonly<{ x: number; y: number }> {
    return this.mousePos;
  }

  /**
   * The mouse is aiming: it's the device in use, over the game, and was moved
   * or clicked lately (a keyboard-only player's resting cursor doesn't steer
   * their aim).
   */
  mouseAimLive(now = performance.now()): boolean {
    const hold = this.bindings.mouse?.primary?.hold;
    const firing = hold ? this.mouse.held[hold] : false;
    return this.device === 'keyboard' && this.mouseOver && (firing || now - this.mouseUsedAt < (this.bindings.mouse?.aimMs ?? 6000));
  }

  /**
   * Forget everything held or pending on every device: on blur, pause and
   * resume. Keys and buttons still physically held must be released and
   * pressed again before they count.
   */
  resetAll(): void {
    for (const code of this.keys) this.suppressedKeys.add(code);
    this.keys.clear();
    for (const s of this.sources) clearControlSource(s);
    this.padLatched.fill(true);
    this.padWasDown.fill(false);
    this.padNavLatched = true;
    this.navQueue.length = 0;
    resetDirectionalState(this.directional);
    this.keySteer.reset();
    for (const fn of this.resetHooks) fn();
  }

  /**
   * A context switch (foot ↔ car): drop pending presses and require a fresh
   * press of held action keys and buttons. Movement keys and sticks stay live.
   */
  resetContextActions(): void {
    const b = this.bindings;
    for (const code of b.keyboard.contextResetKeys ?? []) {
      if (this.keys.delete(code)) this.suppressedKeys.add(code);
    }
    this.updateKeyboard();
    for (const s of this.sources) {
      for (const p of b.contextResetPresses ?? []) s.presses[p] = 0;
      for (const h of b.contextResetHolds ?? []) s.held[h] = false;
      s.aimFire = s.aimRelease = false;
      s.vehicleTaps?.clear();
    }
    for (const i of b.gamepad?.contextResetButtons ?? []) {
      this.padLatched[i] = true;
      for (const pb of this.padByButton[i] ?? []) for (const h of asList(pb.hold)) this.gamepad.held[h] = false;
    }
    resetDirectionalState(this.directional);
    this.keySteer.reset();
  }

  private inContext(context: string | undefined): boolean {
    return context === undefined || context === this._context;
  }

  private updateKeyboard(): void {
    const k = this.keys;
    const kb = this.keyboard;
    const map = this.bindings.keyboard;
    const any = (codes: readonly string[]) => {
      for (const c of codes) if (k.has(c)) return true;
      return false;
    };
    kb.steer = kb.moveX = (any(map.right) ? 1 : 0) - (any(map.left) ? 1 : 0);
    kb.throttle = kb.moveY = (any(map.up) ? 1 : 0) - (any(map.down) ? 1 : 0);
    for (const h of this.bindings.holds) kb.held[h] = false;
    for (const b of map.bindings) {
      if (!b.hold || !this.inContext(b.context) || !any(b.codes)) continue;
      for (const h of asList(b.hold)) kb.held[h] = true;
    }
  }

  /** Call once per frame before reading (also while paused, to catch Start and menu navigation). */
  pollGamepad(now = performance.now()): void {
    const g = this.gamepad;
    const gp = this.bindings.gamepad;
    g.steer = g.throttle = g.moveX = g.moveY = g.aimX = g.aimY = 0;
    for (const h of this.bindings.holds) g.held[h] = false;
    const pad = firstPad();
    if (!pad || !gp) {
      // Disconnected mid-press: nothing may stay held. A pad that turns up
      // later starts fresh (it's often woken by the very press that counts).
      this.padWasDown.fill(false);
      this.padLatched.fill(false);
      this.padNav = null;
      this.padNavLatched = false;
      return;
    }
    radialStickDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0, gp.stickDeadzone ?? STICK_DEADZONE, this.stick);
    g.steer = g.moveX = this.stick.x;
    g.moveY = -this.stick.y;
    radialStickDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, gp.aimDeadzone ?? AIM_DEADZONE, this.aimStick);
    g.aimX = this.aimStick.x;
    g.aimY = -this.aimStick.y;
    g.throttle = (pad.buttons[gp.gas ?? PAD.RT]?.value ?? 0) - (pad.buttons[gp.brake ?? PAD.LT]?.value ?? 0);
    if (Math.abs(g.throttle) < 0.05) g.throttle = 0;

    const anchor = this.padAnchor;
    let active =
      Math.abs(this.stick.x - anchor.x) +
        Math.abs(this.stick.y - anchor.y) +
        Math.abs(this.aimStick.x - anchor.ax) +
        Math.abs(this.aimStick.y - anchor.ay) +
        Math.abs(g.throttle - anchor.throttle) >
      PAD_ACTIVITY;
    if (active) {
      anchor.x = this.stick.x;
      anchor.y = this.stick.y;
      anchor.ax = this.aimStick.x;
      anchor.ay = this.aimStick.y;
      anchor.throttle = g.throttle;
    }
    const n = Math.min(PAD_BUTTONS, pad.buttons.length);
    for (let i = 0; i < n; i++) {
      const raw = pad.buttons[i]?.pressed ?? false;
      if (!raw) this.padLatched[i] = false;
      const down = raw && !this.padLatched[i];
      const edge = down && !this.padWasDown[i];
      this.padWasDown[i] = down;
      if (!down) continue;
      if (edge) active = true;
      for (const b of this.padByButton[i]) {
        if (!this.inContext(b.context)) continue;
        for (const h of asList(b.hold)) g.held[h] = true;
        if (!edge) continue;
        if (b.press) g.presses[b.press]++;
        if (b.nav) this.pushNav(b.nav);
      }
    }
    this.pollPadNav(pad, now);
    if (active) this.device = 'gamepad';
  }

  /** D-pad or left stick → menu directions, repeating while held. */
  private pollPadNav(pad: Gamepad, now: number): void {
    const b = pad.buttons;
    let dir: NavCommand | null = null;
    if (b[PAD.UP]?.pressed) dir = 'up';
    else if (b[PAD.DOWN]?.pressed) dir = 'down';
    else if (b[PAD.LEFT]?.pressed) dir = 'left';
    else if (b[PAD.RIGHT]?.pressed) dir = 'right';
    else {
      const x = pad.axes[0] ?? 0;
      const y = pad.axes[1] ?? 0;
      if (Math.max(Math.abs(x), Math.abs(y)) > NAV_STICK) {
        dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
      }
    }
    if (this.padNavLatched) {
      if (dir) return;
      this.padNavLatched = false;
    }
    if (dir !== this.padNav) {
      this.padNav = dir;
      if (dir) {
        this.pushNav(dir);
        this.padNavRepeatAt = now + NAV_REPEAT_DELAY;
      }
    } else if (dir && now >= this.padNavRepeatAt) {
      this.pushNav(dir);
      this.padNavRepeatAt = now + NAV_REPEAT_EVERY;
    }
  }

  private pushNav(cmd: NavCommand): void {
    if (this.navQueue.length < NAV_QUEUE_MAX) this.navQueue.push(cmd);
  }

  /** The next menu command (keyboard or gamepad), or null. Drain it every frame, in menus or not. */
  consumeNav(): NavCommand | null {
    return this.navQueue.shift() ?? null;
  }

  /**
   * Merged driving controls for `car`. Touch in point mode turns the stick's
   * direction into steering for this car (`pointSteering.ts`); everything else
   * steers left/right. `dt` is the sim step this read drives (0 for an extra
   * read, e.g. for rendering). The returned object is reused.
   */
  readVehicle(car?: VehicleKinematics, dt = 0): VehicleControls {
    const out = this.vehicleOut;
    const hb = this.bindings.vehicle?.handbrake;
    const boost = this.bindings.vehicle?.boost;
    out.steer = out.throttle = 0;
    out.handbrake = false;
    out.boost = false;
    // A down/up pair can arrive between ticks on a busy phone. Only a physics
    // read consumes it. The live channels still return to neutral immediately.
    const taps = dt > 0 ? this.touch.vehicleTaps : undefined;
    const touchThrottle = this.touch.throttle || taps?.throttle || 0;
    const touchHand = hb ? this.touch.held[hb] || !!taps?.held.has(hb) : false;
    if (boost && taps?.held.has(boost)) out.boost = true;
    taps?.clear();
    const directional = car !== undefined && this.steering === 'point';
    const shaping = this.steerShaping;
    let keySteer = this.keyboard.steer;
    let padSteer = this.gamepad.steer;
    if (shaping) {
      // 6.6.2: the keys' wheel ramps in and back (in sim time: `dt`), eased off at speed unless sliding; the stick
      // goes through its response curve.
      let loose = touchHand ? 1 : 0;
      for (const s of this.sources) if (hb && s.held[hb]) loose = 1;
      if (car) loose = Math.max(loose, car.slide);
      const speed = car ? car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading) : 0;
      keySteer = this.keySteer.step(this.keyboard.steer, dt, speed, shaping, loose);
      padSteer = padSteerCurve(padSteer, shaping.padCurve);
    }
    for (const s of this.sources) {
      if (boost && s.held[boost]) out.boost = true;
      if (s === this.touch) {
        if (!directional) merge(out, s.steer, touchThrottle, touchHand);
        continue;
      }
      const steer = s === this.keyboard ? keySteer : s === this.gamepad ? padSteer : s.steer;
      merge(out, steer, s.throttle, hb ? s.held[hb] : false);
    }
    if (directional) {
      const t = this.touch;
      const inp = this.directionalIn;
      inp.x = t.moveX;
      inp.y = t.moveY;
      inp.gas = touchThrottle > 0;
      inp.brake = touchThrottle < 0;
      inp.handbrake = touchHand;
      const d = directionalControls(inp, car, this.directional, this.directionalOut, dt, this.tuning);
      merge(out, d.steer, d.throttle, d.handbrake);
    }
    return out;
  }

  /** Merged on-foot movement (screen-relative, y = screen-up). The returned object is reused. */
  readMove(): { x: number; y: number; sprint: boolean } {
    // Take the whole vector from the most-deflected source so diagonals stay intact.
    const sp = this.bindings.move?.sprint;
    let best = this.keyboard;
    let sprint = false;
    for (const s of this.sources) {
      if (len2(s.moveX, s.moveY) > len2(best.moveX, best.moveY)) best = s;
      if (sp && s.held[sp]) sprint = true;
    }
    const out = this.moveOut;
    out.x = best.moveX;
    out.y = best.moveY;
    out.sprint = sprint;
    return out;
  }

  /**
   * Where the player is aiming, from the device in use: touch's aim stick,
   * the gamepad's right stick, or the mouse (mouse aim is written into
   * `mouse.aimX/aimY` by the caller, who has the camera). The returned object
   * is reused.
   */
  readAim(now = performance.now()): AimState {
    const out = this.aimOut;
    out.active = out.fire = out.release = false;
    const src =
      this.device === 'touch' ? this.touch : this.device === 'gamepad' ? this.gamepad : this.mouseAimLive(now) ? this.mouse : null;
    if (src && (src.aimX !== 0 || src.aimY !== 0)) {
      out.x = src.aimX;
      out.y = src.aimY;
      out.active = true;
      out.fire = src.aimFire;
      out.release = src.aimRelease;
    }
    // A release is one frame's aim: the stick is back at rest after it.
    if (this.touch.aimRelease) {
      this.touch.aimRelease = false;
      this.touch.aimX = this.touch.aimY = 0;
    }
    return out;
  }

  /** How many `action` presses are pending on every device; drains them. */
  consume(action: P): number {
    let n = 0;
    for (const s of this.sources) {
      n += s.presses[action];
      s.presses[action] = 0;
    }
    return n;
  }

  /** True (once) if `action` was pressed on any device since the last call. */
  consumeOnce(action: P): boolean {
    return this.consume(action) > 0;
  }

  /** Held on any device. */
  isHeld(action: H): boolean {
    for (const s of this.sources) if (s.held[action]) return true;
    return false;
  }

  /** The connected gamepad, if any (for rumble). */
  get pad(): Gamepad | null {
    return firstPad();
  }

  /** Remove every listener this input added. */
  dispose(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
  }

  private listen<E extends Event>(t: EventTarget, type: string, fn: (e: E) => void, opts?: AddEventListenerOptions): void {
    const h = fn as unknown as EventListener;
    t.addEventListener(type, h, opts);
    this.cleanups.push(() => t.removeEventListener(type, h, opts));
  }
}

/** Keep the strongest steer and throttle; any handbrake counts. */
function merge(out: VehicleControls, steer: number, throttle: number, handbrake: boolean): void {
  if (Math.abs(steer) > Math.abs(out.steer)) out.steer = steer;
  if (Math.abs(throttle) > Math.abs(out.throttle)) out.throttle = throttle;
  if (handbrake) out.handbrake = true;
}

/** Phones and tablets start on touch, so a prompt shown before the first tap talks about tapping. */
function initialDevice(target: Window): InputDevice {
  try {
    return target.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keyboard';
  } catch {
    return 'keyboard';
  }
}

function firstPad(): Gamepad | null {
  const pads = typeof navigator !== 'undefined' ? navigator.getGamepads?.() : undefined;
  if (!pads) return null;
  for (const p of pads) if (p && p.connected) return p;
  return null;
}

/** Typing into a text field isn't play. */
function isTextEntry(t: EventTarget | null): boolean {
  const el = t as (HTMLElement & { isContentEditable?: boolean }) | null;
  const tag = el?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable === true;
}
