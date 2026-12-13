export { ENGINE_VERSION } from './version';

// Core Runtime
export { EngineLoop, type EngineLoopOptions } from './core/loop';
export { GameWorld, defineComponent, type ComponentType, type EntityId, type GameSystem } from './core/ecs';
export { EventBus, type EventMap, type EventHandler } from './core/events';
export { SceneManager, type GameScene } from './core/sceneManager';
export { InputManager, type InputSnapshot } from './core/input';
export { GameCameraRig, type CameraRigMode, type CameraTargetState } from './core/camera';
export { AudioBus } from './core/audio';
export { SaveStore, type SaveStoreOptions, type StorageLike } from './core/storage';
export { SeededRandom } from './core/random';
export {
  QUALITY_PROFILES,
  detectDevice,
  computeSafePixelRatio,
  bindViewportResize,
  type QualityTier,
  type QualityProfile,
  type DeviceInfo,
} from './core/quality';
export { QualityManager, QUALITY_TIERS, defaultTierFor, type QualityManagerOptions } from './core/qualityManager';

// World & Environment Systems
export { WindField } from './world/wind';
export { SkyAtmosphere, type SkyAtmosphereOptions } from './world/sky';
export {
  VolumetricCloudLayer,
  type VolumetricCloudOptions,
  type CloudShadowUniforms,
} from './world/volumetricClouds';
export { TerrainSystem, type TerrainOptions } from './world/terrain';
export {
  QuadtreeTerrain,
  TerrainVirtualTexture,
  type QuadtreeNode,
  type QuadtreeTerrainOptions,
  type VtPageEntry,
} from './world/terrainLod';
export {
  OctahedralImpostorAtlas,
  octahedralHemiEncode,
  octahedralHemiDecode,
  type ImpostorBakeOptions,
} from './world/impostor';
export {
  WaterSurface,
  GERSTNER_WAVES,
  gerstnerWaveScale,
  evalGerstner,
  NUMBER_WAVE_MATH,
  NODE_WAVE_MATH,
  type WaterOptions,
  type GerstnerWave,
  type GerstnerSample,
  type WaveMath,
} from './world/water';
export {
  DEFAULT_CREST_CASCADES,
  CrestWaveField,
  WakeRippleSim,
  StreamSurface,
  CAUSTICS_GLSL,
  UnderwaterPass,
  type CrestWaveCascade,
  type CrestWaveSample,
} from './world/advancedWater';
export { FoliageSystem, type FoliageOptions } from './world/foliage';
export { CityBuilder, type CityBuilderOptions, type CityBlockInfo, type DistrictId, type DistrictInfo } from './world/city';
export {
  AreaMap,
  MapCityBuilder,
  pointInPolygon,
  getMapLotHeight,
  DEFAULT_MAP_DISTRICT_STYLES,
  type CityMapFile,
  type MapCityBuilderOptions,
  type MapDistrictStyle,
  type MapAreaDef,
  type MapSurfaceDef,
  type MapLotDef,
  type MapPadDef,
  type MapPierDef,
  type MapBoatDef,
  type MapPlaceBay,
  type MapPropDef,
  type Pt2,
} from './world/cityMap';
export { PropInstancer } from './world/propInstancer';
export {
  createAsphaltPbrMaps,
  createSidewalkPbrMaps,
  createGrassPbrMaps,
  createFacadePbrMaps,
  createGlassTowerFacadePbrMaps,
  createBrickFacadePbrMaps,
  createRooftopPbrMaps,
  createAwningCanvasPbrMaps,
  createRoadPaintPbrMaps,
  createBarkPbrMaps,
  createFoliagePbrMaps,
  createUrbanMetalPbrMaps,
  createFabricPbrMaps,
  createCarDetailPbrMaps,
  createHazardConcretePbrMaps,
  createOceanRipplePbrMaps,
  createContactShadowTexture,
  createLightPoolTexture,
  type PbrTextureSet,
} from './world/urbanTextures';
export {
  createIndustrialConcretePbr,
  createCorrugatedSteelPbr,
  createAlienRegolithPbr,
  createTailingsGravelPbr,
} from './world/biomeTextures';

// VFX & Weather
export {
  ParticleSystem,
  getSoftSmokeTexture,
  getSoftGlowTexture,
  PointSpriteCloud,
  billboardCorner,
  type PointSpriteOptions,
  type ParticleEmitOptions,
  type ParticleBurstOptions,
} from './vfx/particles';
export { WeatherSystem, type WeatherMode } from './vfx/weather';
export { ShieldDomes, createShieldMaterial, type ShieldLook, type ShieldUniforms } from './vfx/shieldDome';
export { DecalSystem, type DecalKind, type DecalSpawnOptions } from './vfx/decals';

// AI, Road Networks & Autonomous Traffic/Crowd
export {
  RoadGraph,
  type RoadNode,
  type RoadEdge,
  type SignalState,
  type GridRoadOptions,
  type NetworkNodeInput,
  type NetworkEdgeInput,
} from './ai/roadGraph';
export { steerSeek, steerArrive, steerFlee, steerPursuit, steerSeparation, type Vec2 } from './ai/steering';
export { SpatialHash2D } from './ai/spatialHash';
export {
  TrafficSystem,
  CrowdSystem,
  DEFAULT_TRAFFIC_PROFILE,
  rollDriverTrait,
  rollRageOutcome,
  trafficPaintHex,
  pickTrafficArchetype,
  type TrafficAgent,
  type TrafficArchetype,
  type DriverTrait,
  type RageOutcome,
  type DriverTraitTune,
  type TrafficArchetypeDef,
  type TrafficProfile,
  type ParkingSpotDef,
  type SirenSource,
  type TrafficIncidentEvent,
  type PedestrianAgent,
} from './ai/traffic';
export { AutopilotDriver, type AutopilotOptions, type AutopilotStepInput, type DynamicObstacle } from './ai/autopilot';
export { FlowFieldGrid, type FlowFieldOptions } from './ai/flowField';
export {
  DEFAULT_CROWD_PROFILE,
  RAIN_THIN,
  RAIN_HURRY,
  KERB_IN,
  PED_HP,
  PED_STAGGER_SECONDS,
  PED_KNOCKDOWN_SECONDS,
  PED_KO_SECONDS,
  PED_PUNCH_REACH,
  PED_SHOOT_RANGE,
  nightlifeFactor,
  densityForDistrict,
  rainPace,
  CityMood,
  buildSidewalkNetwork,
  hasRefuge,
  crossingPoint,
  walkSignalSecondsLeft,
  crossingClear,
  nearestWalkPlace,
  faceWalkAlong,
  chooseWalkAtEnd,
  rollPedTemper,
  SidewalkCrowdSim,
  type CrowdDistrictKind,
  type CrowdDensityProfile,
  type CrowdProfile,
  type PedTemperOdds,
  type PedLootTable,
  type SidewalkSegment,
  type WalkPolyline,
  type WalkPlace,
  type Crossing,
  type CornerLinks,
  type SidewalkNetwork,
  type CrossingVehicleView,
  type PedMode,
  type PedTemper,
  type PedHurtResult,
  type SidewalkPed,
  type CrowdCombatEvent,
  type CrowdPlayerTarget,
} from './ai/sidewalks';

// Physics, Vehicles & Character Actors
export { CharacterActor, type CharacterControlInput } from './physics/character';
export { VehicleActor, type VehicleInput, type VehiclePaintMode } from './physics/vehicle';
export { BoatActor, type BoatInput } from './physics/boat';
export { DebrisSystem, type DebrisBurstOptions } from './physics/debris';
export { InterpolatedPose, lerpAngle } from './physics/interpolation';
export {
  FluidSmokeSim,
  ClothSimulation,
  DeformableMudField,
} from './physics/simulations';
export {
  AnimationStateMachine,
  type AnimEventDef,
  type AnimStateOptions,
} from './animation/stateMachine';
export {
  CollisionWorld,
  resolveCircleVsObb,
  colliderMinY,
  colliderMaxY,
  LEGACY_COLLIDER_MIN_Y,
  LEGACY_COLLIDER_MAX_Y,
  type RaycastHit3D,
  type Collider,
  type BoxCollider,
  type CircleCollider,
  type OrientedBoxCollider,
  type ResolveResult,
  type RaycastHit,
} from './physics/collision';

// Rendering Pipeline & Shader Toolkits
export {
  RenderPipeline,
  type PipelineOptions,
  type PipelineSettingsSnapshot,
} from './render/pipeline';
export { EnergyBloomPass, type EnergyBloomOptions } from './render/webgl/EnergyBloomPass';
export { GtaoPass, type GtaoOptions } from './render/webgl/GtaoPass';
export { SsrPass } from './render/webgl/SsrPass';
export { CinematicGradePass } from './render/webgl/CinematicPass';
export { AGX_GLSL } from './render/webgl/agxGlsl';
export {
  HEX_TILING_GLSL,
  SPECULAR_AA_GLSL,
  METAMATERIAL_CAR_GLSL,
  RETROREFLECT_GLSL,
  WET_PUDDLE_GLSL,
  SILHOUETTE_RIM_GLSL,
} from './render/webgl/surfaceGlsl';
export {
  POM_GLSL,
  INTERIOR_MAPPING_GLSL,
  ADVANCED_BRDF_GLSL,
  applyPomMaterial,
  applyInteriorMapping,
  applyAdvancedBrdf,
  type PomMaterialOptions,
  type InteriorMappingOptions,
  type AdvancedBrdfOptions,
} from './render/webgl/advancedMaterials';
export {
  computeCascadeSplits,
  CascadedShadowMaps,
  VsmPageTable,
  type CsmOptions,
  type VsmPage,
} from './render/webgl/csm';
export {
  MAX_CLUSTERED_LIGHTS,
  CLUSTERED_LIGHTS_GLSL,
  ClusteredLightGrid,
  AREA_LIGHTS_GLSL,
  AreaLightSystem,
  type LocalPointLight,
  type SphereAreaLight,
} from './render/webgl/lightingAdvanced';
export {
  evaluateShL2,
  chebyshevVisibility,
  IrradianceProbeGrid,
  SsgiPass,
  type IrradianceProbe,
} from './render/webgl/gi';
export {
  cornetteShanksPhase,
  FroxelFogPass,
  type FroxelFogOptions,
} from './render/webgl/froxelFog';
export {
  halton,
  kelvinToRgb,
  TaaPass,
  Fsr1Pass,
  CameraPostPass,
  HiZOcclusionCuller,
  SoftwareVrsMask,
} from './render/webgl/postAdvanced';
export { bakeProceduralSkyIbl, type SkyIblPalette } from './render/webgl/skyIbl';
export { PrintedConstruction, printCutFeature, createPrintWireMaterial, PRINT_CUT_FEATURE_ID, type PrintUniforms, type PrintedConstructionOptions } from './webgpu/stylized/printedConstruction';
// Sign Off stylized toolkit — WebGPU / TSL (node materials; `DynamicFlashLights` also still patches classic materials).
export {
  DynamicFlashLights,
  FLASH_SLOTS,
  FLASH_GLSL,
  FLASH_FEATURE_ID,
  type FlashFlicker,
  type FlashUniformBlock,
} from './webgpu/stylized/flashLights';
export {
  createStylizedRimController,
  applyBandedRimShader,
  BandedLambertLightingModel,
  BANDED_RIM_FEATURE_ID,
  setStylizedOutlineSize,
  computeWeldedOutlineNormals,
  outlineGeometryView,
  stylizedOutlineMaterial,
  addStylizedOutline,
  createReflectionPlane,
  addPlanarReflection,
  type StylizedRimController,
  type ReflectionPlane,
} from './webgpu/stylized/stylizedShaders';
export {
  BroadcastPost,
  BroadcastNode,
  BROADCAST_BLOOM_LEVELS,
  NEUTRAL_BROADCAST_GRADE,
  type BroadcastGrade,
  type BroadcastNodeOptions,
  type BroadcastUniforms,
  type BroadcastEffectContext,
} from './webgpu/stylized/broadcastPost';
export {
  probeWebGpuLimits,
  holdShadows,
  disposeGpuDeferred,
  guardLensflareForRenderTarget,
  type WebGpuLimitsReport,
} from './render/webgpu/bootstrap';
export {
  createAdaptivePipeline,
  type RendererBackend,
  type AdaptivePipelineOptions,
  type AdaptivePipelineHandle,
} from './render/webgpu/webgpuPipeline';
export { ComputeSwarmField, type SwarmOptions } from './vfx/swarmField';
export {
  BvhPathTracer,
  type BvhTriangle,
  type BvhNode,
  type RayHit,
} from './render/webgpu/bvhRaytracer';

// Assets & GLTF/GLB Model Loader
export { AssetLibrary, type CloneModelOptions } from './assets/gltfLibrary';
export {
  VehicleGlbLibrary,
  VehicleGlbLoadError,
  CAR_PART_KIND,
  classifyCarMaterial,
  buildTaggedArchetypeGeometry,
  type VehicleInstanceHandle,
  type VehicleMaterial,
} from './assets/vehicleGlb';
export {
  UPPER_BONES,
  BAKE_FPS,
  CHARACTER_CULL_MARGIN,
  poseForWeapon,
  bakeTrack,
  ClipBank,
  Pose,
  Layer,
  ContactShadows,
  CharacterBatch,
  CharacterModel,
  HeldWeapons,
  CharacterBodies,
  type BodyKind,
  type CrowdLook,
  type OutfitSlot,
  type Outfit,
  type HeldWeaponKind,
  type HeldWeaponDef,
  type CharacterBodiesOptions,
  type ArmedPose,
  type CullBounds,
  type BakedTrack,
  type ClipData,
  type CharacterTemplate,
  type CharacterTemplateInput,
} from './assets/characterBatch';

// UI & HUD Toolkits
export { MinimapRadar, projectToRadar, type RadarBlip, type RadarRenderState } from './ui/radar';
export { TouchControls, computeStickAxes, type TouchActionDef, type TouchControlsState } from './ui/touchControls';
export { EngineProfiler, type EngineProfilerOptions } from './ui/profiler';
export {
  DebugDiagnostics,
  type DebugDiagnosticsOptions,
  type DebugLogEntry,
  type DebugLogLevel,
} from './ui/debugDiagnostics';
export {
  BenchmarkRunner,
  computeBenchmarkStats,
  formatBenchmarkTable,
  type BenchmarkScenario,
  type BenchmarkRow,
  type BenchmarkReport,
} from './ui/benchmark';
export {
  FirstPersonViewModelRig,
  type ViewModelSlot,
  type ViewModelUpdateInput,
} from './ui/viewmodel';
export {
  WorldMapOverlay,
  worldToMapPixel,
  mapPixelToWorld,
  type WorldMapBounds,
  type WorldMapMarker,
  type WorldMapRenderInput,
} from './ui/worldMap';

// Tactical Combat & Arsenal
export {
  resolveHitscan,
  stepProjectile,
  type WeaponKind,
  type WeaponSpec,
  type RoleId,
  type RoleSpec,
  type HitTarget,
  type HitscanOutcome,
  type BallisticProjectile,
  type SplashHit,
} from './combat/weapons';

// Procedural Music, Percussion & Formant Voice
export { noteMidi, parseNotes, midiHz } from './audio/notes';
export { getNoiseBuffer } from './audio/noise';
export { DRUMS, DRUM_HITS, parseSteps, type Drum } from './audio/drums';
export {
  MUSIC_USES,
  MUSIC_LAYERS,
  type MusicUse,
  type MusicLayer,
  type PadTone,
  type BellTone,
  type ArpMode,
  type StepRate,
  type ArpTone,
  type LeadTone,
  type MusicChord,
  type MusicDrum,
  type MusicBar,
  type MusicScoreSection,
  type MusicSection,
  type MusicDef,
} from './audio/musicTypes';
export {
  ProceduralMusicEngine,
  scoreBars,
  parsePhrase,
  type ScoreBar,
} from './audio/musicEngine';
export { MusicDirector } from './audio/musicDirector';
export {
  FormantVoice,
  DEFAULT_VOICE_PROFILE,
  type VocalKind,
  type VoiceProfile,
} from './audio/formantVoice';

// Ambient Fauna & Wildlife (Stray Dogs, Leashed Walkers, Seagulls, Offshore Predator & Data-Driven Herds)
export {
  DogPackSystem,
  SeagullFlockSystem,
  OffshorePredatorSystem,
  WildlifeHerdSystem,
  DEFAULT_PREDATOR_SAFE_DISTANCE,
  type DogMode,
  type DogAgent,
  type DogRunnerView,
  type DogVehicleView,
  type PredatorState,
  type WildlifeKind,
  type WildlifeMode,
  type WildlifeAnimal,
  type WildlifePoseNodes,
  type WildlifeSpeciesDef,
} from './ai/wildlifeAndDogs';

// WebGPU / TSL pipeline (Render Lab port). Namespaced to avoid clashing with the legacy WebGL exports above
// (WindField, QuadtreeTerrain, holdShadows, …); also published as the `fresnel-engine/webgpu` subpath.
export * as gpu from './webgpu';
