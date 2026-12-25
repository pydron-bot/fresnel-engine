/** Installing Curbside: one offer for the page, made before the first map, because the browser makes its own only once. */
import { InstallOffer } from '../../src/offline';
import { CURBSIDE_STANDALONE } from './curbsideRelease';

export const A2HS_TIP_KEY = 'curbside.a2hsTip';
/** Null in the engine's demo: only the game's own edition can be installed. */
export const installOffer = CURBSIDE_STANDALONE && typeof window !== 'undefined' ? new InstallOffer(A2HS_TIP_KEY) : null;
