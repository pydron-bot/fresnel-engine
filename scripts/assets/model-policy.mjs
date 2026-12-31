import { make } from '../models-table.mjs';

// These meshes affect the street outside the model viewer. Even submillimetre
// changes lost windows or exposed distant slabs in the City High drive.
export const exactPositions = new Set([
  'curbside/coachwork.glb',
  'curbside/street_furniture.glb',
  'curbside/props.glb',
]);

export function candidate(name, model) {
  return make(model, 'rounded', { exactPositions: exactPositions.has(name) });
}
