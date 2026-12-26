/**
 * Curbside's on-screen controls on the engine's `VirtualController`: the layout, labels and icons of
 * Original Curbside's `ui/touchControls.ts` + `ui/carButtons.ts`, skinned by `./touch.css` (the
 * original's CSS). Left half: the floating move / steer stick. Right half on foot: the aim stick
 * (twin-stick fire past half-way, tap to fire, drag-and-release to throw), FIRE, ⇄ weapon switch and
 * the door button (ENTER / TALK …, pulsing when there's something to get into). In a car: the pedal pad
 * (GAS / BRAKE, HAND, the DRIFT band), the car FIRE button inboard of the pedals (or the service
 * vehicle's HOSE / CHIME / WINCH / TIP) and NOS (its tank fills the button), EXIT. BOOM while a sticky
 * charge is out. At a boat's helm HAND says STOP and DRIFT says TURN. Left-handed play mirrors it all (and the HUD, through body[data-hand]).
 */
import './touch.css';
import { VirtualController, type Haptics, type TouchSteering, type TouchTuning } from '../../../src/index';
import type { CurbsideHold, CurbsidePress, CurbsideSource } from './curbsideInput';
import { ICONS } from './icons';

export type ControlMode = 'foot' | 'car';
/** The weapons (null = fists; the demo's weapon ids are the original's WeaponKind). */
export type IconWeapon = 'pistol' | 'smg' | 'shotgun' | 'grenade' | 'molotov' | 'rocket' | 'horn' | 'taser' | 'stinger' | 'smoke' | 'charge';
/** A borrowed service vehicle's tool on the car FIRE button. */
export type ToolKind = 'hose' | 'chime' | 'winch' | 'tip';

export interface CurbsidePadOptions {
  root: HTMLElement;
  out: CurbsideSource;
  tuning: { readonly values: TouchTuning; onChange(cb: () => void): unknown };
  haptics?: Haptics;
  /** The walker's speeds (`footScale`: walk until 0.6 deflection, then ramp to a run). */
  walkSpeed: number;
  runSpeed: number;
  leftHanded: boolean;
  steering: TouchSteering;
}

export interface CurbsidePad {
  readonly controller: VirtualController<CurbsideHold, CurbsidePress>;
  readonly layer: HTMLElement;
  /** Switch layout; `canAct` shows (and pulses) the door button on foot; `label` replaces ENTER (TALK, VISIT, BYE). */
  setMode(mode: ControlMode, canAct: boolean, label?: string): void;
  /** The current weapon on FIRE (null = fists); `canSwap` shows ⇄; `throwing`: the aim stick throws on release. */
  setWeapon(weapon: IconWeapon | null, canSwap: boolean, throwing: boolean): void;
  /** BOOM while a sticky charge is out (on foot and in a car). */
  setDetonate(live: boolean): void;
  /** Per frame in a car: the drive-by gun (null hides car FIRE), the nitro tank 0..1 and `ready`, a service tool; `helm`: it is a boat, whose HAND stops it and whose DRIFT turns it hard. */
  updateCar(gun: IconWeapon | null, nitro: number, ready: boolean, tool?: ToolKind | null, helm?: boolean): void;
  setLeftHanded(on: boolean): void;
  setSteering(s: TouchSteering): void;
  /** Toggle camera-look mode (chase / first-person): hides twin-stick aim ring and enables FIRE drag-aim. */
  setCameraLookMode(on: boolean): void;
  /** Release everything (pause, resume, blur). */
  reset(): void;
}

export function mountCurbsidePad(o: CurbsidePadOptions): CurbsidePad {
  let tool: ToolKind | null = null;
  let cameraLook = false;
  let currentWeapon: IconWeapon | null = null;
  const vc = new VirtualController<CurbsideHold, CurbsidePress>({
    root: o.root,
    out: o.out,
    tuning: o.tuning,
    modes: ['foot', 'car'],
    haptics: o.haptics,
    leftHanded: o.leftHanded,
    steering: o.steering,
    avoid: () => document.querySelectorAll('#radar-wrap, #vitals, #topbar button, #weapon-hud'),
    stick: {
      roles: { foot: 'walk', car: 'drive' },
      restGap: 22,
      driveExpo: 1.15,
      walk: { walkSpeed: o.walkSpeed, runSpeed: o.runSpeed, sprint: 'sprint' },
    },
    aim: { modes: ['foot'], tapMs: 230, tapPx: 12, tapPress: 'punch', knob: ICONS.crosshair },
    pedals: {
      modes: ['car'],
      hand: 'handbrake',
      gas: { label: 'GAS', icon: ICONS.gas },
      brake: { label: 'BRAKE', icon: ICONS.brake },
      handPedal: { label: 'HAND', icon: ICONS.hand },
      chordLabel: 'DRIFT',
    },
    buttons: [
      { id: 'door', className: 'btn-door', html: `${ICONS.door}<b>ENTER</b>`, press: 'action', haptic: true },
      { id: 'swap', className: 'btn-swap', html: ICONS.swap, modes: ['foot'], press: 'cycle' },
      {
        id: 'fire',
        className: 'btn-fire',
        html: `<span class="fire-icon">${ICONS.fist}</span>`,
        modes: ['foot'],
        press: 'punch',
        hold: 'fire',
        haptic: true,
        // In camera-look (3P/1P) views, holding & dragging FIRE aims smoothly while freeing the right half for orbit!
        dragAim: () => cameraLook && currentWeapon !== null,
      },
      { id: 'boom', className: 'btn-detonate', html: `${ICONS.detonate}<b>BOOM</b>`, press: 'detonate', haptic: true },
      {
        id: 'carfire',
        className: 'btn-carfire',
        html: `<span class="fire-icon">${ICONS.pistol}</span><b class="tool-label"></b>`,
        modes: ['car'],
        press: 'punch',
        hold: 'fire',
        haptic: true,
        // The hose aims like the twin-stick aim pad: hold the button and drag the way to spray.
        dragAim: () => tool === 'hose',
      },
      { id: 'nitro', className: 'btn-nitro', html: `${ICONS.nitro}<b>NOS</b>`, modes: ['car'], hold: 'boost', haptic: true },
    ],
  });
  const door = vc.button('door').el;
  const doorLabel = door.querySelector('b')!;
  const fire = vc.button('fire').el;
  const fireIcon = fire.firstElementChild as HTMLElement;
  const swap = vc.button('swap').el;
  const boom = vc.button('boom').el;
  const carFire = vc.button('carfire').el;
  const carFireIcon = carFire.firstElementChild as HTMLElement;
  const toolLabel = carFire.lastElementChild as HTMLElement;
  const nitro = vc.button('nitro').el;
  const handLabel = vc.layer.querySelector('.pedal-hand b')!;
  const chordLabel = vc.layer.querySelector('.pedal-chord span')!;

  let doorText = '';
  let weapon: IconWeapon | null | undefined;
  let swapShown: boolean | undefined;
  let boomShown = false;
  let shownGun: IconWeapon | null | undefined;
  let shownTool: ToolKind | null | undefined;
  let shownFill = -1;
  let shownReady: boolean | undefined;
  let atHelm = false;

  return {
    controller: vc,
    layer: vc.layer,
    setMode(m, canAct, label) {
      vc.setMode(m);
      const text = m === 'car' ? 'EXIT' : (label ?? 'ENTER');
      if (text !== doorText) doorLabel.textContent = doorText = text;
      door.classList.toggle('available', m === 'car' || canAct);
    },
    setWeapon(w, canSwap, throwing) {
      if (canSwap !== swapShown) swap.classList.toggle('idle', !(swapShown = canSwap));
      if (w === weapon) return;
      weapon = currentWeapon = w;
      fireIcon.innerHTML = w ? ICONS[w] : ICONS.fist;
      const armed = w !== null;
      vc.setAimMode(!cameraLook && armed, !cameraLook && armed && throwing);
      fire.classList.toggle('armed', armed);
    },
    setCameraLookMode(on) {
      if (cameraLook === on) return;
      cameraLook = on;
      vc.layer.dataset.look = on ? 'camera' : 'twin';
      const armed = currentWeapon !== null;
      vc.setAimMode(!on && armed, false);
      if (!on) vc.endDragAim();
    },
    setDetonate(live) {
      if (live !== boomShown) boom.classList.toggle('live', (boomShown = live));
    },
    updateCar(gun, level, ready, t = null, helm = false) {
      if (helm !== atHelm) {
        atHelm = helm;
        handLabel.textContent = helm ? 'STOP' : 'HAND';
        chordLabel.textContent = helm ? 'TURN' : 'DRIFT';
      }
      if (t !== shownTool) {
        shownTool = tool = t;
        shownGun = undefined;
        carFire.classList.toggle('tool', t !== null);
        if (t) carFire.dataset.tool = t;
        else delete carFire.dataset.tool;
        toolLabel.textContent = t ? t.toUpperCase() : '';
        if (t !== 'hose') vc.endDragAim();
      }
      if (t) {
        if (shownGun !== null) {
          shownGun = null;
          carFire.classList.add('available');
          carFireIcon.innerHTML = ICONS[t];
        }
      } else if (gun !== shownGun) {
        shownGun = gun;
        carFire.classList.toggle('available', gun !== null);
        if (gun) carFireIcon.innerHTML = ICONS[gun];
      }
      const fill = Math.round(level * 20) / 20;
      if (fill !== shownFill) {
        shownFill = fill;
        nitro.style.setProperty('--fill', String(fill));
        nitro.classList.toggle('available', level > 0.001 || o.out.held.boost);
      }
      if (ready !== shownReady) nitro.classList.toggle('empty', !(shownReady = ready));
    },
    setLeftHanded: (on) => vc.setLeftHanded(on),
    setSteering: (s) => vc.setSteering(s),
    reset: () => vc.reset(),
  };
}
