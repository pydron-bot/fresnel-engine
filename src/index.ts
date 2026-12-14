export { ENGINE_VERSION } from './version';

// Core Runtime
export { EngineLoop, type EngineLoopOptions, type FrameProbe } from './core/loop';
export {
  HITCH_THRESHOLDS_MS,
  FRAME_HISTOGRAM_EDGES_MS,
  percentile,
  percentileSorted,
  summarizeFrames,
  frameHistogram,
  formatHistogram,
  emptyHitchCounts,
  addHitch,
  countHitches,
  hitchCause,
  describeHitch,
  aggregateHitches,
  FrameRing,
  type FrameSummary,
  type FrameHistogram,
  type HitchCounts,
  type HitchRecord,
  type HitchAggregate,
  type HitchCauseTotal,
} from './core/frameStats';
export {
  BenchScenarioRunner,
  type BenchScenarioDef,
  type BenchStep,
  type BenchRun,
  type BenchPhase,
  type BenchHost,
  type BenchRunnerOptions,
} from './core/benchRunner';
export { GameWorld, defineComponent, type ComponentType, type EntityId, type GameSystem } from './core/ecs';
export { EventBus, type EventMap, type EventHandler } from './core/events';
export { SceneManager, type GameScene } from './core/sceneManager';
export { InputManager, type InputSnapshot } from './core/input';
export { GameCameraRig, type CameraRigMode, type CameraTargetState } from './core/camera';
export { AudioBus } from './core/audio';
export { SaveStore, type SaveStoreOptions, type StorageLike } from './core/storage';
export { SeededRandom } from './core/random';
export {
  detectDevice,
  computeSafePixelRatio,
  bindViewportResize,
  type QualityTier,
  type DeviceInfo,
} from './core/quality';
export { QualityManager, QUALITY_TIERS, defaultTierFor, type QualityManagerOptions } from './core/qualityManager';

// World & Environment Systems
export { WindField } from './world/wind';
export { TerrainSystem, type TerrainOptions } from './world/terrain';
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
  type TrafficPhysicsTables,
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
  stepVehicle,
  launch as launchVehicle,
  createVehicleState,
  copyVehicleState,
  forwardSpeed,
  lateralSpeed,
  speed as vehicleSpeed,
  taperLimit,
  terminalSpeed,
  driverDoorPosition,
  wrapAngle as wrapVehicleAngle,
  lerpAngle as lerpVehicleAngle,
  makeBody,
  CAR_BODY,
  SEDAN as ARCADE_SEDAN,
  GRAVITY as ARCADE_GRAVITY,
  BOOST_ACCEL,
  BOOST_TOP_SPEED,
  BURNOUT_SPEED,
  FLAT_TOP,
  FLAT_ACCEL,
  FLAT_BRAKE,
  FLAT_GRIP,
  FLAT_LAT,
  FLAT_SCRUB,
  FLAT_PULL,
  SPIN_GRIP,
  SPIN_RECOVER,
  BIKE_THROW_IMPACT,
  MAX_LEAN,
  slideOnSide,
  bikeThrows,
  bikeLean,
  leanOf,
  type VehicleSpec,
  type VehicleState,
  type VehicleControls,
  type Tyres,
  type CarBody,
} from './physics/arcadeVehicle';
export {
  collideVehicleStatic,
  collideVehicles,
  bodiesMayTouch,
  bodyOf,
  bodyDistance,
  carCircles,
  PitCredit,
  CLEARANCE,
  CAR_RESTITUTION,
  SPIN_FULL_DV,
  SPIN_MIN_DV,
  SPIN_FULL_SPEED,
  PIT_MIN_SPIN,
  PIT_MIN_SPEED,
  PIT_MIN_OWN_SPEED,
  PIT_TURN,
  PIT_REPEAT,
  PIT_COP_BONUS,
  type CarContact,
  type Spinnable,
} from './physics/vehicleContacts';
export {
  RAMP_SIZES,
  RAMP_LENGTH,
  RAMP_WIDTH,
  RAMP_HEIGHT,
  RAMP_PITCH,
  LAUNCH_SPEED,
  KICK as RAMP_KICK,
  rampSolids,
  addRampSolids,
  enteringRamp,
  rampHeight,
  rideRamps,
  jumpAirtime,
  rampBodyPitch,
  rampSurfaceHeight,
  type Ramp,
  type RampKind,
  type RampRect,
  type RampEvent,
} from './physics/ramps';
export {
  LEAN_FOLLOW,
  RIDE_HIP,
  TIPPED_ROLL,
  TIPPED_LIFT,
  BIKE_THROW_STUN,
  BIKE_THROW_HURT,
  followLean,
  drawnLean,
  throwPush,
  stepTipped,
} from './physics/twoWheelers';
export {
  SURFACE,
  GROUND_GRIP,
  MUD,
  MUD_WETNESS,
  SNOW_DUST,
  SNOW_DEEP,
  DUST_TAKE,
  DEEP_TAKE,
  SNOW_GRIP,
  gripOf,
  rideGrip,
  isLoose,
  crunchOf,
  RURAL,
  RURAL_GROUNDS,
  RELIEFS,
  RURAL_CELL,
  LAWN_SIDE,
  LAWN_FRONT,
  VERGE,
  LEVEL_SLACK as ROAD_LEVEL_SLACK,
  isRuralKind,
  isLandKind,
  ruralCode,
  fillPolygon,
  bakeRuralField,
  ruralAt,
  stampCountryGround,
  SurfaceRoads,
  surfaceSampler,
  type Surface,
  type GroundGrip,
  type GroundRide,
  type GroundShape,
  type RuralField,
  type LawnLot,
  type SurfaceDeck,
  type SurfaceRoadSpec,
  type SurfaceRoadHit,
  type SurfaceSampler,
} from './world/looseGround';
export {
  StuntTracker,
  stuntPoints,
  stuntLabel,
  landingDamage,
  NearMissTracker,
  MIN_AIRTIME,
  STUNT_PER_SECOND,
  STUNT_PER_METRE,
  STUNT_PER_HALF_TURN,
  STUNT_GREAT,
  STUNT_INSANE,
  LANDING_THRESHOLD,
  LANDING_PER_MS,
  NEAR_MISS_DIST,
  NEAR_MISS_MIN_GAP,
  NEAR_MISS_SPEED,
  NEAR_MISS_REPEAT,
  type StuntResult,
} from './physics/stunts';
export {
  Nitro,
  nitroDriftFill,
  NITRO_SECONDS,
  NITRO_MIN,
  NITRO_START,
  NITRO_DRIFT,
  NITRO_NEAR_MISS,
  NITRO_STUNT,
  NITRO_DRIFT_SLIP,
  NITRO_DRIFT_SPEED,
} from './physics/nitro';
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
export { PrintedConstruction, printCutFeature, createPrintWireMaterial, PRINT_CUT_FEATURE_ID, type PrintUniforms, type PrintedConstructionOptions } from './webgpu/stylized/printedConstruction';
// Sign Off stylized toolkit — WebGPU / TSL (node materials; `DynamicFlashLights` also still patches classic materials).
export {
  DynamicFlashLights,
  FLASH_SLOTS,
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
export { ComputeSwarmField, type SwarmOptions } from './vfx/swarmField';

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
  applyCarWear,
  carWearColor,
  carNoise,
  ubNoise,
  carNoiseBytes,
  carNoiseTexture,
  carLookUniforms,
  setCarLookLight,
  CAR_NOISE_SIZE,
  CHARRED_COLOUR,
  CHARRED_ROUGHNESS,
  type CarWearTarget,
} from './assets/carWear';
export {
  CarPartDebris,
  CAR_PARTS,
  DEBRIS_GRAVITY,
  DEBRIS_FLOOR,
  PART_REST,
  PART_BOUNCE,
  blastPieces,
  mergeCarParts,
  createCarPartMaterial,
  type CarPartName,
  type CarPartDebrisOptions,
} from './vfx/carDebris';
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

// Input: the virtual-controller system (floating sticks, point-to-steer, pedal pad, per-device action layer, tuning)
export * from './input/index';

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
export { copyText, shareText, downloadText } from './ui/shareText';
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
export {
  PlayerHealth,
  MAX_HEALTH,
  MAX_ARMOUR,
  REGEN_DELAY,
  REGEN_TO,
  REGEN_RATE,
  OWN_CAR_BLAST_DAMAGE,
  OWN_CAR_THROW_SPEED,
  OWN_CAR_STUN,
  NPC_PUNCH_DAMAGE,
  NPC_SHOT_DAMAGE,
  NPC_FAR,
  NPC_FAR_DAMAGE,
  NPC_VEHICLE_SHARE,
  HELI_FOOT_DAMAGE,
  HELI_CAR_DAMAGE,
  FIRE_PLAYER_DPS,
  FIRE_PLAYER_TICK,
  HEALTH_PICKUP,
  ARMOUR_PICKUP,
  LETHAL,
  npcShotDamage,
  blastDamage,
  type PlayerHurtEvent,
  type PlayerHealthHooks,
} from './combat/playerHealth';
export {
  createDamage,
  resetDamage,
  markPlayerHit,
  blamesPlayer,
  impactDamage,
  crashDamage,
  applyDamage,
  ignite,
  stepDamage,
  damageStage,
  burnLeft,
  bodyworkDamage,
  blastFalloff,
  blastVehicle,
  damageFxRates,
  wreckFlames,
  carWear,
  wearRoll,
  wearSeed,
  SMOKE_AT,
  FIRE_AT,
  BURN_RATE,
  DOOM_SECONDS,
  ATTRIBUTION_SECONDS,
  IMPACT_THRESHOLD,
  DAMAGE_PER_MS,
  RAMMER_SHARE,
  PLAYER_CRASH_SHARE,
  BLASTS,
  PLAYER_CAR_FUSE,
  CHAIN_FUSE_MIN,
  CHAIN_FUSE_SPREAD,
  DETONATE_FUSE,
  BOOM_SCORE_RANGE,
  FIRE_RADIUS,
  FIRE_LIFE,
  FIRE_CAR_DPS,
  fireReach,
  WRECK_FLAMES,
  WRECK_EMBERS,
  WRECK_SMOULDER,
  KEPT_CLEAN,
  type DamageState,
  type DamageStage,
  type BlastSpec,
  type BlastKind,
  type DamageFxRates,
} from './physics/vehicleDamage';
export {
  Stingers,
  stingerAcross,
  stingerTouches,
  burstTyres,
  stungStall,
  stepRim,
  STINGER_ROAD_WIDTH,
  STINGER_LENGTH,
  STINGER_REACH,
  STINGER_LIFE,
  STINGER_BITES,
  MAX_STINGERS,
  STINGER_UNROLL,
  DROP_BEHIND,
  SLEW_SPEED,
  SLEW_YAW,
  SLEW_SLIDE,
  PULL as STINGER_PULL,
  STUNG_STALL,
  RIM_STREAK,
  RIM_MARK,
  RIM_SPARKS,
  RIM_SPARK_SPEED,
  type Stinger,
  type StingerPlace,
  type StingerRoads,
  type StingerRoadHit,
  type StingerPose,
  type RimState,
} from './physics/stinger';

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

// WebGPU / TSL library (Render Lab port), namespaced as `gpu` (some names, e.g. WindField, also exist among the
// engine's world modules above); also published as the `fresnel-engine/webgpu` subpath.
// WebGPU-native game renderer (also available as `gpu.*` and from `fresnel-engine/webgpu`).
export {
  GamePipeline,
  GameSky,
  GAME_SETTING_OVERRIDES,
  TIER_PRESET,
  RUNTIME_EFFECT_TIERS,
  runtimeEffectStep,
  backendFromUrl,
  tierFromUrlOrDevice,
  type GamePipelineOptions,
  type GameSkyOptions,
  type PipelineSkySource,
  type PostEffect,
  type PostEffectContext,
  GameBenchmark,
  benchRequestFromUrl,
  formatGameBenchReport,
  type GameBenchmarkOptions,
  type GameBenchScenario,
  type GameBenchStep,
  type GameBenchReport,
  type GameBenchScenarioResult,
} from './webgpu/game';
export { PerfProbe, diffPerfCounters, type PerfCounters, type PerfProbeOptions, type CompileEvent } from './webgpu/core/perfProbe';
export * as gpu from './webgpu';
