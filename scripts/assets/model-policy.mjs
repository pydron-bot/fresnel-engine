import { make } from '../models-table.mjs';

// These meshes affect the street outside the model viewer or have vertices read
// directly by runtime geometry/shader logic. Even submillimetre changes lost
// windows or exposed distant slabs in the City High drive.
export const exactPositions = new Set([
  'curbside/coachwork.glb',
  'curbside/street_furniture.glb',
  'curbside/props.glb',
  // Second group (Job 485): mountainRock.ts hashes rock coordinates;
  // vehicleGlb/carFx/carDoor read tagged parts, lamps, doors and pivots;
  // sterling.ts projectDockPaint checks exact bounds (and Gantry exceeds 0.5 mm).
  'curbside/forest.glb',
  'curbside/vehicles.glb',
  'curbside/harbor.glb',
]);

export function candidate(name, model) {
  return make(model, 'rounded', { exactPositions: exactPositions.has(name) });
}
