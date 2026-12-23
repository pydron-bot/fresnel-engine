import { VehicleGlbLibrary } from '../../src/assets/vehicleGlb';
import { ALL_VEHICLE_ARCHETYPES } from './vehicles';

import type * as THREE from 'three/webgpu';
import { VehicleWeathering, type WeatheringDims } from './vehicleWeathering';

// Cross sections from scripts/blender/curbside_vehicles.py, in game metres.
// Width, half wheelbase, tyre radius, sill, belt, roof, windscreen top and bottom Z.
const profiles: Record<string, number[]> = {
  compact: [0.875, 1.2, 0.31, 0.25, 0.908, 1.52, 0.26, 0.988],
  limo: [0.975, 2.3, 0.34, 0.25, 0.938, 1.4, 1.387, 2.098],
  van: [1, 1.5, 0.38, 0.342, 1.34, 2.1, 1.163, 1.836],
  sports: [0.975, 1.3, 0.31, 0.205, 0.826, 1.213, 0.165, 1.016],
  sedan: [0.95, 1.35, 0.34, 0.25, 0.938, 1.415, 0.341, 1.035],
  muscle: [0.975, 1.425, 0.35, 0.25, 0.917, 1.34, 0.138, 0.847],
  police: [0.95, 1.375, 0.34, 0.25, 0.938, 1.415, 0.341, 1.035],
  pickup: [1, 1.5, 0.4, 0.342, 1.131, 1.84, 0.707, 1.15],
  police_suv: [1, 1.45, 0.4, 0.342, 1.222, 1.93, 0.596, 1.15],
  taxi: [0.95, 1.375, 0.34, 0.25, 0.938, 1.4, 0.32, 0.974],
  wagon: [0.95, 1.5, 0.34, 0.25, 0.921, 1.45, 0.365, 0.934],
};

export function weatherPlayerCar(group: THREE.Object3D, id: string) {
  if (!Object.hasOwn(profiles, id)) return null;
  const [halfWidth, frontZ, wheelRadius, sillY, belt, roof, top, hood] = profiles[id];
  const dims: WeatheringDims = {
    halfWidth,
    wheelX: halfWidth - 0.12,
    frontZ,
    rearZ: -frontZ,
    wheelRadius,
    sillY,
    glassY: belt + 0.034,
    glassZ: hood + 0.012,
    glassWidth: halfWidth * 1.3,
    glassHeight: roof - belt,
    glassRake: top - hood,
  };
  const film = new VehicleWeathering(dims, 0x8d919c);
  film.attach(group);
  return film;
}

/**
 * Fetch one complete fleet instead of loading both packs and replacing a subset.
 * If an old cache returns an incomplete pack, the entire original fleet remains
 * available as a fallback, including seat anchors for the four ridden vehicles.
 */
export async function loadFleet(useCoachwork: boolean, base: string, version: string, small: boolean) {
  const read = (file: string) =>
    VehicleGlbLibrary.load(`${base}${file}.glb?v=${version}`, `${base}vehicle_decals.png?v=${version}`, {
      decalMaxSize: small ? 1024 : undefined,
    });
  if (useCoachwork) {
    try {
      const lib = await read('coachwork');
      if (ALL_VEHICLE_ARCHETYPES.every((id) => lib.roots.has(id) && lib.instancedGeometries.has(id)))
        return { lib, coachwork: true };
      lib.dispose();
    } catch (error) {
      console.warn('[Curbside] Fleet unavailable, loading original models', error);
    }
  }
  return { lib: await read('vehicles'), coachwork: false };
}
