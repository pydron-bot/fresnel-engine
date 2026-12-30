/**
 * Curbside's recorded sounds over the engine's `SoundKit`: guns, crashes, horns, sirens, engines, the streets' own
 * noise, each place's own air, and voices (made with ElevenLabs; the list is `scripts/audio/curbside-sound-list.mjs`). Until they are loaded,
 * or if they can't be, every sound falls back to the synthesised one it replaces.
 *
 * The kit places them round the player (docs/GUIDE.md, 3D sound): sirens and cars change pitch as they pass, houses
 * dull what is behind them, and the sea, a stream and the traffic further off come from their own side.
 */
import { AudioBus, SoundKit, WideSound, locate, playEngine, type Ear, type EngineLayer, type Heard, type PlayOptions, type SoundSpec } from '../../src/index';
import { TunnelSound } from './soundDesks';

const SPECS: Readonly<Record<string, SoundSpec>> = {
  pistol: { gain: 1.5, near: 10, far: 150, max: 6 },
  smg: { gain: 1.4, near: 10, far: 150, max: 7, vary: 0.07 },
  shotgun: { gain: 1.7, near: 12, far: 160 },
  rocket: { gain: 1.4, near: 12, far: 150 },
  explosion: { gain: 2.2, near: 22, far: 320, max: 4, vary: 0.1, every: 0.05 },
  punch: { gain: 1.5, near: 6, far: 40, vary: 0.1 },
  throw: { gain: 1.4 },
  taser: { gain: 1.3, near: 6, far: 50 },
  airhorn: { gain: 1.3, near: 14, far: 120 },
  crash_light: { gain: 1.5, near: 8, far: 80, max: 3, vary: 0.12, every: 0.06 },
  crash_mid: { gain: 1.6, near: 10, far: 110, max: 3, vary: 0.1, every: 0.08 },
  crash_heavy: { gain: 1.8, near: 14, far: 160, max: 2, vary: 0.08, every: 0.12 },
  glass: { gain: 1.2, near: 7, far: 60, max: 2, every: 0.15 },
  knock: { gain: 1.4, near: 8, far: 70, max: 3, every: 0.1 },
  splash: { gain: 1.4, near: 10, far: 90, max: 2, every: 0.3 },
  horn: { gain: 1, near: 8, far: 75, max: 3, vary: 0.08, every: 0.12 },
  horn_truck: { gain: 1.2, near: 12, far: 110, max: 2, vary: 0.05 },
  alarm: { gain: 0.8, near: 6, far: 60 },
  door: { gain: 1.3, near: 6, far: 35, max: 2 },
  skid: { gain: 1.1, near: 8, far: 70 },
  eng_idle: { near: 7, far: 60 },
  eng_mid: { near: 7, far: 60 },
  eng_high: { near: 7, far: 60 },
  truck_idle: { near: 8, far: 70 },
  truck_run: { near: 8, far: 70 },
  traffic: { gain: 0.9, near: 5, far: 45 },
  siren_police: { gain: 0.85, near: 14, far: 230 },
  siren_yelp: { gain: 0.85, near: 14, far: 230 },
  siren_ambulance: { gain: 0.8, near: 14, far: 230 },
  siren_fire: { gain: 0.95, near: 16, far: 260 },
  heli: { gain: 1.3, near: 25, far: 210 },
  fire: { gain: 1.2, near: 5, far: 50 },
  hose: { gain: 1.1, near: 6, far: 50 },
  scream: { gain: 1.1, near: 7, far: 70, max: 3, vary: 0.1, every: 0.25 },
  hurt: { gain: 1.1, near: 6, far: 40, max: 2, vary: 0.08, every: 0.3 },
  step: { gain: 1.2, near: 5, far: 25, max: 3, vary: 0.1 },
  dog: { near: 7, far: 60, max: 1 },
  cash: { gain: 1.1, max: 2, vary: 0.02 },
  pickup: { gain: 1.1, max: 2, vary: 0.02 },
  thunder: { gain: 1.6, max: 2 },
  // Places (`ambient.pack`).
  // Tables along a street, people round you: there is no one point that a house could hide.
  murmur: { gain: 1, near: 5, far: 26, muffle: 0 },
  bar_music: { gain: 1.1, near: 7, far: 48 },
  passby: { gain: 1.1, near: 5, far: 40, max: 2, vary: 0.12, every: 0.35, fixed: true },
  step_grass: { gain: 1.2, max: 3, vary: 0.12 },
  step_loose: { gain: 1.1, max: 3, vary: 0.12 },
  step_sand: { gain: 1.2, max: 3, vary: 0.12 },
  gull: { gain: 0.8, near: 14, far: 90, max: 2, vary: 0.1 },
  bird: { gain: 0.7, near: 14, far: 90, max: 2, vary: 0.08 },
  owl: { gain: 0.7, near: 16, far: 100, max: 1, vary: 0.06 },
  // A fair and a band (`resort.pack`).
  organ: { gain: 0.9, near: 9, far: 85 },
  band: { gain: 1.1, near: 10, far: 90 },
};
/** What is underfoot or under the wheels. */
export type Footing = 'paved' | 'grass' | 'loose' | 'sand';
const STEPS: Readonly<Record<Footing, string>> = { paved: 'step', grass: 'step_grass', loose: 'step_loose', sand: 'step_sand' };
/** Where a street is: which air it has. */
export type Place = 'city' | 'island' | 'country';
export type HauntSound = 'organ' | 'band' | 'murmur' | 'bar_music';
/** Decoded before they are wanted: a gunshot can't wait. */
const READY = ['pistol', 'smg', 'shotgun', 'explosion', 'punch', 'crash_light', 'crash_mid', 'crash_heavy', 'glass', 'knock', 'horn', 'horn_truck', 'door', 'hurt', 'cash', 'pickup', 'step', 'scream', 'eng_idle', 'eng_mid', 'eng_high', 'skid', 'siren_police'];

type WeaponSfx = Parameters<AudioBus['playWeaponSfx']>[0];
const WEAPON: Readonly<Record<WeaponSfx, string>> = {
  pistol: 'pistol', smg: 'smg', shotgun: 'shotgun', rocket: 'rocket', explosion: 'explosion',
  horn: 'airhorn', carHorn: 'horn', taser: 'taser', punch: 'punch', throw: 'throw',
};

/** The engine's bus, playing the recordings when it has them. `x`, `z`: where, when it isn't at the player's hands. */
export class CurbsideAudioBus extends AudioBus {
  readonly kit = new SoundKit(SPECS, Math.random, {});
  /** Set while the synth stands in for a recording: its gunshot is partly an impact of its own. */
  private synth = false;
  /** The walls of a tunnel. */
  readonly tunnel = new TunnelSound();
  /** Told of a blast and where, for the music to make room. */
  onBlast: ((x?: number, z?: number) => void) | null = null;

  override playWeaponSfx(kind: WeaponSfx, x?: number, z?: number): void {
    if (this.isEnabled && kind === 'explosion') this.onBlast?.(x, z);
    if (!this.isEnabled || this.kit.play(WEAPON[kind], { x, z })) return;
    this.synth = true;
    super.playWeaponSfx(kind);
    this.synth = false;
  }

  /** Metal on metal, 0 (a nudge) … 1 (written off). */
  override playImpact(strength = 0.8, x?: number, z?: number): void {
    if (this.synth || !this.isEnabled) return super.playImpact(strength);
    const name = strength < 0.35 ? 'crash_light' : strength < 0.72 ? 'crash_mid' : 'crash_heavy';
    if (!this.kit.play(name, { x, z, gain: 0.55 + 0.45 * strength })) return super.playImpact(strength);
    if (strength > 0.5) this.kit.play('glass', { x, z, gain: strength, delay: 0.04 });
  }

  /** Any other sound: the recording, or else a synth thump of `strength` (0: nothing). */
  playSound(name: string, strength = 0, o: PlayOptions = {}): void {
    if (this.isEnabled && !this.kit.play(name, o) && strength > 0) super.playImpact(strength);
  }

  override dispose(): void {
    this.tunnel.dispose();
    this.kit.dispose();
    super.dispose();
  }
}

/** Petrol engines by their firing rate, Hz, and the diesels' own. */
const PETROL: readonly EngineLayer[] = [{ name: 'eng_idle', hz: 50 }, { name: 'eng_mid', hz: 170 }, { name: 'eng_high', hz: 280 }];
const DIESEL: readonly EngineLayer[] = [{ name: 'truck_idle', hz: 54 }, { name: 'truck_run', hz: 110 }];
const DIESELS: ReadonlySet<string> = new Set(['bus', 'firetruck', 'garbage_truck', 'tow_truck', 'snowplough', 'logging_truck', 'swat', 'rv', 'ambulance', 'van', 'ice_cream_van']);
export const isDiesel = (archetype: string): boolean => DIESELS.has(archetype);

const WOMEN: ReadonlySet<string> = new Set(
  ('Abi Adele Aisha Amara Annie Asha Bea Bev Bonnie Bridget Carmen Chloe Connie Dawn Deb Dee Dilys Dot Effie Elsie Enid Erin Fatima Fern Fiona Freya Gemma Gina Grace Hannah Harpreet Hazel Imogen Isla Ivy ' +
    'Jen Joan Karen Kezia Lily Linh Lorna Lucy Marge Maya Moira Nadia Naz Niamh Nisha Ola Patrice Pauline Precious Priya Reenie Ruth Sade Sally Shona Siobhan Sue Trish Una Val Viv Wanda Yasmin Zainab Zara Zoe').split(' '),
);
/** A line's key in the voice pack (`lineKey` in `scripts/audio/curbside-sound-list.mjs`). */
export const lineKey = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40);

/** Names of the loops that follow something with a number, put together once. */
export class LoopNames {
  private readonly made = new Map<number, string>();
  constructor(private readonly prefix: string) {}
  of(id: number): string {
    let name = this.made.get(id);
    if (name === undefined) {
      // Cars come and go: it doesn't keep the name of every one there ever was.
      if (this.made.size >= 200) this.made.clear();
      this.made.set(id, (name = this.prefix + id));
    }
    return name;
  }
}
const SIRENS = new LoopNames('siren-'), CARS = new LoopNames('car-'), ALARMS = new LoopNames('alarm-'), FIRES = new LoopNames('fire-');
const SIREN: Readonly<Record<SirenSound['kind'], string>> = { police: 'siren_police', yelp: 'siren_yelp', ambulance: 'siren_ambulance', fire: 'siren_fire' };
const HAUNTS: Readonly<Record<HauntSound, string>> = { organ: 'haunt-organ', band: 'haunt-band', murmur: 'haunt-murmur', bar_music: 'haunt-bar_music' };

// What the kit is asked, written over for every call: a frame of sound leaves no garbage. The kit doesn't keep them.
const HERE = { gain: 1, rate: 1 };
const SPOT = { x: 0, z: 0, gain: 1, rate: 1 };
const MOVING = { x: 0, y: NaN, z: 0, vx: 0, vz: 0, gain: 1, rate: 1 };
/** At the player, in the middle. */
function here(gain: number, rate = 1): PlayOptions {
  HERE.gain = gain;
  HERE.rate = rate;
  return HERE;
}
/** At a place that stays put. */
export function spot(x: number, z: number, gain = 1, rate = 1): PlayOptions {
  SPOT.x = x;
  SPOT.z = z;
  SPOT.gain = gain;
  SPOT.rate = rate;
  return SPOT;
}
/** On something with a speed: its pitch falls as it passes. */
export function moving(at: { x: number; z: number; vx: number; vz: number }, gain = 1, rate = 1, y = NaN): PlayOptions {
  MOVING.x = at.x;
  MOVING.y = y;
  MOVING.z = at.z;
  MOVING.vx = at.vx;
  MOVING.vz = at.vz;
  MOVING.gain = gain;
  MOVING.rate = rate;
  return MOVING;
}

export interface SirenSound {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  kind: 'police' | 'yelp' | 'ambulance' | 'fire';
}
export interface PassingCar {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  diesel: boolean;
}

export interface CityHeard {
  dt: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  /** The player's own speed, m/s. */
  vx: number;
  vz: number;
  /** How the view hears: seconds the facing takes to follow it, and how much duller sounds behind are, 0 … 1. */
  ease: number;
  behind: number;
  /** The run is going (not paused, not over). */
  live: boolean;
  night: number;
  rain: number;
  /** A storm's wind, m/s. */
  gust: number;
  place: Place;
  footing: Footing;
  /** Trees or palms within a stone's throw, 0 … 1. */
  trees: number;
  /** People standing or walking together near by: where, and how many. */
  crowd: { x: number; z: number; n: number } | null;
  /** The nearest bar with its music on. */
  bar: { x: number; z: number } | null;
  /** The sea: 0 inland … 1 at the water's edge, and which side it is on. */
  shore: WideSound;
  /** How much water the wheels throw up, 0 … 1, and on foot: walking in it. */
  wading?: number;
  paddling?: boolean;
  /** Running water: 0 … 1 at a stream's bank, and at the foot of a waterfall. */
  brook: WideSound;
  falls: WideSound;
  /** The nearest campfire that is lit. */
  hearth: { x: number; z: number } | null;
  /** What goes on at the place's own haunts within hearing: a fair's organ, a band, tables full of people. */
  haunts?: readonly { sound: HauntSound; x: number; z: number; gain: number }[];
  /** The car being driven: its engine's firing rate (Hz) and load, and how hard its tyres are sliding (m/s). */
  engine: { hz: number; load: number; diesel: boolean; slide: number; speed: number } | null;
  /** Metres a second on foot, 0 when not on the ground. */
  walking: number;
  sirens: readonly SirenSound[];
  cars: readonly PassingCar[];
  /** The traffic beyond those, all together. */
  road: WideSound;
  alarms: readonly { id: number; x: number; z: number }[];
  fires: readonly { id: number; x: number; z: number }[];
  heli: { x: number; y: number; z: number; vx: number; vz: number } | null;
}

/** The streets are flat where they are played (`WorldLift` only draws the hills), so this is above the road wherever they are, m. */
const EAR_HEIGHT = 1.6;

export class CitySounds {
  private stepIn = 0;
  private queue: { name: string; at: number }[] = [];
  private clock = 0;
  private asked = false;
  private callIn = 6;
  private thunderReady = false;
  /** Voices against the rest of the effects, 1 as recorded. */
  voiceLevel = 1;
  /** Someone speaks: for how long, and whether it is the police radio. For the music to make room. */
  onVoice: ((seconds: number, scanner: boolean) => void) | null = null;
  /** The traffic heard last frame: how far off each car was, and whether it was closing. */
  private readonly was = new Map<number, { d: number; closing: boolean }>();

  constructor(private readonly bus: CurbsideAudioBus, private readonly random: () => number = Math.random) {}

  /** The recordings are playing: the synth sirens, rotor and most of the synth engine stand down. */
  get recorded(): boolean {
    return this.bus.isEnabled && this.bus.kit.has('siren_police');
  }

  /** Fetch them once the game is up and sound is on. Voices follow the effects, and `own` (a place's own pack) comes last. */
  load(url: (file: string) => string, own?: string): void {
    if (this.asked || !this.bus.isEnabled) return;
    this.asked = true;
    void this.bus.kit.load(url('sfx.pack')).then(async (ok) => {
      if (!ok) return;
      await this.bus.kit.prepare(READY);
      await this.bus.kit.load(url('ambient.pack'));
      await this.bus.kit.load(url('voices.pack'));
      if (own) await this.bus.kit.load(url(own));
    });
  }

  /** Someone's line, if it was recorded: by their name's voice, each at their own pitch. In fear, half of them just scream. */
  say(first: string, id: number, text: string, x: number, z: number, afraid = false): void {
    const woman = WOMEN.has(first);
    if (afraid && id % 2 === 1) return this.bus.playSound('scream', 0, { x, z, muffle: 0, take: (woman ? 0 : 1) + (id % 4 === 1 ? 2 : 0) });
    const voice = woman ? 'a_' : 'b_';
    void this.speak(voice + lineKey(text), { x, z, muffle: 0, gain: 1.7, rate: 0.93 + ((id * 7) % 16) / 100 }, 1.2 + text.length * 0.055, false);
  }

  /** Thunder struck `distance` metres off, as it gets here: a crack near by, a rumble far away. */
  thunder(distance: number): void {
    this.bus.kit.play('thunder', { take: distance < 800 ? 0 : 1, gain: Math.max(0.25, 1.05 - distance / 2200), rate: 1.04 - Math.min(0.16, distance / 12000) });
  }

  /** What dispatch says for the radio's line of text. */
  dispatch(line: string): void {
    const stars = /\((\d)★\)/.exec(line);
    const place = / in (.+?) \(/.exec(line);
    const parts: string[] = [];
    if (/lost in/i.test(line)) parts.push('dispatch_lost');
    else if (/Visual lost/i.test(line)) parts.push('dispatch_visual');
    else if (/roadblock ahead/i.test(line)) parts.push('dispatch_roadblock');
    else if (stars) {
      parts.push('dispatch_wanted' + stars[1]);
      const at = place && 'dispatch_at_' + lineKey(place[1]);
      if (at && this.bus.kit.has(at)) parts.push(at);
    }
    // A new call cuts off what is still waiting to be said.
    this.queue = parts.map((name, i) => ({ name, at: this.clock + 0.25 + i * 3.1 }));
  }

  private async speak(name: string, o: PlayOptions, seconds: number, scanner: boolean): Promise<void> {
    if (!this.bus.isEnabled || !this.bus.kit.has(name) || this.voiceLevel === 0) return;
    await this.bus.kit.prepare([name]);
    if (this.bus.kit.play(name, { ...o, gain: (o.gain ?? 1) * this.voiceLevel })) this.onVoice?.(seconds, scanner);
  }

  frame(h: CityHeard): void {
    const { kit } = this.bus;
    const { ear } = kit;
    ear.x = h.x;
    ear.y = EAR_HEIGHT;
    ear.z = h.z;
    ear.dirX = h.dirX;
    ear.dirZ = h.dirZ;
    ear.vx = h.vx;
    ear.vz = h.vz;
    ear.ease = h.ease;
    ear.behind = h.behind;
    kit.step(this.bus.context, this.bus.output, h.dt);
    if (!h.live) return;
    this.clock += h.dt;
    while (this.queue.length > 0 && this.queue[0].at <= this.clock) void this.speak(this.queue.shift()!.name, { gain: 1.2 }, 3, true);

    // The place itself.
    const dry = 1 - 0.6 * h.rain;
    const day = 1 - h.night;
    // The island's own air, or the City's until it is here.
    const bed = h.place === 'island' && !kit.has('island_day') ? 'city' : h.place;
    if (day > 0.03) kit.loop('bed-day', bed + '_day', here(day * dry * 0.95));
    if (h.night > 0.03) kit.loop('bed-night', bed + '_night', here(h.night * dry * 0.95));
    // The sea's surf; on a mountain lake only its lapping, under the streams.
    const lap = (h.place === 'country' ? 0.35 : 1.1) * (1 - h.falls.level);
    if (h.shore.level * lap > 0.03) kit.wide('sea', 'sea', h.shore, here(lap));
    if (h.brook.level > 0.03) kit.wide('brook', 'rain', h.brook, here(0.55, 1.25));
    if (h.falls.level > 0.02) {
      kit.wide('falls', 'hose', h.falls, here(0.95, 0.55));
      kit.wide('falls-low', 'rain', h.falls, here(1.1, 0.5));
    }
    if (h.hearth) kit.loop('hearth', 'fire', spot(h.hearth.x, h.hearth.z, 0.5, 1.2));
    if (h.rain > 0.03) kit.loop('rain', 'rain', here(0.25 + 0.9 * h.rain));

    if (h.gust > 0.5 && !this.thunderReady && kit.has('thunder')) {
      this.thunderReady = true;
      void kit.prepare(['thunder']);
    }
    if (h.gust > 1.5) kit.loop('gust', 'wind', here(Math.min(0.8, (h.gust - 1.5) / 12), 0.7 + Math.min(0.3, h.gust / 50)));
    this.air(h, dry);

    if (h.engine) {
      const e = h.engine;
      playEngine(kit, 'own', e.diesel ? DIESEL : PETROL, e.hz, e.load, 1.15);
      // Tyres on what they run on, and the wind, from town speed up.
      const pace = Math.min(1, e.speed / 32);
      const wading = h.wading ?? 0;
      // Water off the tyres: the rush of the hose, lower, over the surf.
      if (wading > 0.02) kit.loop('wade', 'hose', here(0.25 + 0.75 * wading, 0.62 + 0.3 * wading));
      if (wading > 0.02) {
        // No road noise under it.
      } else if (h.footing === 'paved') {
        if (pace > 0.15) kit.loop('roll', 'roll_road', here(0.7 * pace, 0.7 + 0.5 * pace));
      } else if (e.speed > 1.5) kit.loop('roll', 'roll_loose', here((h.footing === 'loose' ? 0.9 : 0.45) * Math.min(1, e.speed / 14), 0.75 + 0.45 * pace));
      if (e.speed > 13) kit.loop('wind', 'wind', here(Math.min(1, (e.speed - 13) / 30) * 0.8, 0.85 + 0.3 * pace));
      if (h.footing !== 'loose' && e.slide > 2.5 && e.speed > 4) kit.loop('skid', 'skid', here(Math.min(1, (e.slide - 2.5) / 7), 0.9 + Math.min(0.25, e.speed / 120)));
    }
    if (h.walking > 0.6) {
      this.stepIn -= h.dt * h.walking;
      if (this.stepIn <= 0) {
        // A stride grows with speed.
        this.stepIn = 0.75 + Math.min(0.75, h.walking * 0.13);
        const gain = 0.5 + Math.min(0.6, h.walking / 9);
        if (h.paddling) kit.play('splash', { gain: gain * 0.22, rate: 1.55 });
        else if (!kit.play(STEPS[h.footing], { gain })) kit.play('step', { gain });
      }
    } else this.stepIn = 0;

    this.passing(h);
    for (const s of h.sirens) kit.loop(SIRENS.of(s.id), SIREN[s.kind], moving(s));
    for (const c of h.cars) {
      const pace = Math.min(1, c.speed / 12);
      kit.loop(CARS.of(c.id), c.diesel ? 'truck_run' : 'traffic', moving(c, 0.35 + 0.65 * pace, 0.72 + 0.5 * pace));
    }
    if (h.road.level > 0.02) kit.wide('road', 'traffic', h.road, here(1, 0.95));
    for (const a of h.alarms) kit.loop(ALARMS.of(a.id), 'alarm', spot(a.x, a.z));
    for (const f of h.fires) kit.loop(FIRES.of(f.id), 'fire', spot(f.x, f.z));
    if (h.heli) kit.loop('heli', 'heli', moving(h.heli, 1, 1, h.heli.y));
  }

  /** Wind in the leaves, company, a bar's music, and now and then a bird. */
  private air(h: CityHeard, dry: number): void {
    const { kit } = this.bus;
    if (h.trees > 0.05 && h.place !== 'city') {
      // It comes and goes in gusts.
      const gust = 0.55 + 0.3 * Math.sin(this.clock * 0.23) + 0.15 * Math.sin(this.clock * 0.61 + 1);
      kit.loop('leaves', h.place === 'island' ? 'palms' : 'pines', here(h.trees * Math.min(1.3, gust * 0.8 + h.gust * 0.06)));
    }
    if (h.crowd && h.crowd.n >= 3) kit.loop('murmur', 'murmur', spot(h.crowd.x, h.crowd.z, Math.min(1, 0.3 + h.crowd.n * 0.07) * dry));
    if (h.bar) kit.loop('bar', 'bar_music', spot(h.bar.x, h.bar.z));
    if (h.haunts) for (const q of h.haunts) kit.loop(HAUNTS[q.sound], q.sound, spot(q.x, q.z, q.gain * dry));
    this.callIn -= h.dt;
    if (this.callIn > 0) return;
    this.callIn = 9 + this.random() * 22;
    if (h.rain > 0.3) return;
    const day = h.night < 0.5;
    const name = h.place === 'country' ? (day ? 'bird' : 'owl') : day && h.shore.level > 0.03 ? 'gull' : null;
    if (!name) return;
    const a = this.random() * Math.PI * 2;
    const r = 18 + this.random() * 40;
    kit.play(name, { x: h.x + Math.sin(a) * r, z: h.z + Math.cos(a) * r });
  }

  /** The rush of a car going by: as one that was closing fast starts to draw away. */
  private passing(h: CityHeard): void {
    const speed = h.engine?.speed ?? 0;
    for (const c of h.cars) {
      const d = Math.hypot(c.x - h.x, c.z - h.z);
      const w = this.was.get(c.id);
      const closing = w !== undefined && d < w.d;
      if (w?.closing && !closing && d < 11 && Math.max(c.speed, speed) > 9) {
        this.bus.kit.play('passby', moving(c, Math.min(1, Math.max(c.speed, speed) / 20), 0.85 + Math.min(0.35, Math.max(c.speed, speed) / 90)));
      }
      if (w) {
        w.d = d;
        w.closing = closing;
      } else this.was.set(c.id, { d, closing });
    }
    if (this.was.size > 24) for (const id of this.was.keys()) if (!h.cars.some((c) => c.id === id)) this.was.delete(id);
  }
}

/** Put the `n` of `list` nearest (`x`, `z`) first, nearest of all at the front; what the rest are in is no order. */
export function nearestFirst<T extends { x: number; z: number }>(list: T[], x: number, z: number, n: number): T[] {
  for (let i = 0; i < n && i < list.length; i++) {
    let best = i, least = Infinity;
    for (let j = i; j < list.length; j++) {
      const d = (list[j].x - x) ** 2 + (list[j].z - z) ** 2;
      if (d < least) {
        least = d;
        best = j;
      }
    }
    const t = list[i];
    list[i] = list[best];
    list[best] = t;
  }
  return list;
}

/** The `n` of `list` nearest (`x`, `z`), in place. */
export function nearest<T extends { x: number; z: number }>(list: T[], x: number, z: number, n: number): T[] {
  nearestFirst(list, x, z, n);
  if (list.length > n) list.length = n;
  return list;
}

/** How far the traffic beyond the nearest cars is heard, m, and how loud against them. */
export const ROAD_REACH = 70;
const ROAD_LEVEL = 0.6;
const ROAD: Heard = { gain: 0, pan: 0, cutoff: 0 };
/** The cars from `from` on, as one road: as loud from where they are as their engines would be, a little held back. */
export function roadOf(road: WideSound, ear: Ear, cars: readonly PassingCar[], from: number): void {
  road.begin();
  for (let i = from; i < cars.length; i++) {
    const c = cars[i];
    road.add(ear, c.x, c.z, ROAD_LEVEL * locate(ear, c.x, NaN, c.z, 5, ROAD_REACH, ROAD).gain * (0.35 + 0.65 * Math.min(1, c.speed / 12)));
  }
  road.end();
}
