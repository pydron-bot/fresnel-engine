/**
 * Job 128 — All 18 unbadged Night Drive vehicle models (`contract.ts` `VehicleModelId`):
 * 4 drivable (`sedan`, `pickup`, `semi`, `motorcycle`) + 14 traffic classes (`compact`, `coupe`,
 * `crossover`, `suv`, `minivan`, `pickup_trailer`, `delivery_van`, `box_truck`, `coach`, `rv`,
 * `day_cab`, `tanker`, `flatbed`, `police`).
 *
 * Builds one crisp vertex-colored multi-part `BufferGeometry` per model (chassis, cab/greenhouse,
 * dark glass, wheels, cargo box / tanker cylinder / flatbed deck + load / police pushbar + lightbar)
 * so every single class reads unambiguously on I-44 and in `?fleet=1` showroom lineup!
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleModelId } from '../contract';

export interface TrafficBlueprint {
  readonly id: VehicleModelId;
  readonly label: string;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly hasEmergencyBar?: boolean;
  readonly isTrailerRig?: boolean;
  readonly paintHex: number;
  readonly headY: number;
  readonly tailY: number;
}

import { buildVehicle, VEHICLE_PRESET_MAP, type VehicleLampSpec } from '../../../src/experimental/vehicles';

const pLen = (id: VehicleModelId, fallback: number): number => VEHICLE_PRESET_MAP.get(id)?.measures.length ?? fallback;
const pWid = (id: VehicleModelId, fallback: number): number => VEHICLE_PRESET_MAP.get(id)?.measures.width ?? fallback;
const pHgt = (id: VehicleModelId, fallback: number): number => VEHICLE_PRESET_MAP.get(id)?.measures.height ?? fallback;

export const VEHICLE_FLEET_SPECS: readonly TrafficBlueprint[] = [
  { id: 'sedan', label: 'Sedan (Drivable)', length: pLen('sedan', 4.86), width: pWid('sedan', 1.85), height: pHgt('sedan', 1.44), paintHex: 0x334e70, headY: 0.70, tailY: 0.80 },
  { id: 'pickup', label: 'Pickup (Drivable)', length: pLen('pickup', 5.75), width: pWid('pickup', 2.02), height: pHgt('pickup', 1.92), paintHex: 0x455866, headY: 1.00, tailY: 1.08 },
  { id: 'semi', label: 'Semi + 53ft (Drivable)', length: pLen('semi', 19.2), width: pWid('semi', 2.56), height: pHgt('semi', 4.02), isTrailerRig: true, paintHex: 0x7b292e, headY: 1.02, tailY: 1.24 },
  { id: 'motorcycle', label: 'Motorcycle (Drivable)', length: pLen('motorcycle', 2.15), width: pWid('motorcycle', 0.78), height: pHgt('motorcycle', 1.52), paintHex: 0xb91c1c, headY: 0.94, tailY: 0.90 },
  { id: 'compact', label: 'Compact Hatch', length: pLen('compact', 4.22), width: pWid('compact', 1.79), height: pHgt('compact', 1.45), paintHex: 0x62738a, headY: 0.68, tailY: 0.82 },
  { id: 'coupe', label: 'Sport Coupe', length: pLen('coupe', 4.60), width: pWid('coupe', 1.91), height: pHgt('coupe', 1.30), paintHex: 0x9a3412, headY: 0.62, tailY: 0.74 },
  { id: 'crossover', label: 'Crossover', length: pLen('crossover', 4.58), width: pWid('crossover', 1.86), height: pHgt('crossover', 1.64), paintHex: 0x475569, headY: 0.82, tailY: 0.94 },
  { id: 'suv', label: 'Full-Size SUV', length: pLen('suv', 5.20), width: pWid('suv', 2.02), height: pHgt('suv', 1.89), paintHex: 0x263242, headY: 0.96, tailY: 1.04 },
  { id: 'minivan', label: 'Minivan', length: pLen('minivan', 5.16), width: pWid('minivan', 1.99), height: pHgt('minivan', 1.77), paintHex: 0x73849c, headY: 0.82, tailY: 0.98 },
  { id: 'pickup_trailer', label: 'Pickup + Trailer', length: pLen('pickup_trailer', 11.4), width: pWid('pickup_trailer', 2.12), height: pHgt('pickup_trailer', 2.38), isTrailerRig: true, paintHex: 0x3b4d5f, headY: 0.98, tailY: 1.04 },
  { id: 'delivery_van', label: 'Delivery Van', length: pLen('delivery_van', 5.95), width: pWid('delivery_van', 2.10), height: pHgt('delivery_van', 2.58), paintHex: 0xd9e1ea, headY: 0.88, tailY: 1.06 },
  { id: 'box_truck', label: 'Box Truck', length: pLen('box_truck', 7.90), width: pWid('box_truck', 2.40), height: pHgt('box_truck', 3.38), paintHex: 0xe2e8f0, headY: 0.94, tailY: 1.12 },
  { id: 'coach', label: 'Highway Coach', length: pLen('coach', 13.7), width: pWid('coach', 2.56), height: pHgt('coach', 3.66), paintHex: 0x394b63, headY: 0.98, tailY: 1.24 },
  { id: 'rv', label: 'Class-C RV', length: pLen('rv', 9.80), width: pWid('rv', 2.48), height: pHgt('rv', 3.30), paintHex: 0xd6cfc2, headY: 0.92, tailY: 1.12 },
  { id: 'day_cab', label: 'Day Cab Tractor', length: pLen('day_cab', 6.45), width: pWid('day_cab', 2.50), height: pHgt('day_cab', 3.15), paintHex: 0x4f6177, headY: 1.02, tailY: 0.94 },
  { id: 'tanker', label: 'Fuel Tanker Rig', length: pLen('tanker', 18.8), width: pWid('tanker', 2.56), height: pHgt('tanker', 3.66), isTrailerRig: true, paintHex: 0xbac4d0, headY: 1.02, tailY: 1.18 },
  { id: 'flatbed', label: 'Flatbed Lumber Rig', length: pLen('flatbed', 18.6), width: pWid('flatbed', 2.56), height: pHgt('flatbed', 3.15), isTrailerRig: true, paintHex: 0x526070, headY: 1.02, tailY: 1.02 },
  { id: 'police', label: 'State Trooper', length: pLen('police', 5.06), width: pWid('police', 1.93), height: pHgt('police', 1.55), hasEmergencyBar: true, paintHex: 0x1e2530, headY: 0.72, tailY: 0.84 },
];

export const FLEET_BY_ID = new Map<VehicleModelId, TrafficBlueprint>(
  VEHICLE_FLEET_SPECS.map((s) => [s.id, s]),
);

function paintGeo(raw: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

const box = (w: number, h: number, d: number, hex: number, x = 0, y = 0, z = 0, rx = 0) =>
  paintGeo(new THREE.BoxGeometry(w, h, d), hex, x, y, z, rx);

const cyl = (r: number, len: number, segs: number, hex: number, x = 0, y = 0, z = 0, rx = 0, rz = 0) =>
  paintGeo(new THREE.CylinderGeometry(r, r, len, segs), hex, x, y, z, rx, 0, rz);

const addWheels = (parts: THREE.BufferGeometry[], xOff: number, zList: number[], r: number, w: number) => {
  for (const z of zList) {
    for (const sx of [-1, 1]) {
      parts.push(cyl(r, w, 10, 0x11141a, sx * xOff, r, z, 0, Math.PI / 2));
      parts.push(cyl(r * 0.56, w + 0.02, 8, 0xb8c3d1, sx * xOff, r, z, 0, Math.PI / 2));
    }
  }
};

export interface TrafficLampSpec extends Pick<VehicleLampSpec, 'id' | 'headLamps' | 'tailLamps' | 'markers' | 'emergency'> {
  collisionBox: { center: [number, number, number]; halfExtents: [number, number, number] };
}

const LAMP_CACHE = new Map<VehicleModelId, TrafficLampSpec>();

/** Build one crisp sculpted vertex-colored `BufferGeometry` from the engine's rule-based generator (`src/experimental/vehicles/`). */
export function buildTrafficArchetype(spec: TrafficBlueprint, lod: 'near' | 'traffic' | 'far' = 'near'): THREE.BufferGeometry {
  const gen = buildVehicle(spec.id, { paintHex: spec.paintHex }, { look: 'realistic', lod });
  const mesh = gen.combined;
  if (lod === 'near' || !LAMP_CACHE.has(spec.id)) {
    LAMP_CACHE.set(spec.id, {
      id: gen.lamps.id,
      headLamps: gen.lamps.headLamps,
      tailLamps: gen.lamps.tailLamps,
      markers: gen.lamps.markers,
      emergency: gen.lamps.emergency,
      collisionBox: gen.metadata.collisionBox,
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(mesh.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  return geo;
}

export function getTrafficLampSpec(spec: TrafficBlueprint): TrafficLampSpec {
  let cached = LAMP_CACHE.get(spec.id);
  if (!cached) {
    const gen = buildVehicle(spec.id, { paintHex: spec.paintHex }, { look: 'realistic', lod: 'far' });
    cached = {
      id: gen.lamps.id,
      headLamps: gen.lamps.headLamps,
      tailLamps: gen.lamps.tailLamps,
      markers: gen.lamps.markers,
      emergency: gen.lamps.emergency,
      collisionBox: gen.metadata.collisionBox,
    };
    LAMP_CACHE.set(spec.id, cached);
  }
  return cached;
}

// Keep unused legacy helpers suppressed cleanly.
void paintGeo; void box; void cyl; void addWheels;
