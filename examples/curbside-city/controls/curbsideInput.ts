/**
 * Curbside's controls on the engine's action layer (`src/input/actions.ts`): the held / press actions
 * and default bindings of Original Curbside's `core/input.ts` (docs/systems/controls.md), and
 * `CurbsideInput`, the original `Input` API (consumePunch, consumeCycle, readVehicle, …) over it.
 *
 * | | Keyboard & mouse | Gamepad |
 * |---|---|---|
 * | Walk / run | WASD / arrows, Shift sprints | left stick, A sprints |
 * | Aim | mouse | right stick |
 * | Punch / fire (hold: SMG) | left click, Space (on foot) / J | RT (on foot) or X |
 * | Switch weapon | wheel, right click, Q / Tab (Shift+Tab back) | RB / LB |
 * | Detonate | G | D-pad down |
 * | Enter / exit | E / F / Enter | Y |
 * | Steer, gas / brake | A/D ←/→, W/S ↑/↓ | left stick, RT / LT |
 * | Handbrake | Space | A |
 * | Nitro | Shift (in a car) | B (in a car) |
 * | Pause | P / Esc | Start (B resumes: nav back) |
 * | Menus | arrows / WASD + Enter / Space, Backspace back | D-pad / left stick + A, B back |
 * | Next radio station | R (the game's own key handler) | Select / View |
 */
import {
  ActionInput,
  PAD,
  type ActionBindings,
  type ControlSource,
  type PointSteerTuning,
} from '../../../src/index';

export type CurbsideHold = 'handbrake' | 'sprint' | 'fire' | 'boost';
export type CurbsidePress = 'action' | 'punch' | 'cycle' | 'cyclePrev' | 'pause' | 'station' | 'detonate';
export type CurbsideSource = ControlSource<CurbsideHold, CurbsidePress>;

/** Original Curbside's bindings, device by device. */
export const CURBSIDE_BINDINGS: ActionBindings<CurbsideHold, CurbsidePress> = {
  holds: ['handbrake', 'sprint', 'fire', 'boost'],
  presses: ['action', 'punch', 'cycle', 'cyclePrev', 'pause', 'station', 'detonate'],
  keyboard: {
    up: ['KeyW', 'ArrowUp'],
    down: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    bindings: [
      { codes: ['Space'], hold: 'handbrake' },
      { codes: ['ShiftLeft', 'ShiftRight'], hold: ['sprint', 'boost'] },
      // In a car Space is the handbrake, not fire: drive-bys fire on J, the mouse, X or the touch FIRE button.
      { codes: ['Space'], hold: 'fire', press: 'punch', context: 'foot' },
      { codes: ['KeyJ'], hold: 'fire', press: 'punch' },
      { codes: ['KeyE', 'KeyF', 'Enter'], press: 'action' },
      { codes: ['KeyQ', 'Tab'], press: 'cycle', shiftPress: 'cyclePrev' },
      { codes: ['KeyP', 'Escape'], press: 'pause' },
      { codes: ['KeyG'], press: 'detonate' },
    ],
    preventDefault: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyQ', 'Tab'],
    contextResetKeys: ['Space', 'KeyJ'],
  },
  mouse: {
    primary: { press: 'punch', hold: 'fire' },
    secondary: { press: 'cycle' },
    wheelNext: 'cycle',
    wheelPrev: 'cyclePrev',
    wheelEveryMs: 140,
    aimMs: 6000,
    claimPx: 24,
  },
  gamepad: {
    buttons: [
      { button: PAD.A, hold: ['handbrake', 'sprint'], nav: 'confirm' },
      // RT is the throttle in a car: there only X fires (drive-bys) and B boosts.
      { button: PAD.B, hold: 'boost', context: 'car' },
      { button: PAD.B, nav: 'back' },
      { button: PAD.X, hold: 'fire', press: 'punch' },
      { button: PAD.RT, hold: 'fire', press: 'punch', context: 'foot' },
      { button: PAD.Y, press: 'action' },
      { button: PAD.RB, press: 'cycle' },
      { button: PAD.LB, press: 'cyclePrev' },
      { button: PAD.START, press: 'pause' },
      { button: PAD.SELECT, press: 'station' },
      // D-pad down also navigates menus; the game only sets charges off in play.
      { button: PAD.DOWN, press: 'detonate' },
    ],
    gas: PAD.RT,
    brake: PAD.LT,
    stickDeadzone: 0.15,
    aimDeadzone: 0.2,
    contextResetButtons: [PAD.A, PAD.X, PAD.RT],
  },
  vehicle: { handbrake: 'handbrake', boost: 'boost' },
  move: { sprint: 'sprint' },
  contextResetHolds: ['fire'],
  contextResetPresses: ['action', 'punch', 'cycle', 'cyclePrev'],
};

/** Original Curbside's `Input` API over the engine's `ActionInput`. */
export class CurbsideInput extends ActionInput<CurbsideHold, CurbsidePress> {
  constructor(target: Window = window, tuning?: PointSteerTuning) {
    super(CURBSIDE_BINDINGS, target, { tuning, context: 'foot' });
  }

  /** On foot or in a car: changes which keys and buttons fire. */
  setDriving(driving: boolean): void {
    this.setContext(driving ? 'car' : 'foot');
  }

  /** Switching between foot and car: drop pending presses; held action buttons need a fresh press. */
  resetActions(): void {
    this.resetContextActions();
  }

  /** True once per punch press from any device. */
  consumePunch(): boolean {
    return this.consumeOnce('punch');
  }

  get fireHeld(): boolean {
    return this.isHeld('fire');
  }

  /** Weapon switch asked for since the last call: 1 = next, -1 = previous, 0 = none. */
  consumeCycle(): -1 | 0 | 1 {
    const next = this.consume('cycle');
    const prev = this.consume('cyclePrev');
    return next > 0 ? 1 : prev > 0 ? -1 : 0;
  }

  /** True once per enter/exit press from any device. */
  consumeAction(): boolean {
    return this.consumeOnce('action');
  }

  /** Pause toggles (P, Esc, gamepad Start) since the last call; two in one frame cancel out. */
  consumePause(): number {
    return this.consume('pause');
  }

  /** True once per next-station press (gamepad Select / View). */
  consumeStation(): boolean {
    return this.consumeOnce('station');
  }

  /** DETONATE pressed since the last call (drain it every frame; act on it only in play). */
  consumeDetonate(): boolean {
    return this.consumeOnce('detonate');
  }
}

/** Where Curbside's touch tuning persists (Original Curbside `core/touchTuning.ts` TUNE_KEY). */
export const CURBSIDE_TUNE_KEY = 'curbside.tune';
