/**
 * Everything one hears, wired up in any audio context (the page's, or an offline one that a check listens to).
 * No three.js and no DOM.
 */
import { CabinSound, RoadSound, type CabinWalls, type RoadSoundState } from '../../../src/audio/roadSound';
import { CarEngineAudio, CarNoiseBank, FollowedEngine, createCarSound, type EngineProfile } from '../../../src/audio/carSound';
import { PASSING_CAR, PASSING_MOTORCYCLE, PASSING_TRUCK, PassingSound, type PassingKind } from '../../../src/audio/passingSound';
import { Mixer } from '../../../src/audio/mixer';
import { WeatherSound } from '../../../src/audio/weatherSound';
import { reception } from '../../../src/audio/broadcast';
import type { DrivableModelId, MainWayId, RouteService, Vec3d, VehicleModelId, VehicleState } from '../contract';
import type { RoadDriver } from '../driving/driver';
import { CarRadio } from '../../curbside-city/music/carRadio';
import { CabSounds } from './cabin';
import type { Pavement } from './pavement';
import type { NightStation } from './stations';

const engine = (o: Partial<EngineProfile> & Pick<EngineProfile, 'idleRpm' | 'redlineRpm' | 'pulses'>): EngineProfile => ({
  waveA: 'sawtooth', waveB: 'triangle', ratioB: 0.5, detuneB: 6, mixB: 0.6, drive: 1.8, cutoff: 260, loadOpen: 700, rpmOpen: 900,
  noise: 0.05, lope: 0.05, lopeRate: 0.5, backfire: 0, gain: 0.8, ...o,
});

interface Voice {
  engine: EngineProfile;
  /** Axles behind the first, m. */
  axles: readonly number[];
  size: number;
  air: number;
  walls: CabinWalls;
}

/** The four one can drive. Revs are those of `driving/specs.ts`. */
export const VOICES: Record<DrivableModelId, Voice> = {
  sedan: { engine: engine({ idleRpm: 700, redlineRpm: 6600, pulses: 2, gain: 0.55 }), axles: [0, 2.78], size: 1, air: 1, walls: { cut: 1100, level: 0.42 } },
  pickup: {
    engine: engine({ idleRpm: 600, redlineRpm: 6000, pulses: 4, waveB: 'sawtooth', drive: 2.4, lope: 0.22, lopeRate: 0.25, cutoff: 220, gain: 0.75 }),
    axles: [0, 3.68], size: 1.3, air: 1.25, walls: { cut: 1200, level: 0.44 },
  },
  semi: {
    engine: engine({ idleRpm: 650, redlineRpm: 1950, pulses: 3, waveB: 'square', drive: 3, lope: 0.32, lopeRate: 0.5, cutoff: 240, loadOpen: 500, rpmOpen: 500, noise: 0.12, gain: 0.72 }),
    axles: [0, 5.2, 6.5, 17.4, 18.65], size: 1.8, air: 1.3, walls: { cut: 900, level: 0.38 },
  },
  motorcycle: {
    engine: engine({ idleRpm: 1200, redlineRpm: 9800, pulses: 1, drive: 2.6, lope: 0.14, cutoff: 380, loadOpen: 1500, rpmOpen: 1800, gain: 0.8 }),
    axles: [0, 1.48], size: 0.6, air: 1.5, walls: { cut: 18000, level: 1, open: true },
  },
};

const VAN: PassingKind = { ...PASSING_CAR, size: 1.6, engine: 0.35, hz: 62 };
const KINDS: Partial<Record<VehicleModelId, PassingKind>> = {
  semi: PASSING_TRUCK, tanker: PASSING_TRUCK, flatbed: PASSING_TRUCK, day_cab: PASSING_TRUCK,
  coach: { ...PASSING_TRUCK, size: 2.2 }, box_truck: { ...PASSING_TRUCK, size: 2, hz: 80 }, rv: { ...VAN, size: 1.9 },
  delivery_van: VAN, pickup_trailer: VAN, pickup: { ...PASSING_CAR, size: 1.2, engine: 0.25 }, suv: { ...PASSING_CAR, size: 1.15 },
  motorcycle: PASSING_MOTORCYCLE,
};

/** What a frame of the drive sounds like. */
export interface SoundFrame {
  readonly driver: RoadDriver;
  readonly state: VehicleState;
  /** Where the vehicle is, and its nose and right hand. */
  readonly origin: Vec3d;
  readonly forward: { readonly x: number; readonly y: number; readonly z: number };
  readonly right: { readonly x: number; readonly y: number; readonly z: number };
  readonly traffic: readonly VehicleState[];
  readonly count: number;
  /** The camera is behind the vehicle, this far, m; 0 in the driver's seat. */
  readonly behind: number;
  readonly wet: number;
  readonly lot: boolean;
  /** The indicator's lamp is lit right now. */
  readonly lamp: boolean;
}

export class SoundStage {
  readonly mixer: Mixer;
  readonly radio: CarRadio;
  station: NightStation | null = null;
  /** How well the station comes in here, 0..1. */
  signal = 1;
  readonly passing: PassingSound;
  readonly cab: CabSounds;
  private readonly cabin: CabinSound;
  private readonly bank: CarNoiseBank;
  private readonly weather: WeatherSound;
  private readonly motor: CarEngineAudio;
  private road: RoadSound | null = null;
  private model: DrivableModelId | null = null;
  private readonly car = createCarSound();
  private driver: RoadDriver | null = null;
  private readonly follows: RoadSoundState = { along: 0, speed: 0, concrete: 0, wet: 0, rumble: 0, rough: 0, squeal: 0, joints: () => {} };
  private rolled = 0;

  constructor(readonly ctx: BaseAudioContext, dest: AudioNode, private readonly route: RouteService, private readonly pavement: Readonly<Record<MainWayId, Pavement>>, o: { phone?: boolean; clock?: () => number } = {}) {
    this.mixer = new Mixer(ctx, dest, { channels: { drive: 0.8, radio: 0.7 } });
    this.cabin = new CabinSound(ctx, this.mixer.channel('drive'));
    this.bank = new CarNoiseBank(ctx, 3);
    this.weather = new WeatherSound(ctx, this.cabin.outside, 0.9);
    this.cab = new CabSounds(ctx, this.bank, this.cabin.inside);
    this.passing = new PassingSound(ctx, this.bank, this.cabin.outside, o.phone ? 4 : 6);
    this.radio = new CarRadio(ctx, this.mixer.channel('radio'), o.phone ? { lite: true, maxVoices: 24 } : {}, o.clock);
    this.motor = new CarEngineAudio((id) => new FollowedEngine(VOICES[id as DrivableModelId].engine, () => this.driver!.car));
  }

  /** Meters from this way's own beginning, in the direction of travel. */
  private along(d: RoadDriver): number {
    return d.way === 'wb' ? d.s : this.route.length - d.s;
  }

  tune(station: NightStation | null): void {
    this.station = station;
    this.radio.tune(station);
  }

  update(f: SoundFrame, dt: number): void {
    const { driver } = f;
    const c = driver.car;
    this.driver = driver;
    const voice = VOICES[driver.model];
    if (driver.model !== this.model) {
      this.model = driver.model;
      this.road?.dispose();
      this.road = new RoadSound(this.ctx, this.bank, this.cabin.outside, this.cabin.body, voice);
    }
    const outside = f.behind > 0 ? 1 : 0;
    this.cabin.set(voice.walls, outside);

    const r = this.follows;
    const v = c.forward;
    r.speed = v;
    r.wet = f.wet;
    if (f.lot) {
      // Pumps and parking: smooth concrete, no joints.
      this.rolled += v * dt;
      r.along = this.rolled;
      r.concrete = r.rumble = r.rough = 0;
      r.joints = NO_JOINTS;
    } else {
      const road = this.pavement[driver.way];
      r.along = this.along(driver);
      r.concrete = road.concrete(r.along);
      r.joints = road.joints;
      r.rumble = driver.rumble;
      r.rough = driver.rough;
    }
    // Tires sing when they are close to letting go, not before.
    const near = Math.max(c.slipFront, c.slipRear, driver.model === 'motorcycle' ? 0 : c.brake);
    r.squeal = Math.abs(v) > 4 ? Math.max(0, near - 0.82) / 0.18 * (1 - 0.8 * f.wet) * (1 - r.rough) : 0;
    this.road!.update(r, dt);

    // Its road, wind and tires are RoadSound's: to the engine's own voice the car stands still.
    this.car.archetype = driver.model;
    this.motor.update(this.ctx, this.cabin.body, this.car, dt, 0);

    this.weather.rain = f.wet * 0.62;
    this.weather.wind = 0.35;
    this.weather.update(dt);
    this.cab.update({ wet: f.wet, speed: v, cover: voice.walls.open ? 0 : 1, lamp: f.lamp });
    this.others(f, v);

    // The masts are where they are, whichever way one drives.
    this.signal = this.station ? reception(this.station, driver.s) : 0;
    this.radio.setCabin({ outside, distance: f.behind, pan: 0, open: !!voice.walls.open, speed: Math.abs(v), signal: this.signal });
    this.radio.step();
  }

  private others(f: SoundFrame, speed: number): void {
    const { passing, route } = this;
    const { s, way } = f.driver;
    passing.begin(speed);
    for (let i = 0; i < f.count; i++) {
      const o = f.traffic[i];
      // The two ways count their meters apart from each other, by up to a few hundred.
      if (Math.abs(o.place.s - s) > 700) continue;
      const p = route.sample(o.place).position;
      const x = p[0] - f.origin[0];
      const z = p[2] - f.origin[2];
      const ahead = x * f.forward.x + z * f.forward.z + f.behind;
      const side = x * f.right.x + z * f.right.z;
      passing.offer(o.id, ahead, side, o.place.way === way ? o.speed : -o.speed, KINDS[o.model] ?? PASSING_CAR, o.horn, o.throttle);
    }
    passing.end();
  }

  dispose(): void {
    this.radio.dispose();
    this.motor.dispose();
    this.road?.dispose();
    this.passing.dispose();
    this.cab.dispose();
    this.weather.dispose();
    this.cabin.dispose();
    this.mixer.dispose();
  }
}

const NO_JOINTS = (): void => {};
