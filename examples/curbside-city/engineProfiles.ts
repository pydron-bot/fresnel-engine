/**
 * Curbside's 25 engines (1:1 original `audio/carSound.ts` `ENGINE_PROFILES`): timbre and gearing per archetype —
 * sports high and raspy, van low and chuggy, police a V8 burble, the diesels slow to rev, the two-strokes buzzy — for
 * the engine's `EngineModel` / `CarEngineAudio` (`src/audio/carSound.ts`).
 */
import { EngineModel, type EngineProfile } from '../../src/kits/vehicles/index';
import type { VehicleArchetype } from './economy';
import { VEHICLE_SPECS } from './vehicles';

/** Each archetype's engine: sports high and raspy, van low and chuggy, police a V8 burble. */
export const ENGINE_PROFILES: Readonly<Record<VehicleArchetype, EngineProfile>> = {
  sedan: {
    idleRpm: 850, redlineRpm: 6500, pulses: 2.5,
    waveA: 'sawtooth', waveB: 'square', ratioB: 1, detuneB: -9, mixB: 0.45,
    drive: 1.7, cutoff: 280, loadOpen: 1300, rpmOpen: 900,
    noise: 0.12, lope: 0.06, lopeRate: 0.5, backfire: 0, gain: 0.5,
  },
  compact: {
    idleRpm: 950, redlineRpm: 7200, pulses: 2.5,
    waveA: 'sawtooth', waveB: 'sawtooth', ratioB: 1, detuneB: 16, mixB: 0.6,
    drive: 2.3, cutoff: 380, loadOpen: 1700, rpmOpen: 1300,
    noise: 0.18, lope: 0.04, lopeRate: 0.5, backfire: 0.15, gain: 0.42,
  },
  sports: {
    idleRpm: 1000, redlineRpm: 8800, pulses: 3,
    waveA: 'sawtooth', waveB: 'square', ratioB: 1, detuneB: 8, mixB: 0.5,
    drive: 3.8, cutoff: 600, loadOpen: 2800, rpmOpen: 2600,
    noise: 0.22, lope: 0.05, lopeRate: 0.5, backfire: 0.75, gain: 0.5,
  },
  van: {
    idleRpm: 650, redlineRpm: 4400, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: 0, mixB: 0.7,
    drive: 1.4, cutoff: 200, loadOpen: 750, rpmOpen: 500,
    noise: 0.22, lope: 0.34, lopeRate: 1 / 3, backfire: 0, gain: 0.56,
  },
  police: {
    idleRpm: 750, redlineRpm: 6800, pulses: 4,
    waveA: 'sawtooth', waveB: 'square', ratioB: 0.5, detuneB: 0, mixB: 0.55,
    drive: 2.6, cutoff: 320, loadOpen: 2000, rpmOpen: 1500,
    noise: 0.15, lope: 0.2, lopeRate: 0.25, backfire: 0.45, gain: 0.52,
  },
  taxi: {
    idleRpm: 800, redlineRpm: 6200, pulses: 2.5,
    waveA: 'sawtooth', waveB: 'triangle', ratioB: 0.5, detuneB: 0, mixB: 0.6,
    drive: 1.4, cutoff: 250, loadOpen: 1100, rpmOpen: 800,
    noise: 0.1, lope: 0.05, lopeRate: 0.5, backfire: 0, gain: 0.48,
  },
  pickup: {
    idleRpm: 700, redlineRpm: 5400, pulses: 4,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: 0, mixB: 0.6,
    drive: 2, cutoff: 230, loadOpen: 1200, rpmOpen: 800,
    noise: 0.16, lope: 0.24, lopeRate: 0.25, backfire: 0.2, gain: 0.55,
  },
  // A big-block V8: deep, lumpy idle, loud and pops on the overrun.
  muscle: {
    idleRpm: 700, redlineRpm: 6200, pulses: 4,
    waveA: 'sawtooth', waveB: 'square', ratioB: 0.5, detuneB: 0, mixB: 0.7,
    drive: 3.4, cutoff: 260, loadOpen: 2400, rpmOpen: 1500,
    noise: 0.2, lope: 0.42, lopeRate: 0.25, backfire: 0.8, gain: 0.6,
  },
  limo: {
    idleRpm: 650, redlineRpm: 5800, pulses: 4,
    waveA: 'sawtooth', waveB: 'triangle', ratioB: 0.5, detuneB: 0, mixB: 0.5,
    drive: 1.3, cutoff: 220, loadOpen: 1000, rpmOpen: 700,
    noise: 0.08, lope: 0.08, lopeRate: 0.25, backfire: 0, gain: 0.46,
  },
  police_suv: {
    idleRpm: 720, redlineRpm: 6200, pulses: 4,
    waveA: 'sawtooth', waveB: 'square', ratioB: 0.5, detuneB: 0, mixB: 0.6,
    drive: 2.4, cutoff: 280, loadOpen: 1800, rpmOpen: 1200,
    noise: 0.16, lope: 0.22, lopeRate: 0.25, backfire: 0.35, gain: 0.54,
  },
  swat: {
    idleRpm: 620, redlineRpm: 4200, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: 0, mixB: 0.75,
    drive: 1.8, cutoff: 180, loadOpen: 800, rpmOpen: 450,
    noise: 0.24, lope: 0.36, lopeRate: 1 / 3, backfire: 0, gain: 0.6,
  },
  ambulance: {
    idleRpm: 650, redlineRpm: 4400, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: 0, mixB: 0.7,
    drive: 1.4, cutoff: 200, loadOpen: 760, rpmOpen: 500,
    noise: 0.2, lope: 0.3, lopeRate: 1 / 3, backfire: 0, gain: 0.56,
  },
  // Diesels: low, chuggy, slow to rev.
  firetruck: {
    idleRpm: 550, redlineRpm: 3200, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: -6, mixB: 0.8,
    drive: 1.9, cutoff: 160, loadOpen: 650, rpmOpen: 380,
    noise: 0.3, lope: 0.45, lopeRate: 1 / 3, backfire: 0, gain: 0.64,
  },
  garbage_truck: {
    idleRpm: 520, redlineRpm: 3000, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: -8, mixB: 0.8,
    drive: 2, cutoff: 150, loadOpen: 600, rpmOpen: 350,
    noise: 0.32, lope: 0.5, lopeRate: 1 / 3, backfire: 0, gain: 0.64,
  },
  tow_truck: {
    idleRpm: 600, redlineRpm: 4000, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: 0, mixB: 0.75,
    drive: 1.7, cutoff: 180, loadOpen: 700, rpmOpen: 450,
    noise: 0.26, lope: 0.4, lopeRate: 1 / 3, backfire: 0, gain: 0.6,
  },
  ice_cream_van: {
    idleRpm: 700, redlineRpm: 4600, pulses: 2.5,
    waveA: 'square', waveB: 'triangle', ratioB: 1, detuneB: 12, mixB: 0.5,
    drive: 1.3, cutoff: 220, loadOpen: 800, rpmOpen: 600,
    noise: 0.14, lope: 0.18, lopeRate: 0.5, backfire: 0, gain: 0.5,
  },
  bus: {
    idleRpm: 500, redlineRpm: 2800, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: -10, mixB: 0.85,
    drive: 1.8, cutoff: 140, loadOpen: 560, rpmOpen: 320,
    noise: 0.34, lope: 0.48, lopeRate: 1 / 3, backfire: 0, gain: 0.66,
  },
  // Two-strokes and a sport bike: buzzy, high-revving, thin.
  scooter: {
    idleRpm: 1600, redlineRpm: 9500, pulses: 1,
    waveA: 'square', waveB: 'sawtooth', ratioB: 2, detuneB: 20, mixB: 0.45,
    drive: 2.8, cutoff: 700, loadOpen: 2200, rpmOpen: 2400,
    noise: 0.26, lope: 0.08, lopeRate: 1, backfire: 0.1, gain: 0.38,
  },
  cop_bike: {
    idleRpm: 1100, redlineRpm: 11000, pulses: 2,
    waveA: 'sawtooth', waveB: 'square', ratioB: 1, detuneB: 10, mixB: 0.5,
    drive: 3.2, cutoff: 650, loadOpen: 3000, rpmOpen: 3000,
    noise: 0.2, lope: 0.06, lopeRate: 0.5, backfire: 0.5, gain: 0.46,
  },
  // The country's: the logging truck a big diesel, the plough the bin lorry's, the RV a tired V8, the wagon a sedan's six,
  // the quad and the snowmobile two-strokes.
  logging_truck: {
    idleRpm: 480, redlineRpm: 2600, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: -12, mixB: 0.9,
    drive: 2.2, cutoff: 130, loadOpen: 520, rpmOpen: 300,
    noise: 0.36, lope: 0.55, lopeRate: 1 / 3, backfire: 0, gain: 0.7,
  },
  wagon: {
    idleRpm: 800, redlineRpm: 6000, pulses: 3,
    waveA: 'sawtooth', waveB: 'square', ratioB: 1, detuneB: -6, mixB: 0.5,
    drive: 1.6, cutoff: 260, loadOpen: 1200, rpmOpen: 850,
    noise: 0.12, lope: 0.08, lopeRate: 0.5, backfire: 0, gain: 0.5,
  },
  rv: {
    idleRpm: 620, redlineRpm: 4200, pulses: 4,
    waveA: 'sawtooth', waveB: 'square', ratioB: 0.5, detuneB: 0, mixB: 0.65,
    drive: 1.6, cutoff: 190, loadOpen: 800, rpmOpen: 520,
    noise: 0.2, lope: 0.3, lopeRate: 0.3, backfire: 0, gain: 0.58,
  },
  snowplough: {
    idleRpm: 520, redlineRpm: 3000, pulses: 3,
    waveA: 'square', waveB: 'sawtooth', ratioB: 0.5, detuneB: -8, mixB: 0.8,
    drive: 2, cutoff: 150, loadOpen: 600, rpmOpen: 350,
    noise: 0.34, lope: 0.5, lopeRate: 1 / 3, backfire: 0, gain: 0.64,
  },
  atv: {
    idleRpm: 1400, redlineRpm: 8500, pulses: 1,
    waveA: 'square', waveB: 'sawtooth', ratioB: 2, detuneB: 14, mixB: 0.5,
    drive: 3, cutoff: 600, loadOpen: 2000, rpmOpen: 2200,
    noise: 0.3, lope: 0.1, lopeRate: 1, backfire: 0.15, gain: 0.42,
  },
  snowmobile: {
    idleRpm: 1500, redlineRpm: 9000, pulses: 1,
    waveA: 'sawtooth', waveB: 'square', ratioB: 2, detuneB: 22, mixB: 0.55,
    drive: 3.2, cutoff: 750, loadOpen: 2400, rpmOpen: 2600,
    noise: 0.32, lope: 0.06, lopeRate: 1, backfire: 0.2, gain: 0.42,
  },
};

/** A fresh engine for `archetype` (its profile, geared to its top speed). */
export function createEngine(archetype: VehicleArchetype): EngineModel {
  return new EngineModel(ENGINE_PROFILES[archetype], VEHICLE_SPECS[archetype].maxSpeed);
}
