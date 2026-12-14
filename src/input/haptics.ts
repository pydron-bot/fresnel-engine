/**
 * Fresnel Engine — haptic feedback (`src/input/haptics.ts`), Original Curbside's `ui/haptics.ts`
 * without its game events: the game calls `pulse(strength, ms)` (a crash, an explosion, a shot) and it
 * plays on whatever the player is holding:
 *  - a gamepad: dual-rumble through its `vibrationActuator` (Chrome, Edge, Android);
 *  - an Android phone: `navigator.vibrate`;
 *  - an iPhone (iOS 18+): Safari has no vibration API, but toggling an `<input type=checkbox switch>`
 *    plays the system haptic tick. It only works inside a user gesture, so ticks are delivered from
 *    the virtual controller's handlers (`touch()`): their own presses, plus any pulse just before.
 * All of it respects the `allowed()` setting and fails silently where unsupported.
 */
import type { InputDevice } from './actions';

/** An iOS tick waiting for the next touch is dropped after this long, ms. */
const IOS_PENDING_MS = 220;
/** At most one iOS tick per this many ms (they blur together faster). */
const IOS_MIN_GAP_MS = 55;

interface RumbleActuator {
  playEffect(type: string, params: { duration: number; strongMagnitude: number; weakMagnitude: number; startDelay?: number }): Promise<unknown>;
}

export interface HapticsOptions {
  /** The device in use (`ActionInput.lastDevice`). */
  device: () => InputDevice;
  /** The connected gamepad (`ActionInput.pad`). */
  pad: () => Gamepad | null;
  /** The player's haptics setting (default: always on). */
  allowed?: () => boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export class Haptics {
  /** Off e.g. behind a title screen: attract-mode crashes aren't the player's to feel. */
  enabled = true;
  /** The iOS switch's 'change' events: proof the toggle ran (diagnostics probes). */
  switchChanges = 0;
  private iosLabel: HTMLLabelElement | null;
  private iosPendingAt = -Infinity;
  private iosLastAt = -Infinity;
  private rumbleUntil = 0;
  private readonly opts: HapticsOptions;

  constructor(opts: HapticsOptions) {
    this.opts = opts;
    this.iosLabel = isIos() ? makeSwitch() : null;
    this.iosLabel?.querySelector('input')?.addEventListener('change', () => this.switchChanges++);
  }

  /** Remove the hidden iOS switch from the page (idempotent); pulses after this only vibrate / rumble. */
  dispose(): void {
    this.iosLabel?.remove();
    this.iosLabel = null;
  }

  private get on(): boolean {
    return this.enabled && (this.opts.allowed?.() ?? true);
  }

  /**
   * Call from touch-control pointerdown handlers (a user gesture): delivers
   * an iOS tick queued by a recent pulse, or one for this press if `press`.
   */
  touch(press = false): void {
    if (!this.iosLabel || !this.on) return;
    const now = performance.now();
    if (!press && now - this.iosPendingAt > IOS_PENDING_MS) return;
    if (now - this.iosLastAt < IOS_MIN_GAP_MS) return;
    this.iosPendingAt = -Infinity;
    this.iosLastAt = now;
    this.iosLabel.click();
  }

  /** Diagnostics: toggle the iOS switch now, past the rate limit and the setting. False when there's no switch (not iOS). */
  probeTick(): boolean {
    if (!this.iosLabel) return false;
    this.iosLabel.click();
    return true;
  }

  /** Diagnostics: one rumble on the first pad; resolves to what playEffect said. */
  probeRumble(): Promise<string> {
    const pad = this.opts.pad() as (Gamepad & { vibrationActuator?: RumbleActuator | null }) | null;
    if (!pad) return Promise.resolve('no gamepad');
    const act = pad.vibrationActuator;
    if (!act?.playEffect) return Promise.resolve('unsupported (no vibrationActuator)');
    try {
      return act.playEffect('dual-rumble', { duration: 400, strongMagnitude: 1, weakMagnitude: 0.6 }).then(
        (r) => `resolved: ${String(r)}`,
        (e: unknown) => `rejected: ${e instanceof Error ? `${e.name} ${e.message}` : String(e)}`,
      );
    } catch (e) {
      return Promise.resolve(`threw: ${e instanceof Error ? `${e.name} ${e.message}` : String(e)}`);
    }
  }

  /** One haptic bump: strength 0..1 for `ms` milliseconds, on the device in use. */
  pulse(strength: number, ms: number): void {
    if (!this.on || strength <= 0) return;
    const device = this.opts.device();
    if (device === 'gamepad') this.rumble(strength, ms);
    else if (device === 'touch') {
      if (this.iosLabel) this.iosPendingAt = performance.now();
      else vibrate(Math.round(ms * (0.4 + strength * 0.6)));
    }
  }

  private rumble(strength: number, ms: number): void {
    const now = performance.now();
    // A weaker bump doesn't cut a strong one short.
    if (now < this.rumbleUntil && strength < 0.5) return;
    const pad = this.opts.pad() as (Gamepad & { vibrationActuator?: RumbleActuator | null }) | null;
    const act = pad?.vibrationActuator;
    if (!act?.playEffect) return;
    this.rumbleUntil = now + ms;
    try {
      act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: clamp01(strength * 0.6 + 0.2) }).catch(() => {});
    } catch {
      // Effect type not supported by this pad.
    }
  }
}

function vibrate(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Blocked (no user activation yet) or unsupported.
  }
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** The hidden switch whose toggle makes iOS 18 play its haptic (must be rendered, not display:none). */
function makeSwitch(): HTMLLabelElement | null {
  if (typeof document === 'undefined') return null;
  const label = document.createElement('label');
  label.className = 'haptic-switch';
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-40px;top:-40px;width:1px;height:1px;overflow:hidden;opacity:0.01;pointer-events:none';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.setAttribute('switch', '');
  box.tabIndex = -1;
  label.append(box);
  document.body.append(label);
  return label;
}
