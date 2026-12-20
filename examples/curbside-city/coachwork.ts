import { VehicleGlbLibrary } from '../../src/assets/vehicleGlb';
import { ALL_VEHICLE_ARCHETYPES } from './vehicles';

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
