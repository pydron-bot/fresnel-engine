/**
 * Reusable Virtual Analog Thumbstick & Action Buttons (`TouchControls`) for Fresnel Engine:
 *  - Multi-touch safe (tracks individual pointerId so left thumb steers while right thumb boosts/orbits)
 *  - Smooth 360° analog joystick (`moveX`, `moveY` in [-1, 1]) with deadzone (default: Point mode)
 *  - 1:1 Curbside Classic steering mode (`steering: 'classic'`): stick steers left/right only
 *    (`steer` with `0.08` deadzone and `1.5` expo) paired with the 204×178 on-screen pedal pad
 *    (GAS 98×98, BRAKE 80×80, HAND 66×66, and the 50×46 DRIFT chord band pressing GAS+HAND)
 *  - Left-handed mirroring (`leftHanded: true`), haptics, and safe-area awareness
 *  - Configurable hold buttons (Boost, Drift/Jump) & tap buttons (Mode, Ragdoll, Gust, etc.)
 *  - Auto-shows on touch devices (`pointer: coarse`) and can be toggled on/off anytime on desktop too!
 */
import { followThumb, shapeAxis, shapeStick, type Vec2 } from '../input/stick';

export type TouchSteeringMode = 'point' | 'classic';
export type TouchSteeringInput = TouchSteeringMode | 'directional';

export interface TouchHapticsSink {
  touch(press?: boolean): void;
}

export interface TouchActionDef {
  id: string;
  label: string;
  hold?: boolean; // true = stays true while pressed; false = fires one-shot callback / flag
  /** When true, dragging this button acts as a 360° twin-stick aim pad (`state.aimX`, `state.aimY`, `state.aimActive`)! */
  aimStick?: boolean;
  accent?: boolean;
  danger?: boolean;
  visible?: boolean;
  onPress?: () => void;
}

export interface TouchControlsState {
  moveX: number; // [-1, 1] left/right (Point mode stick X)
  moveY: number; // [-1, 1] back/forward (Point mode stick Y, screen-up = +1)
  /** Classic / merged driving steer in [-1, 1] (left = -1, right = +1). */
  steer: number;
  /** Driving throttle in [-1, 1] (+1 gas, -1 brake). */
  throttle: number;
  /** Handbrake held (HAND pedal or DRIFT chord). */
  handbrake: boolean;
  /** Individual pedal flags (Classic mode pedal pad). */
  gas: boolean;
  brake: boolean;
  aimX: number;  // [-1, 1] twin-stick aim X (screen right)
  aimY: number;  // [-1, 1] twin-stick aim Y (screen up)
  aimActive: boolean;
  holds: Record<string, boolean>;
}

export interface TouchControlsOptions {
  autoShowOnTouch?: boolean;
  bottomOffsetPx?: number;
  /** Steering layout: `'point'` / `'directional'` (default, unchanged) or `'classic'` (left/right stick + GAS/BRAKE/HAND pedals). */
  steering?: TouchSteeringInput;
  /** Mirror stick to right side and pedals/buttons to left side (1:1 Curbside `leftHanded`). */
  leftHanded?: boolean;
  /** Enable haptic pulse on pedal/button press (boolean or custom `TouchHapticsSink`). Default `true`. */
  haptics?: boolean | TouchHapticsSink;
  /** Classic steer deadzone (fraction of radius). Default `0.08` (1:1 Curbside `tune.steerDz`). */
  steerDeadzone?: number;
  /** Classic steer expo curve. Default `1.5` (1:1 Curbside `tune.steerExpo`). */
  steerExpo?: number;
  /** Point drive deadzone (fraction of radius). Default `0.10` (1:1 Curbside `tune.driveDz`). */
  driveDeadzone?: number;
  /** Point drive expo curve. Default `1.15` (1:1 Curbside `DRIVE_EXPO`). */
  driveExpo?: number;
  /** Pedal hit-test reach in radii. Default `1.45` (1:1 Curbside `tune.pedalReach`). */
  pedalReach?: number;
  /** Floating left-half thumbstick: appears under the thumb and follows past the rim. Default `false`. */
  floatingStick?: boolean;
}

/** 1:1 Curbside touch-steering constants (`core/touchTuning.ts` & `ui/touchControls.ts`). */
export const CLASSIC_STICK_RADIUS = 58;
export const CLASSIC_STEER_DEADZONE = 0.08;
export const CLASSIC_STEER_EXPO = 1.5;
export const POINT_DRIVE_DEADZONE = 0.1;
export const POINT_DRIVE_EXPO = 1.15;
export const CLASSIC_PEDAL_REACH = 1.45;
export const CLASSIC_CHORD_INTO_HAND = 0.45;
export const CLASSIC_CHORD_INTO_GAS = 0.6;
export const CLASSIC_PAD_WIDTH = 204;
export const CLASSIC_PAD_HEIGHT = 178;

export function normalizeTouchSteering(mode?: TouchSteeringInput): TouchSteeringMode {
  return mode === 'classic' ? 'classic' : 'point';
}

export interface ClassicPedalCircle {
  x: number;
  y: number;
  r: number;
}

export interface ClassicPedalLayout {
  gas: ClassicPedalCircle;
  brake: ClassicPedalCircle;
  hand: ClassicPedalCircle;
  chord: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface ClassicPedalResult {
  gas: boolean;
  brake: boolean;
  hand: boolean;
  throttle: number;
  handbrake: boolean;
}

/** Compute the 1:1 chord rectangle between HAND and GAS pedals (`pedalZones.ts` `chordBetween`). */
export function computeClassicChord(hand: ClassicPedalCircle, gas: ClassicPedalCircle): ClassicPedalLayout['chord'] {
  const half = Math.min(hand.r, gas.r) * 0.9;
  const cx = (hand.x + gas.x) / 2;
  const handEdge = hand.y < gas.y ? hand.y + hand.r * CLASSIC_CHORD_INTO_HAND : hand.y - hand.r * CLASSIC_CHORD_INTO_HAND;
  const gasEdge = hand.y < gas.y ? gas.y - gas.r * CLASSIC_CHORD_INTO_GAS : gas.y + gas.r * CLASSIC_CHORD_INTO_GAS;
  return {
    minX: cx - half,
    maxX: cx + half,
    minY: Math.min(handEdge, gasEdge),
    maxY: Math.max(handEdge, gasEdge),
  };
}

/**
 * Build the 1:1 Curbside pedal layout in pad-local CSS pixels (`touch.css` sizes & positions,
 * mirrored when `leftHanded` is true).
 */
export function buildClassicPedalLayout(
  padWidth = CLASSIC_PAD_WIDTH,
  padHeight = CLASSIC_PAD_HEIGHT,
  leftHanded = false,
): ClassicPedalLayout {
  const gasR = 49; // 98×98
  const brakeR = 40; // 80×80
  const handR = 33; // 66×66
  const gas: ClassicPedalCircle = {
    x: leftHanded ? gasR : padWidth - gasR,
    y: padHeight - gasR,
    r: gasR,
  };
  const brake: ClassicPedalCircle = {
    x: leftHanded ? padWidth - brakeR : brakeR,
    y: padHeight - 4 - brakeR,
    r: brakeR,
  };
  const hand: ClassicPedalCircle = {
    x: leftHanded ? 16 + handR : padWidth - 16 - handR,
    y: handR,
    r: handR,
  };
  return { gas, brake, hand, chord: computeClassicChord(hand, gas) };
}

/** Pure hit-test for one or more fingers on the Classic pedal pad (1:1 with `pedalZones.ts` `pedalsAt`). */
export function hitTestClassicPedals(
  points: ReadonlyArray<{ x: number; y: number }>,
  layout: ClassicPedalLayout,
  reach = CLASSIC_PEDAL_REACH,
): ClassicPedalResult {
  let gas = false;
  let brake = false;
  let hand = false;
  const c = layout.chord;
  for (const p of points) {
    if (p.x >= c.minX && p.x <= c.maxX && p.y >= c.minY && p.y <= c.maxY) {
      gas = true;
      hand = true;
      continue;
    }
    const g = Math.hypot(p.x - layout.gas.x, p.y - layout.gas.y) / layout.gas.r;
    const b = Math.hypot(p.x - layout.brake.x, p.y - layout.brake.y) / layout.brake.r;
    const h = Math.hypot(p.x - layout.hand.x, p.y - layout.hand.y) / layout.hand.r;
    const best = Math.min(g, b, h);
    if (best > reach) continue;
    if (best === g) gas = true;
    else if (best === b) brake = true;
    else hand = true;
  }
  return {
    gas,
    brake,
    hand,
    throttle: (gas ? 1 : 0) - (brake ? 1 : 0),
    handbrake: hand,
  };
}

/** Pure joystick deflection math (clamped to unit circle with deadzone — Point default). */
export function computeStickAxes(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzone = 0.08,
): { x: number; y: number; clampedDx: number; clampedDy: number } {
  const r = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  const clampedDist = Math.min(dist, r);
  const scale = dist > 1e-5 ? clampedDist / dist : 0;
  const cdx = dx * scale;
  const cdy = dy * scale;
  const norm = clampedDist / r;
  if (norm < deadzone) return { x: 0, y: 0, clampedDx: cdx, clampedDy: cdy };
  const remapped = (norm - deadzone) / (1 - deadzone);
  const ux = dist > 1e-5 ? dx / dist : 0;
  const uy = dist > 1e-5 ? dy / dist : 0;
  return {
    x: ux * remapped,
    y: -uy * remapped, // screen UP (-dy) -> forward (+1)
    clampedDx: cdx,
    clampedDy: cdy,
  };
}

/**
 * Pure 1:1 Curbside Classic stick math: left/right steering only (`shapeAxis` with `0.08` deadzone
 * and `1.5` expo). Vertical drag produces `moveY = 0` so throttle comes strictly from GAS/BRAKE pedals.
 */
export function computeClassicStick(
  dx: number,
  dy: number,
  radius = CLASSIC_STICK_RADIUS,
  deadzone = CLASSIC_STEER_DEADZONE,
  expo = CLASSIC_STEER_EXPO,
): { steer: number; moveX: number; moveY: number; clampedDx: number; clampedDy: number } {
  const r = Math.max(1, radius);
  const dist = Math.hypot(dx, dy);
  const k = dist > r ? r / dist : 1;
  const steer = shapeAxis(dx / r, deadzone, expo);
  return {
    steer,
    moveX: steer,
    moveY: 0,
    clampedDx: dx * k,
    clampedDy: dy * k,
  };
}

/**
 * Pure 1:1 Curbside Point stick math: 360° direction vector (`shapeStick` with `0.10` deadzone and
 * `1.15` expo) plus heading angle for the rim arrow.
 */
export function computePointStick(
  dx: number,
  dy: number,
  radius = CLASSIC_STICK_RADIUS,
  deadzone = POINT_DRIVE_DEADZONE,
  expo = POINT_DRIVE_EXPO,
): { moveX: number; moveY: number; magnitude: number; angleRad: number; clampedDx: number; clampedDy: number } {
  const r = Math.max(1, radius);
  const dist = Math.hypot(dx, dy);
  const k = dist > r ? r / dist : 1;
  const shaped: Vec2 = { x: 0, y: 0 };
  const magnitude = shapeStick(dx, dy, r, deadzone, expo, shaped);
  return {
    moveX: shaped.x === 0 ? 0 : shaped.x,
    moveY: shaped.y === 0 ? 0 : -shaped.y,
    magnitude,
    angleRad: Math.atan2(dx, -dy),
    clampedDx: dx * k,
    clampedDy: dy * k,
  };
}

/** Unified pure computation of touch driving outputs for `'point'` vs `'classic'` modes. */
export function computeTouchSteeringOutput(
  mode: TouchSteeringInput,
  dx: number,
  dy: number,
  pedals: Pick<ClassicPedalResult, 'gas' | 'brake' | 'hand'>,
  opts?: { radius?: number; steerDz?: number; steerExpo?: number; driveDz?: number; driveExpo?: number },
): { steer: number; throttle: number; handbrake: boolean; moveX: number; moveY: number } {
  const normalized = normalizeTouchSteering(mode);
  const r = opts?.radius ?? CLASSIC_STICK_RADIUS;
  const throttle = (pedals.gas ? 1 : 0) - (pedals.brake ? 1 : 0);
  if (normalized === 'classic') {
    const c = computeClassicStick(dx, dy, r, opts?.steerDz ?? CLASSIC_STEER_DEADZONE, opts?.steerExpo ?? CLASSIC_STEER_EXPO);
    return { steer: c.steer, throttle, handbrake: pedals.hand, moveX: c.steer, moveY: 0 };
  }
  const p = computePointStick(dx, dy, r, opts?.driveDz ?? POINT_DRIVE_DEADZONE, opts?.driveExpo ?? POINT_DRIVE_EXPO);
  const steer = shapeAxis(dx / r, opts?.steerDz ?? CLASSIC_STEER_DEADZONE, opts?.steerExpo ?? CLASSIC_STEER_EXPO);
  return { steer, throttle, handbrake: pedals.hand, moveX: p.moveX, moveY: p.moveY };
}

const PEDAL_SVGS = {
  gas:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="6.5" y="2.5" width="11" height="19" rx="3" fill="currentColor" opacity=".22"/>' +
    '<rect x="6.5" y="2.5" width="11" height="19" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
    '<path d="M9.5 7h5M9.5 10.5h5M9.5 14h5M9.5 17.5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  brake:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="3.5" y="6" width="17" height="12" rx="3" fill="currentColor" opacity=".22"/>' +
    '<rect x="3.5" y="6" width="17" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
    '<path d="M7.5 10h9M7.5 14h9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  hand:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="6.2" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<path d="M4.6 6.2a9 9 0 0 0 0 11.6M19.4 6.2a9 9 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M10.3 15.2V8.8h2.4a2 2 0 0 1 0 4h-2.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
};

let styleInjected = false;
function ensureStyles(): void {
  if (styleInjected || typeof document === 'undefined') return;
  styleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .fe-touch-root {
      --fe-edge-r: max(12px, env(safe-area-inset-right, 0px));
      --fe-edge-l: max(12px, env(safe-area-inset-left, 0px));
      --fe-edge-b: max(10px, env(safe-area-inset-bottom, 0px));
      --fe-gas: #3ddc84;
      --fe-brake: #ff4d5e;
      --fe-hand: #ffb02e;
      --fe-pad-w: 204px;
      --fe-pad-h: 178px;
      position: fixed; inset: 0; pointer-events: none; z-index: 12;
      display: none;
      -webkit-user-select: none; user-select: none;
    }
    .fe-touch-root.visible { display: block; }
    .fe-stick-base {
      position: fixed;
      left: max(18px, env(safe-area-inset-left, 18px));
      bottom: max(22px, calc(env(safe-area-inset-bottom, 0px) + 18px));
      width: 118px; height: 118px; border-radius: 50%;
      background: radial-gradient(circle, rgba(16,24,38,0.42), rgba(10,15,24,0.72));
      border: 1.5px solid rgba(127,216,255,0.34);
      backdrop-filter: blur(8px);
      pointer-events: auto; touch-action: none;
      box-shadow: 0 8px 24px rgba(0,0,0,0.42);
    }
    .fe-touch-root[data-steer='classic'] .fe-stick-base {
      left: calc(var(--fe-edge-l) + 22px);
      bottom: calc(var(--fe-edge-b) + 22px);
      width: 116px; height: 116px;
      border: 2px solid rgb(255 255 255 / 0.4);
      background: radial-gradient(circle, rgb(0 0 0 / 0.1) 0 40%, rgb(0 0 0 / 0.32) 72%);
      box-shadow: 0 0 0 1px rgb(0 0 0 / 0.25), inset 0 0 18px rgb(0 0 0 / 0.35);
    }
    .fe-touch-root[data-hand='left'] .fe-stick-base {
      left: auto;
      right: max(18px, env(safe-area-inset-right, 18px));
    }
    .fe-stick-zone {
      position: fixed; left: 0; top: 52px; bottom: 0; width: 48%;
      pointer-events: auto; touch-action: none; display: none;
    }
    .fe-touch-root[data-hand='left'] .fe-stick-zone { left: auto; right: 0; }
    .fe-touch-root.floating-stick .fe-stick-zone { display: block; }
    .fe-touch-root.floating-stick .fe-stick-base {
      left: 0; top: 0; right: auto; bottom: auto;
      margin: -59px 0 0 -59px;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.1s;
    }
    .fe-touch-root.floating-stick .fe-stick-base.active { opacity: 1; }
    .fe-touch-root[data-steer='classic'][data-hand='left'] .fe-stick-base {
      left: auto;
      right: calc(var(--fe-edge-r) + 22px);
    }
    .fe-stick-knob {
      position: absolute; left: 50%; top: 50%;
      width: 48px; height: 48px; margin: -24px 0 0 -24px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, #7fd8ff, #2674d8);
      border: 1.5px solid rgba(255,255,255,0.55);
      box-shadow: 0 4px 14px rgba(38,116,216,0.5);
      will-change: transform;
    }
    .fe-touch-root[data-steer='classic'] .fe-stick-knob {
      width: 54px; height: 54px; margin: -27px 0 0 -27px;
      border: 0;
      background: radial-gradient(circle at 35% 30%, #fff, #d9dde6 55%, #a9afbd);
      box-shadow: 0 3px 10px rgb(0 0 0 / 0.5), inset 0 -3px 6px rgb(0 0 0 / 0.2);
      opacity: 0.85;
    }
    /* Directional arrow wedge (Point mode only; hidden in Classic mode 1:1 with Curbside) */
    .fe-stick-arrow {
      position: absolute; z-index: 1; inset: -15px; border-radius: 50%;
      transform: rotate(var(--fe-dir, 0rad));
      opacity: 0; pointer-events: none; transition: opacity 0.12s;
    }
    .fe-stick-arrow::before {
      content: ''; position: absolute; left: 50%; top: 0; margin-left: -9px;
      border: 9px solid transparent; border-top: 0; border-bottom: 12px solid #2ee6ff;
      filter: drop-shadow(0 0 4px #2ee6ff);
    }
    .fe-touch-root[data-steer='point'] .fe-stick-base.aiming .fe-stick-arrow { opacity: 1; }

    /* Classic mode 1:1 pedal pad (Curbside touch.css) */
    .fe-pedal-pad {
      position: fixed;
      right: var(--fe-edge-r);
      bottom: var(--fe-edge-b);
      width: var(--fe-pad-w);
      height: var(--fe-pad-h);
      pointer-events: auto;
      touch-action: none;
      transform-origin: right bottom;
      display: none;
    }
    .fe-touch-root[data-steer='classic'] .fe-pedal-pad { display: block; }
    .fe-touch-root[data-hand='left'] .fe-pedal-pad {
      right: auto;
      left: var(--fe-edge-l);
      transform-origin: left bottom;
    }
    .fe-pedal {
      --accent: #fff;
      position: absolute;
      display: grid; place-items: center; align-content: center; gap: 1px;
      border-radius: 50%;
      color: #fff;
      border: 2.5px solid var(--accent);
      background: radial-gradient(circle at 50% 32%, color-mix(in srgb, var(--accent) 30%, rgb(10 10 14 / 0.5)), rgb(10 10 14 / 0.5) 72%);
      box-shadow: 0 0 0 1.5px rgb(0 0 0 / 0.45), 0 3px 10px rgb(0 0 0 / 0.4), inset 0 0 14px color-mix(in srgb, var(--accent) 28%, transparent);
      font: 800 10px/1 'Avenir Next', 'Segoe UI', system-ui, sans-serif;
      letter-spacing: 0.08em;
      pointer-events: none;
      transition: transform 0.08s ease-out, background-color 0.08s;
      will-change: transform;
    }
    .fe-pedal b { font-weight: 800; text-shadow: 0 1px 2px rgb(0 0 0 / 0.85); }
    .fe-pedal svg { display: block; width: 28px; height: 28px; filter: drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.7)); }
    .fe-pedal.pressed {
      transform: scale(0.9);
      background: color-mix(in srgb, var(--accent) 78%, rgb(0 0 0 / 0.4));
      transition: none;
    }
    .fe-pedal-gas { --accent: var(--fe-gas); right: 0; bottom: 0; width: 98px; height: 98px; }
    .fe-pedal-gas svg { width: 34px; height: 34px; }
    .fe-pedal-brake { --accent: var(--fe-brake); left: 0; bottom: 4px; width: 80px; height: 80px; }
    .fe-pedal-hand { --accent: var(--fe-hand); right: 16px; top: 0; width: 66px; height: 66px; }
    .fe-pedal-chord {
      position: absolute; right: 24px; top: 51px; width: 50px; height: 46px;
      display: grid; place-items: center; border-radius: 10px; pointer-events: none;
      background: linear-gradient(180deg, rgb(255 176 46 / 0.4), rgb(61 220 132 / 0.4));
      border: 1.5px solid rgb(255 255 255 / 0.6);
      font: 900 8px/1 'Avenir Next', 'Segoe UI', system-ui, sans-serif;
      letter-spacing: 0.1em; color: #fff; text-shadow: 0 1px 2px rgb(0 0 0 / 0.9);
    }
    .fe-pedal-chord.pressed {
      background: linear-gradient(180deg, var(--fe-hand), var(--fe-gas));
      box-shadow: 0 0 12px rgb(255 46 136 / 0.6);
    }
    .fe-touch-root[data-hand='left'] .fe-pedal-gas { right: auto; left: 0; }
    .fe-touch-root[data-hand='left'] .fe-pedal-brake { left: auto; right: 0; }
    .fe-touch-root[data-hand='left'] .fe-pedal-hand { right: auto; left: 16px; }
    .fe-touch-root[data-hand='left'] .fe-pedal-chord { right: auto; left: 24px; }

    @media (max-height: 360px) {
      .fe-touch-root { --fe-pad-h: 164px; --fe-pad-w: 192px; }
      .fe-pedal-gas { width: 90px; height: 90px; }
      .fe-pedal-brake { width: 74px; height: 74px; }
      .fe-pedal-hand { width: 60px; height: 60px; }
      .fe-pedal-chord { top: 45px; right: 22px; width: 46px; height: 44px; }
      .fe-touch-root[data-hand='left'] .fe-pedal-chord { right: auto; left: 22px; }
    }

    .fe-actions-cluster {
      position: fixed;
      right: max(14px, env(safe-area-inset-right, 14px));
      bottom: max(20px, calc(env(safe-area-inset-bottom, 0px) + 16px));
      display: grid; grid-template-columns: repeat(2, 58px); gap: 9px;
      pointer-events: none;
    }
    .fe-touch-root[data-hand='left'] .fe-actions-cluster {
      right: auto;
      left: max(14px, env(safe-area-inset-left, 14px));
    }
    .fe-touch-root[data-steer='classic'] .fe-actions-cluster {
      bottom: calc(var(--fe-edge-b) + var(--fe-pad-h) + 12px);
    }
    .fe-actions-cluster.cols-3 {
      grid-template-columns: repeat(3, 54px); gap: 8px;
    }
    .fe-actions-cluster.cols-3 .fe-act-btn {
      width: 54px; height: 54px; font-size: 10px;
    }
    .fe-act-btn {
      width: 58px; height: 58px; border-radius: 50%;
      background: rgba(12, 18, 30, 0.80); color: #eef4fc;
      border: 1.5px solid rgba(255,255,255,0.22);
      backdrop-filter: blur(8px);
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 10.5px; font-weight: 700; letter-spacing: 0.2px;
      line-height: 1.15; white-space: pre-line;
      display: flex; align-items: center; justify-content: center; text-align: center;
      pointer-events: auto; touch-action: none; user-select: none; cursor: pointer;
      box-shadow: 0 6px 18px rgba(0,0,0,0.42);
      transition: transform 0.08s, background 0.1s;
    }
    .fe-act-btn.hidden { display: none; }
    .fe-act-btn.accent {
      border-color: rgba(56,232,255,0.62);
      background: rgba(24, 62, 118, 0.84);
    }
    .fe-act-btn.danger {
      border-color: rgba(255, 92, 124, 0.78);
      background: rgba(155, 28, 52, 0.86);
    }
    .fe-act-btn.active {
      transform: scale(0.92);
      background: #2674d8;
      border-color: #93d5ff;
    }
    .fe-act-btn.danger.active {
      background: #ef4444;
      border-color: #fecaca;
    }
  `;
  document.head.appendChild(style);
}

export class TouchControls {
  readonly root: HTMLDivElement;
  readonly state: TouchControlsState = {
    moveX: 0,
    moveY: 0,
    steer: 0,
    throttle: 0,
    handbrake: false,
    gas: false,
    brake: false,
    aimX: 0,
    aimY: 0,
    aimActive: false,
    holds: {},
  };
  private _visible: boolean;
  private _steering: TouchSteeringMode;
  private _leftHanded: boolean;
  private _hapticsEnabled: boolean;
  private readonly hapticsSink: TouchHapticsSink | null;
  private readonly steerDz: number;
  private readonly steerExpo: number;
  private readonly driveDz: number;
  private readonly driveExpo: number;
  private readonly pedalReach: number;

  private readonly stickZone: HTMLDivElement;
  private readonly stickBase: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;
  private readonly floatingStick: boolean;
  private readonly pedalPad: HTMLDivElement;
  private readonly gasEl: HTMLDivElement;
  private readonly brakeEl: HTMLDivElement;
  private readonly handEl: HTMLDivElement;
  private readonly chordEl: HTMLDivElement;
  private readonly cluster: HTMLDivElement;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly maxRadius = 38;
  private stickPointerId: number | null = null;
  private stickCenterX = 0;
  private stickCenterY = 0;
  private readonly stickOrigin: Vec2 = { x: 0, y: 0 };

  private readonly pedalFingers = new Map<number, { x: number; y: number }>();
  private pedalLayout: ClassicPedalLayout | null = null;
  private pedalPadLeft = 0;
  private pedalPadTop = 0;

  constructor(actions: readonly TouchActionDef[] = [], opts: TouchControlsOptions = {}) {
    ensureStyles();
    const isCoarse = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    this._visible = (opts.autoShowOnTouch ?? true) && isCoarse;
    this._steering = normalizeTouchSteering(opts.steering);
    this._leftHanded = opts.leftHanded ?? false;
    this._hapticsEnabled = opts.haptics !== false;
    this.floatingStick = opts.floatingStick ?? false;
    this.hapticsSink = typeof opts.haptics === 'object' && opts.haptics !== null ? opts.haptics : null;
    this.steerDz = opts.steerDeadzone ?? CLASSIC_STEER_DEADZONE;
    this.steerExpo = opts.steerExpo ?? CLASSIC_STEER_EXPO;
    this.driveDz = opts.driveDeadzone ?? POINT_DRIVE_DEADZONE;
    this.driveExpo = opts.driveExpo ?? POINT_DRIVE_EXPO;
    this.pedalReach = opts.pedalReach ?? CLASSIC_PEDAL_REACH;

    this.root = document.createElement('div');
    this.root.className = `fe-touch-root${this._visible ? ' visible' : ''}${this.floatingStick ? ' floating-stick' : ''}`;
    this.root.dataset.steer = this._steering;
    this.root.dataset.hand = this._leftHanded ? 'left' : 'right';

    // Virtual analog thumbstick (optional floating left-half touch zone)
    this.stickZone = document.createElement('div');
    this.stickZone.className = 'fe-stick-zone';
    this.stickBase = document.createElement('div');
    this.stickBase.className = 'fe-stick-base';
    const arrow = document.createElement('div');
    arrow.className = 'fe-stick-arrow';
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'fe-stick-knob';
    this.stickBase.append(arrow, this.stickKnob);
    this.root.append(this.stickZone, this.stickBase);

    const stickTarget = this.floatingStick ? this.stickZone : this.stickBase;
    const onStickDown = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.stickPointerId !== null) return;
      this.stickPointerId = e.pointerId;
      stickTarget.setPointerCapture?.(e.pointerId);
      if (this.floatingStick) {
        this.stickCenterX = this.stickOrigin.x = e.clientX;
        this.stickCenterY = this.stickOrigin.y = e.clientY;
        this.stickBase.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0px)`;
        this.stickBase.classList.add('active');
      } else {
        const rect = this.stickBase.getBoundingClientRect();
        this.stickCenterX = rect.left + rect.width * 0.5;
        this.stickCenterY = rect.top + rect.height * 0.5;
      }
      this.updateStick(e.clientX, e.clientY);
    };
    const onStickMove = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.floatingStick) {
        followThumb(this.stickOrigin, e.clientX, e.clientY, this.maxRadius);
        this.stickCenterX = this.stickOrigin.x;
        this.stickCenterY = this.stickOrigin.y;
        this.stickBase.style.transform = `translate3d(${this.stickCenterX}px, ${this.stickCenterY}px, 0px)`;
      }
      this.updateStick(e.clientX, e.clientY);
    };
    const onStickUp = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      this.stickPointerId = null;
      this.state.moveX = 0;
      this.state.moveY = 0;
      this.state.steer = 0;
      this.stickBase.classList.remove('aiming', 'active');
      this.stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    };
    stickTarget.addEventListener('pointerdown', onStickDown);
    stickTarget.addEventListener('pointermove', onStickMove);
    stickTarget.addEventListener('pointerup', onStickUp);
    stickTarget.addEventListener('pointercancel', onStickUp);
    stickTarget.addEventListener('lostpointercapture', onStickUp);

    // Classic mode 1:1 pedal pad (GAS / BRAKE / HAND / DRIFT chord)
    this.pedalPad = document.createElement('div');
    this.pedalPad.className = 'fe-pedal-pad';
    this.handEl = this.makePedal('hand', 'HAND', PEDAL_SVGS.hand);
    this.chordEl = document.createElement('div');
    this.chordEl.className = 'fe-pedal-chord';
    this.chordEl.innerHTML = '<span>DRIFT</span>';
    this.brakeEl = this.makePedal('brake', 'BRAKE', PEDAL_SVGS.brake);
    this.gasEl = this.makePedal('gas', 'GAS', PEDAL_SVGS.gas);
    this.pedalPad.append(this.handEl, this.chordEl, this.brakeEl, this.gasEl);
    this.root.appendChild(this.pedalPad);

    this.pedalPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pedalPad.setPointerCapture?.(e.pointerId);
      if (this.pedalFingers.size === 0) this.measurePedalPad();
      this.pedalFingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.updatePedals();
      this.pulseHaptic(true);
    });
    this.pedalPad.addEventListener('pointermove', (e) => {
      const f = this.pedalFingers.get(e.pointerId);
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      f.x = e.clientX;
      f.y = e.clientY;
      this.updatePedals();
    });
    const liftPedal = (e: PointerEvent) => {
      if (!this.pedalFingers.delete(e.pointerId)) return;
      this.updatePedals();
    };
    this.pedalPad.addEventListener('pointerup', liftPedal);
    this.pedalPad.addEventListener('pointercancel', liftPedal);
    this.pedalPad.addEventListener('lostpointercapture', liftPedal);

    // Right-side action buttons (mirrors left when leftHanded)
    const cluster = document.createElement('div');
    cluster.className = 'fe-actions-cluster';
    this.cluster = cluster;
    if (opts.bottomOffsetPx) {
      cluster.style.bottom = `max(${opts.bottomOffsetPx}px, calc(env(safe-area-inset-bottom, 0px) + ${opts.bottomOffsetPx}px))`;
    }
    for (const act of actions) {
      if (act.hold) this.state.holds[act.id] = false;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fe-act-btn${act.accent ? ' accent' : ''}${act.danger ? ' danger' : ''}${act.visible === false ? ' hidden' : ''}`;
      btn.textContent = act.label;
      let btnPointerId: number | null = null;
      let btnOriginX = 0;
      let btnOriginY = 0;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btnPointerId = e.pointerId;
        btn.setPointerCapture?.(e.pointerId);
        const r = btn.getBoundingClientRect();
        btnOriginX = r.left + r.width * 0.5;
        btnOriginY = r.top + r.height * 0.5;
        btn.classList.add('active');
        if (act.hold) this.state.holds[act.id] = true;
        this.pulseHaptic(true);
        act.onPress?.();
      });
      if (act.aimStick) {
        btn.addEventListener('pointermove', (e) => {
          if (e.pointerId !== btnPointerId) return;
          e.preventDefault();
          e.stopPropagation();
          const ax = computeStickAxes(e.clientX - btnOriginX, e.clientY - btnOriginY, 34, 0.16);
          if (Math.hypot(ax.x, ax.y) > 0.05) {
            this.state.aimX = ax.x;
            this.state.aimY = ax.y;
            this.state.aimActive = true;
            btn.style.transform = `translate3d(${(ax.clampedDx * 0.35).toFixed(1)}px, ${(ax.clampedDy * 0.35).toFixed(1)}px, 0px) scale(0.95)`;
          }
        });
      }
      const release = (e: PointerEvent) => {
        if (btnPointerId !== null && e.pointerId !== btnPointerId) return;
        btnPointerId = null;
        e.stopPropagation();
        btn.classList.remove('active');
        if (act.hold) this.state.holds[act.id] = false;
        if (act.aimStick) {
          this.state.aimX = 0;
          this.state.aimY = 0;
          this.state.aimActive = false;
          btn.style.transform = '';
        }
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
      this.buttons.set(act.id, btn);
      cluster.appendChild(btn);
    }
    this.syncClusterCols();
    this.root.appendChild(cluster);
    document.body.appendChild(this.root);
  }

  private makePedal(kind: string, label: string, svgIcon: string): HTMLDivElement {
    const p = document.createElement('div');
    p.className = `fe-pedal fe-pedal-${kind}`;
    p.innerHTML = `${svgIcon}<b>${label}</b>`;
    return p;
  }

  private measurePedalPad(): void {
    const r = this.pedalPad.getBoundingClientRect();
    this.pedalPadLeft = r.left;
    this.pedalPadTop = r.top;
    if (r.width === 0 || r.height === 0) {
      this.pedalLayout = buildClassicPedalLayout(CLASSIC_PAD_WIDTH, CLASSIC_PAD_HEIGHT, this._leftHanded);
      return;
    }
    const circle = (el: HTMLElement): ClassicPedalCircle => {
      const b = el.getBoundingClientRect();
      return {
        x: b.left + b.width / 2 - r.left,
        y: b.top + b.height / 2 - r.top,
        r: Math.max(b.width, b.height) / 2,
      };
    };
    const gas = circle(this.gasEl);
    const hand = circle(this.handEl);
    this.pedalLayout = {
      gas,
      brake: circle(this.brakeEl),
      hand,
      chord: computeClassicChord(hand, gas),
    };
  }

  private updatePedals(): void {
    const pts = [...this.pedalFingers.values()].map((f) => ({
      x: f.x - this.pedalPadLeft,
      y: f.y - this.pedalPadTop,
    }));
    const res = this.pedalLayout
      ? hitTestClassicPedals(pts, this.pedalLayout, this.pedalReach)
      : { gas: false, brake: false, hand: false, throttle: 0, handbrake: false };
    this.state.gas = res.gas;
    this.state.brake = res.brake;
    this.state.handbrake = res.handbrake;
    this.state.throttle = res.throttle;
    this.gasEl.classList.toggle('pressed', res.gas);
    this.brakeEl.classList.toggle('pressed', res.brake);
    this.handEl.classList.toggle('pressed', res.hand);
    this.chordEl.classList.toggle('pressed', res.gas && res.hand);
  }

  private pulseHaptic(press = true): void {
    if (!this._hapticsEnabled) return;
    if (this.hapticsSink) {
      this.hapticsSink.touch(press);
      return;
    }
    if (press && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(8);
      } catch {
        // Ignore blocked vibration.
      }
    }
  }

  get steering(): TouchSteeringMode {
    return this._steering;
  }

  setSteering(mode: TouchSteeringInput): void {
    const next = normalizeTouchSteering(mode);
    if (next === this._steering) return;
    this._steering = next;
    this.root.dataset.steer = next;
    this.pedalFingers.clear();
    this.pedalLayout = null;
    this.updatePedals();
    this.stickBase.classList.remove('aiming');
  }

  get leftHanded(): boolean {
    return this._leftHanded;
  }

  setLeftHanded(leftHanded: boolean): void {
    this._leftHanded = leftHanded;
    this.root.dataset.hand = leftHanded ? 'left' : 'right';
    this.pedalLayout = null;
  }

  get haptics(): boolean {
    return this._hapticsEnabled;
  }

  setHaptics(enabled: boolean): void {
    this._hapticsEnabled = enabled;
  }

  /** Dynamically update a touch button's label, visibility, or accent/danger state (e.g. Car ↔ Foot). */
  updateAction(
    id: string,
    patch: { label?: string; visible?: boolean; accent?: boolean; danger?: boolean },
  ): void {
    const btn = this.buttons.get(id);
    if (!btn) return;
    if (patch.label !== undefined) btn.textContent = patch.label;
    if (patch.visible !== undefined) {
      btn.classList.toggle('hidden', !patch.visible);
      if (!patch.visible && id in this.state.holds) this.state.holds[id] = false;
    }
    if (patch.accent !== undefined) btn.classList.toggle('accent', patch.accent);
    if (patch.danger !== undefined) btn.classList.toggle('danger', patch.danger);
    this.syncClusterCols();
  }

  private syncClusterCols(): void {
    let visCount = 0;
    for (const btn of this.buttons.values()) {
      if (!btn.classList.contains('hidden')) visCount++;
    }
    this.cluster.classList.toggle('cols-3', visCount > 4);
  }

  private updateStick(clientX: number, clientY: number): void {
    const dx = clientX - this.stickCenterX;
    const dy = clientY - this.stickCenterY;
    if (this._steering === 'classic') {
      const res = computeClassicStick(dx, dy, CLASSIC_STICK_RADIUS, this.steerDz, this.steerExpo);
      this.state.steer = res.steer;
      this.state.moveX = res.steer;
      this.state.moveY = 0;
      this.stickBase.classList.remove('aiming');
      this.stickKnob.style.transform = `translate3d(${res.clampedDx.toFixed(1)}px, ${res.clampedDy.toFixed(1)}px, 0px)`;
      return;
    }
    const res = computeStickAxes(dx, dy, this.maxRadius);
    const pt = computePointStick(dx, dy, this.maxRadius, this.driveDz, this.driveExpo);
    this.state.moveX = res.x;
    this.state.moveY = res.y;
    this.state.steer = shapeAxis(dx / this.maxRadius, this.steerDz, this.steerExpo);
    this.stickBase.style.setProperty('--fe-dir', `${pt.angleRad.toFixed(3)}rad`);
    this.stickBase.classList.toggle('aiming', pt.magnitude > 0);
    this.stickKnob.style.transform = `translate3d(${res.clampedDx.toFixed(1)}px, ${res.clampedDy.toFixed(1)}px, 0px)`;
  }

  get visible(): boolean {
    return this._visible;
  }

  setVisible(on: boolean): void {
    this._visible = on;
    this.root.classList.toggle('visible', on);
    if (!on) {
      this.state.moveX = 0;
      this.state.moveY = 0;
      this.state.steer = 0;
      this.state.throttle = 0;
      this.state.handbrake = false;
      this.state.gas = false;
      this.state.brake = false;
      this.state.aimX = 0;
      this.state.aimY = 0;
      this.state.aimActive = false;
      this.pedalFingers.clear();
      this.updatePedals();
      for (const k of Object.keys(this.state.holds)) this.state.holds[k] = false;
      this.stickBase.classList.remove('aiming', 'active');
      this.stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    }
  }

  toggle(): boolean {
    this.setVisible(!this._visible);
    return this._visible;
  }

  dispose(): void {
    this.root.remove();
  }
}
