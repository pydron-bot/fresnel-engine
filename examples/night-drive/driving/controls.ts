/**
 * Hands and feet: keyboard, gamepad, steering wheel and touch, all turned into one `DriveWish`.
 *
 *   W / Up gas · S / Down brake (again at a standstill: reverse) · A D / Left Right steer · C cruise · + - cruise
 *   speed · L lane help · , . indicators
 *   Gamepad: triggers, left stick, A cruise, B lane help, shoulder buttons indicators, up and down cruise speed
 *   Wheel: any wheel the browser shows as a gamepad; `?wheel=0,2,5` names its steering, gas and brake axes
 *   Touch: the left half of the screen steers (slide the thumb), pedals on the right
 */
import { Haptics } from '../../../src/input/haptics';
import type { InputDevice } from '../../../src/input/actions';
import { KeySteer, padSteerCurve, type SteerShaping } from '../../../src/input/steerShaping';
import type { DriveWish } from './driver';

export type DriveCommand = 'cruise' | 'faster' | 'slower' | 'lane' | 'left' | 'right';

/** A held key turns the wheel in over half a second and lets it go a little faster. The limit at speed is the driver's. */
const KEYS: SteerShaping = { keyRampSeconds: 0.55, keyReturnSeconds: 0.3, keySpeedFalloff: 0, keyFullLockSpeed: 8, padCurve: 1.7 };

const COMMAND_KEYS: Readonly<Record<string, DriveCommand>> = {
  KeyC: 'cruise', KeyL: 'lane', Comma: 'left', Period: 'right', Equal: 'faster', NumpadAdd: 'faster', Minus: 'slower', NumpadSubtract: 'slower',
};
const PAD_COMMANDS: readonly (readonly [number, DriveCommand])[] = [
  [0, 'cruise'], [1, 'lane'], [4, 'left'], [5, 'right'], [12, 'faster'], [13, 'slower'],
];

export interface DriveControlsOptions {
  readonly command: (c: DriveCommand) => void;
  /** Steering, gas and brake axes of a wheel, if the usual ones are wrong. */
  readonly wheelAxes?: readonly number[];
  /** Show the touch controls from the start (otherwise at the first touch). */
  readonly touch?: boolean;
}

export function isWheel(id: string): boolean {
  return /wheel|racing|g ?2[579]|g923|driving force|t(150|248|300|500|818)|tx |fanatec|moza|simagic/i.test(id);
}

/** A pedal's 0..1. Wheels rest a pedal at +1 or -1, and say 0 until it is first moved. */
export class PedalAxis {
  private rest = 0;
  private moved = false;
  read(raw: number | undefined): number {
    if (raw === undefined || (!this.moved && raw === 0)) return 0;
    if (!this.moved) {
      this.moved = true;
      this.rest = raw < -0.5 ? -1 : 1;
    }
    const v = Math.abs(raw - this.rest) / 2;
    return v < 0.03 ? 0 : Math.min(1, v);
  }
}

export class DriveControls {
  readonly wish: DriveWish = { throttle: 0, brake: 0, steer: 0, direct: false };
  device: InputDevice = 'keyboard';
  readonly haptics: Haptics;
  /** The player is doing something with pedals or wheel. */
  active = false;
  private readonly keys = new Set<string>();
  private readonly keyWheel = new KeySteer();
  private keyGas = 0;
  private keyBrake = 0;
  private readonly padWas = new Set<number>();
  private readonly gasAxis = new PedalAxis();
  private readonly brakeAxis = new PedalAxis();
  private pad: Gamepad | null = null;
  private touchSteer = 0;
  private touchWheel = 0;
  private touchGas = 0;
  private touchBrake = 0;
  private root: HTMLElement | null = null;
  private readonly off = new AbortController();
  private nextShake = 0;

  constructor(private readonly opts: DriveControlsOptions) {
    this.haptics = new Haptics({ device: () => this.device, pad: () => this.pad });
    const on = { signal: this.off.signal };
    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      this.keys.add(e.code);
      const c = COMMAND_KEYS[e.code];
      if (c) opts.command(c);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }, on);
    addEventListener('keyup', (e) => this.keys.delete(e.code), on);
    addEventListener('blur', () => this.keys.clear(), on);
    if (opts.touch) this.showTouch();
    else addEventListener('touchstart', () => this.showTouch(), { ...on, once: true, passive: true });
  }

  dispose(): void {
    this.off.abort();
    this.root?.remove();
    this.haptics.dispose();
  }

  update(dt: number, speed: number): DriveWish {
    const k = this.keys;
    const held = (a: string, b: string): number => (k.has(a) || k.has(b) ? 1 : 0);
    const gas = held('KeyW', 'ArrowUp');
    const brake = held('KeyS', 'ArrowDown');
    const turn = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    if (gas || brake || turn) this.device = 'keyboard';
    // A key is all or nothing; a foot is not.
    this.keyGas = gas ? Math.min(1, this.keyGas + dt * 2.5) : Math.max(0, this.keyGas - dt * 6);
    this.keyBrake = brake ? Math.min(1, this.keyBrake + dt * (this.keyBrake < 0.45 ? 4 : 1.3)) : Math.max(0, this.keyBrake - dt * 8);
    const steer = this.keyWheel.step(turn, dt, speed, KEYS);

    const w = this.wish;
    w.direct = false;
    w.throttle = Math.max(this.keyGas, this.touchGas);
    w.brake = Math.max(this.keyBrake, this.touchBrake);
    this.touchWheel += (this.touchSteer - this.touchWheel) * Math.min(1, dt * 9);
    if (Math.abs(this.touchWheel) < 0.004 && this.touchSteer === 0) this.touchWheel = 0;
    w.steer = steer || this.touchWheel;
    this.readPads();
    this.active = w.throttle > 0.08 || w.brake > 0.08 || Math.abs(w.steer) > 0.08;
    return w;
  }

  private readPads(): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) if (p?.connected && (!pad || isWheel(p.id))) pad = p;
    this.pad = pad;
    if (!pad) return;
    for (const [button, command] of PAD_COMMANDS) {
      const down = pad.buttons[button]?.pressed ?? false;
      if (down && !this.padWas.has(button)) {
        this.device = 'gamepad';
        this.opts.command(command);
      }
      if (down) this.padWas.add(button);
      else this.padWas.delete(button);
    }
    const w = this.wish;
    if (isWheel(pad.id)) {
      const [st, ga, br] = this.opts.wheelAxes ?? [0, 2, 5];
      const x = pad.axes[st] ?? 0;
      const gas = this.gasAxis.read(pad.axes[ga]);
      const brake = this.brakeAxis.read(pad.axes[br]);
      if (gas > 0.05 || brake > 0.05 || Math.abs(x) > 0.02) this.device = 'gamepad';
      if (this.device !== 'gamepad') return;
      w.direct = true;
      w.steer = x;
      w.throttle = Math.max(w.throttle, gas);
      w.brake = Math.max(w.brake, brake);
      return;
    }
    const raw = pad.axes[0] ?? 0;
    const x = Math.abs(raw) < 0.1 ? 0 : (raw - Math.sign(raw) * 0.1) / 0.9;
    const gas = pad.buttons[7]?.value ?? 0;
    const brake = pad.buttons[6]?.value ?? 0;
    if (gas > 0.05 || brake > 0.05 || x !== 0) this.device = 'gamepad';
    w.throttle = Math.max(w.throttle, gas);
    w.brake = Math.max(w.brake, brake);
    if (x !== 0) w.steer = padSteerCurve(x, KEYS.padCurve);
  }

  /** Shake the pad or the phone: rumble strip, grass, a knock. */
  shake(now: number, rumble: number, rough: number): void {
    const s = Math.max(rumble * 0.55, rough * 0.35);
    if (s < 0.05 || now < this.nextShake) return;
    this.nextShake = now + 110;
    this.haptics.pulse(s, 100);
  }

  private showTouch(): void {
    if (this.root || typeof document === 'undefined') return;
    const root = document.createElement('div');
    this.root = root;
    root.id = 'drive-touch';
    root.innerHTML = `<style>
      #drive-touch{position:fixed;inset:0;z-index:8;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none}
      #drive-touch>div{position:absolute;pointer-events:auto;touch-action:none}
      #drive-touch .st{left:0;top:38%;bottom:0;width:52%}
      #drive-touch .tr{position:absolute;left:18px;bottom:calc(38px + env(safe-area-inset-bottom));width:min(180px,40vw);height:52px;border-radius:26px;border:1px solid rgba(148,163,184,.35);background:rgba(5,8,18,.4)}
      #drive-touch .kn{position:absolute;left:50%;top:4px;width:44px;height:44px;margin-left:-22px;border-radius:50%;background:rgba(148,163,184,.4)}
      #drive-touch .pd{bottom:calc(24px + env(safe-area-inset-bottom));display:flex;align-items:center;justify-content:center;border-radius:16px;border:1px solid rgba(148,163,184,.35);background:rgba(5,8,18,.45);color:#cbd5e1;font:600 12px system-ui}
      #drive-touch .pd.on{background:rgba(71,85,105,.75)}
      #drive-touch .ga{right:16px;width:74px;height:124px}
      #drive-touch .br{right:102px;width:80px;height:84px}
      #drive-touch .cm{right:16px;bottom:calc(158px + env(safe-area-inset-bottom));display:flex;gap:6px}
      #drive-touch button{min-width:42px;height:38px;font:600 12px system-ui}
      @media (min-width:521px){#drive-touch~#speedbox,body:has(#drive-touch) #speedbox{bottom:auto;top:12px}}
      body:has(#drive-touch) #prompt{bottom:auto;top:46%;max-width:90vw;text-align:center}
    </style>
    <div class="st"><div class="tr"><div class="kn"></div></div></div>
    <div class="pd br">BRAKE</div><div class="pd ga">GAS</div>
    <div class="cm"><button data-c="left">◀</button><button data-c="right">▶</button><button data-c="cruise">Cruise</button><button data-c="lane">Lane</button></div>`;
    document.body.append(root);
    const knob = root.querySelector<HTMLElement>('.kn')!;
    const st = root.querySelector<HTMLElement>('.st')!;
    let from = 0;
    let finger = -1;
    st.addEventListener('pointerdown', (e) => {
      if (finger >= 0) return;
      finger = e.pointerId;
      from = e.clientX;
      this.device = 'touch';
      this.capture(st, e);
      this.haptics.touch();
    });
    st.addEventListener('pointermove', (e) => {
      if (e.pointerId !== finger) return;
      const reach = Math.min(90, innerWidth * 0.2);
      const x = Math.max(-1, Math.min(1, (e.clientX - from) / reach));
      const past = Math.max(0, Math.abs(x) - 0.06) / 0.94;
      this.touchSteer = Math.sign(x) * padSteerCurve(past, 1.4);
      knob.style.transform = `translateX(${(x * 60).toFixed(0)}px)`;
    });
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== finger) return;
      finger = -1;
      this.touchSteer = 0;
      knob.style.transform = '';
    };
    st.addEventListener('pointerup', up);
    st.addEventListener('pointercancel', up);
    // The higher the thumb on a pedal, the harder it is pressed.
    const pedal = (el: HTMLElement, set: (v: number) => void): void => {
      const press = (e: PointerEvent): void => {
        const r = el.getBoundingClientRect();
        set(Math.max(0.25, Math.min(1, 1.25 - (e.clientY - r.top) / r.height)));
      };
      el.addEventListener('pointerdown', (e) => {
        this.device = 'touch';
        this.capture(el, e);
        el.classList.add('on');
        this.haptics.touch();
        press(e);
      });
      el.addEventListener('pointermove', (e) => { if (el.classList.contains('on')) press(e); });
      const end = (): void => { el.classList.remove('on'); set(0); };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    };
    pedal(root.querySelector('.ga')!, (v) => { this.touchGas = v; });
    pedal(root.querySelector('.br')!, (v) => { this.touchBrake = v; });
    for (const b of root.querySelectorAll<HTMLElement>('button')) {
      b.addEventListener('click', () => this.opts.command(b.dataset.c as DriveCommand));
    }
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private capture(el: HTMLElement, e: PointerEvent): void {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* a made-up event in a test has no pointer to hold */ }
  }
}
