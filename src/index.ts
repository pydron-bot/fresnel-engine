// Core runtime and renderer. Since 7.0 the genre kits are separate entry points: `fresnel-engine/urban`,
// `fresnel-engine/vehicles`, `fresnel-engine/characters`, `fresnel-engine/combat` and `fresnel-engine/stylized`
// (`src/kits/*/index.ts`; docs/MIGRATION_7_0.md).
export { ENGINE_VERSION } from './version';

// Core Runtime
export { EngineLoop, type EngineLoopOptions, type FrameProbe } from './core/loop';
export { FramePacer, type FramePacerOptions } from './core/framePacer';
export {
  freezeStaticTransforms,
  thawStaticTransforms,
  updateStaticTransform,
  countFrozenTransforms,
  type FreezeStaticOptions,
  type FreezeStaticStats,
} from './core/staticTransforms';
export { allAtOnce, inSteps, named, type Rest, type Steps } from './core/steps';
export { retryFetch, type RetryFetchOptions } from './core/retryFetch';
export { LoadProgress, trackFetchProgress, yieldToPaint, type LoadProgressState, type LoadStage } from './core/loadProgress';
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
  isPausedInterval,
  PAUSE_GAP_MS,
  type FrameGapEvidence,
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
export { GameCameraRig, type CameraRigMode, type CameraTargetState, type ChaseFeel } from './core/camera';
export {
  OverheadCameraRig,
  type OverheadRoomBounds,
  type OverheadTargetState,
  type OverheadFraming,
  type VisibleGroundBounds,
  type EdgeProjection,
} from './core/overheadCamera';
export { AudioBus } from './core/audio';
export { SaveStore, keepOriginal, type SaveStoreOptions, type StorageLike } from './core/storage';
export { deprecate, type Deprecation } from './core/deprecate';
export { SeededRandom } from './core/random';
export {
  detectDevice,
  computeSafePixelRatio,
  bindViewportResize,
  type QualityTier,
  type DeviceInfo,
} from './core/quality';
export { QualityManager, QUALITY_TIERS, defaultTierFor, type QualityManagerOptions } from './core/qualityManager';
export {
  GpuBudgetGovernor,
  type BudgetSample,
  type EffectBudget,
  type GpuBudgetGovernorOptions,
  type GpuGovernorStats,
} from './core/gpuGovernor';

// World & Environment Systems
export { WindField } from './world/wind';
export { TerrainSystem, type TerrainOptions, type TerrainPalette } from './world/terrain';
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
export { BeamLitRain, type BeamLitRainOptions, type BeamPairInput } from './vfx/beamLitRain';
export { DecalSystem, type DecalKind, type DecalSpawnOptions } from './vfx/decals';
export {
  EffectsSystem,
  FxPointLights,
  EFFECTS_TIERS,
  decalSinkFrom,
  type EffectsSystemOptions,
  type EffectsTierSettings,
  type FxLightSink,
  type FxDecalSink,
  type LateLayerExtra,
} from './vfx/effects';
export { ExplosionFx, type ExplosionOptions } from './vfx/explosions';
export { FireFx, type FireOptions } from './vfx/fire';
export { SmokeFx, smokeGrey, type SmokeColumnOptions } from './vfx/smoke';
export { FxParticleBatch, FxKind, fxEmit, type FxEmit, type FxLighting, type FxParticleBatchOptions } from './vfx/fxParticles';
export { getFxNoiseTexture, buildFxNoiseData } from './vfx/fxNoise';
export {
  SfxFlipbookLayer,
  SFX_FLIPBOOK_SPECS,
  SFX_FLIPBOOK_KINDS,
  computeFlipbookFrame,
  computeFlipbookCellUv,
  flipbookCellSizeForTier,
  type SfxFlipbookKind,
  type SfxFlipbookSpec,
  type SfxFlipbookSpawnOptions,
  type SfxFlipbookLayerOptions,
  type FlipbookFrameSample,
} from './vfx/sfxFlipbook';
export {
  SfxVolumetricHero,
  SFXLAB_NOISE_SIZE,
  SFXLAB_NOISE_SEED,
  generateSfxLabNoiseBytes,
  getSfxLabNoise3DTexture,
  type SfxVolumetricHeroOptions,
} from './vfx/sfxVolumetric';
export { LateLayerPassNode, placeholderDepthNode, type LateLayer } from './webgpu/post/lateLayer';
export { LensFlares, FLARES, FLARE_TIERS, flareBeam, type FlareKind, type FlareLight, type LensFlaresOptions } from './vfx/lensFlares';
export { GlowSprites, GLOW, BEAM_LAMP, GLOW_GRAZE, glowShapeAlpha, type GlowShape, type GlowFacing } from './vfx/glowSprites';
export { emitLampHalos, lampHaloAmount, type LampHaloOptions } from './vfx/lampHalos';

// AI, Road Networks & Autonomous Traffic/Crowd
export { steerSeek, steerArrive, steerFlee, steerPursuit, steerSeparation, type Vec2 } from './ai/steering';
export { SpatialHash2D } from './ai/spatialHash';
export { FlowFieldGrid, type FlowFieldOptions } from './ai/flowField';

// Physics (generic; vehicles and characters are in `fresnel-engine/vehicles` and `fresnel-engine/characters`)
export { DebrisSystem, type DebrisBurstOptions } from './physics/debris';
export { InterpolatedPose, lerpAngle } from './physics/interpolation';
// Vehicle-agnostic 2D steering helpers, kept in core for the input layer (moved from `physics/arcadeVehicle` in 7.0).
export { wrapAngle as wrapVehicleAngle, type VehicleControls } from './core/math2d';
// v6.5.0 Curbside Phase 4: the original's smooth time of day, light-space shadow fit, lamp table and world light.
export {
  TimeOfDay,
  KEYS as SKY_KEYS,
  CYCLE_SECONDS,
  START_HOUR,
  SUNRISE,
  SUNSET,
  SUN_PEAK,
  MIN_LIGHT_ELEVATION,
  MOON_DIR,
  SKY_SUN_DEPTH,
  createSkyState,
  sampleSky,
  sunDirection,
  skySunDirection,
  morningMist,
  lateness,
  wrapHour,
  isDaylight,
  type SkyState,
  type SkyKey,
  type SkyBand,
} from './world/timeOfDay';
export {
  julianDay,
  obliquity,
  sunEcliptic,
  moonEcliptic,
  eclipticToEquatorial,
  greenwichSiderealTime,
  equatorialToWorld,
  equatorialDirection,
  moonBrightness,
  computeSkyEphemeris,
  createSkyEphemeris,
  moonPhaseName,
  deltaT,
  ephemerisDay,
  type EclipticPosition,
  type Equatorial,
  type SkyEphemeris,
} from './world/astronomy';
export * from './world/solarSystem';
export * from './world/eclipses';
export * from './world/meteors';
export * from './world/eventDirector';
export {
  SHADOW_MAX_HEIGHT,
  SHADOW_VIEW_MARGIN,
  SHADOW_SIZE_STEP,
  SHADOW_CASTER_REACH,
  createShadowBox,
  fitShadowBox,
  applyShadowBox,
  holdHalf,
  type ShadowBox,
  type GroundRect,
} from './world/sunShadow';
export { createHorizonBackdrop, edgeRadius, ringHeight, type HorizonBackdropOptions } from './world/horizonBackdrop';
export { bakeKitPiece, scatterOnRing, mergeBackdrop, type KitPalette, type RingSpot, type RingLayout } from './world/natureBackdrop';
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
  PED_ONLY_TAG,
  VEHICLE_SOLIDS,
  colliderMinY,
  colliderMaxY,
  LEGACY_COLLIDER_MIN_Y,
  LEGACY_COLLIDER_MAX_Y,
  type RaycastHit3D,
  type Collider,
  type BoxCollider,
  type CircleCollider,
  type CircleContact,
  type OrientedBoxCollider,
  type ResolveResult,
  type RaycastHit,
} from './physics/collision';

// Rendering Pipeline & Shader Toolkits
export { ComputeSwarmField, type SwarmOptions } from './vfx/swarmField';

// Assets & GLTF/GLB Model Loader
export { AssetLibrary, bakeInstancedModel, type CloneModelOptions } from './assets/gltfLibrary';

// Input: the virtual-controller system (floating sticks, point-to-steer, pedal pad, per-device action layer, tuning)
export * from './input/index';

// UI & HUD Toolkits
export {
  TouchControls,
  computeStickAxes,
  computeClassicStick,
  computePointStick,
  computeTouchSteeringOutput,
  computeClassicChord,
  buildClassicPedalLayout,
  hitTestClassicPedals,
  normalizeTouchSteering,
  CLASSIC_STICK_RADIUS,
  CLASSIC_STEER_DEADZONE,
  CLASSIC_STEER_EXPO,
  POINT_DRIVE_DEADZONE,
  POINT_DRIVE_EXPO,
  CLASSIC_PEDAL_REACH,
  CLASSIC_CHORD_INTO_HAND,
  CLASSIC_CHORD_INTO_GAS,
  CLASSIC_PAD_WIDTH,
  CLASSIC_PAD_HEIGHT,
  type TouchActionDef,
  type TouchControlsState,
  type TouchControlsOptions,
  type TouchSteeringMode,
  type TouchSteeringInput,
  type TouchHapticsSink,
  type ClassicPedalCircle,
  type ClassicPedalLayout,
  type ClassicPedalResult,
} from './ui/touchControls';
export { EngineProfiler, type EngineProfilerOptions } from './ui/profiler';
export {
  DebugDiagnostics,
  type DebugDiagnosticsOptions,
  type DebugLogEntry,
  type DebugLogLevel,
} from './ui/debugDiagnostics';
export {
  SessionRecorder,
  SESSION_FORMAT,
  type SessionReport,
  type SessionSegment,
  type SessionEvent,
  type SessionSource,
  type SessionPlace,
  type SessionSpot,
  type PageView,
  type Reading,
} from './core/sessionReport';
export type { LightingHealth } from './core/lightingHealth';
export {
  BenchmarkRunner,
  computeBenchmarkStats,
  formatBenchmarkTable,
  type BenchmarkScenario,
  type BenchmarkRow,
  type BenchmarkReport,
} from './ui/benchmark';
export {
  LAST_RECOVERY_KEY,
  RendererRecovery,
  RECOVERY_WINDOW,
  hasRecentRecovery,
  recoveryStores,
  releaseGpu,
  releaseThenGo,
  showRendererLost,
  type GpuReleasable,
  type RecoveryOutcome,
  type RecoveryStores,
  type RendererLostCard,
  type RendererRecoveryOptions,
} from './core/rendererRecovery';
export { FirstPicture, looksFlat, type FirstPictureOptions } from './core/firstPicture';
export { eventTime } from './core/eventTime';
export { copyText, shareText, downloadText } from './ui/shareText';
export {
  FirstPersonViewModelRig,
  type ViewModelSlot,
  type ViewModelUpdateInput,
} from './ui/viewmodel';

// Procedural Music & Percussion
export { noteMidi, parseNotes, midiHz } from './audio/notes';
export { getNoiseBuffer } from './audio/noise';
export { suspendWhenHidden, holdParamAt } from './audio/lifecycle';
export { WeatherSound } from './audio/weatherSound';
export { SoundKit, parseSoundPack, playEngine, engineMix, hear, type SoundClip, type SoundSpec, type PlayOptions, type EngineLayer, type Heard } from './audio/soundPack';
export { SoundSpace, PlacedSound, WidePlace, locate, type SoundSpaceOptions, type SoundWalls, type SoundLaw, type Ear, type PlaceOptions } from './audio/soundSpace';
export { WideSound } from './audio/wideSound';
export * from './world/contrails';
export { DRUMS, DRUM_HITS, parseSteps, type Drum } from './audio/drums';
export { KIT_DRUMS, COMP_TONES, KIT_RATE, renderKitDrum, renderComp, renderStringBass, type KitDrum, type CompTone, type StringBass } from './audio/bandKit';
export { SCALES, parseChord, parseKey, voiceChord, degreeMidi, midiNote, type ChordSymbol, type MusicKey, type ScaleName } from './audio/chords';
export { song, songSeconds, parseBeat, type SongSheet, type SongPart } from './audio/songSheet';
export { AdaptiveScore, TENSION_LEVELS, type AdaptiveScoreOptions, type ScoreHost, type TensionLevel, type ScoreLayer } from './audio/adaptiveScore';
export { Mixer, ceilingCurve, type MixerOptions, type StripOptions } from './audio/mixer';
export { Rack, glide, type SoundEffect } from './audio/rack';
export { Equalizer, equalizerCurve, type EqualizerBand, type BandKind, type FollowBand } from './audio/equalizer';
export {
  Compressor, Gate, Expander, Limiter, TransientShaper, ThreeBands,
  type CompressorOptions, type GateOptions, type ExpanderOptions, type LimiterOptions, type TransientOptions, type ThreeBandsOptions, type BandOptions,
} from './audio/dynamics';
export {
  Reverb, Delay, Chorus, Flanger, Phaser, Tremolo, Drive, Tape, Crusher, PitchShift, StereoWidth, Sweep, roomImpulse,
  type SoundQuality, type ReverbOptions, type ReverbSettings, type DelaySettings, type ChorusSettings, type FlangerSettings, type TremoloSettings, type DriveSettings, type DriveKind,
  type TapeSettings, type CrusherSettings, type PitchShiftSettings, type StereoWidthSettings, type SweepSettings,
} from './audio/effects';
export {
  SoundDesk, EFFECTS, SOUND_CHAINS, onCurve,
  type DeskState, type DeskStrip, type DeskEffect, type EffectKind, type Knob, type KnobCurve, type KnobSettings, type KnobValue,
} from './audio/soundDesk';
export { SoundMeter, RunningLoudness, measureSoundCost, type SoundReading, type SoundMeterOptions } from './audio/soundMeter';
export { measureLoudness, measureSpectrum, guessKeys, pulseClarity } from './audio/loudness';
export {
  MUSIC_USES,
  MUSIC_LAYERS,
  MUSIC_OVERLAYS,
  type MusicOverlay,
  type BasslineTone,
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
  type MusicEngineOptions,
} from './audio/musicEngine';
export { MusicDirector } from './audio/musicDirector';

// WebGPU / TSL library (Render Lab port), namespaced as `gpu` (some names, e.g. WindField, also exist among the
// engine's world modules above); also published as the `fresnel-engine/webgpu` subpath.
// WebGPU-native game renderer (also available as `gpu.*` and from `fresnel-engine/webgpu`).
export {
  GamePipeline,
  GameSky,
  GAME_SETTING_OVERRIDES,
  TIER_PRESET,
  RUNTIME_EFFECT_TIERS,
  RECORD_SLICE_MS,
  LOADING_SLICE_MS,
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
  formatPaused,
  type GameBenchmarkOptions,
  type GameBenchScenario,
  type GameBenchStep,
  type GameBenchReport,
  type GameBenchScenarioResult,
  FrameOverrides,
  holdShaderCaches,
  freeWorld,
  logGpuUse,
  WorldSlot,
  type ShaderCacheHold,
  type FreedWorld,
  type GpuUse,
  type GpuUseLog,
} from './webgpu/game';
export { PerfProbe, diffPerfCounters, type PerfCounters, type PerfProbeOptions, type CompileEvent } from './webgpu/core/perfProbe';
export {
  AGX_GRADE_BASE,
  DEFAULT_AGX_GRADE_TUNING,
  AGX_GRADE_PRESETS,
  packAgxGradeUniforms,
  evalAgxGradeCpu,
  createAgxGradeUniforms,
  agxGradeNode,
  type AgxGradeTuning,
  type AgxGradeUniforms,
} from './webgpu/grade/agxGrade';
export * as gpu from './webgpu';

// Reusable UI Kit (menu stack, spatial nav, multi-touch tap, settings sheet, screen shells)
export { textSetter, styleSetter, hiddenSetter, classSetter } from './ui/domWrite';
export {
  TapTracker,
  onTap,
  bindTapListeners,
  delegateTaps,
  TAP_SLOP,
  TAP_EDGE,
  TAP_MAX_MS,
  FLING_GAP_MS,
  CLICK_TRAIL_MS,
  CLICK_TRAIL_PX,
  TAP_STILL,
  TAP_BUTTON,
  TAP_IN_LIST,
  TAP_HUD,
  TAP_HUD_REACH,
  TAP_PRESSED_CLASS,
  tapCounts,
  type TapRect,
  type TapRule,
  type TapLoss,
  type TapCount,
  type OnTapOptions,
} from './ui/tap';
export {
  MenuNav,
  selectNearestNavIndex,
  menuButton,
  overlay,
  keyToNavCommand,
  type NavCommand,
  type NavRect,
  type NavItem,
  type MenuButtonOptions,
  type Panel,
} from './ui/menuNav';
export {
  MenuStack,
  ConfirmArm,
  RotateOverlay,
  CountdownOverlay,
} from './ui/menuStack';
export {
  SettingsStore,
  SettingsSheet,
  type SettingsStorageLike,
  type SettingsStoreOptions,
  type SettingsControlSpec,
  type SettingsSectionSpec,
  type SettingsSheetOptions,
} from './ui/settingsSheet';
export {
  TitleScreenShell,
  PauseOverlayShell,
  ToastBanner,
  SpeechBubbleOverlay,
  type TitleButtonSpec,
  type TitleScreenShellOptions,
  type PauseButtonSpec,
  type PauseOverlayShellOptions,
  type ToastOptions,
  type SpeechBubbleItem,
} from './ui/screens';
export {
  FULL_MAP_SCALE_MAX,
  OPEN_SPAN,
  OPEN_SCALE_MIN,
  RADAR_LEGEND,
  mapToScreen,
  mapToWorld,
  mapScaleLimits,
  mapOpenView,
  mapClampView,
  mapZoomView,
  mapPanView,
  mapZoomStep,
  projectRadarBlip,
  type MapBounds2D,
  type MapView2D,
  type MapScaleLimits,
  type RadarBlipProjection,
  type RadarLegendEntry,
} from './ui/mapProjection';
export {
  WANTED_LEVEL_NAMES,
  WANTED_POP_SECONDS,
  WantedHudModel,
  WantedHudWidget,
  ScoreHudWidget,
  RadioToastWidget,
  AreaCardWidget,
  CharacterPickerScreen,
  HowToPlaySheet,
  EndRunOverlay,
  JobCompleteCard,
  PerkPickerOverlay,
  StampBanner,
  FullMapOverlay,
  MomentCardWidget,
  type WantedFrameState,
  type WantedEventKind,
  type EndRunSummary,
  type PerkCardOption,
  type FullMapBlip,
} from './ui/hudScreens';

// Story, Cold-Open & Life-Cycle State Machines (core)
export {
  LifeCycleStateMachine,
  ColdOpenMachine,
  DEFAULT_WASTED_SECONDS,
  DEFAULT_BUSTED_SECONDS,
  COLD_OPEN_CHASE_WAIT,
  COLD_OPEN_CRASH_BY,
  COLD_OPEN_GIVE_UP,
  storyArcOf,
  storyArcRings,
  storyReplayJob,
  nextStoryJobInArc,
  type SpawnPose,
  type LifeCycleSpawns,
  type LifePhase,
  type LifeTransitionEvent,
  type ColdOpenPhase,
  type ColdOpenStepResult,
  type StoryArc,
  type StoryJobDef,
} from './core/storyState';
// Phase 6 Environment & World Effects (1:1 standalone modules)
export {
  WeatherCycle,
  SNOW_SHARE,
  RAIN_SUN_CUT,
  RAIN_FILL_GAIN,
  RAIN_SHADOW_KEEP,
  DEFAULT_WEATHER_CYCLE_OPTIONS,
  rainSun,
  rainShadow,
  rainFill,
  weatherExposureBoost,
  type WeatherCycleOptions,
  type WeatherState,
} from './world/weatherCycle';
export {
  cityGutterMask,
  puddleHashCpu,
  puddleNoiseCpu,
  puddleFbmCpu,
  evalPuddleMaskCpu,
  evalLagardeRippleCpu,
  tyreSprayRate,
  createPuddleUniforms,
  evalPuddleMaskNode,
  evalPuddleWetNode,
  puddleOverlayNode,
  PATCHY_DRY_THRESHOLD,
  PATCHY_DRY_HALF_WIDTH,
  evalDryingThresholdCpu,
  evalPatchyWetnessCpu,
  patchyWetnessNode,
  type PuddleUniforms,
  type PuddleNoise,
  type PatchyPlaceInput,
  type PuddlePatchyOptions,
} from './world/puddles';
export {
  SEE_THROUGH_STUB,
  BAYER_4X4,
  seeThroughRadius,
  canopyCutRadius,
  evalSeeThroughKCpu,
  bayerDiscardCpu,
  createSeeThroughUniforms,
  seeThroughAlphaNode,
  bayer4x4Node,
  seeThroughKNode,
  addSeeThrough,
  addCanopyCut,
  type SeeThroughUniforms,
} from './render/seeThrough';
export {
  FIREWORKS_CENTRE,
  FIREWORKS_RADIUS,
  FIREWORKS_EVERY,
  FIREWORKS_FLASH,
  FIREWORKS_MAX_BURSTS,
  FIREWORKS_COLOURS,
  SEARCHLIGHT_MAX,
  SEARCHLIGHT_APART,
  SEARCHLIGHT_MIN_HEIGHT,
  SEARCHLIGHT_REACH,
  SPRINKLER_CYCLE,
  SPRINKLER_ON,
  FLYOVER_GAP_MIN,
  FLYOVER_GAP_SPREAD,
  FLYOVER_INITIAL_WAIT,
  FLYOVER_SPECS,
  STREET_MOOD,
  UMBRELLA_COLOURS,
  STEAM_EVERY,
  STEAM_TINTS,
  fireworksLevel,
  searchlightHeading,
  sprinklerOn,
  sprinklerAngle,
  flyoverHours,
  steamTintForDistrict,
  waterRippleFrame,
  type SearchlightSpec,
} from './world/worldEffects';
export {
  WATER_DISTURBER_CAPS,
  volumeInSphere,
  WaterDisturbers,
  type WaterBodyInput,
  type WaterSplashEvent,
  type WaterDisturbersOptions,
} from './webgpu/water/disturbers';
export {
  geometryTriangleCount,
  cameraFocalY,
  projectedScreenDiameter,
  selectLodIndex,
  simplifyGeometry,
  buildBoxProxyGeometry,
  encodeAzimuthCell,
  blockImpostorUv,
  bakeBlockImpostor,
  BlockImpostorBatch,
  type SimplifyOptions,
  type InstanceLodLevel,
  type AutoLodLevelSpec,
  type InstanceLodConfig,
  type BlockImpostorBakeOptions,
  type BlockImpostorAtlas,
  type BlockImpostorInstance,
} from './webgpu/core/meshLod';
export {
  distantShadingUniforms,
  createDistantMaterial,
  evalDistantDetailFactor,
  distantDetailFactor,
  classifyVrsRateCpu,
  VariableRateShadingNode,
  type DistantMaterialOptions,
  type VrsRate,
  type VrsReconstructionMode,
  type VrsClassifyInput,
  type VariableRateShadingOptions,
} from './webgpu/core/distantShading';
export {
  hashShaderSource,
  ShaderWarmupCache,
  attachShaderBuildMonitor,
  type MaterialBuildTiming,
  type ShaderWarmupManifest,
  type DeterminismAuditResult,
  type ShaderWarmupCacheOptions,
} from './webgpu/core/shaderCache';
export {
  CLUSTERED_MAX_LIGHTS,
  CLUSTERED_MAX_PER_CLUSTER,
  CLUSTERED_TIER_BUDGETS,
  CLUSTERED_LIGHTING_ID,
  computeSpotBoundingSphere,
  computeClusterZSlice,
  projectViewSphereToUV,
  ClusteredLightManager,
  addClusteredLighting,
  removeClusteredLighting,
  type ClusteredLightKind,
  type ClusteredLightDesc,
  type ClusteredLightHandle,
  type ClusteredTierBudget,
  type ClusteredLightingOptions,
  type ClusteredLightingStats,
  type ClusteredLightingFeatureOptions,
} from './webgpu/lighting/clusteredLights';
