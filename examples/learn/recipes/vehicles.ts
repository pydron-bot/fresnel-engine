import * as car from 'fresnel-engine/vehicles';
import { GlowSprites } from 'fresnel-engine';
import { float, vec3, vec4, normalLocal, positionLocal } from 'three/tsl';

/** Compare a long vehicle with a parked car. Keep a snapshot before the next physics step. */
export function passingRoom() {
  const bus = car.createVehicleState();
  bus.body = car.makeBody(1.1, -4, 4, 5);
  const parked = car.createVehicleState(5, 0);
  const previous = car.createVehicleState();
  car.copyVehicleState(previous, bus);
  bus.heading = car.lerpVehicleAngle(previous.heading, -3, 0.25);
  return {
    door: car.driverDoorPosition(bus),
    circles: car.carCircles(bus),
    checkContact: car.bodiesMayTouch(bus, parked),
  };
}

/** Compare a sedan's top speed with the rate at which it throws dust. */
export function dustTrail() {
  const top = car.terminalSpeed(car.ARCADE_SEDAN);
  const speed = top * 0.8;
  return {
    top,
    limit: car.taperLimit(12, top, 0.2),
    dirt: car.dustRate(speed),
    grass: car.lawnDustRate(speed),
    colour: car.dustTint(1, { r: 0, g: 0, b: 0 }),
    streaks: car.streakRate(speed, top),
  };
}

/** Sample the fire envelope after a crash and a repeatable stall duration. */
export function roadsideHazards() {
  return {
    stall: car.stungStall(() => 0.5),
    fire: [0, 1, 2].map((age) => ({ age, reach: car.fireReach(2, age), flames: car.wreckFlames(age) })),
  };
}

/** Calculate the pitch of a four-cylinder engine. No sound is played. */
export function idleSound() {
  const profile: car.EngineProfile = {
    idleRpm: 850,
    redlineRpm: 6500,
    pulses: 2,
    waveA: 'sawtooth',
    waveB: 'triangle',
    ratioB: 0.5,
    detuneB: 6,
    mixB: 0.4,
    drive: 2,
    cutoff: 400,
    loadOpen: 900,
    rpmOpen: 1800,
    noise: 0.2,
    lope: 0.1,
    lopeRate: 0.5,
    backfire: 0.4,
    gain: 0.7,
  };
  const model = new car.EngineModel(profile, 40);
  const bank = new car.CarNoiseBank(new OfflineAudioContext(1, 44100, 44100));
  return {
    hz: car.engineHz(model.rpm, profile),
    pop: car.backfireChance(model),
    noiseSeconds: bank.pink.duration,
    clipSamples: car.driveCurve(profile.drive).length,
  };
}

/** Queue a single frame of patrol lights. A game adds the sprite system to its scene before drawing. */
export function patrolLights() {
  const lights = new GlowSprites(32),
    time = 0.35;
  const track = car.createCarLightTrack();
  car.trackCarLights(track, 0, 0, 0, 1, 1 / 60);
  car.drawAlarm(lights, 0, 0, 0, 2, 1, 1);
  car.drawSirenBar(lights, car.DEFAULT_CAR_DIMS, 0, 0, 0, 1, 0, 1.6, time, 1);
  car.untrackCarLights(track);
  lights.dispose();
  return { blue: car.sirenBlue(time) };
}

/** Read material tags and keep a useful diagnostic for a failed model import. */
export function bodyShop() {
  const error = new car.VehicleGlbLoadError('coupe.glb', new Error('Missing paint mesh'));
  const surfaces = car.createCarDetailPbrMaps(64);
  const metal = car.createUrbanMetalPbrMaps(64);
  const chip = car.createCarPartMaterial();
  const result = {
    tag: car.classifyCarMaterial('paint'),
    problem: error.message,
    widths: [surfaces.paint, surfaces.tire, metal].map((p) => p.map.image.width),
  };
  chip.dispose();
  return result;
}

/** Build the node graph for tagged paint and glass. The shader still needs a mesh with car attributes. */
export function clearCoat() {
  const part = car.CAR_SHADING_PART;
  const paint = new car.CarPartMaterial();
  paint.colorNode = car.instancePaint();
  paint.roughnessNode = car.perPart({ [part.glass]: 0.08 }, float(0.45));
  paint.emissiveNode = car.perPartEmissive({ [part.headlight]: vec3(1, 1, 0.8) });
  const glass = car.isPart(car.partKind(), part.glass);
  const coated = car.finishCar(paint, { night: float(0.1), skyTint: vec3(0.6, 0.8, 1) });
  paint.dispose();
  return { coated, glassMask: glass.isNode };
}

/** Wheel positions and normals must turn together. Make a worn paint graph for a wet road. */
export function wetPaint() {
  car.setCarLookLight({ x: 0, y: 1, z: 0 }, 0);
  car.setCarWetness(0.7);
  const turn = float(0.15);
  const p = car.steerWheels(positionLocal, turn);
  const normal = car.steerNormal(normalLocal, turn);
  const seed = car.ubNoise(p.xy);
  const grime = car.carNoise(p, 2, seed);
  const worn = car.carWearColor(vec3(0.1, 0.4, 0.8), p, vec4(grime, 0.1, seed, 1));
  return {
    noiseSize: car.carNoiseTexture().image.width,
    nodes: [normal, worn.color, worn.dent].map((n) => n.isNode),
  };
}
