/**
 * Curbside's HUD: the elements in index.html's `#hud-stage`, what they show and when they show it. `game.ts` hands
 * over the state once a frame; everything here writes to the page only when a value changes, and moves bars with
 * `transform` alone, so a frame of driving costs no layout.
 */
import { classSetter, hiddenSetter, styleSetter, textSetter } from '../../../src/ui/domWrite';
import { ICONS, type IconName } from '../controls/icons';
import { Attention, type HudMode } from './attention';
import { properName, sentence } from './words';

export interface HudState {
  onFoot: boolean;
  speedKmh: number;
  /** 0 to 1. */
  nitro: number;
  nitroReady: boolean;
  /** The player's health, 0 to 1 of this life's full health. */
  health: number;
  /** 0 to 100. */
  armour: number;
  /** The car's health, 0 to 1. */
  carHealth: number;
  stars: number;
  /** A job, rampage or run is on. */
  busy: boolean;
}

/** Below this share the health bar turns red and beats. */
export const CRITICAL_HEALTH = 0.3;
const TOAST_SECONDS = 2.8;
/** A long line gets longer: about 14 characters a second. */
export const toastSeconds = (text: string): number => Math.min(6, Math.max(TOAST_SECONDS, text.length / 14));

export const CASH_HOLD = 5;

const byId = (id: string): HTMLElement => document.getElementById(id)!;

/** A named area of the grid. */
export type HudSlot = 'nav' | 'mid' | 'obj' | 'score' | 'car' | 'msg';
export const hudSlot = (slot: HudSlot): HTMLElement => document.querySelector<HTMLElement>(`#hud-stage .hs-${slot}`)!;

/** 0–1 to a bar's transform, in half per cents so a creeping value doesn't write every frame. */
export const barTransform = (share: number): string => `scaleX(${Math.round(Math.min(1, Math.max(0, share)) * 200) / 200})`;

export class CurbsideHud {
  mode: HudMode = 'smart';

  private readonly toastEl = byId('toast');
  private readonly setToast = textSetter(this.toastEl);
  private toastLeft = 0;

  private readonly scannerEl = byId('scanner-bar');
  private readonly setScanner = textSetter(this.scannerEl);
  private readonly setScannerOn = styleSetter(this.scannerEl, 'display');

  private readonly dialogueEl = byId('dialogue-bar');

  private readonly chainEl = byId('combo-chip');
  private readonly setChain = textSetter(this.chainEl);
  private readonly setChainOn = styleSetter(this.chainEl, 'display');

  private readonly setSpeed = textSetter(byId('spd-val'));
  private readonly setNitro = styleSetter(byId('nitro-fill'), 'transform');
  private readonly nitroReady = classSetter(byId('nitro-fill').parentElement!, 'ready');
  private readonly setHealth = styleSetter(byId('hp-fill'), 'transform');
  private readonly setArmour = styleSetter(byId('armor-fill'), 'transform');
  private readonly setCar = styleSetter(byId('car-fill'), 'transform');
  private readonly critical: (on: boolean) => void;
  private readonly armourOff: (off: boolean) => void;
  private readonly carLow = classSetter(byId('car-fill').parentElement!, 'low');

  private readonly weaponIcon = byId('weap-icon');
  private shownIcon = '';
  private readonly setWeaponName = textSetter(byId('weap-name'));
  private readonly setAmmo = textSetter(byId('weap-ammo'));
  private readonly ammoLow = classSetter(byId('weap-ammo'), 'low');
  private readonly setCharges = textSetter(byId('weap-c4'));
  private readonly chargesOn = classSetter(byId('weap-c4'), 'show');
  private weaponKey = '';

  private readonly away: Record<'vitals' | 'speedo' | 'nitro' | 'car' | 'weapon' | 'score', (away: boolean) => void>;
  private readonly quiet = classSetter(byId('topbar'), 'quiet');
  private readonly vitals = new Attention(5, 8);
  private readonly nitro = new Attention(1.5, 6);
  private readonly car = new Attention(4, 6);
  private readonly weapon = new Attention(5, 6);
  private readonly score = new Attention(CASH_HOLD, 8);
  private readonly buttons = new Attention(6, 14);
  private scoreKey = '';
  private footKey: string | null = null;

  constructor(private readonly scoreRoot: HTMLElement) {
    const hp = byId('hp-fill').closest<HTMLElement>('.vital')!;
    const armour = byId('armor-fill').closest<HTMLElement>('.vital')!;
    this.critical = classSetter(hp, 'critical');
    this.armourOff = hiddenSetter(armour);
    this.away = {
      vitals: classSetter(byId('vitals'), 'away'),
      speedo: classSetter(byId('speedo'), 'away'),
      nitro: classSetter(byId('nitro-fill').parentElement!, 'away'),
      car: classSetter(byId('car-fill').parentElement!, 'away'),
      weapon: classSetter(byId('weapon-hud'), 'away'),
      score: classSetter(this.scoreRoot, 'away'),
    };
  }

  /** One line of news. A new one takes the last one's place. */
  toast(text: string): void {
    this.setToast(sentence(text));
    this.toastEl.classList.add('show');
    this.toastLeft = toastSeconds(text);
  }

  /** What the police radio says, or null. */
  scanner(line: string | null): void {
    if (line !== null) this.setScanner(line);
    this.setScannerOn(line === null ? 'none' : 'block');
  }

  /** Someone speaks: their name and their words, or null when they are done. */
  dialogue(speaker: string | null, text = ''): void {
    if (speaker === null) {
      if (!this.dialogueEl.firstChild) return;
      this.dialogueEl.style.display = 'none';
      this.dialogueEl.replaceChildren();
      return;
    }
    const name = document.createElement('b');
    name.textContent = properName(speaker);
    this.dialogueEl.replaceChildren(name, text);
    this.dialogueEl.style.display = 'block';
  }

  /** The chain of trouble being scored. */
  chain(points: number, multiplier: number, seconds: number): void {
    const on = seconds > 0 && points > 0;
    this.setChainOn(on ? 'block' : 'none');
    if (on) this.setChain(`${Math.round(points).toLocaleString('en-US')} ×${multiplier}`);
  }

  setWeapon(id: string, name: string, ammo: number | null, charges: number): void {
    const key = `${id}|${ammo}|${charges}`;
    if (key !== this.weaponKey) {
      this.weaponKey = key;
      this.weapon.poke();
    }
    if (id !== this.shownIcon) {
      this.shownIcon = id;
      this.weaponIcon.innerHTML = ICONS[(id === 'fists' ? 'fist' : id) as IconName];
    }
    this.setWeaponName(name);
    this.setAmmo(ammo === null ? '' : String(ammo));
    this.ammoLow(ammo !== null && ammo <= 6);
    this.setCharges(`C4 ×${charges}`);
    this.chargesOn(charges > 0);
  }

  /** The score or the cash moved (or a job wants them seen). */
  showScore(key: string): void {
    if (key === this.scoreKey) return;
    this.scoreKey = key;
    this.score.poke();
  }

  update(dt: number, s: HudState): void {
    if (this.toastLeft > 0) {
      this.toastLeft -= dt;
      if (this.toastLeft <= 0) this.toastEl.classList.remove('show');
    }
    const foot = s.onFoot ? '1' : '0';
    if (foot !== this.footKey) {
      this.footKey = foot;
      document.body.dataset.foot = foot;
      this.vitals.poke();
      this.car.poke();
      this.nitro.poke(4);
    }

    this.setSpeed(String(Math.round(s.speedKmh)));
    this.setNitro(barTransform(s.nitro));
    this.nitroReady(s.nitroReady);
    this.setHealth(barTransform(s.health));
    this.setArmour(barTransform(s.armour / 100));
    this.setCar(barTransform(s.carHealth));
    this.critical(s.health > 0 && s.health < CRITICAL_HEALTH);
    this.armourOff(s.armour <= 0);
    this.carLow(s.carHealth < CRITICAL_HEALTH);

    const all = this.mode === 'always';
    const min = this.mode === 'minimal';
    const hurt = s.health < (min ? CRITICAL_HEALTH : 0.98);
    this.away.vitals(!(this.vitals.step(dt, `${Math.ceil(s.health * 100)}|${Math.ceil(s.armour)}`, hurt || (!min && s.stars > 0)) || all));
    this.away.speedo(s.onFoot);
    this.away.nitro(s.onFoot || !(this.nitro.step(dt, 0, s.nitro < 0.995) || all));
    this.away.car(s.onFoot || !(this.car.step(dt, Math.round(s.carHealth * 50), s.carHealth < (min ? CRITICAL_HEALTH : 0.75)) || all));
    this.away.weapon(!(this.weapon.step(dt, this.weaponKey, !min && s.onFoot && s.stars > 0) || all));
    this.away.score(!(this.score.step(dt, this.scoreKey, !min && s.busy) || all));
    this.quiet(!(this.buttons.step(dt, foot) || all));
  }
}
