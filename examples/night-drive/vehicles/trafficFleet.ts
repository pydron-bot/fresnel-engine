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

export const VEHICLE_FLEET_SPECS: readonly TrafficBlueprint[] = [
  { id: 'sedan', label: 'Sedan (Drivable)', length: 4.82, width: 1.82, height: 1.44, paintHex: 0x334e70, headY: 0.70, tailY: 0.80 },
  { id: 'pickup', label: 'Pickup (Drivable)', length: 5.75, width: 2.02, height: 1.92, paintHex: 0x455866, headY: 1.00, tailY: 1.08 },
  { id: 'semi', label: 'Semi + 53ft (Drivable)', length: 19.2, width: 2.55, height: 4.02, isTrailerRig: true, paintHex: 0x7b292e, headY: 1.02, tailY: 1.24 },
  { id: 'motorcycle', label: 'Motorcycle (Drivable)', length: 2.15, width: 0.78, height: 1.52, paintHex: 0xb91c1c, headY: 0.94, tailY: 0.90 },
  { id: 'compact', label: 'Compact Hatch', length: 4.18, width: 1.74, height: 1.46, paintHex: 0x62738a, headY: 0.68, tailY: 0.82 },
  { id: 'coupe', label: 'Sport Coupe', length: 4.56, width: 1.86, height: 1.31, paintHex: 0x9a3412, headY: 0.62, tailY: 0.74 },
  { id: 'crossover', label: 'Crossover', length: 4.65, width: 1.86, height: 1.66, paintHex: 0x475569, headY: 0.82, tailY: 0.94 },
  { id: 'suv', label: 'Full-Size SUV', length: 5.18, width: 2.02, height: 1.88, paintHex: 0x263242, headY: 0.96, tailY: 1.04 },
  { id: 'minivan', label: 'Minivan', length: 5.15, width: 1.98, height: 1.78, paintHex: 0x73849c, headY: 0.82, tailY: 0.98 },
  { id: 'pickup_trailer', label: 'Pickup + Trailer', length: 11.4, width: 2.12, height: 2.25, isTrailerRig: true, paintHex: 0x3b4d5f, headY: 0.98, tailY: 1.04 },
  { id: 'delivery_van', label: 'Delivery Van', length: 5.95, width: 2.10, height: 2.55, paintHex: 0xd9e1ea, headY: 0.88, tailY: 1.06 },
  { id: 'box_truck', label: 'Box Truck', length: 7.90, width: 2.40, height: 3.35, paintHex: 0xe2e8f0, headY: 0.94, tailY: 1.12 },
  { id: 'coach', label: 'Highway Coach', length: 13.7, width: 2.55, height: 3.65, paintHex: 0x394b63, headY: 0.98, tailY: 1.24 },
  { id: 'rv', label: 'Class-C RV', length: 9.80, width: 2.48, height: 3.30, paintHex: 0xd6cfc2, headY: 0.92, tailY: 1.12 },
  { id: 'day_cab', label: 'Day Cab Tractor', length: 6.45, width: 2.50, height: 3.05, paintHex: 0x4f6177, headY: 1.02, tailY: 0.94 },
  { id: 'tanker', label: 'Fuel Tanker Rig', length: 18.8, width: 2.55, height: 3.65, isTrailerRig: true, paintHex: 0xbac4d0, headY: 1.02, tailY: 1.18 },
  { id: 'flatbed', label: 'Flatbed Lumber Rig', length: 18.6, width: 2.55, height: 2.85, isTrailerRig: true, paintHex: 0x526070, headY: 1.02, tailY: 1.02 },
  { id: 'police', label: 'State Trooper', length: 5.05, width: 1.94, height: 1.56, hasEmergencyBar: true, paintHex: 0x1e2530, headY: 0.72, tailY: 0.84 },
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

/** Build one crisp recognizable multi-part vertex-colored `BufferGeometry` (`+Z` forward, ground `Y = 0`). */
export function buildTrafficArchetype(spec: TrafficBlueprint): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const glass = 0x182436;
  const trim = 0x181c24;
  const chrome = 0xcad4e0;
  const white = 0xe5ebf2;
  const head = 0xfff8e7;
  const tail = 0xdc2626;
  const wood = 0x9c7244;
  const p = spec.paintHex;

  switch (spec.id) {
    case 'sedan':
    case 'police':
    case 'coupe':
    case 'compact': {
      const L = spec.length, W = spec.width, H = spec.height;
      const cabLen = spec.id === 'coupe' ? L * 0.44 : spec.id === 'compact' ? L * 0.62 : L * 0.52;
      const cabZ = spec.id === 'coupe' ? -0.22 : spec.id === 'compact' ? -0.35 : -0.14;
      parts.push(box(W, H * 0.42, L, p, 0, 0.28 + H * 0.21, 0));
      parts.push(box(W * 0.88, H * 0.36, cabLen, glass, 0, 0.28 + H * 0.56, cabZ));
      parts.push(box(W * 0.84, 0.08, cabLen * 0.78, spec.id === 'police' ? 0xeef2f7 : p, 0, H - 0.04, cabZ));
      if (spec.id === 'police') {
        parts.push(box(0.85, 0.36, 0.14, trim, 0, 0.56, L * 0.5 + 0.05)); // pushbar
        parts.push(box(0.44, 0.09, 0.18, 0xef4444, 0.26, H + 0.04, cabZ + 0.15)); // red bar half
        parts.push(box(0.44, 0.09, 0.18, 0x3b82f6, -0.26, H + 0.04, cabZ + 0.15)); // blue bar half
        parts.push(box(W + 0.02, 0.36, 1.45, 0xeef2f7, 0, 0.62, -0.05)); // white doors
      }
      addWheels(parts, W * 0.46, [L * 0.31, -L * 0.30], 0.33, 0.22);
      parts.push(box(W * 0.74, 0.12, 0.05, head, 0, spec.headY, L * 0.5));
      parts.push(box(W * 0.78, 0.10, 0.05, tail, 0, spec.tailY, -L * 0.5));
      break;
    }
    case 'crossover':
    case 'suv':
    case 'minivan': {
      const L = spec.length, W = spec.width, H = spec.height;
      const cabLen = L * 0.70;
      parts.push(box(W, H * 0.48, L, p, 0, 0.34 + H * 0.24, 0));
      parts.push(box(W * 0.90, H * 0.38, cabLen, glass, 0, 0.34 + H * 0.64, -0.45));
      parts.push(box(W * 0.88, 0.10, cabLen * 0.92, p, 0, H - 0.05, -0.45));
      parts.push(box(W * 0.68, 0.26, 0.08, chrome, 0, 0.72, L * 0.5 + 0.02));
      addWheels(parts, W * 0.46, [L * 0.31, -L * 0.31], spec.id === 'suv' ? 0.39 : 0.35, 0.24);
      parts.push(box(W * 0.78, 0.14, 0.05, head, 0, spec.headY, L * 0.5));
      parts.push(box(W * 0.82, 0.16, 0.05, tail, 0, spec.tailY, -L * 0.5));
      break;
    }
    case 'pickup':
    case 'pickup_trailer': {
      const tr = spec.id === 'pickup_trailer';
      const zOff = tr ? 2.8 : 0;
      parts.push(box(1.98, 0.72, 5.65, p, 0, 0.78, zOff));
      parts.push(box(1.82, 0.68, 1.95, glass, 0, 1.44, zOff + 0.35));
      parts.push(box(1.80, 0.10, 1.88, p, 0, 1.84, zOff + 0.35));
      parts.push(box(1.76, 0.10, 2.15, trim, 0, 1.12, zOff - 1.65)); // bed interior
      parts.push(box(1.36, 0.38, 0.08, chrome, 0, 0.86, zOff + 2.84));
      addWheels(parts, 0.94, [zOff + 1.86, zOff - 1.78], 0.42, 0.27);
      if (tr) {
        parts.push(box(0.18, 0.14, 1.65, trim, 0, 0.60, -0.75)); // hitch tongue
        parts.push(box(2.06, 1.48, 4.45, white, 0, 1.38, -3.55)); // enclosed cargo trailer
        addWheels(parts, 0.98, [-3.05, -4.05], 0.36, 0.22);
      }
      parts.push(box(1.56, 0.20, 0.05, head, 0, spec.headY, zOff + 2.82));
      parts.push(box(1.66, 0.24, 0.05, tail, 0, spec.tailY, tr ? -5.78 : zOff - 2.82));
      break;
    }
    case 'delivery_van':
    case 'box_truck':
    case 'rv': {
      const L = spec.length, W = spec.width, H = spec.height;
      const isVan = spec.id === 'delivery_van';
      if (isVan) {
        parts.push(box(W, H * 0.82, L, p, 0, 0.34 + H * 0.41, 0));
        parts.push(box(W * 0.88, 0.66, 1.25, glass, 0, 1.66, L * 0.32));
      } else {
        parts.push(box(W * 0.88, 0.92, 1.95, p, 0, 0.92, L * 0.5 - 1.0));
        parts.push(box(W * 0.86, 0.72, 1.35, glass, 0, 1.70, L * 0.5 - 1.35));
        const bLen = L - 2.15;
        parts.push(box(W, H - 0.82, bLen, p, 0, 0.82 + (H - 0.82) * 0.5, -L * 0.5 + bLen * 0.5));
        if (spec.id === 'rv') {
          parts.push(box(W, 0.78, 1.45, p, 0, H - 0.42, L * 0.5 - 1.65)); // bunk overhang!
          parts.push(box(W + 0.02, 0.22, bLen * 0.85, 0x8a6d4b, 0, 1.55, -L * 0.5 + bLen * 0.5));
        }
      }
      addWheels(parts, W * 0.45, [L * 0.34, -L * 0.31], isVan ? 0.37 : 0.44, 0.26);
      parts.push(box(W * 0.78, 0.16, 0.05, head, 0, spec.headY, L * 0.5));
      parts.push(box(W * 0.82, 0.20, 0.05, tail, 0, spec.tailY, -L * 0.5));
      break;
    }
    case 'coach': {
      const L = spec.length, W = spec.width, H = spec.height;
      parts.push(box(W, H - 0.45, L, p, 0, 0.45 + (H - 0.45) * 0.5, 0));
      parts.push(box(W + 0.03, 0.92, L * 0.86, glass, 0, 2.38, -0.25)); // panoramic side glass
      parts.push(box(W * 0.92, 1.15, 0.12, glass, 0, 2.25, L * 0.5 + 0.02)); // huge windshield
      parts.push(box(1.85, 0.22, 3.2, white, 0, H + 0.06, -0.8)); // HVAC roof pods
      addWheels(parts, W * 0.44, [L * 0.32, -L * 0.25, -L * 0.36], 0.50, 0.30);
      parts.push(box(W * 0.80, 0.18, 0.05, head, 0, spec.headY, L * 0.5));
      parts.push(box(W * 0.84, 0.22, 0.05, tail, 0, spec.tailY, -L * 0.5));
      break;
    }
    case 'day_cab': {
      parts.push(box(1.70, 1.05, 2.25, p, 0, 1.38, 1.85));
      parts.push(box(1.32, 0.98, 0.14, chrome, 0, 1.38, 3.00));
      parts.push(box(2.34, 1.92, 1.48, p, 0, 2.02, 0.05));
      parts.push(box(2.14, 0.88, 0.12, glass, 0, 2.34, 0.82));
      parts.push(box(1.15, 0.26, 4.6, trim, 0, 0.72, -0.8));
      addWheels(parts, 1.08, [2.15, -1.65, -2.80], 0.51, 0.32);
      parts.push(box(2.05, 0.18, 0.06, head, 0, spec.headY, 3.02));
      parts.push(box(1.90, 0.14, 0.06, tail, 0, spec.tailY, -3.12));
      break;
    }
    case 'semi':
    case 'tanker':
    case 'flatbed': {
      // Tractor front centered near z = +6.4
      parts.push(box(1.66, 1.05, 2.30, p, 0, 1.44, 8.2));
      parts.push(box(1.32, 0.98, 0.16, chrome, 0, 1.42, 9.38));
      parts.push(box(2.32, 2.15, 2.45, p, 0, 2.15, 5.9));
      parts.push(box(2.12, 0.92, 0.12, glass, 0, 2.42, 7.14));
      parts.push(cyl(0.08, 2.8, 8, chrome, 1.24, 2.25, 5.65));
      parts.push(cyl(0.08, 2.8, 8, chrome, -1.24, 2.25, 5.65));
      addWheels(parts, 1.08, [8.55, 4.55, 3.30, -6.95, -8.20], 0.51, 0.32);
      if (spec.id === 'semi') {
        parts.push(box(2.54, 2.74, 13.6, white, 0, 2.66, -2.55));
      } else if (spec.id === 'tanker') {
        parts.push(cyl(1.12, 13.0, 16, chrome, 0, 2.38, -2.55, Math.PI / 2, 0));
        parts.push(box(2.42, 0.24, 13.2, trim, 0, 1.22, -2.55));
      } else {
        parts.push(box(2.52, 0.22, 13.6, trim, 0, 1.24, -2.55));
        parts.push(box(2.26, 1.15, 11.4, wood, 0, 1.94, -2.45)); // stacked lumber load!
      }
      parts.push(box(2.05, 0.18, 0.06, head, 0, spec.headY, 9.42));
      parts.push(box(2.20, 0.14, 0.06, tail, 0, spec.tailY, -9.38));
      break;
    }
    case 'motorcycle': {
      parts.push(box(0.32, 0.38, 1.12, p, 0, 0.72, 0));
      parts.push(box(0.38, 0.48, 0.26, trim, 0, 1.18, -0.18, 0.38));
      parts.push(paintGeo(new THREE.SphereGeometry(0.16, 10, 8), white, 0, 1.50, -0.05));
      parts.push(cyl(0.31, 0.14, 12, 0x11141a, 0, 0.31, 0.74, 0, Math.PI / 2));
      parts.push(cyl(0.31, 0.18, 12, 0x11141a, 0, 0.31, -0.76, 0, Math.PI / 2));
      parts.push(box(0.18, 0.16, 0.06, head, 0, spec.headY, 0.80));
      parts.push(box(0.16, 0.06, 0.06, tail, 0, spec.tailY, -1.04));
      break;
    }
  }

  const merged = mergeGeometries(parts, false);
  for (const pt of parts) pt.dispose();
  if (!merged) throw new Error(`Failed to merge traffic archetype ${spec.id}`);
  return merged;
}
