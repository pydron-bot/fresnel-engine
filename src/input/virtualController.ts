/**
 * Fresnel Engine — `VirtualController` (`src/input/virtualController.ts`): the on-screen touch
 * controller, Original Curbside's `ui/touchControls.ts` + `ui/carButtons.ts` made generic. Plain DOM
 * over the canvas, written into a `ControlSource` (`ActionInput.touch`):
 *
 *  - Move stick (left half; right half left-handed): a floating stick whose base appears under the
 *    thumb, stays inside its half and the safe area, and follows a thumb dragged past its rim. Per
 *    mode it walks (`footScale`: pushing further runs, continuously; sprint held while deflected) or
 *    drives (classic left/right `steer` with expo, plus the shaped direction in `moveX/moveY` for
 *    point-to-steer, shown by a wedge on the rim).
 *  - Aim stick (the other half, in its modes): twin-stick aim (`aimX/aimY`); pushed past `fireAt` it
 *    fires (`aimFire`); a quick tap fires (`tapPress`); with a throwable (`setAimMode(…, true)`) it only
 *    aims and letting go throws once (`aimRelease`). A faint resting ring shows while armed.
 *  - Pedal pad (in its modes): one element tracking every finger by pointerId: slide between GAS and
 *    BRAKE without lifting; the band between GAS and HAND (the chord, e.g. DRIFT) presses both.
 *  - Buttons: press counters (`press`), holds (`hold`), optional drag-to-aim while held (`dragAim`).
 *  - Every control captures its pointer and hears the end of it wherever the browser delivers it; multi-touch is
 *    tracked per pointerId. A finger that leaves without a word (a system gesture, an alert) is found missing in the
 *    browser's own list at the next touch (`FingerWatch`), so nothing stays held once every finger is up.
 *  - A stick floats up to the thumb; its base is drawn clear of the buttons and of whatever `avoid` names
 *    (`clearance.ts`). Only the drawing moves: the stick still answers to where the thumb went down.
 *  - `reset()` (pause, resume, blur) releases everything; a thumb still down on a stick or the pedals
 *    takes it back when it next moves, buttons need a fresh press.
 *  - Left-handed mirroring (`data-hand`), steering mode (`data-steer`), mode (`data-mode`) and the
 *    tuned sizes (`--stick-r`, `--aim-r`, `--pedal-scale`) are exposed to CSS; the layout and look are
 *    the game's CSS (`installControllerSkin`; `DEFAULT_CONTROLLER_SKIN` is a neutral one).
 */
import type { ControlSource, TouchSteering } from './actions';
import { AIM_FIRE_AT } from './aim';
import { nearestClear, slideClear, type Box } from './clearance';
import { FingerWatch } from './fingers';
import { chordBetween, pedalsAt, type PedalCircle, type PedalLayout, type PedalState } from './pedalZones';
import { safeInsets } from './safeArea';
import { clampToRect, followThumb, footScale, shapeAxis, shapeStick, type Vec2 } from './stick';
import type { TouchTuning } from './tuning';
import { eventTime } from '../core/eventTime';
import { len2 } from '../core/math2d';

/** What the move stick does in a mode. */
export type StickRole = 'walk' | 'drive';

export interface ControllerButtonDef<H extends string = string, P extends string = string> {
  /** Handle for `button(id)`. */
  id: string;
  /** Class names after `tbtn` (the skin positions it by these, e.g. `'btn-fire'`). */
  className: string;
  /** Inner HTML (an icon, a `<b>` label). */
  html: string;
  /** Modes it shows in (default: every mode). */
  modes?: readonly string[];
  /** Counted on each press. */
  press?: P;
  /** Held while pressed. */
  hold?: H;
  /** A haptic tick on press. */
  haptic?: boolean;
  /** Asked at press time: if true, dragging from the press point aims (`aimX/aimY`) until release (a hose). */
  dragAim?: () => boolean;
  /** Extra callback on press (after the counters). */
  onPress?: (e: PointerEvent) => void;
}

export interface PedalDef {
  label: string;
  /** Icon HTML before the label. */
  icon: string;
}

export interface VirtualControllerOptions<H extends string = string, P extends string = string> {
  /** Where the layer is mounted (usually `document.body`). */
  root: HTMLElement;
  /** The source to write (`ActionInput.touch`). */
  out: ControlSource<H, P>;
  /** Live touch-feel values (`TuningRegistry.values` from `TOUCH_TUNING_SPECS`) and their change hook. */
  tuning: { readonly values: TouchTuning; onChange(cb: () => void): unknown };
  /** Every mode; the first is the initial one. */
  modes: readonly string[];
  /** Layer class (the skin's root selector). Default `'touch-layer'`. */
  layerClass?: string;
  stick: {
    /** Each mode's stick role (default `'walk'`). */
    roles: Readonly<Record<string, StickRole>>;
    /** Gap from the safe area to a resting stick, px (default 22). */
    restGap?: number;
    /** Expo on the driving stick's direction (default 1.15). */
    driveExpo?: number;
    /** The walker's speeds (for `footScale`) and the held action set while deflected (the walker runs at |v| × runSpeed with it). */
    walk?: { walkSpeed: number; runSpeed: number; sprint?: H };
  };
  aim?: {
    modes: readonly string[];
    /** Deflection past which the aim stick fires (default `AIM_FIRE_AT`). */
    fireAt?: number;
    /** A touch shorter than this (ms) that moves less than `tapPx` is a tap-to-fire. */
    tapMs?: number;
    tapPx?: number;
    tapPress?: P;
    /** Knob HTML (a crosshair icon). */
    knob?: string;
  };
  pedals?: {
    modes: readonly string[];
    /** Held while HAND (or the chord) is down. */
    hand: H;
    gas: PedalDef;
    brake: PedalDef;
    handPedal: PedalDef;
    /** Label on the GAS+HAND band (default `'DRIFT'`). */
    chordLabel?: string;
  };
  buttons?: readonly ControllerButtonDef<H, P>[];
  /**
   * What else a floating stick must not lie under (the game's own buttons, a radar). Asked at each press of a stick.
   * The controller's own buttons and pedals are always kept clear.
   */
  avoid?: () => Iterable<Element>;
  haptics?: { touch(press?: boolean): void };
  leftHanded?: boolean;
  steering?: TouchSteering;
  /** Mirror `data-hand` onto `document.body` too (so the HUD can mirror). Default true. */
  mirrorBody?: boolean;
}

/** A mounted button. */
export interface ControllerButton {
  readonly el: HTMLElement;
  /** Currently held down. */
  readonly pressed: boolean;
}

/** Where a floating stick's base is drawn while a thumb is on it, and what it keeps clear of. */
interface Drawn {
  readonly at: Vec2;
  area: Box;
  boxes: Box[];
}

/** A finger let go of; the type tells a lift from a finger taken away. */
interface Release {
  pointerId: number;
  type?: string;
  timeStamp?: number;
}

/** The ways a finger ends. */
const ENDS = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;

/** How far the knobs reach past the rim, px: kept clear too where there is room. */
const KNOB_REACH = 27;

interface ButtonState<H extends string, P extends string> {
  def: ControllerButtonDef<H, P>;
  el: HTMLElement;
  pointers: Set<number>;
  aimId: number | null;
  origin: Vec2;
}

export class VirtualController<H extends string = string, P extends string = string> {
  readonly layer: HTMLElement;
  private readonly o: VirtualControllerOptions<H, P>;
  private readonly out: ControlSource<H, P>;
  private readonly t: TouchTuning;
  private _mode: string;
  private leftHanded: boolean;
  private steering: TouchSteering;
  private driveStick: 'floating' | 'anchored' | 'horizontal' = 'floating';
  private readonly contact = { x: 0, y: 0 };

  private readonly cleanups: Array<() => void> = [];
  private readonly watch: FingerWatch;
  // stick
  private readonly stickZone: HTMLElement;
  private readonly stickBase: HTMLElement;
  private readonly stickKnob: HTMLElement;
  private readonly origin: Vec2 = { x: 0, y: 0 };
  private readonly thumb: Vec2 = { x: 0, y: 0 };
  private readonly shaped: Vec2 = { x: 0, y: 0 };
  private stickPointer: number | null = null;
  private stickParked = false;
  /** A finger that came down on the stick's half while another had the stick: it follows if that one turns out to be gone. */
  private stickNext: PointerEvent | null = null;
  private readonly stickDrawn: Drawn = { at: { x: 0, y: 0 }, area: { minX: 0, maxX: 0, minY: 0, maxY: 0 }, boxes: [] };
  // aim
  private readonly aimZone: HTMLElement | null = null;
  private readonly aimBase: HTMLElement | null = null;
  private readonly aimKnob: HTMLElement | null = null;
  private readonly aimOrigin: Vec2 = { x: 0, y: 0 };
  private readonly aimThumb: Vec2 = { x: 0, y: 0 };
  private aimPointer: number | null = null;
  private aimParked = false;
  private aimNext: PointerEvent | null = null;
  private readonly aimDrawn: Drawn = { at: { x: 0, y: 0 }, area: { minX: 0, maxX: 0, minY: 0, maxY: 0 }, boxes: [] };
  private redrawing = 0;
  private aimDownAt = 0;
  private aimTravel = 0;
  private armed = false;
  private throwing = false;
  private aimDeflected = false;
  // pedals
  private readonly pad: HTMLElement | null = null;
  private readonly pedalEls: { gas: HTMLElement; brake: HTMLElement; hand: HTMLElement; chord: HTMLElement } | null = null;
  private readonly fingers = new Map<number, Vec2>();
  private readonly parkedFingers = new Set<number>();
  private readonly held: PedalState = { gas: false, brake: false, hand: false };
  private readonly next: PedalState = { gas: false, brake: false, hand: false };
  private layout: PedalLayout | null = null;
  private padLeft = 0;
  private padTop = 0;
  // buttons
  private readonly buttons = new Map<string, ButtonState<H, P>>();
  private readonly modeShown: Array<{ el: HTMLElement; modes: readonly string[] }> = [];

  constructor(opts: VirtualControllerOptions<H, P>) {
    this.o = opts;
    this.out = opts.out;
    this.t = opts.tuning.values;
    this._mode = opts.modes[0] ?? '';
    this.leftHanded = opts.leftHanded ?? false;
    this.steering = opts.steering ?? 'point';
    const cls = opts.layerClass ?? 'touch-layer';
    installModeCss(cls, opts.modes);

    const layer = el('div', cls);
    layer.dataset.mode = this._mode;
    this.layer = layer;

    // --- Move / steer stick ---
    this.stickZone = el('div', 'stick-zone');
    this.stickBase = el('div', 'stick-base');
    this.stickKnob = el('div', 'stick-knob');
    this.stickBase.append(el('div', 'stick-arrow'), this.stickKnob);
    this.stickZone.append(this.stickBase);
    layer.append(this.stickZone);

    // --- Aim pad ---
    if (opts.aim) {
      this.aimZone = el('div', 'aim-zone');
      this.modeOnly(this.aimZone, opts.aim.modes);
      this.aimBase = el('div', 'aim-base');
      this.aimKnob = el('div', 'aim-knob');
      this.aimKnob.innerHTML = opts.aim.knob ?? '';
      this.aimBase.append(this.aimKnob);
      this.aimZone.append(this.aimBase);
      layer.append(this.aimZone);
    }

    // --- Pedal pad ---
    if (opts.pedals) {
      const p = opts.pedals;
      this.pad = el('div', 'pedal-pad');
      this.modeOnly(this.pad, p.modes);
      const gas = pedal('gas', p.gas);
      const brake = pedal('brake', p.brake);
      const hand = pedal('hand', p.handPedal);
      const chord = el('div', 'pedal-chord');
      chord.innerHTML = `<span>${p.chordLabel ?? 'DRIFT'}</span>`;
      this.pad.append(hand, chord, brake, gas);
      this.pedalEls = { gas, brake, hand, chord };
      layer.append(this.pad);
    }

    // --- Buttons ---
    for (const def of opts.buttons ?? []) {
      const b = el('div', `tbtn ${def.className}`);
      b.innerHTML = def.html;
      if (def.modes) this.modeOnly(b, def.modes);
      layer.append(b);
      const st: ButtonState<H, P> = { def, el: b, pointers: new Set(), aimId: null, origin: { x: 0, y: 0 } };
      this.buttons.set(def.id, st);
      this.wireButton(st);
    }
    opts.root.append(layer);

    this.watch = new FingerWatch(window, (id) => this.fingerGone(id));
    this.cleanups.push(() => this.watch.dispose());
    this.on(window, 'resize', () => {
      this.restStick();
      this.redraw();
      if (this.fingers.size) this.layout = this.measurePedals();
    });
    // Deliver any iOS haptic tick queued by a crash or shot on the next touch.
    for (const type of ['pointerdown', 'pointerup'] as const) this.on(layer, type, () => opts.haptics?.touch(), { capture: true });

    this.wireStick();
    if (this.aimZone) this.wireAim();
    if (this.pad) this.wirePedals();

    const sizes = () => {
      layer.style.setProperty('--stick-r', `${this.t.stickR}px`);
      layer.style.setProperty('--aim-r', `${this.t.aimR}px`);
      layer.style.setProperty('--pedal-scale', String(this.t.pedalScale));
      this.restStick();
    };
    const off = opts.tuning.onChange(sizes);
    if (typeof off === 'function') this.cleanups.push(off as () => void);
    sizes();
    this.applySettings();
    this.applyModeVisibility();
  }

  get mode(): string {
    return this._mode;
  }

  /** The button `id`'s element (to change its icon, label, classes or CSS variables). */
  button(id: string): ControllerButton {
    const st = this.buttons.get(id);
    if (!st) throw new Error(`VirtualController: no button '${id}'`);
    return {
      el: st.el,
      get pressed() {
        return st.el.classList.contains('pressed');
      },
    };
  }

  /** Mirror the layout for left-handed play. */
  setLeftHanded(on: boolean): void {
    if (on !== this.leftHanded) {
      // The halves change places under the thumbs: what they held is on the other side now.
      this.reset();
      this.stickPointer = this.aimPointer = null;
      this.stickParked = this.aimParked = false;
    }
    this.leftHanded = on;
    this.applySettings();
  }

  /** Anchored styles measure travel from touch-down, even when the visible base must move for a safe inset. */
  setDriveStick(style: 'floating' | 'anchored' | 'horizontal'): void {
    if (this.driveStick === style) return;
    this.driveStick = style;
    this.layer.dataset.driveStick = style;
    if (this.o.stick.roles[this._mode] === 'drive') this.parkStick();
  }

  /** Touch steering mode (CSS shows the point-to-steer wedge only in `'point'`). */
  setSteering(s: TouchSteering): void {
    this.steering = s;
    this.applySettings();
  }

  /** `armed`: a weapon is out (the resting aim ring shows); `throwing`: the aim stick only aims and a release throws. */
  setAimMode(armed: boolean, throwing: boolean): void {
    this.armed = armed;
    this.throwing = throwing;
    // Switched to a throwable with the stick pushed out: stop firing (a release throws).
    if (throwing && this.out.aimFire) {
      this.out.aimFire = false;
      this.aimBase?.classList.remove('firing');
    }
    this.restAim();
  }

  /** Switch mode: held pedals and aim aren't carried across; a thumb still on the stick keeps going, re-read for the new mode. */
  setMode(m: string): void {
    if (m === this._mode) return;
    this._mode = m;
    this.layer.dataset.mode = m;
    this.applyModeVisibility();
    this.releasePedals();
    this.out.vehicleTaps?.clear();
    for (const st of this.buttons.values()) {
      if (st.pointers.size && st.def.modes && !st.def.modes.includes(m)) this.releaseButton(st);
    }
    if (this.aimPointer !== null) this.releaseAim({ pointerId: this.aimPointer });
    if (this.stickPointer !== null) {
      // Other buttons are up now, and the game may show or hide its own later in this frame: look again after it.
      if (this.redrawing) cancelAnimationFrame(this.redrawing);
      this.redrawing = requestAnimationFrame(() => {
        this.redrawing = 0;
        this.redraw();
      });
      this.placeDrawn(this.stickDrawn, this.origin, !this.leftHanded, this.t.stickR);
      if (this.o.stick.roles[m] === 'drive' && this.driveStick !== 'floating') {
        // A walking thumb may have dragged the base for several metres. Start the car from neutral.
        this.contact.x = this.origin.x = this.thumb.x;
        this.contact.y = this.origin.y = this.thumb.y;
        if (!this.stickParked) this.updateStick();
      } else {
        if (!this.stickParked) placeBase(this.stickBase, this.stickDrawn.at.x, this.stickDrawn.at.y);
        this.writeStick(this.thumb.x - this.origin.x, this.thumb.y - this.origin.y);
      }
    }
    this.restAim();
  }

  /** End any button's drag-to-aim (e.g. the tool changed under the thumb). */
  endDragAim(): void {
    for (const st of this.buttons.values()) this.endButtonAim(st);
  }

  /**
   * Release every on-screen control (pause, resume, blur). A thumb that stays on a stick or the pedals
   * takes it back when it next moves; the buttons need a fresh press.
   */
  reset(): void {
    this.parkStick();
    this.parkAim();
    this.releasePedals(true);
    this.out.vehicleTaps?.clear();
    for (const st of this.buttons.values()) this.releaseButton(st);
  }

  /** Remove the layer and every listener. */
  dispose(): void {
    this.reset();
    if (this.redrawing) cancelAnimationFrame(this.redrawing);
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.layer.remove();
  }

  // ------------------------------------------------------------------ settings & modes
  private applySettings(): void {
    const hand = this.leftHanded ? 'left' : 'right';
    this.layer.dataset.hand = hand;
    if (this.o.mirrorBody ?? true) document.body.dataset.hand = hand;
    this.layer.dataset.steer = this.steering;
    this.restStick();
  }

  private modeOnly(node: HTMLElement, modes: readonly string[]): void {
    if (modes.length === 1) node.classList.add(`${modes[0]}-only`);
    else if (modes.length < this.o.modes.length) this.modeShown.push({ el: node, modes });
  }

  private applyModeVisibility(): void {
    for (const { el: node, modes } of this.modeShown) node.style.display = modes.includes(this._mode) ? '' : 'none';
  }

  /**
   * `fn` hears `node`'s pointers wherever the browser delivers their events, once each: on the window first, so that
   * neither a lost capture nor a handler that stops the event keeps it from us.
   */
  private follow(node: HTMLElement, types: readonly string[], fn: (e: PointerEvent) => void): void {
    let last: Event | null = null;
    const once = (e: PointerEvent): void => {
      if (e === last) return;
      last = e;
      // Capture that only moved from a button's icon to the button isn't lost.
      if (e.type === 'lostpointercapture' && node.hasPointerCapture?.(e.pointerId)) return;
      fn(e);
    };
    for (const type of types) {
      this.on(window, type, once, { capture: true });
      this.on(node, type, once);
    }
  }

  /** The browser no longer lists this finger, and never said it left. */
  private fingerGone(id: number): void {
    const e: Release = { pointerId: id, type: 'pointercancel' };
    if (this.stickNext?.pointerId === id) this.stickNext = null;
    if (this.aimNext?.pointerId === id) this.aimNext = null;
    if (id === this.stickPointer) {
      const next = this.stickNext;
      this.releaseStick(e);
      if (next) this.takeStick(next);
    }
    if (id === this.aimPointer) {
      const next = this.aimNext;
      this.releaseAim(e);
      if (next) this.takeAim(next);
    }
    this.liftPedal(e);
    for (const st of this.buttons.values()) this.liftButton(st, e);
  }

  private on<E extends Event>(t: EventTarget, type: string, fn: (e: E) => void, opts?: AddEventListenerOptions): void {
    const h = fn as unknown as EventListener;
    t.addEventListener(type, h, opts);
    this.cleanups.push(() => t.removeEventListener(type, h, opts));
  }

  // ------------------------------------------------------------------ stick
  /** Where the stick waits when nobody's touching it. */
  private restStick(): void {
    const s = safeInsets();
    const r = this.t.stickR;
    const gap = this.o.stick.restGap ?? 22;
    const x = !this.leftHanded ? s.left + gap + r : window.innerWidth - s.right - gap - r;
    const y = window.innerHeight - Math.max(s.bottom, 8) - gap - r;
    if (this.stickPointer === null || this.stickParked) placeBase(this.stickBase, x, y);
  }

  /** Keep a stick origin inside its half of the screen and the safe area. */
  private clampOrigin(p: Vec2, ownHalfIsLeft: boolean, r: number): void {
    const a = this.originArea(ownHalfIsLeft, r);
    clampToRect(p, a.minX, a.maxX, a.minY, a.maxY);
  }

  private originArea(ownHalfIsLeft: boolean, r: number): Box {
    const s = safeInsets();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const m = r * 0.6;
    const minX = ownHalfIsLeft ? s.left + m : w / 2 + m;
    const maxX = ownHalfIsLeft ? w / 2 - m : w - s.right - m;
    return { minX, maxX, minY: s.top + m, maxY: h - s.bottom - m };
  }

  /** The buttons have changed or moved under thumbs that stay: draw the sticks clear of where they are now. */
  private redraw(): void {
    if (this.stickPointer !== null && !this.stickParked) {
      this.placeDrawn(this.stickDrawn, this.origin, !this.leftHanded, this.t.stickR);
      placeBase(this.stickBase, this.stickDrawn.at.x, this.stickDrawn.at.y);
    }
    if (this.aimPointer !== null && !this.aimParked) {
      this.placeDrawn(this.aimDrawn, this.aimOrigin, this.leftHanded, this.t.aimR);
      placeBase(this.aimBase!, this.aimDrawn.at.x, this.aimDrawn.at.y);
    }
  }

  /** The stick has just come up at `origin`: find the clear spot nearest to it to draw it at. */
  private placeDrawn(d: Drawn, origin: Vec2, ownHalfIsLeft: boolean, r: number): void {
    d.area = this.originArea(ownHalfIsLeft, r);
    const nodes: Element[] = [...(this.o.avoid?.() ?? [])];
    for (const st of this.buttons.values()) nodes.push(st.el);
    if (this.pedalEls) nodes.push(this.pedalEls.gas, this.pedalEls.brake, this.pedalEls.hand);
    // Buttons that come and go keep their place while they are away (only `display: none` gives it up).
    const rects = nodes.map((n) => n.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
    const spot = (by: number): { at: Vec2; boxes: Box[]; off: number } => {
      const boxes = rects.map((b) => ({ minX: b.left - by, maxX: b.left + b.width + by, minY: b.top - by, maxY: b.top + b.height + by }));
      const at = { x: origin.x, y: origin.y };
      const found = nearestClear(at, d.area, boxes);
      return { at, boxes: found ? boxes : [], off: found ? len2(at.x - origin.x, at.y - origin.y) : Infinity };
    };
    // Room for the knob at full push as well, unless that would take the stick much further from the thumb.
    const roomy = spot(r + KNOB_REACH), close = spot(r);
    const pick = roomy.off <= close.off + r ? roomy : close;
    d.boxes = pick.off < Infinity ? pick.boxes : [];
    d.at.x = pick.at.x;
    d.at.y = pick.at.y;
  }

  /** Give the stick to this finger. */
  private takeStick(e: PointerEvent): void {
    this.stickPointer = e.pointerId;
    this.stickParked = false;
    this.stickNext = null;
    capture(this.stickZone, e.pointerId);
    this.contact.x = this.origin.x = this.thumb.x = e.clientX;
    this.contact.y = this.origin.y = this.thumb.y = e.clientY;
    this.clampOrigin(this.origin, !this.leftHanded, this.t.stickR);
    this.placeDrawn(this.stickDrawn, this.origin, !this.leftHanded, this.t.stickR);
    this.stickBase.classList.add('active');
    this.updateStick();
  }

  /** May this new finger have a stick that `holder` has? Where the browser keeps no list of fingers, the newest wins. */
  private free(holder: number | null, parked: boolean, e: PointerEvent): boolean {
    return holder === null || parked || holder === e.pointerId || !this.watch.listed;
  }

  private wireStick(): void {
    const zone = this.stickZone;
    this.on(zone, 'pointerdown', (e: PointerEvent) => {
      // Swipes from the bottom edge belong to the home indicator.
      const s = safeInsets();
      if (s.bottom > 0 && e.clientY > window.innerHeight - s.bottom) return;
      if (this.free(this.stickPointer, this.stickParked, e)) this.takeStick(e);
      else this.stickNext = e;
    });
    this.follow(zone, ['pointermove'], (e) => {
      if (e.pointerId !== this.stickPointer) return;
      if (this.stickParked) {
        this.stickParked = false;
        this.placeDrawn(this.stickDrawn, this.origin, !this.leftHanded, this.t.stickR);
        this.stickBase.classList.add('active');
      }
      this.thumb.x = e.clientX;
      this.thumb.y = e.clientY;
      this.updateStick();
    });
    this.follow(zone, ENDS, (e) => this.releaseStick(e));
  }

  private releaseStick(e: Release): void {
    if (e.pointerId === this.stickNext?.pointerId) this.stickNext = null;
    if (e.pointerId !== this.stickPointer) return;
    // Capture lost with the finger still down: it takes the stick back when it moves.
    if (e.type === 'lostpointercapture') return this.parkStick();
    this.stickPointer = null;
    this.stickParked = false;
    this.stickNext = null;
    this.idleStick();
  }

  /** Let go of the stick but remember the thumb: it takes the stick back when it next moves. */
  private parkStick(): void {
    this.stickNext = null;
    if (this.stickPointer === null) return;
    this.stickParked = true;
    this.idleStick();
  }

  private idleStick(): void {
    // 'aiming' too: a resting stick mustn't keep the car's direction arrow (it reads as input held).
    this.stickBase.classList.remove('active', 'aiming');
    const out = this.out;
    out.steer = out.moveX = out.moveY = 0;
    const sprint = this.o.stick.walk?.sprint;
    if (sprint) out.held[sprint] = false;
    moveKnob(this.stickKnob, 0, 0);
    this.restStick();
  }

  private updateStick(): void {
    const r = this.t.stickR;
    const anchored = this.driveStick !== 'floating' && this.o.stick.roles[this._mode] === 'drive';
    if (!anchored) followThumb(this.origin, this.thumb.x, this.thumb.y, r);
    this.clampOrigin(this.origin, !this.leftHanded, r);
    const centre = anchored ? this.contact : this.origin;
    const dx = this.thumb.x - centre.x;
    const dy = anchored && this.driveStick === 'horizontal' ? 0 : this.thumb.y - centre.y;
    slideClear(this.stickDrawn.at, this.origin.x, this.origin.y, this.stickDrawn.area, this.stickDrawn.boxes);
    placeBase(this.stickBase, this.stickDrawn.at.x, this.stickDrawn.at.y);
    const len = len2(dx, dy);
    const k = len > r ? r / len : 1;
    moveKnob(this.stickKnob, dx * k, dy * k);
    this.writeStick(dx, dy);
  }

  private writeStick(dx: number, dy: number): void {
    if (this.stickPointer === null || this.stickParked) return;
    const out = this.out;
    const t = this.t;
    const sprint = this.o.stick.walk?.sprint;
    if ((this.o.stick.roles[this._mode] ?? 'walk') === 'drive') {
      out.steer = shapeAxis(dx / t.stickR, t.steerDz, t.steerExpo);
      const m = shapeStick(dx, dy, t.stickR, t.driveDz, this.o.stick.driveExpo ?? 1.15, this.shaped);
      out.moveX = this.shaped.x;
      out.moveY = -this.shaped.y; // screen-up is positive
      if (sprint) out.held[sprint] = false;
      // The directional arrow on the base shows where the car is being sent.
      this.stickBase.style.setProperty('--dir', `${Math.atan2(dx, -dy).toFixed(3)}rad`);
      this.stickBase.classList.toggle('aiming', m > 0);
    } else {
      const m = shapeStick(dx, dy, t.stickR, t.walkDz, 1, this.shaped);
      const w = this.o.stick.walk;
      const scale = m > 0 ? (w ? footScale(m, w.walkSpeed, w.runSpeed) / m : 1) : 0;
      out.moveX = this.shaped.x * scale;
      out.moveY = -this.shaped.y * scale;
      if (sprint) out.held[sprint] = m > 0; // footScale is a fraction of run speed
      out.steer = 0;
      this.stickBase.classList.remove('aiming');
    }
  }

  // ------------------------------------------------------------------ aim
  /** With a weapon out, a faint aim ring waits where the thumb rests (its spot is the skin's CSS). */
  private restAim(): void {
    if (!this.aimBase || !this.o.aim) return;
    this.aimBase.classList.toggle('resting', this.armed && this.o.aim.modes.includes(this._mode) && (this.aimPointer === null || this.aimParked));
  }

  private wireAim(): void {
    const zone = this.aimZone!;
    const base = this.aimBase!;
    const aim = this.o.aim!;
    this.on(zone, 'pointerdown', (e: PointerEvent) => {
      if (!aim.modes.includes(this._mode)) return;
      if (this.free(this.aimPointer, this.aimParked, e)) this.takeAim(e);
      else this.aimNext = e;
    });
    this.follow(zone, ['pointermove'], (e) => {
      if (e.pointerId !== this.aimPointer) return;
      if (this.aimParked) {
        this.aimParked = false;
        this.placeDrawn(this.aimDrawn, this.aimOrigin, this.leftHanded, this.t.aimR);
        base.classList.remove('resting');
        base.classList.add('active');
      }
      this.aimTravel += Math.abs(e.clientX - this.aimThumb.x) + Math.abs(e.clientY - this.aimThumb.y);
      this.aimThumb.x = e.clientX;
      this.aimThumb.y = e.clientY;
      this.updateAim();
    });
    this.follow(zone, ENDS, (e) => this.releaseAim(e));
  }

  private takeAim(e: PointerEvent): void {
    this.aimPointer = e.pointerId;
    this.aimParked = false;
    this.aimNext = null;
    capture(this.aimZone!, e.pointerId);
    this.aimOrigin.x = this.aimThumb.x = e.clientX;
    this.aimOrigin.y = this.aimThumb.y = e.clientY;
    this.clampOrigin(this.aimOrigin, this.leftHanded, this.t.aimR);
    this.placeDrawn(this.aimDrawn, this.aimOrigin, this.leftHanded, this.t.aimR);
    this.aimDownAt = eventTime(e);
    this.aimTravel = 0;
    this.aimBase!.classList.remove('resting');
    this.aimBase!.classList.add('active');
    this.updateAim();
  }

  private releaseAim(e: Release): void {
    if (e.pointerId === this.aimNext?.pointerId) this.aimNext = null;
    if (e.pointerId !== this.aimPointer) return;
    if (e.type === 'lostpointercapture') return this.parkAim();
    const aim = this.o.aim!;
    this.aimPointer = this.aimNext = null;
    const lifted = !this.aimParked && e.type === 'pointerup';
    const tap = lifted && this.aimTravel < (aim.tapPx ?? 12) && eventTime({ timeStamp: e.timeStamp ?? 0 }) - this.aimDownAt < (aim.tapMs ?? 230);
    // Letting go of an aimed throw throws it along the last aim (kept in aimX/Y for that read).
    const release = lifted && this.throwing && this.aimDeflected && !tap;
    if (tap && aim.tapPress) this.out.presses[aim.tapPress]++;
    this.aimParked = false;
    this.idleAim(release);
  }

  private parkAim(): void {
    this.aimNext = null;
    if (this.aimPointer === null) return;
    this.aimParked = true;
    this.idleAim();
  }

  private idleAim(release = false): void {
    const out = this.out;
    if (release) out.aimRelease = true;
    else out.aimX = out.aimY = 0;
    out.aimFire = false;
    this.aimDeflected = false;
    this.aimBase?.classList.remove('active', 'firing');
    if (this.aimKnob) moveKnob(this.aimKnob, 0, 0);
    this.restAim();
  }

  private updateAim(): void {
    const base = this.aimBase!;
    const r = this.t.aimR;
    followThumb(this.aimOrigin, this.aimThumb.x, this.aimThumb.y, r);
    this.clampOrigin(this.aimOrigin, this.leftHanded, r);
    const dx = this.aimThumb.x - this.aimOrigin.x;
    const dy = this.aimThumb.y - this.aimOrigin.y;
    slideClear(this.aimDrawn.at, this.aimOrigin.x, this.aimOrigin.y, this.aimDrawn.area, this.aimDrawn.boxes);
    placeBase(base, this.aimDrawn.at.x, this.aimDrawn.at.y);
    const len = len2(dx, dy);
    const k = len > r ? r / len : 1;
    moveKnob(this.aimKnob!, dx * k, dy * k);
    const m = shapeStick(dx, dy, r, this.t.aimDz, 1, this.shaped);
    const out = this.out;
    out.aimX = this.shaped.x;
    out.aimY = -this.shaped.y;
    // A fresh aim replaces one released but not read yet.
    out.aimRelease = false;
    this.aimDeflected = m > 0;
    const firing = !this.throwing && m > 0 && Math.min(1, len / r) >= (this.o.aim!.fireAt ?? AIM_FIRE_AT);
    if (firing !== out.aimFire) {
      out.aimFire = firing;
      base.classList.toggle('firing', firing);
    }
  }

  // ------------------------------------------------------------------ pedals
  private measurePedals(): PedalLayout {
    const r = this.pad!.getBoundingClientRect();
    this.padLeft = r.left;
    this.padTop = r.top;
    const circle = (p: HTMLElement): PedalCircle => {
      const b = p.getBoundingClientRect();
      return { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top, r: Math.max(b.width, b.height) / 2 };
    };
    const els = this.pedalEls!;
    const gas = circle(els.gas);
    const hand = circle(els.hand);
    return { gas, brake: circle(els.brake), hand, chord: chordBetween(hand, gas) };
  }

  private updatePedals(lifted = false): void {
    const next = this.next;
    const held = this.held;
    const els = this.pedalEls!;
    next.gas = next.brake = next.hand = false;
    if (this.layout) for (const f of this.fingers.values()) pedalsAt(f.x - this.padLeft, f.y - this.padTop, this.layout, next, this.t.pedalReach);
    if (next.gas !== held.gas) els.gas.classList.toggle('pressed', (held.gas = next.gas));
    if (next.brake !== held.brake) els.brake.classList.toggle('pressed', (held.brake = next.brake));
    if (next.hand !== held.hand) els.hand.classList.toggle('pressed', (held.hand = next.hand));
    els.chord.classList.toggle('pressed', held.gas && held.hand);
    const throttle = (held.gas ? 1 : 0) - (held.brake ? 1 : 0);
    const hand = this.o.pedals!.hand;
    const taps = this.out.vehicleTaps;
    // Remember changes only, so a long hold never gets another tick on release.
    // A clean lift keeps the last unread press. Cancel, lost capture and sliding
    // off a pedal clear it. Moving between pedals replaces the previous intent.
    if (taps && !lifted) {
      if (throttle !== this.out.throttle) taps.throttle = throttle;
      if (held.hand !== this.out.held[hand]) {
        if (held.hand) taps.held.add(hand);
        else taps.held.delete(hand);
      }
    }
    this.out.throttle = throttle;
    this.out.held[hand] = held.hand;
  }

  private wirePedals(): void {
    const pad = this.pad!;
    this.on(pad, 'pointerdown', (e: PointerEvent) => {
      capture(pad, e.pointerId);
      if (this.fingers.size === 0) this.layout = this.measurePedals();
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.updatePedals();
      this.o.haptics?.touch(true);
    });
    this.follow(pad, ['pointermove'], (e) => {
      let f = this.fingers.get(e.pointerId);
      if (!f) {
        if (!this.parkedFingers.delete(e.pointerId)) return;
        if (this.fingers.size === 0) this.layout = this.measurePedals();
        this.fingers.set(e.pointerId, (f = { x: 0, y: 0 }));
      }
      f.x = e.clientX;
      f.y = e.clientY;
      this.updatePedals();
    });
    this.follow(pad, ENDS, (e) => this.liftPedal(e));
  }

  private liftPedal(e: Release): void {
    this.parkedFingers.delete(e.pointerId);
    if (!this.fingers.delete(e.pointerId)) return;
    if (e.type === 'lostpointercapture') this.parkedFingers.add(e.pointerId);
    this.updatePedals(e.type === 'pointerup');
  }

  /** Let go of every pedal; `park` remembers the fingers still down. */
  private releasePedals(park = false): void {
    if (!this.pad) return;
    if (park) for (const id of this.fingers.keys()) this.parkedFingers.add(id);
    else this.parkedFingers.clear();
    this.fingers.clear();
    this.updatePedals();
  }

  // ------------------------------------------------------------------ buttons
  private wireButton(st: ButtonState<H, P>): void {
    const { def, el: b } = st;
    this.on(b, 'pointerdown', (e: PointerEvent) => {
      capture(b, e.pointerId);
      st.pointers.add(e.pointerId);
      b.classList.add('pressed');
      if (def.press) this.out.presses[def.press]++;
      if (def.hold) {
        this.out.held[def.hold] = true;
        if (!def.press) this.out.vehicleTaps?.held.add(def.hold);
      }
      if (def.haptic) this.o.haptics?.touch(true);
      if (def.dragAim?.()) {
        st.aimId = e.pointerId;
        st.origin.x = e.clientX;
        st.origin.y = e.clientY;
      }
      def.onPress?.(e);
    });
    this.follow(b, ['pointermove'], (e) => {
      if (e.pointerId !== st.aimId) return;
      shapeStick(e.clientX - st.origin.x, e.clientY - st.origin.y, this.t.aimR, this.t.aimDz, 1, this.shaped);
      this.out.aimX = this.shaped.x;
      this.out.aimY = -this.shaped.y;
    });
    this.follow(b, ENDS, (e) => this.liftButton(st, e));
  }

  private liftButton(st: ButtonState<H, P>, e: Release): void {
    if (!st.pointers.delete(e.pointerId)) return;
    if (e.pointerId === st.aimId) this.endButtonAim(st);
    if (st.pointers.size) return;
    if (e.type !== 'pointerup' && st.def.hold) this.out.vehicleTaps?.held.delete(st.def.hold);
    this.releaseButton(st);
  }

  private releaseButton(st: ButtonState<H, P>): void {
    st.pointers.clear();
    st.el.classList.remove('pressed');
    if (st.def.hold) this.out.held[st.def.hold] = false;
    this.endButtonAim(st);
  }

  private endButtonAim(st: ButtonState<H, P>): void {
    if (st.aimId === null) return;
    st.aimId = null;
    this.out.aimX = this.out.aimY = 0;
  }
}

/** Centre a stick base on (x, y) (client px); transforms only, no layout. */
function placeBase(base: HTMLElement, x: number, y: number): void {
  base.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
}

function moveKnob(knob: HTMLElement, dx: number, dy: number): void {
  knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
}

function capture(target: HTMLElement, pointerId: number): void {
  try {
    target.setPointerCapture(pointerId);
  } catch {
    // Synthetic pointers (tests, CDP without a real touch) can't be captured.
  }
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function pedal(kind: string, def: PedalDef): HTMLElement {
  const p = el('div', `pedal pedal-${kind}`);
  p.innerHTML = `${def.icon}<b>${def.label}</b>`;
  return p;
}

const modeCssDone = new Set<string>();

/** `.<layer>[data-mode='car'] .foot-only { display: none }` for every pair of modes. */
function installModeCss(layerClass: string, modes: readonly string[]): void {
  const key = `${layerClass}|${modes.join(',')}`;
  if (modeCssDone.has(key) || typeof document === 'undefined') return;
  modeCssDone.add(key);
  // A button's finger belongs to the button, not to its icon: an icon swapped under it would take the touch along.
  const rules: string[] = [`.${layerClass} .tbtn *{pointer-events:none}`];
  for (const m of modes) for (const other of modes) if (m !== other) rules.push(`.${layerClass}[data-mode='${other}'] .${m}-only{display:none}`);
  const style = document.createElement('style');
  style.dataset.fresnel = 'controller-modes';
  style.textContent = rules.join('\n');
  document.head.append(style);
}
