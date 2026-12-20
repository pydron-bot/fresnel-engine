import { ENGINE_VERSION } from '../../src/version';
import release from './release.json';

declare const __CURBSIDE_BUILD__: string;
export const CURBSIDE_STANDALONE = typeof __CURBSIDE_BUILD__ !== 'undefined';
// Asset URLs follow the host build. The player-facing version always tracks the game.
export const CURBSIDE_GAME_VERSION = release.version;
export const CURBSIDE_VERSION = CURBSIDE_STANDALONE ? release.version : ENGINE_VERSION;
export const CURBSIDE_BUILD = CURBSIDE_STANDALONE ? __CURBSIDE_BUILD__ : 'web';

export function curbsideAssetUrl(folder: string) {
  return new URL((CURBSIDE_STANDALONE ? './assets/' : '../assets/') + folder, window.location.href).href;
}
