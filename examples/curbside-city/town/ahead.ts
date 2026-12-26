/** The page's side of a town worked out ahead (`plain.ts`). One worker for the page, whichever place asks (`main.ts` keeps it). */
import { BesideWork } from '../../../src/experimental/besideWork';
import type { TOWN_JOBS } from './plain';

export type TownWork = BesideWork<typeof TOWN_JOBS>;
export const townWork = (): TownWork => new BesideWork(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'town' }));
