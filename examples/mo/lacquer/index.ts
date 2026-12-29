/**
 * Standalone Vietnamese lacquer (`sơn mài`) module — zero imports from any game or rules code.
 */
export { createLacquerArrival, type LacquerArrival } from './arrival';
export { buildLacquerPond, type LacquerEnv, type LacquerPieceSpec } from './pond';
export {
  createSkyTexture,
  createEggshellTexture,
  createGoldLeafTexture,
  createMoonPathTexture,
  createCloudTexture,
  createFoliageAtlasTexture,
  createDarkCurbTexture,
  createPavilionBambooTexture,
  createRoofTileTexture,
  createReflectionTexture,
  createOtherRoomFloorTexture,
} from './textures';
