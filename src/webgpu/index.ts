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
export * from './core/shaderCache';
export * from './core/uniformUploads';
export * from './core/bluenoise';
export * from './core/tex';
export * from './core/assets';
export * from './core/appInfo';
export * from './core/perfProbe';

// ---- Post-processing: RenderPipeline chain and its nodes
export * from './post/post';
export * from './post/lateLayer';
export * from './post/history';
export * from './post/bloom';
export * from './post/hiz';
export * from './post/ssr';
export * from './post/cameraOptics';
export * from './post/volumetric';
export * from './post/topdown';
export * from './post/probe';

// ---- Sky: physical atmosphere, volumetric clouds, froxel fog, sky lighting
export * from './sky/atmosphere';
export * from './sky/clouds';
export * from './sky/froxels';
export * from './sky/skylight';
export * from './sky/nightSky';
export * from './sky/lightning';
export { buildContrailRenderer, type ContrailRenderer, type ContrailDrawState } from './sky/contrails';
export { decodeStarCatalog, STAR_COUNT, type StarCatalog } from './sky/starCatalog';

// ---- Water: Crest lake, planar mirror water, boat, stream, ripples, mud, 3D fluid
export * from './water/water';
export * from './water/ocean';
export * from './water/waterMesh';
export * from './water/boat';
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

// ---- Lighting: probe GI, area/festoon lights, clustered forward lights, virtual shadow maps, interior mapping
export * from './lighting/gi';
export * from './lighting/advancedLights';
export * from './lighting/clusteredLights';
export * from './lighting/virtualShadowMaps';
export * from './lighting/interior';

// ---- Materials & characters: advanced BRDFs, car showcase, cloth, IK character
export * from './materials/advancedMaterials';
export * from './materials/carShowcase';
export * from './materials/cloth';
export * from './materials/characterIk';
export { specularAaRoughness, silhouetteRimFeature, SILHOUETTE_RIM_ID, type SilhouetteRim } from './materials/surfaceFx';
export { toNodeMaterial, hasNodeTwin } from './materials/toNodeMaterial';

// ---- Compute: WebGPU compute passes, triangle BVH, performance lab
export * from './compute/computeGpu';
export * from './compute/bvhRt';
export * from './compute/perfLab';

// ---- Stylized (Sign Off): banded toon + rim + outlines + planar reflections, flash lights, broadcast VHS/CRT post
export * from './stylized/flashLights';
export * from './stylized/stylizedShaders';
export * from './stylized/broadcastPost';
export * from './stylized/printedConstruction';

// ---- Grade, Bloom & Neon Reflections (standalone TSL/WebGPU modules)
export * from './grade/agxGrade';
export * from './grade/neonReflect';

// ---- Tools: diagnostics, benchmark, shader feature panel
export * from './tools/diagnostics';
export * from './tools/benchmark';
export * from './tools/fxPanel';
export * from './game';
