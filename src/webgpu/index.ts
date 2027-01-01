/**
 * Fresnel Engine — WebGPU / TSL pipeline (`fresnel-engine/webgpu`).
 *
 * The engine's WebGPU-native rendering modules: `WebGPURenderer` + TSL node materials with three's WebGL 2 backend
 * as automatic fallback. Ported 1:1 from Render Lab (three r186) and decoupled from its scene through
 * {@link WorldQuery}. Import from `'fresnel-engine/webgpu'`, or as the `gpu` namespace of the main entry
 * (`import { gpu } from 'fresnel-engine'`). See docs/WEBGPU_MODULES.md for the module map.
 *
 * All modules import `three/webgpu` and `three/tsl` explicitly; nothing here aliases `three`.
 */

// ---- Core: renderer bootstrap, world coupling, quality presets, shader feature layer, utilities
export * from './core/renderer';
export * from './core/world';
export * from './core/features';
export * from './core/shaderfx';
export * from './core/gpuLeaks';
export * from './core/timing';
export * from './core/occlusion';
export * from './core/instanceCuller';
export * from './core/meshLod';
export * from './core/distantShading';
export * from './core/motionDetail';
export * from './core/shaderCache';
export * from './core/uniformUploads';
export * from './core/attributeUploads';
export * from './core/bluenoise';
export * from './core/tex';
export * from './core/assets';
export * from './core/appInfo';
export * from './core/perfProbe';
export * from './core/perfRecording';

// ---- Post-processing: RenderPipeline chain and its nodes
export * from './post/post';
export * from './post/hdrOutput';
export { dither8Bit } from './post/dither';
export * from './post/lateLayer';
export * from './post/history';
export * from './post/bloom';
export * from './post/hiz';
export * from './post/ssr';
export * from './post/cameraOptics';
export * from './post/volumetric';
export * from './post/topdown';
export * from './post/probe';
export * from './post/vrs';

// ---- Sky: physical atmosphere, volumetric clouds, froxel fog, sky lighting
export * from './sky/atmosphere';
export { applyRainbow, RainbowChance, rainbowSunFactor, type RainbowChanceOptions, type RainbowStepInput } from './sky/rainbow';
// (By name: the panorama of clouds shares more of that file than is promised to anyone.)
export {
  buildCloudSystem, CLOUD_BASE, CLOUD_PRESETS, CLOUD_QUALITY_CLASSIC, CLOUD_QUALITY_DEFAULT, CLOUD_SKY_DEPTH, CLOUD_TOP, CLOUD_TYPES,
  compositeCloudLayers, SKY_PROBE_RES, SKY_PROBE_SPACING, VolumetricCloudsNode,
  type CloudLayer, type CloudLayerLook, type CloudPostUniforms, type CloudPresetConfig, type CloudQuality, type CloudSystem,
  type CloudTypeLook, type CloudUniforms, type CloudUpdateOpts,
} from './sky/clouds';
export { Tornado } from './sky/tornado';
export { StormBudget } from './sky/stormBudget';
export type { StormWeather } from './sky/stormWeather';
export { StormFront } from './sky/stormFront';
export { StormModel, type StormCellState } from './sky/stormModel';
export { CloudFormation, type CloudShape, type CloudFormationOptions, type FormationQuality } from './sky/formation';
export * from './sky/froxels';
export * from './sky/farFog';
export * from './sky/skylight';
export * from './sky/nightSky';
export * from './sky/lightning';
export { buildContrailRenderer, type ContrailRenderer, type ContrailDrawState } from './sky/contrails';
export { decodeStarCatalog, STAR_COUNT, type StarCatalog } from './sky/starCatalog';

// ---- Water: Crest lake, open sea, storm sea and wakes, stream, ripples, mud, 3D fluid
export * from './water/water';
export * from './water/ocean';
export * from './sky/cloudSheet';
export * from './water/stormSea';
export * from './water/foamField';
export * from './water/waterWakes';
export * from './water/waterMesh';
export * from './water/stream';
export * from './water/ripples';
export * from './water/mud';
export * from './water/fluid3d';
export * from './water/disturbers';

// ---- Terrain: CDLOD quadtree, virtual texturing, layered surfaces, PBR texture library
export * from './terrain/terrainLod';
export * from './terrain/terrainVt';
export * from './terrain/surface';
export * from './terrain/pbrTextures';

// ---- Foliage: forest, grass, impostors, wind, cluster LOD
export * from './foliage/trees';
export * from './foliage/grass';
export * from './foliage/impostor';
export * from './foliage/wind';
export * from './foliage/clusters';
export * from './foliage/hyperTextures';
export * from './foliage/hyperTrees';
export * from './foliage/hyperUndergrowth';
export * from './foliage/hyperBiomes';
export * from './foliage/foliageTiles';
export * from './foliage/foliageKinds';
export * from './foliage/foliageField';

// ---- Lighting: probe GI, area/festoon lights, clustered forward lights, virtual shadow maps, baked light
export * from './lighting/gi';
export * from './lighting/advancedLights';
export * from './lighting/clusteredLights';
export * from './lighting/virtualShadowMaps';
export * from './lighting/bakedLight';
export {
  type BakeBounds, type BakeBox, type BakedLightFile, type BakedProbeGridData, bakedFileGpuBytes, type BakeLamp, type BakeProbeGridSpec,
  type BakeProbeRoom, bakeSceneHash, bakeSceneLight, type BakeSceneSpec, decodeFblt, encodeFblt, insetUvRect, isBakedLightStale,
  probeGridReach, sampleProbeGrid,
} from './lighting/lightBaker';

// ---- Materials (Render Lab's BRDF/car/cloth/IK exhibits moved to examples/render-lab/exhibits/ in the 7.0 split)
export * from './materials/opticalEffects';
export * from './materials/wetGround';
export * from './materials/roadExtras';
export { specularAaRoughness, silhouetteRimFeature, SILHOUETTE_RIM_ID, type SilhouetteRim } from './materials/surfaceFx';
export { toNodeMaterial, hasNodeTwin } from './materials/toNodeMaterial';

// ---- Compute: triangle BVH (Render Lab's computeGpu/perfLab exhibits moved to examples/render-lab/exhibits/ in the 7.0 split)
export * from './compute/bvhRt';

// ---- Grade & Bloom (standalone TSL/WebGPU modules; neon reflections are in `fresnel-engine/urban`)
export * from './grade/agxGrade';

// ---- Tools: diagnostics, benchmark types/baselines, shader feature panel
export * from './tools/diagnostics';
export * from './tools/benchTypes';
export * from './tools/fxPanel';
export * from './game';
