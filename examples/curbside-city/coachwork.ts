import { VehicleGlbLibrary } from '../../src/assets/vehicleGlb';

const models = ['sports', 'sedan', 'muscle', 'police', 'pickup', 'taxi', 'police_suv', 'wagon'] as const;

/** Install a matched set before traffic or individual cars borrow the library's geometry. */
export async function installCoachwork(base: VehicleGlbLibrary, url: string): Promise<boolean> {
  if (base.isEmpty) return false;
  const pack = await VehicleGlbLibrary.load(url);
  try {
    if (!models.every((id) => pack.roots.has(id) && pack.instancedGeometries.has(id))) return false;
    for (const id of models) {
      // The base GLB may share source materials across archetypes. Drop unused source
      // objects without disposing their shared materials. Only merged batches are unique.
      base.instancedGeometries.get(id)?.dispose();
      base.roots.get(id)?.removeFromParent();
      base.roots.set(id, pack.roots.get(id)!);
      base.instancedGeometries.set(id, pack.instancedGeometries.get(id)!);
      pack.roots.delete(id);
      pack.instancedGeometries.delete(id);
    }
    return true;
  } finally {
    pack.dispose();
  }
}
