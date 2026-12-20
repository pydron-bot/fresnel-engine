// Standalone serves the game art at its own root. The hub shares an assets directory.
export const TETHER_ASSETS = import.meta.env.TETHER_STANDALONE ? './' : '../assets/tethered/';
