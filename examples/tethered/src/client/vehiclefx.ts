// Vehicle visuals (vehicles.ts): the Runner hover bike and the Bastion APC
// (six wheels, a sloped armoured hull, a roof turret that follows the gunner's
// aim; deployed, stabiliser legs drop and a beacon pulses). Procedural three.js
// (no GLB yet): hull and side pods in the side's colours, a seat and bars,
// thruster pads underneath that glow with the throttle, a headlight. It floats
// and bobs a little, noses to the ground and leans into turns. The renderer
// calls `update` once per drawn frame; wrecks are drawn from the `explode`
// event (kind 'wreck') in render.ts.

import * as THREE from 'three/webgpu';
import { attribute, float } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp } from '../sim/math.ts';
import { tuningOf, VEHICLES, type Vehicle } from '../sim/vehicles.ts';
import type { World } from '../sim/world.ts';
import { TEAM_COLORS } from './models.ts';
import { getArmorPbrMaps } from './materials.ts';

/** How high the bike's hull rides over the ground (visual: the sim body sits on it). */
export const HOVER = 0.32;

/** Visual ride height over the sim body's feet, per kind (wheeled, tracked, and skidded hulls sit at 0). */
export function rideHeight(v: Vehicle): number {
  return v.kind === 'apc' || v.kind === 'tank' || v.kind === 'kestrel' ? 0 : HOVER;
}

interface VehicleState {
  team: number;
  phase: number;
  legT: number;
  recoil: number;
  wheelAngle: number;
  rotorAngle: number;
}

interface InstancedPool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  cap: number;
  used: number;
  colorAttr?: THREE.InstancedBufferAttribute;
  glowAttr?: THREE.InstancedBufferAttribute;
  ownsGeo: boolean;
}

interface MergedSet {
  dark: THREE.BufferGeometry;
  plate: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  seat?: THREE.BufferGeometry;
  hazard: THREE.BufferGeometry;
  lamp: THREE.BufferGeometry;
  thrust: THREE.BufferGeometry;
}

interface ApcGeos {
  hull: MergedSet;
  beacon: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  wheelTire: THREE.BufferGeometry;
  wheelHub: THREE.BufferGeometry;
  turretDark: THREE.BufferGeometry;
  turretTrim: THREE.BufferGeometry;
  barrelDark: THREE.BufferGeometry;
}

interface TankGeos {
  hull: MergedSet;
  turretDark: THREE.BufferGeometry;
  turretPlate: THREE.BufferGeometry;
  turretTrim: THREE.BufferGeometry;
  barrelDark: THREE.BufferGeometry;
}

interface KestrelGeos {
  hull: MergedSet;
  canopy: THREE.BufferGeometry;
  rotor: THREE.BufferGeometry;
  strobe: THREE.BufferGeometry;
}

const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function bakePart(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  return out;
}

function mergeGroup(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

function buildBikeGeos(): MergedSet {
  const L = VEHICLES.bike.length;
  const dark: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(0.5, 0.34, L * 0.72), 0, 0.2, 0.05),
    bakePart(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 8), 0, 0.78, -0.55, 0, 0, Math.PI / 2),
    bakePart(new THREE.BoxGeometry(0.05, 0.28, 0.05), -0.12, 0.66, -0.52, 0.3),
    bakePart(new THREE.BoxGeometry(0.05, 0.28, 0.05), 0.12, 0.66, -0.52, 0.3),
  ];
  const plate: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(0.62, 0.22, L * 0.5), 0, 0.42, -0.1),
    bakePart(new THREE.BoxGeometry(0.5, 0.18, 0.7), 0, 0.3, -L * 0.42, -0.35),
    bakePart(new THREE.BoxGeometry(0.44, 0.2, 0.5), 0, 0.6, -0.3),
  ];
  const trim: THREE.BufferGeometry[] = [bakePart(new THREE.BoxGeometry(0.04, 0.3, 0.35), 0, 0.55, L * 0.38, 0.4)];
  const hazard: THREE.BufferGeometry[] = [];
  const thrust: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    trim.push(bakePart(new THREE.CylinderGeometry(0.17, 0.2, L * 0.85, 12), s * 0.48, 0.12, 0, Math.PI / 2));
    hazard.push(bakePart(new THREE.BoxGeometry(0.06, 0.1, L * 0.6), s * 0.66, 0.15, 0));
    for (const z of [-L * 0.3, L * 0.3]) thrust.push(bakePart(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 12), s * 0.48, -0.08, z));
    thrust.push(bakePart(new THREE.CylinderGeometry(0.12, 0.09, 0.08, 12), s * 0.48, 0.12, L * 0.43, Math.PI / 2));
  }
  return {
    dark: mergeGroup(dark),
    plate: mergeGroup(plate),
    trim: mergeGroup(trim),
    seat: bakePart(new THREE.BoxGeometry(0.42, 0.12, 0.75), 0, 0.58, 0.35),
    hazard: mergeGroup(hazard),
    lamp: bakePart(new THREE.BoxGeometry(0.22, 0.08, 0.04), 0, 0.36, -L * 0.5 + 0.02),
    thrust: mergeGroup(thrust),
  };
}

/** Hammer. Split V plough, twin external thrusters, centred open saddle.
 * Merge all armour/trim pieces by material as on the Runner. */
function buildHammerGeos(): MergedSet {
  const dark = [bakePart(new THREE.BoxGeometry(1.15, 0.4, 2.72), 0, 0.18, 0.12)];
  const plate = [bakePart(new THREE.BoxGeometry(0.78, 0.38, 1.35), 0, 0.54, -0.78, -0.27)];
  const trim = [bakePart(new THREE.BoxGeometry(1.52, 0.17, 0.22), 0, 0.52, 1.04)];
  const lamp: THREE.BufferGeometry[] = [],
    hazard: THREE.BufferGeometry[] = [],
    thrust: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.74;
    dark.push(bakePart(new THREE.CylinderGeometry(0.3, 0.25, 2.77, 10), x, 0.23, 0.28, Math.PI / 2));
    dark.push(bakePart(new THREE.BoxGeometry(1.05, 0.67, 0.21), 0.5 * s, 0.18, -1.55, -0.26, -s * 0.31));
    plate.push(bakePart(new THREE.BoxGeometry(0.46, 0.42, 2.26), x, 0.43, 0.15, 0.14));
    trim.push(bakePart(new THREE.BoxGeometry(0.11, 0.53, 0.87), x, 0.72, 1.06, 0.45));
    lamp.push(bakePart(new THREE.BoxGeometry(0.46, 0.09, 0.12), x, 0.56, -0.99));
    thrust.push(bakePart(new THREE.CylinderGeometry(0.22, 0.2, 0.1, 10), x, 0.23, 1.66, Math.PI / 2));
    for (const z of [-0.72, 0.74]) {
      dark.push(bakePart(new THREE.CylinderGeometry(0.32, 0.22, 0.2, 10), x, -0.04, z));
      thrust.push(bakePart(new THREE.CylinderGeometry(0.23, 0.17, 0.08, 10), x, -0.17, z));
    }
    for (let i = 0; i < 4; i++) {
      const t = i * 0.24;
      hazard.push(
        bakePart(
          new THREE.BoxGeometry(0.12, 0.58, 0.06),
          s * (0.14 + t),
          0.18,
          -1.79 + t * 0.32,
          -0.26,
          -s * 0.31,
        ),
      );
      trim.push(bakePart(new THREE.BoxGeometry(0.44, 0.12, 0.1), x, 0.5 + t * 0.16, -0.33 + t));
    }
  }
  return {
    dark: mergeGroup(dark),
    plate: mergeGroup(plate),
    trim: mergeGroup(trim),
    seat: bakePart(new THREE.BoxGeometry(0.54, 0.17, 1.12), 0, 0.48, 0.44),
    hazard: mergeGroup(hazard),
    lamp: mergeGroup(lamp),
    thrust: mergeGroup(thrust),
  };
}

function buildApcGeos(): ApcGeos {
  const T = VEHICLES.apc;
  const L = T.length;
  const W = T.width;
  const dark: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(W - 0.9, 0.5, L * 0.9), 0, 0.75, 0),
    bakePart(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), W * 0.35, 2.05, L * 0.36),
  ];
  const plate: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(W - 0.1, 0.9, L * 0.62), 0, 1.35, L * 0.12),
    bakePart(new THREE.BoxGeometry(W - 0.1, 0.5, L * 0.36), 0, 1.15, -L * 0.3, -0.42),
  ];
  const trim: THREE.BufferGeometry[] = [bakePart(new THREE.BoxGeometry(W * 0.5, 0.8, 0.06), 0, 1.2, L * 0.43)];
  const hazard: THREE.BufferGeometry[] = [];
  const lamp: THREE.BufferGeometry[] = [bakePart(new THREE.BoxGeometry(W * 0.6, 0.1, 0.06), 0, 1.55, -L * 0.18)];
  const thrust: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    trim.push(bakePart(new THREE.BoxGeometry(0.12, 0.42, L * 0.92), s * (W / 2 - 0.02), 1.0, 0));
    hazard.push(bakePart(new THREE.BoxGeometry(0.04, 0.1, L * 0.5), s * (W / 2 + 0.05), 1.25, L * 0.1));
    lamp.push(bakePart(new THREE.BoxGeometry(0.28, 0.12, 0.05), s * 0.85, 1.0, -L * 0.48));
    thrust.push(bakePart(new THREE.CylinderGeometry(0.1, 0.08, 0.1, 10), s * 0.95, 1.55, L * 0.44, Math.PI / 2));
  }
  const barrelDark = mergeGroup([
    bakePart(new THREE.CylinderGeometry(0.07, 0.08, 1.7, 10), -0.14, 0, -0.85, Math.PI / 2),
    bakePart(new THREE.CylinderGeometry(0.07, 0.08, 1.7, 10), 0.14, 0, -0.85, Math.PI / 2),
    bakePart(new THREE.BoxGeometry(0.5, 0.3, 0.5), 0, 0, 0),
  ]);
  return {
    hull: {
      dark: mergeGroup(dark),
      plate: mergeGroup(plate),
      trim: mergeGroup(trim),
      hazard: mergeGroup(hazard),
      lamp: mergeGroup(lamp),
      thrust: mergeGroup(thrust),
    },
    beacon: bakePart(new THREE.SphereGeometry(0.12, 10, 8), W * 0.35, 2.4, L * 0.36),
    leg: new THREE.BoxGeometry(0.22, 0.9, 0.22),
    wheelTire: bakePart(new THREE.CylinderGeometry(0.55, 0.55, 0.42, 16), 0, 0, 0, 0, 0, Math.PI / 2),
    wheelHub: new THREE.BoxGeometry(0.44, 0.5, 0.12),
    turretDark: new THREE.CylinderGeometry(0.75, 0.85, 0.3, 16),
    turretTrim: bakePart(new THREE.BoxGeometry(1.2, 0.55, 1.3), 0, 0.4, 0.1),
    barrelDark,
  };
}

function buildTankGeos(): TankGeos {
  const T = VEHICLES.tank;
  const L = T.length;
  const W = T.width;
  const dark: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(W - 0.6, 0.55, L * 0.88), 0, 0.45, 0),
    // Twin armored track pods
    bakePart(new THREE.BoxGeometry(0.68, 0.82, L * 0.94), -W * 0.42, 0.42, 0),
    bakePart(new THREE.BoxGeometry(0.68, 0.82, L * 0.94), W * 0.42, 0.42, 0),
    // Rear engine louvers
    bakePart(new THREE.BoxGeometry(W * 0.52, 0.16, 1.15), 0, 1.32, L * 0.3),
  ];
  const plate: THREE.BufferGeometry[] = [
    // Low heavy chassis + sloped front glacis + armored side skirts
    bakePart(new THREE.BoxGeometry(W - 0.3, 0.68, L * 0.68), 0, 1.0, 0.32),
    bakePart(new THREE.BoxGeometry(W - 0.3, 0.52, 1.85), 0, 0.85, -L * 0.36, -0.34),
    bakePart(new THREE.BoxGeometry(0.16, 0.58, L * 0.84), -W * 0.5 + 0.04, 0.86, 0),
    bakePart(new THREE.BoxGeometry(0.16, 0.58, L * 0.84), W * 0.5 - 0.04, 0.86, 0),
  ];
  const trim: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(W * 0.62, 0.18, 0.25), 0, 1.12, -L * 0.47),
    bakePart(new THREE.BoxGeometry(W * 0.72, 0.42, 0.22), 0, 1.02, L * 0.46),
  ];
  const hazard: THREE.BufferGeometry[] = [];
  const lamp: THREE.BufferGeometry[] = [];
  const thrust: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    hazard.push(bakePart(new THREE.BoxGeometry(0.05, 0.12, L * 0.52), s * (W * 0.5 + 0.05), 1.0, 0.2));
    lamp.push(bakePart(new THREE.BoxGeometry(0.32, 0.12, 0.06), s * 0.96, 1.02, -L * 0.47));
    thrust.push(bakePart(new THREE.CylinderGeometry(0.14, 0.12, 0.14, 10), s * 0.78, 1.02, L * 0.49, Math.PI / 2));
  }
  const turretDark = mergeGroup([
    bakePart(new THREE.CylinderGeometry(1.05, 1.2, 0.28, 12), 0, 0.14, 0),
    bakePart(new THREE.CylinderGeometry(0.34, 0.36, 0.22, 10), 0.52, 0.82, 0.35),
    bakePart(new THREE.BoxGeometry(0.65, 0.32, 0.75), -0.62, 0.56, 0.85),
  ]);
  const turretPlate = mergeGroup([
    bakePart(new THREE.BoxGeometry(2.15, 0.62, 2.35), 0, 0.48, 0.1),
    bakePart(new THREE.BoxGeometry(1.72, 0.48, 1.15), 0, 0.45, -1.18, -0.32),
  ]);
  const turretTrim = mergeGroup([
    bakePart(new THREE.BoxGeometry(2.26, 0.16, 1.6), 0, 0.52, 0.5),
    bakePart(new THREE.BoxGeometry(0.55, 0.4, 0.5), 0, 0.45, -1.45),
  ]);
  // 120mm cannon with bore evacuator and muzzle brake.
  const barrelDark = mergeGroup([
    bakePart(new THREE.CylinderGeometry(0.11, 0.13, 3.6, 12), 0, 0, -1.8, Math.PI / 2),
    bakePart(new THREE.CylinderGeometry(0.17, 0.17, 0.68, 12), 0, 0, -1.7, Math.PI / 2),
    bakePart(new THREE.BoxGeometry(0.32, 0.28, 0.42), 0, 0, -3.55),
  ]);
  return {
    hull: {
      dark: mergeGroup(dark),
      plate: mergeGroup(plate),
      trim: mergeGroup(trim),
      hazard: mergeGroup(hazard),
      lamp: mergeGroup(lamp),
      thrust: mergeGroup(thrust),
    },
    turretDark,
    turretPlate,
    turretTrim,
    barrelDark,
  };
}

function buildKestrelGeos(): KestrelGeos {
  const dark: THREE.BufferGeometry[] = [
    // Landing skids seated flush at y = 0
    bakePart(new THREE.BoxGeometry(0.16, 0.12, 3.8), -1.15, 0.06, 0.1),
    bakePart(new THREE.BoxGeometry(0.16, 0.12, 3.8), 1.15, 0.06, 0.1),
    bakePart(new THREE.BoxGeometry(0.1, 0.45, 0.1), -1.15, 0.32, -0.8, 0, 0, 0.2),
    bakePart(new THREE.BoxGeometry(0.1, 0.45, 0.1), 1.15, 0.32, -0.8, 0, 0, -0.2),
    bakePart(new THREE.BoxGeometry(0.1, 0.45, 0.1), -1.15, 0.32, 1.0, 0, 0, 0.2),
    bakePart(new THREE.BoxGeometry(0.1, 0.45, 0.1), 1.15, 0.32, 1.0, 0, 0, -0.2),
    // Twin chin flak cannons
    bakePart(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), -0.35, 0.62, -2.9, Math.PI / 2),
    bakePart(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), 0.35, 0.62, -2.9, Math.PI / 2),
    // Ducted fan rings
    bakePart(new THREE.TorusGeometry(0.88, 0.14, 8, 20), -2.05, 1.48, -0.15, Math.PI / 2),
    bakePart(new THREE.TorusGeometry(0.88, 0.14, 8, 20), 2.05, 1.48, -0.15, Math.PI / 2),
    // Rear tail boom
    bakePart(new THREE.BoxGeometry(0.48, 0.42, 2.5), 0, 1.38, 2.15),
  ];
  const plate: THREE.BufferGeometry[] = [
    // Forward gunship fuselage + side sponsons + tail stabilizer
    bakePart(new THREE.BoxGeometry(1.78, 0.92, 4.1), 0, 1.05, -0.25),
    bakePart(new THREE.BoxGeometry(1.3, 0.56, 1.45), 0, 0.94, -2.4, -0.32),
    bakePart(new THREE.BoxGeometry(3.8, 0.2, 1.05), 0, 1.46, -0.15),
    bakePart(new THREE.BoxGeometry(2.1, 0.12, 0.72), 0, 1.56, 3.05),
  ];
  const trim: THREE.BufferGeometry[] = [
    // Vertical tail fins + engine cowlings
    bakePart(new THREE.BoxGeometry(0.14, 0.85, 0.85), -0.95, 1.85, 3.0, -0.22),
    bakePart(new THREE.BoxGeometry(0.14, 0.85, 0.85), 0.95, 1.85, 3.0, -0.22),
    bakePart(new THREE.BoxGeometry(0.44, 0.55, 2.1), -0.98, 0.88, 0.3),
    bakePart(new THREE.BoxGeometry(0.44, 0.55, 2.1), 0.98, 0.88, 0.3),
  ];
  const hazard: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(0.06, 0.14, 1.8), -0.92, 1.15, -0.3),
    bakePart(new THREE.BoxGeometry(0.06, 0.14, 1.8), 0.92, 1.15, -0.3),
  ];
  const lamp: THREE.BufferGeometry[] = [
    bakePart(new THREE.BoxGeometry(0.32, 0.1, 0.08), -0.58, 0.84, -2.95),
    bakePart(new THREE.BoxGeometry(0.32, 0.1, 0.08), 0.58, 0.84, -2.95),
  ];
  const thrust: THREE.BufferGeometry[] = [
    bakePart(new THREE.CylinderGeometry(0.18, 0.14, 0.12, 10), -0.98, 0.88, 1.42, Math.PI / 2),
    bakePart(new THREE.CylinderGeometry(0.18, 0.14, 0.12, 10), 0.98, 0.88, 1.42, Math.PI / 2),
    bakePart(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12), -2.05, 1.38, -0.15),
    bakePart(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12), 2.05, 1.38, -0.15),
  ];
  const canopy = bakePart(new THREE.BoxGeometry(1.18, 0.52, 1.75), 0, 1.54, -1.55, -0.26);
  const rotor = mergeGroup([
    bakePart(new THREE.BoxGeometry(1.52, 0.03, 0.18), 0, 0, 0),
    bakePart(new THREE.BoxGeometry(0.18, 0.03, 1.52), 0, 0, 0),
  ]);
  const strobe = mergeGroup([
    bakePart(new THREE.SphereGeometry(0.09, 8, 6), -2.96, 1.5, -0.15),
    bakePart(new THREE.SphereGeometry(0.09, 8, 6), 2.96, 1.5, -0.15),
  ]);
  return {
    hull: {
      dark: mergeGroup(dark),
      plate: mergeGroup(plate),
      trim: mergeGroup(trim),
      hazard: mergeGroup(hazard),
      lamp: mergeGroup(lamp),
      thrust: mergeGroup(thrust),
    },
    canopy,
    rotor,
    strobe,
  };
}

export class VehicleFx {
  readonly group = new THREE.Group();
  private states = new Map<number, VehicleState>();
  private alive = new Set<number>();
  private pools = new Map<string, InstancedPool>();
  private bikeGeos: MergedSet | null = null;
  private hammerGeos: MergedSet | null = null;
  private apcGeos: ApcGeos | null = null;
  private tankGeos: TankGeos | null = null;
  private kestrelGeos: KestrelGeos | null = null;
  private dark = new THREE.MeshStandardMaterial({ color: 0x24272c, metalness: 0.72, roughness: 0.36 });
  private seat = new THREE.MeshStandardMaterial({ color: 0x15161a, metalness: 0.1, roughness: 0.85 });
  private hazard = new THREE.MeshStandardMaterial({
    color: 0xd9a400,
    emissive: 0x6b4700,
    emissiveIntensity: 0.45,
    metalness: 0.35,
    roughness: 0.28,
  });
  private lamp = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff1d0, emissiveIntensity: 3 });
  private plateMat: THREE.MeshStandardNodeMaterial;
  private trimMat: THREE.MeshStandardNodeMaterial;
  private glowMat: THREE.MeshStandardNodeMaterial;
  private plumeMat: THREE.MeshBasicNodeMaterial;
  private canopyMat = new THREE.MeshStandardMaterial({ color: 0x0d1b28, metalness: 0.92, roughness: 0.14 });
  private plumeGeo: THREE.ConeGeometry;
  private brakeGeo = new THREE.BoxGeometry(0.56, 0.08, 0.05);
  private readonly tmpCol = new THREE.Color();
  private readonly tmpRoot = new THREE.Matrix4();
  private readonly tmpTilt = new THREE.Matrix4();
  private readonly tmpHull = new THREE.Matrix4();
  private readonly tmpSub = new THREE.Matrix4();
  private readonly tmpLocal = new THREE.Matrix4();
  private readonly tmpTurret = new THREE.Matrix4();
  private readonly tmpBarrel = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  private prewarmProxies: { mesh: THREE.InstancedMesh; geo: THREE.BufferGeometry; ownsGeo: boolean }[] = [];

  constructor(private scene: THREE.Scene) {
    this.group.name = 'tether-vehicles';
    this.scene.add(this.group);
    this.plateMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, metalness: 0.48, roughness: 0.44 });
    this.plateMat.colorNode = attribute('aInstColor', 'vec3');
    this.trimMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, metalness: 0.52, roughness: 0.48 });
    this.trimMat.colorNode = attribute('aInstColor', 'vec3');
    this.glowMat = new THREE.MeshStandardNodeMaterial({ color: 0x111111 });
    this.glowMat.emissiveNode = attribute('aInstGlow', 'vec3');
    this.plumeMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.plumeMat.colorNode = attribute('aInstGlow', 'vec3');
    this.plumeMat.opacityNode = float(0.5);
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [this.dark, this.hazard, this.plateMat, this.trimMat]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.017;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    this.plumeGeo = new THREE.ConeGeometry(0.14, 1.0, 10, 1, true);
    this.plumeGeo.rotateX(Math.PI / 2);
    this.plumeGeo.translate(0, 0, 0.5);
  }

  private createPool(
    key: string,
    baseGeo: THREE.BufferGeometry,
    mat: THREE.Material,
    cap: number,
    castShadow: boolean,
    mode: 'none' | 'color' | 'glow',
  ): InstancedPool {
    const ownsGeo = mode !== 'none';
    const geo = ownsGeo ? baseGeo.clone() : baseGeo;
    let colorAttr: THREE.InstancedBufferAttribute | undefined;
    let glowAttr: THREE.InstancedBufferAttribute | undefined;
    if (mode === 'color') {
      colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      geo.setAttribute('aInstColor', colorAttr);
    } else if (mode === 'glow') {
      glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      geo.setAttribute('aInstGlow', glowAttr);
    }
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.name = `veh_${key}`;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = mode !== 'glow' && mat !== this.plumeMat;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    const pool: InstancedPool = { mesh, geo, cap, used: 0, colorAttr, glowAttr, ownsGeo };
    this.pools.set(key, pool);
    return pool;
  }

  private push(
    key: string,
    baseGeo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrix: THREE.Matrix4,
    castShadow: boolean,
    mode: 'none' | 'color' | 'glow' = 'none',
    hex = 0xffffff,
    mul = 1,
    initCap = 12,
  ): void {
    let pool = this.pools.get(key);
    if (!pool) pool = this.createPool(key, baseGeo, mat, initCap, castShadow, mode);
    if (pool.used >= pool.cap) {
      const nextCap = pool.cap * 2;
      const oldMesh = pool.mesh;
      const oldGeo = pool.geo;
      const oldCol = pool.colorAttr?.array as Float32Array | undefined;
      const oldGlow = pool.glowAttr?.array as Float32Array | undefined;
      const next = this.createPool(key, baseGeo, mat, nextCap, castShadow, mode);
      next.mesh.instanceMatrix.array.set(oldMesh.instanceMatrix.array);
      if (oldCol && next.colorAttr) next.colorAttr.array.set(oldCol);
      if (oldGlow && next.glowAttr) next.glowAttr.array.set(oldGlow);
      next.used = pool.used;
      oldMesh.removeFromParent();
      oldMesh.dispose();
      if (pool.ownsGeo) oldGeo.dispose();
      pool = next;
    }
    const i = pool.used++;
    pool.mesh.setMatrixAt(i, matrix);
    if (pool.colorAttr) {
      this.tmpCol.setHex(hex).multiplyScalar(mul);
      pool.colorAttr.setXYZ(i, this.tmpCol.r, this.tmpCol.g, this.tmpCol.b);
    }
    if (pool.glowAttr) {
      this.tmpCol.setHex(hex).multiplyScalar(mul);
      pool.glowAttr.setXYZ(i, this.tmpCol.r, this.tmpCol.g, this.tmpCol.b);
    }
  }

  clear(): void {
    this.states.clear();
    for (const p of this.pools.values()) {
      p.used = 0;
      p.mesh.count = 0;
      p.mesh.visible = false;
    }
  }

  /** Shared vehicle materials (plain fallback list). */
  getPrewarmMaterials(): readonly THREE.Material[] {
    return [this.dark, this.seat, this.hazard, this.lamp, this.plateMat, this.trimMat, this.glowMat, this.canopyMat];
  }

  /**
   * InstancedMesh proxies matching the exact attribute layouts (`aInstColor` / `aInstGlow`) and
   * shadow flags of live vehicle pools so boot prewarm compiles every vehicle pipeline (zero mid-match stalls).
   */
  getPrewarmMeshes(unitBox: THREE.BufferGeometry): THREE.Object3D[] {
    if (!this.prewarmProxies.length) {
      const addProxy = (mat: THREE.Material, castShadow: boolean, mode: 'none' | 'color' | 'glow') => {
        const ownsGeo = mode !== 'none';
        const geo = ownsGeo ? unitBox.clone() : unitBox;
        if (mode === 'color') geo.setAttribute('aInstColor', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3));
        else if (mode === 'glow') geo.setAttribute('aInstGlow', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3));
        const mesh = new THREE.InstancedMesh(geo, mat, 1);
        mesh.position.set(0, -50, 0);
        mesh.scale.setScalar(0.01);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = mode !== 'glow' && mat !== this.plumeMat;
        mesh.frustumCulled = false;
        mesh.name = `veh_prewarm_${mat.type}_${mode}`;
        this.prewarmProxies.push({ mesh, geo, ownsGeo });
      };
      addProxy(this.dark, true, 'none');
      addProxy(this.dark, false, 'none');
      addProxy(this.seat, true, 'none');
      addProxy(this.seat, false, 'none');
      addProxy(this.hazard, false, 'none');
      addProxy(this.lamp, false, 'none');
      addProxy(this.canopyMat, false, 'none');
      addProxy(this.plateMat, true, 'color');
      addProxy(this.trimMat, true, 'color');
      addProxy(this.glowMat, false, 'glow');
      addProxy(this.plumeMat, false, 'glow');
    }
    return this.prewarmProxies.map((p) => p.mesh);
  }

  /** Dispose shared vehicle geometries, instanced pools, and materials. */
  dispose(): void {
    this.clear();
    for (const pr of this.prewarmProxies) {
      pr.mesh.removeFromParent();
      pr.mesh.dispose();
      if (pr.ownsGeo) pr.geo.dispose();
    }
    this.prewarmProxies = [];
    for (const p of this.pools.values()) {
      p.mesh.removeFromParent();
      p.mesh.dispose();
      if (p.ownsGeo) p.geo.dispose();
    }
    this.pools.clear();
    this.group.removeFromParent();
    const sets = [this.bikeGeos, this.hammerGeos].filter((s): s is MergedSet => s !== null);
    for (const s of sets) {
      s.dark.dispose();
      s.plate.dispose();
      s.trim.dispose();
      s.seat?.dispose();
      s.hazard.dispose();
      s.lamp.dispose();
      s.thrust.dispose();
    }
    if (this.apcGeos) {
      const h = this.apcGeos.hull;
      h.dark.dispose();
      h.plate.dispose();
      h.trim.dispose();
      h.hazard.dispose();
      h.lamp.dispose();
      h.thrust.dispose();
      this.apcGeos.beacon.dispose();
      this.apcGeos.leg.dispose();
      this.apcGeos.wheelTire.dispose();
      this.apcGeos.wheelHub.dispose();
      this.apcGeos.turretDark.dispose();
      this.apcGeos.turretTrim.dispose();
      this.apcGeos.barrelDark.dispose();
    }
    if (this.tankGeos) {
      const h = this.tankGeos.hull;
      h.dark.dispose();
      h.plate.dispose();
      h.trim.dispose();
      h.hazard.dispose();
      h.lamp.dispose();
      h.thrust.dispose();
      this.tankGeos.turretDark.dispose();
      this.tankGeos.turretPlate.dispose();
      this.tankGeos.turretTrim.dispose();
      this.tankGeos.barrelDark.dispose();
    }
    if (this.kestrelGeos) {
      const h = this.kestrelGeos.hull;
      h.dark.dispose();
      h.plate.dispose();
      h.trim.dispose();
      h.hazard.dispose();
      h.lamp.dispose();
      h.thrust.dispose();
      this.kestrelGeos.canopy.dispose();
      this.kestrelGeos.rotor.dispose();
      this.kestrelGeos.strobe.dispose();
    }
    this.bikeGeos = this.hammerGeos = this.apcGeos = this.tankGeos = this.kestrelGeos = null;
    this.plumeGeo.dispose();
    this.brakeGeo.dispose();
    this.dark.dispose();
    this.seat.dispose();
    this.hazard.dispose();
    this.lamp.dispose();
    this.plateMat.dispose();
    this.trimMat.dispose();
    this.glowMat.dispose();
    this.plumeMat.dispose();
    this.canopyMat.dispose();
  }

  /** Active live vehicle count (for diagnostics & tests). */
  get activeCount(): number {
    return this.states.size;
  }

  /** World-space bounds of the active instanced pools matching `kind` (for tests). */
  *roots(): Iterable<THREE.Object3D> {
    for (const p of this.pools.values()) {
      if (p.used > 0) yield p.mesh;
    }
  }

  /** Smoothed pose of a vehicle between ticks (for the chase camera too). */
  pose(v: Vehicle, alpha: number): { x: number; y: number; z: number; yaw: number } {
    return {
      x: lerp(v.prevPos.x, v.pos.x, alpha),
      y: lerp(v.prevPos.y, v.pos.y, alpha),
      z: lerp(v.prevPos.z, v.pos.z, alpha),
      yaw: v.prevYaw + wrapA(v.yaw - v.prevYaw) * alpha,
    };
  }

  private pushHull(kind: string, hull: MergedSet, mat: THREE.Matrix4, plateHex: number, trimHex: number, lightHex: number, thrustInt: number): void {
    this.push(`${kind}_dark`, hull.dark, this.dark, mat, true);
    this.push(`${kind}_plate`, hull.plate, this.plateMat, mat, true, 'color', plateHex);
    this.push(`${kind}_trim`, hull.trim, this.trimMat, mat, true, 'color', trimHex);
    if (hull.seat) this.push(`${kind}_seat`, hull.seat, this.seat, mat, false);
    this.push(`${kind}_hazard`, hull.hazard, this.hazard, mat, false);
    this.push(`${kind}_lamp`, hull.lamp, this.lamp, mat, false);
    this.push(`${kind}_thrust`, hull.thrust, this.glowMat, mat, false, 'glow', lightHex, thrustInt);
  }

  /** `dust(pos, vel)`: kick up a dust puff (the renderer's particles). */
  update(world: World, alpha: number, time: number, dust: (x: number, y: number, z: number, vx: number, vz: number) => void): void {
    for (const p of this.pools.values()) p.used = 0;
    const alive = this.alive;
    alive.clear();
    const one = this.one;

    for (const v of world.vehicles) {
      alive.add(v.id);
      let st = this.states.get(v.id);
      if (!st) {
        st = { team: v.team, phase: Math.random() * 10, legT: v.deployed ? 1 : 0, recoil: 0, wheelAngle: 0, rotorAngle: 0 };
        this.states.set(v.id, st);
      }
      st.team = v.team;
      const tc = TEAM_COLORS[v.team];
      const plateHex = tc ? tc.plate : 0x8a8a86;
      const trimHex = tc ? tc.trim : 0x4a4a48;
      const lightHex = tc ? tc.light : 0xffb060;

      const p = this.pose(v, alpha);
      const bob = v.kind === 'bike' || v.kind === 'hammer'
        ? Math.sin(time * 2.2 + st.phase) * 0.04 * (v.driver >= 0 ? 1 : 0.6)
        : v.kind === 'kestrel' && !v.onGround
          ? Math.sin(time * 2.8 + st.phase) * 0.08
          : 0;
      this.tmpPos.set(p.x, p.y + rideHeight(v) + bob, p.z);
      this.tmpEuler.set(0, p.yaw, 0, 'XYZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpRoot.compose(this.tmpPos, this.tmpQuat, one);
      this.tmpPos.set(0, 0, 0);
      this.tmpEuler.set(v.pitch, 0, v.roll, 'XYZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpTilt.compose(this.tmpPos, this.tmpQuat, one);
      this.tmpHull.multiplyMatrices(this.tmpRoot, this.tmpTilt);

      const sp = Math.hypot(v.vel.x, v.vel.z);
      const thrustInt = (v.driver >= 0 ? 1.4 : 0.5) + Math.max(0, v.throttle) * 2.2 + Math.sin(time * 30 + st.phase) * 0.25;
      const thrustScale = v.driver >= 0 ? 0.35 + Math.max(0, v.throttle) * 1.15 + Math.min(0.6, sp / 25) : 0.08;
      const braking = v.driver >= 0 && v.throttle < -0.05;
      const brakeInt = braking ? 3.2 : v.driver >= 0 ? 0.9 : 0.15;

      const pushPlume = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
        if (thrustScale <= 0.12) return;
        this.tmpPos.set(x, y, z);
        this.tmpQuat.identity();
        this.tmpScale.set(
          (0.85 + Math.sin(time * 42 + st.phase) * 0.12) * sx,
          (0.85 + Math.cos(time * 38) * 0.12) * sy,
          thrustScale * sz,
        );
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.tmpSub.multiplyMatrices(this.tmpHull, this.tmpLocal);
        this.push('plumes', this.plumeGeo, this.plumeMat, this.tmpSub, false, 'glow', lightHex, 1, 32);
      };
      const pushBrake = (x: number, y: number, z: number, sx = 1, sy = 1) => {
        this.tmpPos.set(x, y, z);
        this.tmpQuat.identity();
        this.tmpScale.set(sx, sy, 1);
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.tmpSub.multiplyMatrices(this.tmpHull, this.tmpLocal);
        this.push('brakes', this.brakeGeo, this.glowMat, this.tmpSub, false, 'glow', 0xff2b2b, brakeInt, 16);
      };

      if (v.kind === 'apc') {
        const T = tuningOf(v);
        const L = T.length;
        const W = T.width;
        const g = T.gun!;
        const geos = (this.apcGeos ??= buildApcGeos());
        this.pushHull('apc', geos.hull, this.tmpHull, plateHex, trimHex, lightHex, thrustInt * 0.85);
        st.legT += ((v.deployed ? 1 : 0) - st.legT) * 0.08;
        const beaconInt = v.deployed ? 1.5 + Math.sin(time * 6) * 1.4 : 0.15;
        this.push('apc_beacon', geos.beacon, this.glowMat, this.tmpHull, false, 'glow', 0xffffff, beaconInt, 8);
        const f = -Math.sin(v.yaw) * v.vel.x - Math.cos(v.yaw) * v.vel.z;
        st.wheelAngle -= (f / 0.55) * (1 / 60);
        this.tmpEuler.set(st.wheelAngle, 0, 0, 'XYZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        for (const s of [-1, 1]) {
          for (const z of [-L * 0.34, 0, L * 0.34]) {
            this.tmpPos.set(s * (W / 2 - 0.25), 0.55, z);
            this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
            this.tmpSub.multiplyMatrices(this.tmpHull, this.tmpLocal);
            this.push('apc_tire', geos.wheelTire, this.seat, this.tmpSub, true, 'none', 0, 1, 48);
            this.push('apc_hub', geos.wheelHub, this.dark, this.tmpSub, false, 'none', 0, 1, 48);
          }
          for (const z of [-L * 0.45, L * 0.45]) {
            this.tmpPos.set(s * (W / 2 - 0.1), 0.55 - st.legT * 0.5, z);
            this.tmpQuat.identity();
            this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
            this.tmpSub.multiplyMatrices(this.tmpHull, this.tmpLocal);
            this.push('apc_leg', geos.leg, this.hazard, this.tmpSub, false, 'none', 0, 1, 32);
          }
        }
        this.tmpPos.set(0, 1.8, g.seatBack);
        this.tmpEuler.set(0, wrapA(v.gunYaw - p.yaw), 0, 'XYZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
        this.tmpTurret.multiplyMatrices(this.tmpHull, this.tmpLocal);
        this.push('apc_turret_dark', geos.turretDark, this.dark, this.tmpTurret, true);
        this.push('apc_turret_trim', geos.turretTrim, this.trimMat, this.tmpTurret, true, 'color', trimHex);
        st.recoil = Math.max(0, st.recoil - 0.06);
        this.tmpPos.set(0, 0.42, -0.45 + st.recoil * 0.25);
        this.tmpEuler.set(v.gunPitch, 0, 0, 'XYZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
        this.tmpBarrel.multiplyMatrices(this.tmpTurret, this.tmpLocal);
        this.push('apc_barrel', geos.barrelDark, this.dark, this.tmpBarrel, true);
        for (const s of [-1, 1]) pushPlume(s * 0.95, 1.55, L * 0.49, 0.7, 0.7, 0.35);
        pushBrake(0, 1.15, L * 0.46, 1.8, 1.4);
      } else if (v.kind === 'tank') {
        const L = tuningOf(v).length;
        const geos = (this.tankGeos ??= buildTankGeos());
        this.pushHull('tank', geos.hull, this.tmpHull, plateHex, trimHex, lightHex, thrustInt * 0.75);
        const yawAim = v.driver >= 0 && v.gunner < 0 ? p.yaw : v.gunYaw;
        this.tmpPos.set(0, 1.32, 0.2);
        this.tmpEuler.set(0, wrapA(yawAim - p.yaw), 0, 'XYZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
        this.tmpTurret.multiplyMatrices(this.tmpHull, this.tmpLocal);
        this.push('tank_turret_dark', geos.turretDark, this.dark, this.tmpTurret, true);
        this.push('tank_turret_plate', geos.turretPlate, this.plateMat, this.tmpTurret, true, 'color', plateHex);
        this.push('tank_turret_trim', geos.turretTrim, this.trimMat, this.tmpTurret, true, 'color', trimHex);
        st.recoil = Math.max(0, st.recoil - 0.06);
        this.tmpPos.set(0, 0.45, -1.35 + st.recoil * 0.55);
        this.tmpEuler.set(v.gunPitch, 0, 0, 'XYZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
        this.tmpBarrel.multiplyMatrices(this.tmpTurret, this.tmpLocal);
        this.push('tank_barrel', geos.barrelDark, this.dark, this.tmpBarrel, true);
        for (const s of [-1, 1]) pushPlume(s * 0.78, 1.02, L * 0.51, 0.75, 0.75, 0.35);
        pushBrake(0, 1.02, L * 0.48, 2.2, 1.3);
      } else if (v.kind === 'kestrel') {
        const geos = (this.kestrelGeos ??= buildKestrelGeos());
        this.pushHull('kestrel', geos.hull, this.tmpHull, plateHex, trimHex, lightHex, thrustInt);
        this.push('kestrel_canopy', geos.canopy, this.canopyMat, this.tmpHull, false);
        const strobeInt = Math.sin(time * 8 + st.phase) > 0.72 ? 3.2 : 0.3;
        this.push('kestrel_strobe', geos.strobe, this.glowMat, this.tmpHull, false, 'glow', 0xff4040, strobeInt);
        st.rotorAngle += v.driver >= 0 || !v.onGround ? 0.55 : 0.04;
        for (const [i, s] of [-1, 1].entries()) {
          this.tmpPos.set(s * 2.05, 1.48, -0.15);
          this.tmpEuler.set(0, (i === 0 ? 1 : -1) * st.rotorAngle, 0, 'XYZ');
          this.tmpQuat.setFromEuler(this.tmpEuler);
          this.tmpLocal.compose(this.tmpPos, this.tmpQuat, one);
          this.tmpSub.multiplyMatrices(this.tmpHull, this.tmpLocal);
          this.push('kestrel_rotor', geos.rotor, this.dark, this.tmpSub, false, 'none', 0, 1, 16);
          pushPlume(s * 0.98, 0.88, 1.48, 0.95, 0.95, 0.7);
        }
        pushBrake(0, 1.38, 3.4, 0.9, 1.0);
      } else {
        const geos = v.kind === 'hammer' ? (this.hammerGeos ??= buildHammerGeos()) : (this.bikeGeos ??= buildBikeGeos());
        this.pushHull(v.kind, geos, this.tmpHull, plateHex, trimHex, lightHex, thrustInt);
        const rearZ = v.kind === 'hammer' ? 1.7 : VEHICLES.bike.length * 0.46;
        const spreadX = v.kind === 'hammer' ? 0.74 : 0.48;
        const pY = v.kind === 'hammer' ? 0.23 : 0.12;
        for (const s of [-1, 1]) pushPlume(s * spreadX, pY, rearZ, 1, 1, 1);
        pushBrake(0, v.kind === 'hammer' ? 0.5 : 0.36, rearZ - 0.1, 1, 1);
      }

      // Dust off the ground at speed.
      if (v.onGround && sp > 4 && Math.random() < Math.min(0.9, sp / 25)) {
        dust(p.x + (Math.random() - 0.5) * 0.8, p.y + 0.1, p.z + (Math.random() - 0.5) * 0.8, -v.vel.x * 0.15, -v.vel.z * 0.15);
      }
    }
    for (const id of this.states.keys()) if (!alive.has(id)) this.states.delete(id);
    for (const p of this.pools.values()) {
      p.mesh.count = p.used;
      p.mesh.visible = p.used > 0;
      if (p.used > 0) {
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.colorAttr) p.colorAttr.needsUpdate = true;
        if (p.glowAttr) p.glowAttr.needsUpdate = true;
      }
    }
  }

  /** The gun just fired (vehicleShot): kick the barrel back. */
  recoil(id: number): void {
    const st = this.states.get(id);
    if (st) st.recoil = 1;
  }
}
