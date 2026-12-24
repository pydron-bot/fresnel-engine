// Vehicle visuals (vehicles.ts): the Runner hover bike and the Bastion APC
// (six wheels, a sloped armoured hull, a roof turret that follows the gunner's
// aim; deployed, stabiliser legs drop and a beacon pulses). Procedural three.js
// (no GLB yet): hull and side pods in the side's colours, a seat and bars,
// thruster pads underneath that glow with the throttle, a headlight. It floats
// and bobs a little, noses to the ground and leans into turns. The renderer
// calls `update` once per drawn frame; wrecks are drawn from the `explode`
// event (kind 'wreck') in render.ts.

import * as THREE from 'three/webgpu';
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

interface BikeView {
  root: THREE.Group;
  /** Pitch and roll (inside the yaw). */
  tilt: THREE.Group;
  plate: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  thrust: THREE.MeshStandardMaterial;
  plumeMat: THREE.MeshBasicMaterial;
  plumes: THREE.Mesh[];
  brakeMat: THREE.MeshStandardMaterial;
  team: number;
  phase: number;
  /** Bastion / Anvil: the turret (yaw) and gun (pitch), stabiliser legs, beacon, wheels. */
  turret?: THREE.Group;
  barrel?: THREE.Group;
  legs?: THREE.Object3D[];
  beacon?: THREE.MeshStandardMaterial;
  wheels?: THREE.Object3D[];
  legT?: number;
  recoil?: number;
  barrelBaseZ?: number;
  /** Kestrel VTOL: spinning lift-fan discs and wingtip navigation strobes. */
  rotors?: THREE.Object3D[];
  strobe?: THREE.MeshStandardMaterial;
  canopy?: THREE.MeshStandardMaterial;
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
  private views = new Map<number, BikeView>();
  private alive = new Set<number>();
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
  private plumeGeo: THREE.ConeGeometry;
  private brakeGeo = new THREE.BoxGeometry(0.56, 0.08, 0.05);

  constructor(private scene: THREE.Scene) {
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [this.dark, this.hazard]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.015;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    this.plumeGeo = new THREE.ConeGeometry(0.14, 1.0, 10, 1, true);
    this.plumeGeo.rotateX(Math.PI / 2);
    this.plumeGeo.translate(0, 0, 0.5);
  }

  private disposeView(v: BikeView): void {
    this.scene.remove(v.root);
    v.plate.dispose();
    v.trim.dispose();
    v.thrust.dispose();
    v.plumeMat.dispose();
    v.brakeMat.dispose();
    v.beacon?.dispose();
    v.strobe?.dispose();
    v.canopy?.dispose();
  }

  clear(): void {
    for (const v of this.views.values()) this.disposeView(v);
    this.views.clear();
  }

  /** Shared vehicle materials so the renderer can prewarm them at boot. */
  getPrewarmMaterials(): readonly THREE.Material[] {
    return [this.dark, this.seat, this.hazard, this.lamp];
  }

  /** Dispose shared vehicle geometries and materials. */
  dispose(): void {
    this.clear();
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
  }

  /** Every bike's scene root (the renderer's motion blur gives them their own motion). */
  *roots(): Iterable<THREE.Object3D> {
    for (const v of this.views.values()) yield v.root;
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

  /** `dust(pos, vel)`: kick up a dust puff (the renderer's particles). */
  update(world: World, alpha: number, time: number, dust: (x: number, y: number, z: number, vx: number, vz: number) => void): void {
    const alive = this.alive;
    alive.clear();
    for (const v of world.vehicles) {
      alive.add(v.id);
      let view = this.views.get(v.id);
      if (!view) {
        view = this.build(v);
        this.views.set(v.id, view);
        this.scene.add(view.root);
      }
      if (view.team !== v.team) this.paint(view, v.team);
      const p = this.pose(v, alpha);
      const bob = v.kind === 'bike' || v.kind === 'hammer'
        ? Math.sin(time * 2.2 + view.phase) * 0.04 * (v.driver >= 0 ? 1 : 0.6)
        : v.kind === 'kestrel' && !v.onGround
          ? Math.sin(time * 2.8 + view.phase) * 0.08
          : 0;
      view.root.position.set(p.x, p.y + rideHeight(v) + bob, p.z);
      view.root.rotation.y = p.yaw;
      view.tilt.rotation.set(v.pitch, 0, v.roll, 'XYZ');
      const sp = Math.hypot(v.vel.x, v.vel.z);
      if (view.turret && view.barrel) {
        const yawAim = v.kind === 'tank' && v.driver >= 0 && v.gunner < 0 ? p.yaw : v.gunYaw;
        view.turret.rotation.y = wrapA(yawAim - p.yaw);
        view.barrel.rotation.x = v.gunPitch;
        view.recoil = Math.max(0, (view.recoil ?? 0) - 0.06);
        view.barrel.position.z = (view.barrelBaseZ ?? -0.45) + (view.recoil ?? 0) * (v.kind === 'tank' ? 0.55 : 0.25);
        if (view.wheels?.length) {
          // Wheels turn with the ground speed (forward or back).
          const f = -Math.sin(v.yaw) * v.vel.x - Math.cos(v.yaw) * v.vel.z;
          for (const wl of view.wheels) wl.rotation.x -= (f / 0.55) * (1 / 60);
        }
        if (view.legs?.length && view.beacon) {
          // Legs ease down when deployed; the beacon pulses.
          view.legT = (view.legT ?? 0) + ((v.deployed ? 1 : 0) - (view.legT ?? 0)) * 0.08;
          for (const l of view.legs) l.position.y = 0.55 - view.legT * 0.5;
          view.beacon.emissiveIntensity = v.deployed ? 1.5 + Math.sin(time * 6) * 1.4 : 0.15;
        }
      }
      if (view.rotors?.length) {
        const spin = v.driver >= 0 || !v.onGround ? 0.55 : 0.04;
        for (let i = 0; i < view.rotors.length; i++) view.rotors[i].rotation.y += (i === 0 ? 1 : -1) * spin;
      }
      if (view.strobe) {
        view.strobe.emissiveIntensity = Math.sin(time * 8 + view.phase) > 0.72 ? 3.2 : 0.3;
      }
      view.thrust.emissiveIntensity = (v.driver >= 0 ? 1.4 : 0.5) + Math.max(0, v.throttle) * 2.2 + Math.sin(time * 30 + view.phase) * 0.25;
      const thrustScale = v.driver >= 0 ? 0.35 + Math.max(0, v.throttle) * 1.15 + Math.min(0.6, sp / 25) : 0.08;
      for (const pl of view.plumes) {
        pl.visible = thrustScale > 0.12;
        pl.scale.set(0.85 + Math.sin(time * 42 + view.phase) * 0.12, 0.85 + Math.cos(time * 38) * 0.12, thrustScale);
      }
      const braking = v.driver >= 0 && v.throttle < -0.05;
      view.brakeMat.emissiveIntensity = braking ? 3.2 : v.driver >= 0 ? 0.9 : 0.15;
      // Dust off the ground at speed.
      if (v.onGround && sp > 4 && Math.random() < Math.min(0.9, sp / 25)) {
        dust(p.x + (Math.random() - 0.5) * 0.8, p.y + 0.1, p.z + (Math.random() - 0.5) * 0.8, -v.vel.x * 0.15, -v.vel.z * 0.15);
      }
    }
    for (const [id, view] of this.views) {
      if (alive.has(id)) continue;
      this.disposeView(view);
      this.views.delete(id);
    }
  }

  /** The gun just fired (vehicleShot): kick the barrel back. */
  recoil(id: number): void {
    const view = this.views.get(id);
    if (view) view.recoil = 1;
  }

  private paint(view: BikeView, team: number): void {
    const c = TEAM_COLORS[team];
    view.plate.color.setHex(c ? c.plate : 0x8a8a86);
    view.trim.color.setHex(c ? c.trim : 0x4a4a48);
    view.thrust.emissive.setHex(c ? c.light : 0xffb060);
    view.plumeMat.color.setHex(c ? c.light : 0xffb060);
    view.team = team;
  }

  private mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private build(v: Vehicle): BikeView {
    if (v.kind === 'apc') return this.buildApc(v);
    if (v.kind === 'tank') return this.buildTank(v);
    if (v.kind === 'kestrel') return this.buildKestrel(v);
    const geos = v.kind === 'hammer' ? (this.hammerGeos ??= buildHammerGeos()) : (this.bikeGeos ??= buildBikeGeos());
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    const plate = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.48, roughness: 0.42 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.52, roughness: 0.48 });
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [plate, trim]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.016;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    const thrust = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.5 });
    const plumeMat = new THREE.MeshBasicMaterial({ color: 0x70d0ff, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0x200808, emissive: 0xff2b2b, emissiveIntensity: 0.9 });
    this.mesh(tilt, geos.dark, this.dark);
    this.mesh(tilt, geos.plate, plate);
    this.mesh(tilt, geos.trim, trim);
    this.mesh(tilt, geos.seat!, this.seat, false);
    this.mesh(tilt, geos.hazard, this.hazard, false);
    this.mesh(tilt, geos.lamp, this.lamp, false);
    this.mesh(tilt, geos.thrust, thrust, false);
    const plumes: THREE.Mesh[] = [];
    const rearZ = v.kind === 'hammer' ? 1.7 : VEHICLES.bike.length * 0.46;
    const spreadX = v.kind === 'hammer' ? 0.74 : 0.48;
    const pY = v.kind === 'hammer' ? 0.23 : 0.12;
    for (const s of [-1, 1]) {
      const pl = new THREE.Mesh(this.plumeGeo, plumeMat);
      pl.position.set(s * spreadX, pY, rearZ);
      tilt.add(pl);
      plumes.push(pl);
    }
    const brake = new THREE.Mesh(this.brakeGeo, brakeMat);
    brake.position.set(0, v.kind === 'hammer' ? 0.5 : 0.36, rearZ - 0.1);
    tilt.add(brake);
    const view: BikeView = { root, tilt, plate, trim, thrust, plumeMat, plumes, brakeMat, team: -2, phase: Math.random() * 10 };
    this.paint(view, v.team);
    return view;
  }

  /** The Bastion: nose at -z, the turret behind the middle (where the gun seat is). */
  private buildApc(v: Vehicle): BikeView {
    const T = tuningOf(v);
    const L = T.length;
    const W = T.width;
    const g = T.gun!;
    const geos = (this.apcGeos ??= buildApcGeos());
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    const plate = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.48, roughness: 0.46 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.52, roughness: 0.5 });
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [plate, trim]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.018;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    const thrust = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.2 });
    const plumeMat = new THREE.MeshBasicMaterial({ color: 0x70d0ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0x200808, emissive: 0xff2b2b, emissiveIntensity: 0.9 });
    const beacon = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffffff, emissiveIntensity: 0.2 });

    // Six wheels, three a side (shared geometries).
    const wheels: THREE.Object3D[] = [];
    for (const s of [-1, 1]) {
      for (const z of [-L * 0.34, 0, L * 0.34]) {
        const wl = new THREE.Group();
        wl.position.set(s * (W / 2 - 0.25), 0.55, z);
        tilt.add(wl);
        this.mesh(wl, geos.wheelTire, this.seat);
        this.mesh(wl, geos.wheelHub, this.dark, false);
        wheels.push(wl);
      }
    }
    // Merged static hull buckets.
    this.mesh(tilt, geos.hull.dark, this.dark);
    this.mesh(tilt, geos.hull.plate, plate);
    this.mesh(tilt, geos.hull.trim, trim);
    this.mesh(tilt, geos.hull.hazard, this.hazard, false);
    this.mesh(tilt, geos.hull.lamp, this.lamp, false);
    this.mesh(tilt, geos.hull.thrust, thrust, false);
    this.mesh(tilt, geos.beacon, beacon, false);
    // Stabiliser legs at the corners (drop when deployed).
    const legs: THREE.Object3D[] = [];
    for (const s of [-1, 1]) {
      for (const z of [-L * 0.45, L * 0.45]) {
        const leg = this.mesh(tilt, geos.leg, this.hazard, false);
        leg.position.set(s * (W / 2 - 0.1), 0.55, z);
        legs.push(leg);
      }
    }
    // Turret and merged twin-barrel autocannon.
    const turret = new THREE.Group();
    turret.position.set(0, 1.8, g.seatBack);
    tilt.add(turret);
    this.mesh(turret, geos.turretDark, this.dark);
    this.mesh(turret, geos.turretTrim, trim);
    const barrel = new THREE.Group();
    // Mount twin barrels squarely inside the turret housing (y = 0.42 vs turretTrim y = 0.4).
    barrel.position.set(0, 0.42, -0.45);
    turret.add(barrel);
    this.mesh(barrel, geos.barrelDark, this.dark);
    const plumes: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const pl = new THREE.Mesh(this.plumeGeo, plumeMat);
      pl.position.set(s * 0.95, 1.55, L * 0.49);
      pl.scale.set(0.7, 0.7, 0.35);
      tilt.add(pl);
      plumes.push(pl);
    }
    const brake = new THREE.Mesh(this.brakeGeo, brakeMat);
    brake.position.set(0, 1.15, L * 0.46);
    brake.scale.set(1.8, 1.4, 1);
    tilt.add(brake);
    const view: BikeView = { root, tilt, plate, trim, thrust, plumeMat, plumes, brakeMat, team: -2, phase: Math.random() * 10, turret, barrel, legs, beacon, wheels, legT: v.deployed ? 1 : 0, recoil: 0, barrelBaseZ: -0.45 };
    this.paint(view, v.team);
    return view;
  }

  private buildTank(v: Vehicle): BikeView {
    const L = tuningOf(v).length;
    const geos = (this.tankGeos ??= buildTankGeos());
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    const plate = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.5, roughness: 0.44 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.54, roughness: 0.48 });
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [plate, trim]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.019;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    const thrust = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.1 });
    const plumeMat = new THREE.MeshBasicMaterial({ color: 0x70d0ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0x200808, emissive: 0xff2b2b, emissiveIntensity: 0.9 });
    this.mesh(tilt, geos.hull.dark, this.dark);
    this.mesh(tilt, geos.hull.plate, plate);
    this.mesh(tilt, geos.hull.trim, trim);
    this.mesh(tilt, geos.hull.hazard, this.hazard, false);
    this.mesh(tilt, geos.hull.lamp, this.lamp, false);
    this.mesh(tilt, geos.hull.thrust, thrust, false);
    const turret = new THREE.Group();
    turret.position.set(0, 1.32, 0.2);
    tilt.add(turret);
    this.mesh(turret, geos.turretDark, this.dark);
    this.mesh(turret, geos.turretPlate, plate);
    this.mesh(turret, geos.turretTrim, trim);
    const barrel = new THREE.Group();
    barrel.position.set(0, 0.45, -1.35);
    turret.add(barrel);
    this.mesh(barrel, geos.barrelDark, this.dark);
    const plumes: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const pl = new THREE.Mesh(this.plumeGeo, plumeMat);
      pl.position.set(s * 0.78, 1.02, L * 0.51);
      pl.scale.set(0.75, 0.75, 0.35);
      tilt.add(pl);
      plumes.push(pl);
    }
    const brake = new THREE.Mesh(this.brakeGeo, brakeMat);
    brake.position.set(0, 1.02, L * 0.48);
    brake.scale.set(2.2, 1.3, 1);
    tilt.add(brake);
    const view: BikeView = { root, tilt, plate, trim, thrust, plumeMat, plumes, brakeMat, team: -2, phase: Math.random() * 10, turret, barrel, recoil: 0, barrelBaseZ: -1.35 };
    this.paint(view, v.team);
    return view;
  }

  private buildKestrel(v: Vehicle): BikeView {
    const geos = (this.kestrelGeos ??= buildKestrelGeos());
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    const plate = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.52, roughness: 0.38 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.42 });
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [plate, trim]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.015;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    const thrust = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.5 });
    const plumeMat = new THREE.MeshBasicMaterial({ color: 0x70d0ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0x200808, emissive: 0xff2b2b, emissiveIntensity: 0.9 });
    const canopy = new THREE.MeshStandardMaterial({ color: 0x0d1b28, metalness: 0.92, roughness: 0.14 });
    const strobe = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff4040, emissiveIntensity: 2.0 });
    this.mesh(tilt, geos.hull.dark, this.dark);
    this.mesh(tilt, geos.hull.plate, plate);
    this.mesh(tilt, geos.hull.trim, trim);
    this.mesh(tilt, geos.hull.hazard, this.hazard, false);
    this.mesh(tilt, geos.hull.lamp, this.lamp, false);
    this.mesh(tilt, geos.hull.thrust, thrust, false);
    this.mesh(tilt, geos.canopy, canopy, false);
    this.mesh(tilt, geos.strobe, strobe, false);
    const rotors: THREE.Object3D[] = [];
    for (const s of [-1, 1]) {
      const r = this.mesh(tilt, geos.rotor, this.dark, false);
      r.position.set(s * 2.05, 1.48, -0.15);
      rotors.push(r);
    }
    const plumes: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const pl = new THREE.Mesh(this.plumeGeo, plumeMat);
      pl.position.set(s * 0.98, 0.88, 1.48);
      pl.scale.set(0.95, 0.95, 0.7);
      tilt.add(pl);
      plumes.push(pl);
    }
    const brake = new THREE.Mesh(this.brakeGeo, brakeMat);
    brake.position.set(0, 1.38, 3.4);
    brake.scale.set(0.9, 1.0, 1);
    tilt.add(brake);
    const view: BikeView = { root, tilt, plate, trim, thrust, plumeMat, plumes, brakeMat, team: -2, phase: Math.random() * 10, rotors, strobe, canopy };
    this.paint(view, v.team);
    return view;
  }
}
