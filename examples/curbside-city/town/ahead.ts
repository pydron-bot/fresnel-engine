/** The page's side of a town worked out ahead (`plain.ts`): one worker for the page, whichever place asks. */
import { BesideWork } from '../../../src/experimental/besideWork';
import type { TOWN_JOBS } from './plain';

let work: BesideWork<typeof TOWN_JOBS> | null = null;
export const townWork = (): BesideWork<typeof TOWN_JOBS> => (work ??= new BesideWork(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'town' })));
