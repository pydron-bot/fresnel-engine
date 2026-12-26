/**
 * `examples/curbside-city/ui/howToPlay.ts` — 1:1 port of Curbside's `src/ui/howToPlay.ts`,
 * built on Fresnel Engine's `src/ui/` kit (`MenuNav`, `overlay`).
 */
import './tokens.css';
import './menu.css';
import { MenuNav, overlay, type Panel } from '../../../src/index';
import type { SteeringMode } from '../../curbside-ui/curbsideSettings';
import { FRONT_DOOR_ICONS } from './icons';
import { NOOP_FRONT_DOOR_AUDIO, RADAR_LEGEND_LINE, type FrontDoorAudio, type InputDevice } from './types';

export type HowToBinding = readonly [action: string, keys: string];

export interface HowToTouchSettings {
  leftHanded: boolean;
  steering: SteeringMode;
}

/** 1:1 with original Curbside `src/ui/howToPlay.ts` `touchRows()`. */
export function touchHowToRows(s: HowToTouchSettings): HowToBinding[] {
  const [stick, other] = s.leftHanded ? ['Right', 'Left'] : ['Left', 'Right'];
  return [
    ['Walk / run', `${stick} thumb anywhere — push further to run`],
    s.steering === 'directional'
      ? ['Drive', 'Point the stick where to go; push further for more gas']
      : ['Steer', 'Stick left / right; GAS to go'],
    ['Gas · brake · handbrake', `${other} thumb — slide between pedals`],
    ['Drift', "The DRIFT band presses gas + handbrake; stopped, it's a burnout"],
    ['At a helm', 'STOP brings the boat to a halt; TURN (gas + STOP) swings it round'],
    ['Nitro', 'Hold NOS (fills as you drift, near-miss and jump)'],
    ['Aim & shoot', `${other} thumb anywhere: drag to aim, push far to fire, tap to fire`],
    ['Grenade · molotov', 'Drag to aim (further = further), let go to throw'],
    ['Punch / fire', 'The big button (punches combo: jab, jab, hook)'],
    ['Drive-by', 'The car FIRE button (pistol or SMG)'],
    ['Switch weapon', '[[⇄]]'],
    ['Sticky charge', 'Throw it on a car, then BOOM (shown while one is out) sets it off'],
    ['Get in / out', 'The door button (it pulses next to a car)'],
    ['Pause', '[[❚❚]] top centre'],
  ];
}

/** 1:1 with original Curbside `src/ui/howToPlay.ts` `CONTROLS`. */
export const HOW_TO_CONTROLS: Record<Exclude<InputDevice, 'touch'>, { title: string; rows: readonly HowToBinding[] }> = {
  keyboard: {
    title: 'Keyboard and mouse',
    rows: [
      ['Walk / steer', '[[W]][[A]][[S]][[D]] or arrows'],
      ['Sprint', '[[Shift]]'],
      ['Gas / brake', '[[W]] / [[S]]'],
      ['Handbrake (drift)', '[[Space]] — with [[W]] from a stop, a burnout; it stops a boat'],
      ['Nitro', '[[Shift]] in a car'],
      ['Aim', 'Mouse (grenades land at the cursor)'],
      ['Punch / fire', 'Left click, [[Space]] or [[J]] — hold for SMG'],
      ['Drive-by', 'Left click or [[J]] in a car'],
      ['Switch weapon', 'Wheel, right click, [[Q]] / [[Tab]]'],
      ['Set off sticky charges', '[[G]]'],
      ['Get in / out', '[[E]]'],
      ['Radio station · high beams', '[[R]] · [[L]]'],
      ['Pause', '[[P]] / [[Esc]]'],
    ],
  },
  gamepad: {
    title: 'Controller',
    rows: [
      ['Walk / steer', 'Left stick'],
      ['Aim', 'Right stick'],
      ['Gas / brake', '[[RT]] / [[LT]]'],
      ['Handbrake · sprint', '[[A]] — it stops a boat'],
      ['Nitro', '[[B]] in a car'],
      ['Fire / punch', '[[RT]] on foot, or [[X]] (drive-bys too)'],
      ['Switch weapon', '[[LB]] / [[RB]]'],
      ['Set off sticky charges', 'D-pad [[↓]]'],
      ['Get in / out', '[[Y]]'],
      ['Pause', '[[Start]]'],
    ],
  },
};

/** 1:1 with original Curbside `src/ui/howToPlay.ts` `TIPS`. */
export const HOW_TO_TIPS: ReadonlyArray<readonly [title: string, text: string]> = [
  ['Chain it', 'Anything within 3 s of the last stunt builds a combo, up to ×10.'],
  ['Score', 'Drifts, near misses, smashes, hit & runs, knockouts, carjacks, explosions and ramp jumps.'],
  ['Bank it', 'When a chain ends its points bank as cash (more with stars on). Get wasted or busted first and the chain is lost.'],
  ['Heat', "At one or two stars, hide until the bar fills. Leaving the circle is twice as fast. At three or more, lose sight and leave the circle, or use Pay 'n' Spray (S on the radar)."],
  ['Busted', 'Caught by the police: a fine, your guns gone and the chain lost. Stand still with empty hands and they cuff you rather than shoot.'],
  ['Survive', 'Grab health and armour crates. Getting wasted costs the chain, your guns and a hospital bill; your best score is kept.'],
  ['CRED', 'Every life earns cred: points, time, stars and cash. Fill a level and the wasted or busted screen offers three perks; pick one, it stays for good. Perks are off in the Chaos Run and races.'],
  ['Cash & shop', "Spend it at the safehouse door ('H' on the radar): armour, ammo, upgrades. The shop is on the pause menu too."],
  ['Activities', "Violet diamonds ('!') start frenzies; ringing payphones ('M') give jobs; 'R' starts a race; '$' buys the cars on its list; a taxi earns fares; 40 packages hide in alleys. Frenzies, races, exports, fares and the Chaos Run open after the second story job, Make Some Noise. Progress, on the pause menu, tracks it all."],
  ['Radar', RADAR_LEGEND_LINE],
];

export class HowToPlay implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly tabs = new Map<InputDevice, HTMLButtonElement>();
  private readonly table: HTMLElement;
  private device: InputDevice = 'keyboard';
  private onClose: () => void = () => {};

  constructor(
    parent: HTMLElement,
    private readonly getTouchSettings: () => HowToTouchSettings = () => ({ leftHanded: false, steering: 'directional' }),
    private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO,
  ) {
    const { root, card } = overlay('howto', 'ui-sheet');
    this.root = root;
    this.nav = new MenuNav(root);
    card.innerHTML = `
      <header class="sheet-head"><h2>How to play</h2><div class="tabs"></div></header>
      <div class="sheet-body howto" data-scroll>
        <div class="howto-controls"></div>
        <div class="howto-tips"></div>
      </div>`;
    const head = card.querySelector('.sheet-head')!;
    const tabs = card.querySelector('.tabs')!;
    for (const d of ['touch', 'keyboard', 'gamepad'] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'tab';
      b.textContent = d === 'touch' ? 'Touch' : d === 'keyboard' ? 'Keyboard' : 'Controller';
      tabs.append(b);
      this.tabs.set(d, b);
      this.nav.add({ el: b, activate: () => this.show(d) });
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.tabIndex = -1;
    close.className = 'sheet-close';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = FRONT_DOOR_ICONS.close;
    head.append(close);
    this.nav.add({ el: close, activate: () => this.back() });

    this.table = card.querySelector('.howto-controls')!;
    const tips = card.querySelector('.howto-tips')!;
    for (const [title, text] of HOW_TO_TIPS) {
      const t = document.createElement('div');
      t.className = 'tip';
      t.innerHTML = '<b></b><span></span>';
      t.querySelector('b')!.textContent = title;
      t.querySelector('span')!.textContent = text;
      tips.append(t);
    }
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  get activeDevice(): InputDevice {
    return this.device;
  }

  open(device: InputDevice, onClose: () => void, showFocus: boolean): void {
    this.onClose = onClose;
    this.show(device);
    this.root.hidden = false;
    this.nav.focusElement(this.tabs.get(device)!);
    this.nav.showFocus(showFocus);
  }

  back(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.audio.ui('back');
    this.onClose();
  }

  hide(): void {
    this.root.hidden = true;
  }

  show(device: InputDevice): void {
    if (device !== this.device) this.audio.ui('click');
    this.device = device;
    for (const [d, b] of this.tabs) b.classList.toggle('selected', d === device);
    this.table.textContent = '';
    const rows = device === 'touch' ? touchHowToRows(this.getTouchSettings()) : HOW_TO_CONTROLS[device].rows;
    for (const [action, keys] of rows) {
      const row = document.createElement('div');
      row.className = 'howto-row';
      const a = document.createElement('span');
      a.textContent = action;
      const k = document.createElement('span');
      k.className = 'howto-keys';
      for (const part of keys.split(/(\[\[.+?\]\])/)) {
        if (!part) continue;
        const m = /^\[\[(.+)\]\]$/.exec(part);
        if (m) {
          const kbd = document.createElement('kbd');
          kbd.textContent = m[1];
          k.append(kbd);
        } else {
          k.append(part);
        }
      }
      row.append(a, k);
      this.table.append(row);
    }
  }
}
