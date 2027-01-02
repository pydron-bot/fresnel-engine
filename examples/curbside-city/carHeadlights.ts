/**
 * The cars' headlights as light (`HeadlightSlots`): on the road, the walls, the people and the other cars, with the
 * beams in the air (`headlightCones.ts`). The player's and the nearest others': three cars on a phone, six on high.
 * On high and ultra they are worked out once for the whole picture and what stands in the player's beams throws a
 * shadow; below that they are in the materials.
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { HeadlightShadow, HeadlightSlots, deferredHeadlightsNode, headlightMode, setHeadlightMode, worldLight, type HeadlightOffer } from '../../src/kits/urban/index';
import type { DeferredLight } from '../../src/webgpu/index';
import type { QualityTier } from '../../src/core/quality';
import { HeadlightCones } from './headlightCones';
import { islandEnv } from './island/ubTsl';
import { NeonLights } from './neonLights';

/** Over the ground, m. */
const LAMP_HEIGHT = 0.72;
/** The night (0 to 1) from which on the sky takes nothing away from them. */
const DARK_OUT = 0.92;
/** Below this much power left in the city, high beams come on by themselves. */
const DARK = 0.6;

const deferred = (tier: QualityTier): boolean => tier === 'high' || tier === 'ultra';

/** How many cars light the world. */
export function headlightCars(tier: QualityTier): number {
  return tier === 'phone' ? 3 : deferred(tier) ? 6 : 4;
}

/** Which lamps still work (1 the left, 2 the right) on a car with `health` of 100 left. */
export function lampsWorking(health: number, wrecked: boolean, seed: number): number {
  if (wrecked || health < 25) return 0;
  if (health < 62) return seed & 1 ? 1 : 2;
  return 3;
}

export interface HeadlightAir {
  rain: number;
  fog: number;
  dust: number;
}

/** A car with its lamps on: where it stands (the ground under it), and how far its nose is from its middle, m. */
export interface HeadlightCar {
  key: object;
  x: number;
  y: number;
  z: number;
  front: number;
  /** {@link lampsWorking}. */
  mask: number;
  high?: boolean;
  /** 0 warm bulbs, 1 cool white. */
  cool: number;
  strength: number;
}

export class CarHeadlights {
  readonly slots = new HeadlightSlots();
  readonly cones = new HeadlightCones();
  readonly shadow: HeadlightShadow;
  /** What the player chose; `auto`: high where the city is dark. */
  beams: 'auto' | 'low' | 'high' = 'auto';
  /** What white looks like in the night's own light. */
  private readonly white = uniform(new THREE.Color(1, 1, 1));
  private readonly mixed = new THREE.Color();
  private tier: QualityTier = 'phone';
  private neonLights: NeonLights | null = null;
  private night = 0;
  private lit = false;
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly offer: HeadlightOffer = { key: this, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 0, mode: 0, mask: 3, colorMix: 0, priority: false };

  constructor(scene: THREE.Scene) {
    this.shadow = new HeadlightShadow(scene);
    scene.add(this.cones.mesh);
  }

  /** The materials are made for one tier or the other: call it before they are, and before another one is applied. */
  setTier(tier: QualityTier): void {
    this.tier = tier;
    setHeadlightMode(deferred(tier) ? 'deferred' : 'surface');
    this.neonLights?.setTier(tier);
  }

  /** Enable or disable deferred neon lights (`?neonLight=1` on WebGPU only; off by default). */
  setNeonEnabled(on: boolean): void {
    if (on) {
      if (!this.neonLights) {
        this.neonLights = new NeonLights();
        this.neonLights.setTier(this.tier);
      }
    } else if (this.neonLights) {
      this.neonLights.dispose();
      this.neonLights = null;
    }
  }

  /** Deferred neon light controller (null when `?neonLight=1` is off or not WebGPU). */
  get neon(): NeonLights | null {
    return this.neonLights;
  }

  /** `GamePipelineOptions.deferredLightNode`: null where the materials have the light themselves. */
  light(...given: [depth: THREE.Node, normal: THREE.Node, projInv: THREE.Node, camWorld: THREE.Node, camPos: THREE.Node]): DeferredLight | null {
    if (headlightMode() !== 'deferred') return null;
    const head = deferredHeadlightsNode(...given, { wetness: islandEnv.wetness, shadow: this.shadow });
    // Leave deferredHeadlightsNode untouched; combine neon only when `?neonLight=1` is enabled on High/Ultra WebGPU.
    if (!this.neonLights || !deferred(this.tier)) return { light: head, white: this.white };
    const neon = this.neonLights.node(given[0], given[1], given[2], given[3]);
    return { light: head.add(neon), white: this.white };
  }

  /** The night's own light this frame: with the lamps on it is near enough white. */
  sees(sky: THREE.Light, moon: THREE.Light): void {
    const c = this.mixed.copy(moon.color).multiplyScalar(moon.intensity * 0.35);
    c.r += sky.color.r * sky.intensity;
    c.g += sky.color.g * sky.intensity;
    c.b += sky.color.b * sky.intensity;
    const most = Math.max(c.r, c.g, c.b);
    if (most > 0) c.multiplyScalar(1 / most);
    else c.setRGB(1, 1, 1);
    const lamps = 0.7 * (worldLight.cityGlow.value as number);
    this.white.value.setRGB(c.r + (1 - c.r) * lamps, c.g + (1 - c.g) * lamps, c.b + (1 - c.b) * lamps);
  }

  get high(): boolean {
    return this.beams === 'high' || (this.beams === 'auto' && (worldLight.cityGlow.value as number) < DARK);
  }

  /** High beams on or off, whatever they are now. */
  toggle(): boolean {
    this.beams = this.high ? 'low' : 'high';
    return this.high;
  }

  /** A frame: then the player's car and the others, then {@link end}. */
  begin(x: number, z: number, night: number): void {
    this.night = night;
    this.lit = false;
    this.slots.setCap(headlightCars(this.tier));
    this.slots.begin(x, z);
  }

  /** The player's, lamps where the car points however it lies. */
  player(car: HeadlightCar, turned: THREE.Quaternion): void {
    this.put(car, turned, true);
    const o = this.offer;
    this.lit = deferred(this.tier) && car.mask !== 0;
    if (this.lit) this.shadow.aim(o.x, o.y, o.z, o.fx, o.fy, o.fz);
  }

  other(car: HeadlightCar, yaw: number, pitch = 0, roll = 0): void {
    this.put(car, this.turn.setFromEuler(this.euler.set(pitch, yaw, roll)), false);
  }

  private put(car: HeadlightCar, turned: THREE.Quaternion, priority: boolean): void {
    if (this.night < 0.01) return;
    const { offer: o, fwd, right } = this;
    fwd.set(0, 0, 1).applyQuaternion(turned);
    right.set(1, 0, 0).applyQuaternion(turned);
    const flat = Math.hypot(right.x, right.z) || 1;
    const nose = car.front - 0.15;
    o.key = car.key;
    o.x = car.x + fwd.x * nose;
    o.y = car.y + LAMP_HEIGHT + fwd.y * nose;
    o.z = car.z + fwd.z * nose;
    o.fx = fwd.x;
    o.fy = fwd.y;
    o.fz = fwd.z;
    o.rx = right.x / flat;
    o.rz = right.z / flat;
    o.strength = car.strength;
    o.mode = car.high ? 1 : 0;
    o.mask = car.mask;
    o.colorMix = car.cool;
    o.priority = priority;
    this.slots.offer(o);
  }

  end(dt: number, air: HeadlightAir): void {
    const shining = this.slots.end(dt);
    const glow = worldLight.cityGlow.value as number;
    // Brighter to eyes used to the dark, and little against a sky that still has light in it.
    worldLight.headlightGain.value = (1.35 + 1.55 * (1 - glow)) * Math.min(1, this.night / DARK_OUT) ** 2;
    this.shadow.on = this.lit && this.night > 0.15;
    this.cones.update(this.slots, shining > 0 ? headlightCars(this.tier) : 0, { night: this.night, cityGlow: glow, ...air });
  }

  dispose(): void {
    this.neonLights?.dispose();
    this.neonLights = null;
    this.cones.dispose();
    this.shadow.dispose();
  }
}
