import type { NightRoute } from './nightCircuit';
import { eachPlace, type CurbsideMapId } from './places/index';

/** Each place's After Hours contracts. A leg follows one authored road edge, with its curves or bridge ramps: only
 * junctions are gates, and the game's route line handles the bends between them. */
export const regionalRoutes: Readonly<Record<CurbsideMapId, readonly NightRoute[]>> = eachPlace((p) => p.afterHours.routes);
