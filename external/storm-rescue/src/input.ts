/** One set of controls on keyboard, touch and gamepad. */
import {
  ActionInput, createTouchTuning, DEFAULT_CONTROLLER_SKIN, Haptics, installControllerSkin, PAD, VirtualController, type ActionBindings, type NavCommand,
} from 'fresnel-engine';
import type { BuoyantHull } from 'fresnel-engine/vehicles';
import type { Helm } from './handling';

type Hold = 'power';
type Press = 'pause' | 'skip';

const BINDINGS: ActionBindings<Hold, Press> = {
  holds: ['power'],
  presses: ['pause', 'skip'],
  keyboard: {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    bindings: [
      { codes: ['ShiftLeft', 'ShiftRight', 'Space'], hold: 'power' },
      { codes: ['Escape', 'KeyP'], press: 'pause' },
      { codes: ['KeyE', 'Enter'], press: 'skip' },
    ],
    // Enter and Space press the focused button through the menu commands, once: the browser would press it again.
    preventDefault: ['Space', 'Enter', 'NumpadEnter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
  },
  gamepad: {
    buttons: [
      { button: PAD.A, hold: 'power', nav: 'confirm' }, { button: PAD.X, press: 'skip' }, { button: PAD.B, nav: 'back' }, { button: PAD.START, press: 'pause' },
      { button: PAD.UP, nav: 'up' }, { button: PAD.DOWN, nav: 'down' }, { button: PAD.LEFT, nav: 'left' }, { button: PAD.RIGHT, nav: 'right' },
    ],
    gas: PAD.RT, brake: PAD.LT,
  },
  vehicle: { boost: 'power' },
};

const icon = (d: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const AHEAD = icon('M5 13l7-7 7 7M5 19l7-7 7 7');
const ASTERN = icon('M5 8l7 7 7-7');
const POWER = icon('M13 3L5 14h6l-1 7 8-11h-6z');

export class Controls {
  readonly input = new ActionInput<Hold, Press>(BINDINGS, window);
  readonly pad: VirtualController<Hold, Press>;
  readonly haptics = new Haptics({ device: () => this.input.lastDevice, pad: () => this.input.pad });
  private readonly skin: (HTMLStyleElement | null)[];
  private readonly state = { x: 0, z: 0, heading: 0, slide: 0, vx: 0, vz: 0 };
  private dragging = -1;
  private lastX = 0;
  private lastY = 0;
  private readonly undo: (() => void)[] = [];

  constructor(root: HTMLElement, canvas: HTMLElement, private readonly turn: (dx: number, dy: number) => void) {
    this.skin = [installControllerSkin(DEFAULT_CONTROLLER_SKIN, 'controller-skin'), installControllerSkin(SKIN, 'storm-rescue-skin')];
    this.input.steering = 'classic';
    this.pad = new VirtualController<Hold, Press>({
      root, out: this.input.touch, tuning: createTouchTuning('storm-rescue-touch'), modes: ['boat'], steering: 'classic',
      stick: { roles: { boat: 'drive' } },
      pedals: {
        modes: ['boat'], hand: 'power', gas: { label: 'Ahead', icon: AHEAD }, brake: { label: 'Astern', icon: ASTERN }, handPedal: { label: 'Full power', icon: POWER }, chordLabel: 'Both',
      },
      haptics: this.haptics,
    });
    this.pad.setMode('boat');
    // Drag anywhere the pad isn't to look around.
    const listen = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void): void => {
      canvas.addEventListener(type, fn);
      this.undo.push(() => canvas.removeEventListener(type, fn));
    };
    listen('pointerdown', (e) => {
      if (this.dragging !== -1) return;
      this.dragging = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    listen('pointermove', (e) => {
      if (e.pointerId !== this.dragging) return;
      const k = 3.4 / Math.max(480, innerWidth);
      this.turn((e.clientX - this.lastX) * k, (e.clientY - this.lastY) * k * 0.6);
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    const drop = (e: PointerEvent): void => {
      if (e.pointerId === this.dragging) this.dragging = -1;
    };
    listen('pointerup', drop);
    listen('pointercancel', drop);
  }

  /** Once a frame. */
  poll(dt: number, playing: boolean): void {
    this.input.pollGamepad();
    this.pad.layer.dataset.visible = String(playing && (this.input.lastDevice === 'touch' || (TOUCH && this.input.lastDevice === 'keyboard' && !this.keyed)));
    const pad = this.input.pad;
    if (pad && playing) {
      const x = pad.axes[2] ?? 0, y = pad.axes[3] ?? 0;
      if (Math.hypot(x, y) > 0.18) this.turn(x * dt * 2.4, y * dt * 1.2);
    }
  }
  private get keyed(): boolean {
    return this.input.keyboard.throttle !== 0 || this.input.keyboard.steer !== 0;
  }

  helm(hull: BuoyantHull, dt: number): Helm {
    this.state.x = hull.position.x;
    this.state.z = hull.position.z;
    this.state.heading = hull.yaw;
    this.state.vx = hull.velocity.x;
    this.state.vz = hull.velocity.z;
    const c = this.input.readVehicle(this.state, dt);
    // Full power is ahead by itself: a thumb on the flash pedal has left the other one.
    return { throttle: c.boost && c.throttle >= 0 ? 1 : c.throttle, steer: c.steer, boost: !!c.boost };
  }

  nav(): NavCommand | null {
    return this.input.consumeNav();
  }
  pressed(p: Press): boolean {
    return this.input.consumeOnce(p);
  }
  /** Forget everything held, and make nothing pressed count twice. */
  reset(): void {
    this.input.resetAll();
    this.pad.reset();
  }

  dispose(): void {
    for (const f of this.undo) f();
    this.pad.dispose();
    this.input.dispose();
    this.haptics.dispose();
    for (const s of this.skin) s?.remove();
  }
}

/** A device whose main pointer is a finger shows the pad before the first touch. */
const TOUCH = matchMedia('(pointer: coarse)').matches;

const SKIN = `
.touch-layer { pointer-events: none; } .stick-zone, .pedal-pad { pointer-events: auto; }
.touch-layer { --pad-w: 208px; --pad-h: 184px; font: 700 10px/1.1 var(--ui, system-ui), sans-serif; letter-spacing: 0.02em; }
.stick-base { border: 1.5px solid rgb(244 239 226 / 0.45); background: radial-gradient(circle, rgb(8 24 34 / 0.12) 40%, rgb(8 24 34 / 0.42)); }
.stick-knob { background: radial-gradient(circle at 40% 32%, #f7c65a, #e79a1f); box-shadow: 0 3px 12px rgb(0 0 0 / 0.4); opacity: 0.95; }
.pedal { border: 1.5px solid rgb(244 239 226 / 0.4); background: rgb(8 24 34 / 0.46); color: #f4efe2; gap: 3px; }
.pedal-gas { --accent: #f2b33d; border-color: rgb(242 179 61 / 0.85); }
.pedal-brake { --accent: #9fb6bf; }
.pedal-hand { --accent: #ff6a33; border-color: rgb(255 106 51 / 0.75); }
.pedal svg { width: 26px; height: 26px; }
.pedal-chord { opacity: 0; }
`;
