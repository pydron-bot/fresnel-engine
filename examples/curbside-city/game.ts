/**
 * Curbside City — Full-Featured Open-City Synthwave Port built 100% on Fresnel Engine (`v1.2.0`)!
 * Lives strictly inside `fresnel-engine/examples/curbside-city/` (never touches the curbside repo).
 *
 * Features ported onto Fresnel Engine:
 *  - 5 Named Districts (Downtown Core, Neon Arts Quarter, Old Town, Dockside Works, Palm Heights) + Welcome Banners
 *  - Sweeping Downtown Night Searchlights + 100 Lit Skyline Towers + Wet-Puddle Asphalt + Live Signals
 *  - 2 Working Pay 'n' Spray Bays (repair car to 100%, repaint metallic finish, clear all Heat stars!)
 *  - Original stunt ramps & kickers (placed by the original's rules on every map; the City has none), solid sides,
 *    airborne lock-out, hard-landing damage, 180/360 STUNT scoring and style-only nitro (v6.1.0)
 *  - 12 Floating Rotating Pickups ($ Cash, ⚡ Nitro, 🛡️ Health/Repair)
 *  - Wanted Heat 1★-5★ Escalation: 2 Smart Autopilot Police Cruisers + 3★+ Police Searchlight Helicopter!
 *  - Bust Meter, Player Health/Armour (1:1 original, v6.2.1) + Car Durability, WASTED/BUSTED Overlay with 5 Permanent CRED Perk Upgrades (SaveStore)
 *  - Synthwave Radio Stations (`R`) + Police Scanner Barks + Smart `AutopilotDriver` Non-Interactive Showcase!
 *
 * Rendering: WebGPU-native — `GamePipeline` (WebGPURenderer + TSL post chain; three's WebGL 2 backend with
 * `?backend=webgl`) and `GameSky` (physical atmosphere, sun/moon shadows, IBL, clouds); every engine module it uses
 * draws with node materials. URL: `?map=city|lowkey|northridge|testlake|sterling|northpass|palmera`, `?tier=phone|low|medium|high|ultra`,
 * `?view=tilt|overhead|chase`, `?hour=`, `?rain=0|1|storm|snow` (holds a weather mode; the cycle runs otherwise), `?look=x,z`,
 * `?demo=auto`.
 */
import { uniformUploadMerge } from '../../src/webgpu/core/uniformUploads';
import { buildReactingGround, type ReactingGround } from '../../src/webgpu/terrain/reactingGround';
import { groundKindFor, reactingGroundResolutionForTier } from './island/reactGroundHook';
import {
  TRACK_SLOT_BOAT_BASE,
  TRACK_SLOT_OFFICER_BASE,
  TRACK_SLOT_PED_BASE,
  TRACK_SLOT_PLAYER_CAR,
  TRACK_SLOT_PLAYER_FOOT,
  TRACK_SLOT_POLICE_BASE,
  TRACK_SLOT_TRAFFIC_BASE,
  createCurbsideTrackEmitter,
  type CurbsideTrackSnapshot,
  type TrackActorPose,
  type TrackFootPose,
  type TrackHullPose,
} from './island/trackEmitter';
import * as THREE from 'three/webgpu';
import { uv } from 'three/tsl';
import { NightCircuit } from './nightCircuit';
import { nightGhost } from './nightGhost';
import { nightBrief } from './nightBrief';
import { CUSTOM_MAP_KEY, readMap } from './workshop/roads';
declare const __STUDIO_TOWN__: string;
import { CustomJobs } from './customJobs';
import { MissionCast } from './missionCast';
import { StreetRace } from './streetRace';
import { carryClassicProgress } from './workshop/upgrade';
import { profileStore, exportProfile, importProfile, showcaseSaves } from './workshop/profile';
import { customSaves } from './workshop/saves';
import { jobAtPhone } from './phoneJobs';
import { CURBSIDE_STANDALONE, CURBSIDE_GAME_VERSION, CURBSIDE_VERSION, CURBSIDE_BUILD, curbsideAssetUrl } from './curbsideRelease';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CurbsideWeapons, WEAPON_SPECS, type WeaponId } from './weapons';
import {
  ALL_PERKS,
  EXPORT_LIST_BONUS,
  PER_RANK,
  SHOP_ITEMS,
  ScoreKeeper,
  STAMPS,
  TOUGH_SKIN_HEALTH,
  colourNameFromHex,
  computeCompletionPct,
  credForLife,
  generateExportList,
  type PerkId as ParityPerkId,
  type ShopItem,
  type VehicleArchetype,
} from './economy';
import { VEHICLE_ARCHETYPE_SPECS, VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS, isBike, leanShare } from './vehicles';
import { curbsideGroundSteps, VehicleSurfaces, type GroundMapSource } from './looseGround';
import { CitySounds, CurbsideAudioBus, ROAD_REACH, isDiesel, moving, nearest, nearestFirst, roadOf, spot, type CityHeard, type PassingCar, type SirenSound } from './citySounds';
import { SoundsAround } from './soundsAround';
import { PassingStorm, wetGrip } from './passingStorm';
import { CurbsideSound, soundAhead } from './sound';
import { CurbsideAudioController, type MusicScene } from './radioAudio';
import { radioSignal } from './music/signal';
import {
  COP_OUTFIT_HEX,
  CurbsidePoliceForce,
  POLICE_PAINT_HEX,
  SPOT_RADIUS,
  SWAT_OUTFIT_HEX,
  SWAT_PAINT_HEX,
  WantedDirector,
  hasPoliceLineOfSight,
  type CrimeKind,
  type GroundViewRect,
  SOUND_WALL_HEIGHT,
  SOUND_WALL_TAGS,
} from './police';
import {
  ActivityProgress,
  ChaosRunEngine,
  FrenzyEngine,
  MissionEngine,
  SERVICE_NAMES,
  SERVICE_VEHICLES,
  SideJobsEngine,
  type MapContent,
  type MapFrenzyDef,
  type MapJobDef,
} from './missions';
import {
  CURBSIDE_MAPS,
  LivingCityDirector,
  type CitizenProfile,
} from './livingCity';
import {
  BarkSystem,
  CURBSIDE_TALK_CHOICES,
  CitizenMemory,
  CitizenRoster,
  F_HOSPITAL,
  F_HURT,
  F_ROBBED,
  F_TIPPED,
  F_WITNESS,
  GangDirector,
  MEMORY_DELTA,
  SpeechBubbleOverlay,
  TownNews,
  areaTitle,
  evaluateTalkChoice,
  type BarkCue,
  type MapGangJson,
} from './citizensAndGangs';
import { packHelicopter, type HelicopterLamps } from './heliModel';
import { ParityModalController, frenzyGoal, frenzyProgress, type CurbsideSettings } from './parityUi';
import { drivingShaping, handlingTuning, sanitizeHandling } from './handlingSettings';
import { plantsOf } from './districtPlanting';
import { CurbsideFoliage, editedFoliage, standsIn } from './foliage/index';
import { enhanceCurbsideVisualParity } from './curbsideWorld';
import { CurbsideCameraRig, CURBSIDE_FOLLOW_RATE } from './curbsideCamera';
import {
  CurbsideBustMeter,
  carsTouching,
  collideCurbsideCars,
  collideCurbsideStatic,
  createPhysicsCar,
  resetCarMotion,
  setCarArchetype,
  stepCurbsideCar,
  wrapAngle,
  type PhysicsCarState,
} from './curbsidePhysics';
import { CURBSIDE_CROWD_PROFILE, classifyDistrictName } from './crowdProfile';
import { CurbsidePedAiRuntime } from './pedestrianAiRuntime';
import { placesOf } from './placeLife';
import { PLACES, isPlaceId, placeFor, startOf, type CurbsideMapId } from './places/index';
import { NORTHRIDGE_SPECIES, WILDLIFE_GLB } from './wildlifeProfile';
import { CURBSIDE_MAP_STYLE } from './mapStyle';
import { CURBSIDE_CHARACTER_BODIES, curbsideCharacterLod, pickCrowdBody, randomCrowdOutfit } from './characterProfile';
import { Centrelines, curbsideRampsFor, isRampProp, rampProps, type RampMapSource } from './ramps';
import { PlayerKnockdown } from './knockdown';
import { ARREST_HAUL_SECONDS, CurbsideLife, curbsideLifeSpawns } from './lifeRespawn';
import { HUMANOID_GRIP_R } from '../../src/assets/humanoid/rig';
import { holdInCustody } from './people/custody';
import { CarDoor, doorOf } from './people/carDoor';
import { Crew, type Held } from './people/crew';
import { AT_REST, boardClips, likeFilm, type Car as DoorCar } from './people/doors';
import { NearPeople } from './people/near';
import { PlayerBody, playerLibrary, playerLibrarySteps, type PlayerNow } from './people/playerBody';
import { bodySkeleton } from './people/skeleton';
import { Somebody } from './people/somebody';
import { OPEN_DOORS, WaysOut } from './people/wayOut';
import { BIG_STUNT_FLASH, BIG_STUNT_POINTS, FxOverlay, HurtVignette, WantedEdge, comboFlash, wantedEdgeState } from './hudEdges';
import { FirstPersonLook, chaseFraming, hoodEye, orbitHoldsFollow, stepChaseOrbit, stepLook, type EyeOffset, type LookState } from './firstPersonLook';
import { Refilled } from './refilled';
import { AT_DOOR, DOOR_STILL, DRAG_STUN, DRAG_THROW, RAGE_REACH, RAGER_RUN, RUN_FOR, YANK_AFTER, RoadRageDoor, rageDragOutcome, rageGoesForDoor } from './roadRageDoor';
import { CurbsideCarDamage, nearestPart, type DamageCar } from './carDamage';
import { chaseRate, cornerLead, driveMode, RoadFeedback, stickStyle } from './driving';
import { SportDrive, usesSportDrive, sportCars } from './sportDrive';
import { attachSportWheels } from './sportWheels';
import { CurbsideCarFx, WHEELS, applyBodyPose, type CarFxFrame } from './carFx';
import { CurbsideFx, VolumeFireLight, type CurbsideFxSink } from './curbsideFx';
import { CurbsideFlourishes, type PedShadowInput } from './curbsideFlourishes';
import { boxRound, groundInView, LOD_WORTH_A_DRAW, VIEW_CULLED, viewFrustum } from './viewCull';
import { onePart, onePartMaterial } from './onePart';
import { ObserveSandbox } from './observeSandbox';
import { CurbsideEvents, eventModelSteps, shopsOf, type NoiseKind } from './events/index';
import { trafficYieldFactor } from './lifeReactions';
import { PhonePacing } from './phonePacing';
import { setParkTiles } from './island/cityGround';
import { Y_STREET_LIGHT, Y_STREET_SHADOW } from './island/islandPaving';
import { applyStreetMaterials, loadStreetTiles, parkSurfaces } from './streetMaterials';
import { loadStreetNormals } from './streetNormals';
import { portFronts, StreetFronts } from './facades';
import { WorldLift, cullOn, finishBuildingSteps, hasPower, setPowerCut, worldSkylight, type MapPropDef } from '../../src/kits/urban/index';
import { loadFleet, weatherPlayerCar } from './coachwork';
import { groundMud } from './vehicleWeathering';
import { phoneKiosk } from './payphone';
import { StreetClouds } from './coastalSky';
import { islandEnv } from './island/ubTsl';
import { computeRoadHeat, type HeadlightScatterCone } from '../../src/webgpu/materials/roadExtras';
import { CanopyWind } from '../../src/experimental/canopyWind';
import { KeptPress } from '../../src/experimental/gameFeel';
import { boulevardPlants, upgradeCanopy } from './canopy';
import { CurbsideFracture } from './fracture';
import type { StreetPieces } from './ownPieces';
import { CurbsideStorm, localStormMode, stormGrip, windForce } from './localStorm';
import { addWorldLightSteps } from '../../src/world/worldLight';
import { CurbsidePhase6World, CurbsideWeather, aimSeeThrough, applySeeThroughSteps, rainAfterSky, rainBeforeSky, seeThroughOn, sprayLight, type CurbsideWeatherMode } from './curbsidePhase6';
import { BoatBoarding } from './boatBoarding';
import { BoatChase } from './boatChase';
import { coastalSea, lakeOf, lakeShoreSteps, type SeaField } from './seaField';
import { boatModel, boatModelSteps } from './boatModels';
import type { HelmInput } from './boats';
import { Harbour, pierHeight, piersOf } from './harbour';
import { BOAT_NAMES, CurbsideBoats } from './curbsideBoats';
import { planIslandLandmarks } from './island/islandModels';
import { islandBounds } from './island/islandGround';
import { CurbsideSea, usesStormSea, type CurbsideSeaLamp } from './curbsideSea';
import { laybyDecks, planCauseways } from './causewayPlan';
import { CurbsideCauseways, type CausewaysFrame } from './causeways';
import { waterDepth, WAVES_REACH } from './island/waterline';
import {
  RoadmapWeatherController,
  RoadmapWeatherHud,
  applyRoadConditionsAfterSky,
  applyRoadConditionsBeforeSky,
  isRoadmapEnabled,
  usesPhoneWeatherBudget,
  parseRoadmapWeatherOptions,
  type RoadmapWeatherSnapshot,
} from './roadmapWeather';
import {
  applyBayWeatherAfterSky,
  applyBayWeatherBeforeSky,
  applyBayWeatherGround,
  bayLaunchWeather,
  type BayWeatherState,
} from '../../src/experimental/bayWeather';
import { createStormFrontFromSearch } from '../../src/experimental/stormFront';
import { SINK_DEPTH, Sinking, SWIM, SWIM_DEPTH, WADE, standHeight, swimsAt, wadesAt, type WaterQuery } from './waterPhysics';
import {
  PLAYER_RAGDOLL_PRIORITY,
  PedRagdolls,
  createOfficerRagdollProxy,
  syncOfficerToRagdollProxy,
  type PedKnockCause,
  type RagdollPed,
} from './pedRagdolls';
import {
  buildOpeningPlan,
  cashInMaxed,
  computeLifeLostBill,
  curbsideArcRings,
  curbsideNextJob,
  CURBSIDE_OPENING_JOB_ID,
  CITY_SIDE_MODES_AFTER,
  CURBSIDE_SIDE_MODES_UNLOCK,
  levelFor,
  loadCurbsideSave,
  offerFor,
  pendingLevels,
  PERK_RANKS,
  perkEffects,
  PERKS as STORY_PERKS,
  pickOpeningStop,
  pickPerk,
  rankOf,
  storeCurbsideSave,
  hasCurbsideSave,
  worldSaveKey,
  progressFor,
  titleOffer,
  type CurbsideSaveData,
  type OpeningBusStop,
  type OpeningPlan,
  type PerkDef as StoryPerkDef,
  type PerkId as StoryPerkId,
  type TitleOffer,
} from './story/index';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { createEngine } from './engineProfiles';
import { prepareAurora } from './island/aurora';
import { createCurbsideSky, hazeUnder, lightningFlashForTier, lowViewFar, skyGradeSteps } from './island/sky';
import { sharedShadersOn } from './sharedShaders';
import { CurbsideSky3d, isSky3dEligible, wantsRichPaintedClouds } from './sky3d';
import { AfterHours } from './afterHours';
import { harbourFinish } from './afterHoursSky';
import { DistantLights, distantMap } from './distantLights';
import { SIGNS } from './island/islandBuildings';
import { withCausewayShapeNodes, withLiveLinks } from './bridges';
import { crossingRoads } from './crossing';
import { CalmMoment } from './calmMoment';
import { BOOKS } from './roadShaders';
import { createCrossing, gateOf, handoffStores, playToTakeUp, waitingHandoff, type Gate, type RoadAhead } from './crossingRuntime';
import { CARRIED_CARS, CARRY_WITHIN, guestCars, moved, moveTraffic, plain, restorePlain, type Arrival, type TravelCarry } from './travel/carry';
import { clearOfLinks, withLinks } from './travel/links';
import { letGoOf } from './travel/lettingGo';
import { Midnight } from './travel/midnight';
import { COME_IN_AT, FOG_FROM, onWayOut, stillOut, stretchAir } from './travel/stretch';
import { RoadSigns } from './travel/roadSigns';
import { PlaceTitle } from './travel/placeTitle';
import { keepPlay, recoverFromGpuLoss, showGpuLost } from './gpuRecovery';
import { endsPages, forgetPlay, keepPlayWhileOpen } from './playKept';
import { LOAD_SIZES, PHONE_DRAW_DISTANCE, PHONE_PICKUP_DISTANCE, PHONE_PROP_DISTANCE, PHONE_PROP_REACH, PhoneWeatherBudget, loadSizesOf, streetLoad, roadMetresOf, FAR_CROWNS, sunShadowOf } from './tierSizes';
import { CurbsideRampMesh } from './rampMesh';
import { CurbsideStreetDamage, KNOCKABLE, type CarKnockContext } from './streetDamage';
import {
  ENGINE_VERSION,
  AssetLibrary,
  bakeInstancedModel,
  CollisionWorld,
  DebugDiagnostics,
  type SessionRecorder,
  DebrisSystem,
  DecalSystem,
  EngineLoop,
  EngineProfiler,
  EventBus,
  GameCameraRig,
  type ChaseFeel,
  type CameraTargetState,
  InputManager,
  ParticleSystem,
  SaveStore,
  Haptics,
  aimToward,
  blockBrowserGestures,
  onTap,
  type OnTapOptions,
  createTouchTuning,
  createTuningPanel,
  groundUnderCursor,
  WeatherSystem,
  type QualityTier,
  TimeOfDay,
  CYCLE_SECONDS,
  inSteps,
  type Rest,
  named,
  type Steps,
  WideSound,
} from '../../src/index';
import {
  createContactShadowTexture,
  createFabricPbrMaps,
  createLightPoolTexture,
  createUrbanMetalPbrMaps,
  SidewalkCrowdSim,
  DogPackSystem,
  MapCityBuilder,
  MinimapRadar,
  RoadGraph,
  SeagullFlockSystem,
  TrafficSystem,
  type TrafficAgent,
  WildlifeHerdSystem,
  SurfaceRoads,
  type CityMapFile,
  type CrossingVehicleView,
  type CrowdCombatEvent,
  type SidewalkPed,
  type DogRunnerView,
  type RadarBlip,
  crunchOf,
  lampFieldSteps,
  lampHeads,
  useLampField,
  worldLight,
  addWorldLightTo,
  SirenSlots,
  BlastFlashes,
  evalHeadlightBeam,
} from '../../src/kits/urban/index';
import {
  bodiesMayTouch,
  AutopilotDriver,
  PitCredit,
  PIT_COP_BONUS,
  PIT_MIN_SPIN,
  forwardSpeed,
  lateralSpeed,
  vehicleSpeed,
  addRampSolids,
  collideVehicleStatic,
  collidePedVehicle,
  enteringRamp,
  jumpAirtime,
  landingDamage,
  nitroDriftFill,
  rampBodyPitch,
  rampSurfaceHeight,
  rideRamps,
  NearMissTracker,
  Nitro,
  NITRO_NEAR_MISS,
  NITRO_STUNT,
  StuntTracker,
  BIKE_THROW_HURT,
  BIKE_THROW_STUN,
  RIDE_HIP,
  TIPPED_LIFT,
  TIPPED_ROLL,
  bikeThrows,
  driverDoorPosition,
  drawnLean,
  followLean,
  stepTipped,
  throwPush,
  type CarContact,
  type VehicleState,
  VehicleActor,
  VehicleGlbLibrary,
  BLASTS,
  BOOM_SCORE_RANGE,
  CarPartDebris,
  DETONATE_FUSE,
  PLAYER_CRASH_SHARE,
  applyDamage as applyCarDamage,
  blamesPlayer,
  blastFalloff,
  bodyworkDamage,
  carWear,
  crashDamage,
  ignite,
  impactDamage,
  markPlayerHit,
  resetDamage,
  stepDamage,
  WRECK_SMOULDER,
  stungStall,
  setCarLookLight,
  wearRoll,
  wearSeed,
  type BlastKind,
  type DamageState,
  type VehicleInstanceHandle,
  type DynamicObstacle,
  CarEngineAudio,
  createCarSound,
  describeCarSound,
  sirenBlue,
  finishCars,
} from '../../src/kits/vehicles/index';
import {
  CharacterActor,
  CharacterBodies,
  CharacterModel,
  keepHumanoidLod,
  mergeRigidParts,
  type BodyKind,
  type CullBounds,
} from '../../src/kits/characters/index';
import {
  PlayerHealth,
  MAX_ARMOUR,
  MAX_HEALTH,
  HEALTH_PICKUP,
  HELI_CAR_DAMAGE,
  HELI_FOOT_DAMAGE,
  LETHAL,
  NPC_PUNCH_DAMAGE,
  NPC_SHOT_DAMAGE,
  NPC_VEHICLE_SHARE,
  OWN_CAR_STUN,
  OWN_CAR_THROW_SPEED,
  npcShotDamage,
  FIRE_PLAYER_DPS,
  FIRE_PLAYER_TICK,
} from '../../src/kits/combat/index';
import {
  DynamicFlashLights,
} from '../../src/kits/stylized/index';
import { GameSky, LOADING_SLICE_MS, RainbowChance, rainbowSunFactor, RECORD_SLICE_MS, type GamePipeline, type GamePipelineOptions } from '../../src/webgpu';
import { createCurbsideBench } from './bench';
import { CURBSIDE_TUNE_KEY, CurbsideInput } from './controls/curbsideInput';
import { mountCurbsidePad, type IconWeapon, type ToolKind } from './controls/curbsidePad';
import { ICONS } from './controls/icons';
import { createCurbsideLoader } from './loader';
import { BootTimer, startReport } from './bootTimings';
import { moments } from './lastMoments';
import { endMapAssets, mapKtx2 } from './pageAssets';
import { cpuTextureTrackerOf, releaseUploadedCpuAttributes } from '../../src/webgpu/core/dropCpuData';
import { gpuIdle } from '../../src/webgpu/core/gpuIdle';
import { detectDevice, pictureLoader, trackFetchProgress } from '../../src/index';
import {
  agxGradeNode,
  AreaCardWidget,
  ColdOpenMachine,
  createAgxGradeUniforms,
  MenuNav,
  ScoreHudWidget,
  selectNearestNavIndex,
  SettingsSheet,
  StampBanner,
  WantedHudWidget,
  type NavCommand,
} from '../../src/index';
import { homeScreenReport } from '../../src/offline';
import { NeonReflectRenderer, getMapLotHeight, onGridRoad, type MapLotDef } from '../../src/kits/urban/index';
import { emitLampHalos, freezeStaticTransforms, GLOW, lampHaloAmount, SeededRandom } from '../../src/index';
import {
  atlasPlace,
  properName,
  sentence,
  CurbsideDialogueCard,
  CurbsideHud,
  CurbsidePerkCard,
  CurbsideProgressHud,
  CurbsideResultsCard,
  CurbsideShopSheet,
  CurbsideStatsSheet,
  CurbsideTalkPanel,
  CurbsideThreatIndicators,
  CurbsideWastedScreen,
  evaluateShopItemState,
  formatHour,
  FrontDoor,
  hudSlot,
  MARKERS,
  placeName,
  planTitleShots,
  settingsSections,
  savedReading,
  progressFromSave,
  TitleCamera,
  tokenColours,
  TownMap,
  UiAudio,
  type FrontDoorInputSource,
  type InputDevice,
  type Marker,
  type Medal,
  type PauseReason,
  type PlaceStatus,
  type ShopEntry,
  type StatsModel,
  type ThreatSource,
} from './ui/index';
import { createCurbsideSettingsStore, sanitizeCurbsideSettings } from '../curbside-ui/curbsideSettings';
import { cityNeonSteps } from './cityNeon';
import { withFlameTrees } from './islandFlameTrees';
import { roofColour, wallColour } from './cityPlan';
import { islandFlyer } from './island/ubTsl';
import { Fireworks, Flyovers, ParkSpray, buildSearchlightHousings, drawSearchlights, planParkWater, planSearchlights, type ParkWaterMap } from './worldFx';
import { CURBSIDE_SKYLIGHT, curbsideFill, CURBSIDE_AMBIENT, CURBSIDE_NEON_NEAR, CURBSIDE_VIGNETTE_CSS, curbsideBloomForNight, curbsideGradeExposure, curbsideLookSettings, curbsideRuntimeEffects } from './curbsideLook';
import { graphFromMap } from './island/islandMap';
import { cliffWallSteps, hillPull, terrainSteps } from './island/terrain';
import { createFarWoods, treesTo } from './island/mountainLand';
import { mapFieldSteps } from './island/islandGround';
import { addBarrierSolids, closedRoadBarrels } from './island/islandModels';
import { createPowerLines, planMapPowerLines } from './island/powerLines';
import { filterClutterForTier, mapClutterSteps } from './island/islandClutter';
import { CarHeadlights, lampsWorking, type HeadlightCar } from './carHeadlights';
import { PowerGridController } from './powerGrid';
import { LightsOutController, LIGHTS_OUT_ID, LIGHTS_OUT_REWARD, LIGHTS_OUT_TITLE } from './lightsOut';
import { CrewVan } from './crewVan';
import { LevelChange } from './levelChange';
import { SMOOTH_MS, type PictureQuality } from './pictureQuality';
import { BlackoutLook } from './blackoutLook';

/** The renderer options a session asks for (the rest are the host's). */
export type CurbsidePipelineOptions = Pick<GamePipelineOptions, 'renderer' | 'bloomStrength' | 'bloomThreshold' | 'toneMapNode' | 'deferredLightNode' | 'movers' | 'skyDither' | 'hdr' | 'onFatal' | 'onLost'>;

/** What a session needs from the page that outlives it (`main.ts`). */
export interface CurbsideHost {
  /** Came in from another map in this page (a crossing, a map switch): straight into play, no title screen. */
  readonly skipTitle: boolean;
  /** The renderer and post chain: made for the first map, then reset for each next one (its compiled pipelines kept). */
  pipeline(scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts: CurbsidePipelineOptions): Promise<GamePipeline>;
  /**
   * Go on to map `to` in this page (the caller has saved): `crossing` under the mist's cover (the hand-off is
   * stored), `switch` under the loading screen.
   */
  switchMap(to: string, how: 'crossing' | 'switch'): void;
  /** The page's `?…` as this session is to read it (its own map, whatever the address bar says meanwhile). */
  readonly search: string;
  /**
   * Between two smaller steps of a boot that shares its frames with play (`travel/nextPlace.ts`), told what the last
   * one did; left out otherwise. Nothing to wait for while the frame has time left.
   */
  rest?(done?: string): Promise<void> | void;
  /** Let the page draw. Behind another session: after its next frame, once there is time again (`FramePacer`). */
  breathe(): Promise<void>;
  /** Wait for something from outside (a download). */
  wait<T>(p: PromiseLike<T>): Promise<T>;
  /** Pause background shader-book compiles before GPU bakes/draws so command buffers never stall behind them. */
  holdShaders?(): Promise<void>;
  /** Resume background shader-book compiles after a matching {@link holdShaders}. */
  releaseShaders?(): void;
  /** The first warm-up begins or is over: meanwhile the shader book compiles what this town needs, and nothing else. */
  warmShaders?(on: boolean): void;
  /** Behind the loading screen, when all is ready: what the book should have compiled before anybody drives off. */
  finishShaders?(): Promise<void>;
  /** Between the slices of a warm-up behind another session, told what the last one did: how long the next may take, ms. */
  readonly pace?: (done?: string) => Promise<number>;
  /** Now, or behind another session, when this one goes on screen. */
  whenLive(fn: () => void): void;
  /**
   * `undo` runs if this place is let go before its boot has returned: what it attached outside its own page and world,
   * which nothing else would take off by then. (After that, `disposeDetail` does.)
   */
  ifLetGo?(undo: () => void): void;
  /** The play of every place in this page as one session report. */
  readonly record: { session: SessionRecorder | null };
  /** The page's audio context, kept from session to session (null where there is none). */
  audio(): AudioContext | null;
  /** Is the player hearing it (they have touched the page since it opened)? */
  heard(): boolean;
  /** A touch has turned the sound on. */
  soundOpened(): void;
  /** The radio: one for the page, playing on from place to place. */
  readonly radio: CurbsideAudioController;
  /** The next place, got ready behind this one while the player drives to it. */
  readonly road: RoadAhead;
  /** The picture's quality: the player's choice, and how each level ran on this machine. */
  readonly picture: PictureQuality;
  /** This boot's step timings (a map switch's already holds the old map's teardown); else the session starts one. */
  readonly timer?: (map: string) => BootTimer;
}

/** A running session, as the host takes it down. */
export interface CurbsideSession {
  readonly loop: EngineLoop;
  readonly scene: THREE.Scene;
  /** This place is being left: its time stops for good, whatever of it is still under way (a change of picture quality). */
  halt(): void;
  /** Resolves once its pipeline, from which the next place's is made, has the picture quality chosen last (null: it has). */
  levelSet(): Promise<void> | null;
  /** Resolves once the first prewarm is done (the map is playable). */
  readonly ready: Promise<void>;
  /** Let go of what it made besides its world: at once, or with `rest()` awaited after each part. */
  disposeDetail?: (rest?: () => Promise<unknown>) => Promise<void> | void;
  /** This place's road from `from`, `d` m from its cut: where it is there and which way is in. Null without one. */
  gate(from: string, d: number): Gate | null;
  /**
   * Before anyone sees this place: time stands still, with the player where they will come in, at that hour and in
   * that weather (null: where and when they are). The returned function undoes it.
   */
  standAt(arrival: Arrival | null): (keepEnvironment?: boolean) => void;
  /** Its sky's light is still being baked, a step each frame. */
  readonly settling: boolean;
  /**
   * Nothing moves that a held picture would spoil: a menu, the map or the title is up, or the player stands where they
   * stood when this was last asked, with nobody after them.
   */
  readonly resting: boolean;
  /** True while the front-door title screen is displayed (neighbor-town shader compiles stay paused). */
  readonly onTitle: boolean;
  /** A menu or the map covers the street. */
  readonly inMenu: boolean;
  /** This place, its hour and its weather, for the next one to get ready for. */
  leaving(): Arrival;
  /** All that goes over to the next place with the player, (dx, dz) away. Saves the game. */
  carry(to: string, dx: number, dz: number): TravelCarry;
  /** Write down everything of this place's play: another takes it up from there. ({@link carry} does too.) */
  store(): void;
  /**
   * The save as the last place left it: this one read it when it was made, minutes ago, and would write what it read
   * over everything done since. When it takes over, before anything else. `settings`: as they are now, else the saved.
   */
  takeUpSave(settings?: CurbsideSettings): void;
  /** Play goes on here, from another place's. Before the first frame. */
  carryOn(c: TravelCarry): void;
  /** This place's sounds fade (the radio plays on). */
  hush(): void;
  /** Something for the session report (the debug panel's `Save session`), and where the player was then. */
  note(kind: string, detail: string): void;
}

/**
 * One game session: the map `?map=` names, built, wired and played, until the host (`main.ts`) takes it down to boot
 * the next map in the same page (a crossing, a map switch). Everything it makes is its own (the scene, the systems,
 * the HUD, its listeners and timers, recorded by the host's `PageScope`) but the renderer and its compiled
 * pipelines, which the host keeps from map to map (`CurbsideHost.pipeline`).
 */
export async function bootCurbside(host: CurbsideHost): Promise<CurbsideSession> {
  // v6.5.1: the loading overlay (index.html shows it before this module runs) advances through the real load stages and
  // goes away only once every pipeline play needs is compiled (`prewarmCurbside`): never a black screen, never a
  // visible-but-frozen game. Byte progress for the GLBs / textures comes from `fetch` (three's loaders use it).
  const loader = createCurbsideLoader(placeName(new URLSearchParams(host.search).get('map')));
  const loadProgress = loader.progress;
  loadProgress.begin('map');
  const mapParam0 = (new URLSearchParams(host.search).get('map') ?? 'city').toLowerCase();
  const timer = host.timer?.(mapParam0) ?? new BootTimer(mapParam0, 'first', 0);
  if (!host.timer) timer.lap('page + modules');
  const rest = (done?: string): Promise<void> | void => host.rest?.(done);
  const untrackDownloads = trackFetchProgress(loadProgress, 'assets', (url) => /\.(glb|gltf|bin|png|jpe?g|webp|ktx2|hdr)(\?|$)/i.test(url));

  interface CityEvents {
    delivery: { earned: number; totalCred: number; streak: number };
    /** A STUNT award (1:1 `StuntTracker`): where it landed, its scoring and its feed label. */
    stunt: { x: number; z: number; airtime: number; distance: number; spin: number; points: number; label: string };
    spray: { paintName: string };
    heatChanged: { heat: number };
  }

  type PerkId = 'tough' | 'bodywork' | 'nitro' | 'hustler' | 'slippery';
  interface PerkDef { id: PerkId; group: string; name: string; desc: string; }
  const PERKS: PerkDef[] = [
    { id: 'tough', group: 'SURVIVE', name: 'KEVLAR +25', desc: 'Start every run with +25 extra Armor.' },
    { id: 'bodywork', group: 'WHEELS', name: 'BODYWORK', desc: 'Car takes 20% less collision damage.' },
    { id: 'nitro', group: 'WHEELS', name: 'NITRO JUNKIE', desc: 'Nitro recharges 25% faster.' },
    { id: 'hustler', group: 'MONEY', name: 'HUSTLER', desc: '+25% CRED from drops, stunts & pickups.' },
    { id: 'slippery', group: 'HEAT', name: 'SLIPPERY', desc: 'Police take 25% longer to bust you.' },
  ];

  const RESPRAY_PAINTS: [string, number, number][] = [
    ['Crimson Metallic', 0xc8342b, 0.85],
    ['Cobalt Flake', 0x2563eb, 0.88],
    ['Solar Gold', 0xe8b923, 0.86],
    ['Emerald Chameleon', 0x0b6b66, 0.88],
    ['Synth Magenta', 0xd94f8a, 0.84],
    ['Obsidian Chrome', 0x181c26, 0.92],
    ['Rally Pearl', 0xe5e7eb, 0.30],
  ];

  const RADIO_STATIONS = [
    { name: 'NIGHTDRIVE FM', tracks: ['"Velvet Asphalt"', '"Midnight Expressway"', '"Rain on Chrome"'] },
    { name: 'SUNSET WAVE 98.4', tracks: ['"Palm Silhouettes"', '"Golden Overpass"', '"Coastline Drift"'] },
    { name: 'SCANNER CH.4', tracks: ['"All units: emerald coupe westbound"', '"Air-1 standing by over Downtown"'] },
    { name: 'RADIO OFF', tracks: [''] },
  ];

  const SPACING = 64;
  const curbsideAssetBase = curbsideAssetUrl('curbside/');
  const urlParams = new URLSearchParams(host.search);
  const bundled = typeof __STUDIO_TOWN__ === 'string' && !urlParams.has('map') ? __STUDIO_TOWN__ : '';
  if (bundled) {
    urlParams.set('map', 'custom');
    urlParams.set('play', '1');
  }
  const engineTools = urlParams.get('fresneldev') === '1' || urlParams.get('debug') === '1';
  document.body.toggleAttribute('data-engine-tools', engineTools);
  const stormMode = localStormMode(urlParams);
  const impactPreview = urlParams.get('impact') === '1';
  const collapse = urlParams.get('collapse') === '1';
  const mapParam = (urlParams.get('map') ?? 'city').toLowerCase();
  const blastPreview = urlParams.get('blast') === '1' && isPlaceId(mapParam) && PLACES[mapParam].buildings.fronts === 'neon';
  let escapeStart = Number(urlParams.get('escape'));
  if (escapeStart !== 1 && escapeStart !== 2) escapeStart = 0;
  const detail = blastPreview || collapse || impactPreview || urlParams.get('detail') === '1';
  // The replacement bodies are shared by the player, traffic and the civic fleet.
  // Keep the title screen, route selection, camera and handling independent of the art pack.
  const useCoachwork = urlParams.get('detail') !== '0';
  // Hot air over dry roads is a trial (`?shimmer=1`). Rain lights up in headlights (`?beamRain=0`: as before).
  const roadShimmerSwitch = urlParams.get('shimmer') === '1';
  const beamRainSwitch = urlParams.get('beamRain') !== '0';
  let beamRainLiveOn = beamRainSwitch;
  islandEnv.roadShimmerOn.value = roadShimmerSwitch ? 1 : 0;
  // Streets dry in patches, tire tracks first and puddles last (`?patchyDry=0`: all at once, as before).
  const patchyDrySwitch = urlParams.get('patchyDry') !== '0';
  islandEnv.patchyDryOn.value = patchyDrySwitch ? 1 : 0;
  const windMode = urlParams.get('breeze');
  const canopyWind = windMode !== 'off' ? new CanopyWind() : null;
  const skipFrontDoor =
    detail || !!escapeStart ||
    !!stormMode ||
    urlParams.get('afterhours') === '1' ||
    urlParams.has('play') ||
    urlParams.has('smoke') ||
    urlParams.has('bench') ||
    urlParams.get('demo') === 'auto' ||
    urlParams.has('look') ||
    host.skipTitle;
  const custom = (() => {
    if (mapParam !== 'custom') return null;
    if (bundled) return readMap(bundled);
    try { return readMap(sessionStorage.getItem(CUSTOM_MAP_KEY) ?? ''); }
    catch { return null; }
  })();
  const baseMap = custom?.id ?? mapParam;
  const place = placeFor(baseMap);
  const currentMapId = place.id;
  const currentMapMeta = CURBSIDE_MAPS[currentMapId];
  const clouds = new StreetClouds(currentMapId);
  let cityData: CityMapFile;
  /** Its file, before the roads to other places were laid. */
  let mapAsMade: CityMapFile;
  if (custom) {
    cityData = mapAsMade = custom as unknown as CityMapFile;
  } else {
    mapAsMade = await host.wait(fetch(`${curbsideAssetBase}maps/${currentMapId}.json?v=${CURBSIDE_VERSION}`).then((r) => {
      if (!r.ok) throw Error(`maps/${currentMapId}.json: ${r.status} ${r.statusText}`);
      return r.json() as Promise<CityMapFile>;
    }));
    cityData = withLinks(mapAsMade);
  }
  const mapContent = (cityData as CityMapFile & { content?: MapContent }).content ?? {};
  const mapTitleLbl = document.getElementById('map-title-lbl');
  if (mapTitleLbl) mapTitleLbl.textContent = `CURBSIDE · ${custom?.name ?? currentMapMeta.name}`;
  timer.lap('map json');

  loadProgress.begin('renderer');
  await host.breathe();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.15, 950);
  scene.add(camera);
  /**
   * 6.8.0: the original's tone curve and grade (`post.ts` GRADE: AgX + the Curbside grade) as the output pass's tone
   * mapping on every tier, its numbers uniforms (exposure by the hour: `curbsideGradeExposure`); the original's energy
   * bloom (soft threshold, additive) where it blooms (`curbsideLook.ts`). The node is built with the chain, so the
   * load-time prewarm compiles it; nothing about it changes mid-game but uniforms.
   */
  const { keys: skyKeys, grade: tuning } = place.look;
  const curbsideGrade = createAgxGradeUniforms(tuning);
  /** 6.14.1: the GPU lost (or a frame threw): recover once (`gpuRecovery.ts`, wired once the crossing is up). */
  let onGpuLost: (why: string) => void = () => {};
  // WebGPU-native renderer + TSL post chain (three's WebGL 2 backend with `?backend=webgl`); `?tier=` picks the tier.
  // 6.18.0: the host's (`main.ts`): made for the first map, reset for each next one with its compiled pipelines kept.
  const headlights = new CarHeadlights(scene);
  /**
   * What motion blur draws again for its own motion: the traffic's batches, and whatever is marked `moves`. People on
   * foot are left out: at a speed that blurs they stand still, and their batches don't know where a limb was.
   */
  const blurred: THREE.Object3D[] = [];
  const movers = (): readonly THREE.Object3D[] => {
    blurred.length = 0;
    for (const o of scene.children) if (o.userData.moves || ((o as THREE.Mesh).material as THREE.Material | undefined)?.name?.startsWith('fe-glb-traffic')) blurred.push(o);
    return blurred;
  };
  const hdrParam = urlParams.get('hdr');
  const hdrForce = hdrParam === 'force' || hdrParam === '1' || hdrParam === 'soft' || hdrParam === 'full';
  const hdrView = urlParams.get('hdrview') === '1';
  const hdrSplit = urlParams.get('hdrsplit') === '1';
  /** What the device says (asked once: every question makes a list of its own in the browser). */
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pipeline = await host.wait(host.pipeline(scene, camera, {
    // `?gputime`: GPU timestamp queries for profiling scripts (scripts/occlusion-probe.mjs); off in play.
    ...(urlParams.has('gputime') ? { renderer: { trackTimestamp: true } } : {}),
    bloomStrength: curbsideBloomForNight(0).strength,
    bloomThreshold: true,
    toneMapNode: (hdr) => agxGradeNode(hdr, curbsideGrade),
    skyDither: urlParams.get('skydither') !== '0',
    hdr: { peak: { day: 4.0, night: 2.5 }, force: hdrForce, view: hdrView, split: hdrSplit },
    deferredLightNode: (depth, normal, projInv, camWorld, camPos) =>
      headlights.light(depth, normal, projInv, camWorld, camPos),
    movers,
    onFatal: (m) => {
      document.body.insertAdjacentHTML('beforeend', `<pre class="curbside-fatal" style="position:fixed;inset:auto 10px 10px 10px;z-index:99;color:#fca5a5;white-space:pre-wrap;font-size:11px">${m}</pre>`);
    },
    onLost: (m) => onGpuLost(m),
  }));
  timer.lap('renderer');
  // The fleet's download and decoding overlap with building the world, but not on a phone: there `takeInAssets`
  // decodes one model at a time, so that they never lie in memory together. The files themselves are small and
  // come together on every tier, so that nobody waits for the network once per model.
  const earlyFleet = !host.rest && pipeline.tier !== 'phone'
    ? timer.span('asset: vehicles.glb', loadFleet(
      useCoachwork, curbsideAssetBase, CURBSIDE_VERSION, pipeline.tier === 'low',
    ))
    : null;
  // (Whoever takes it later deals with a failure; until then it is not an uncaught one.)
  earlyFleet?.catch(() => {});
  if (!host.rest && typeof document !== 'undefined') {
    const first = pipeline.tier === 'phone' ? ['coachwork.glb', 'island.glb'] : [];
    for (const f of [...first, 'props.glb', 'facades.glb', 'fracture.glb', 'pickups.glb', 'debris.glb', 'weapons.glb', 'player.glb', 'player_f.glb', 'ped_coat.glb', 'ped_slim.glb', 'ped_stocky.glb', 'cop.glb', 'heli.glb']) {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'fetch';
      link.crossOrigin = 'anonymous';
      link.href = `${curbsideAssetBase}${f}?v=${CURBSIDE_VERSION}`;
      document.head.appendChild(link);
    }
  }
  const sky3d = new CurbsideSky3d(pipeline.renderer, pipeline.isWebGPU, pipeline.tier, !!host.pace);
  host.ifLetGo?.(() => sky3d.dispose());
  let sterlingDecals: import('./streetDecals').HarborWearMarks | null = null;
  host.ifLetGo?.(() => sterlingDecals?.dispose());
  // Deferred neon & shop-window lights are an opt-in trial (`?neonLight=1`, High/Ultra WebGPU only; off by default).
  const neonLightSwitch = urlParams.get('neonLight') === '1' && pipeline.isWebGPU;
  headlights.setNeonEnabled(neonLightSwitch);
  headlights.setTier(pipeline.tier);
  /**
   * Real reflections in the wet streets: Ultra on WebGPU only (`?wetSsr=0`: off). They cost a Quadro P1000 1.5 to 2 ms a
   * frame there while the streets are wet, and too much on High (`docs/benchmarks/j89_wet_streets.md`). Every other
   * level keeps the painted puddles and the neon's streaks, which lie under the reflections here too.
   */
  const wetSsr = pipeline.isWebGPU && urlParams.get('wetSsr') !== '0';
  const wetSsrForTier = (t: QualityTier): boolean => wetSsr && t === 'ultra';
  /**
   * Per-tier overrides kept across tier switches: soft-filtered sun shadows on phone too (hard 1024² shadows saw-tooth),
   * and (6.8.0) the original's bloom per quality with every post stage that would grade over its grade off.
   */
  function tierLook(t: QualityTier): Record<string, string | boolean | number> {
    // Every key for every tier: an override stays through a change, and nothing of one level's may.
    return { ...curbsideLookSettings(t), ssr: wetSsrForTier(t), shadows: t === 'low' ? 'hard' : 'soft (PCF)' };
  }
  for (const [k, v] of Object.entries(tierLook(pipeline.tier))) pipeline.set(k, v);
  {
    const eb = curbsideBloomForNight(0);
    pipeline.setBloomThreshold(eb.threshold);
  }
  // The original's soft CSS vignette over the view (`look.css` `.look-vignette`): no GPU pass.
  {
    const v = document.createElement('div');
    v.className = 'curbside-vignette';
    v.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:1;background:${CURBSIDE_VIGNETTE_CSS}`;
    document.body.appendChild(v);
  }
  /**
   * The original's linear fog in the materials (`SceneLighting`: three's `Fog`, its colour, near and far from the sky
   * keys), in place of the post chain's height / froxel fog (off in `curbsideLookSettings`). Set before anything
   * compiles; per frame only its uniforms move.
   */
  scene.fog = new THREE.Fog(0xa8bdd6, 120, 340);
  /** No neon to reflect (a map without city lots). */
  const NO_NEON = new Float32Array(0);
  /** An explosion's flash on the exposure (original fxDirector `flash`: up to +87%, easing back over ~65 ms). */
  let exposureFlash = 0;
  // Mouse-drag / pointer-lock camera look for the demo's extra Chase / 1P cameras only (its keys and wheel are unused):
  const input = new InputManager();
  input.attach(pipeline.renderer.domElement);
  // Original Curbside's controls (keyboard / mouse / touch / gamepad merged, `controls/curbsideInput.ts`) on the
  // engine's action layer, with its touch tuning (`curbside.tune`, live only with `?debug=1`).
  const touchTune = createTouchTuning(CURBSIDE_TUNE_KEY);
  try {
    touchTune.load(window.localStorage);
  } catch {
    touchTune.load(null);
  }
  touchTune.setEnabled(new URLSearchParams(host.search).get('debug') === '1');
  const controls = new CurbsideInput(window, touchTune.values);
  controls.attachMouse(pipeline.renderer.domElement);
  const haptics = new Haptics({ device: () => controls.lastDevice, pad: () => controls.pad });
  const audio = new CurbsideAudioBus({ context: () => host.audio() });
  const citySounds = new CitySounds(audio);
  const radioAudio = host.radio;
  const bus = new EventBus<CityEvents>();
  // Custom test drives and independent installations must not overwrite campaign saves.
  const namespace = CURBSIDE_STANDALONE ? 'curbside:' + new URL('./', location.href).pathname + ':' : showcaseSaves;
  const savePrefix = namespace + (custom ? customSaves(custom.id, urlParams.get('testdrive') === '1') : '');
  const profile = (() => {
    try { return profileStore(localStorage, savePrefix); } catch { return null; }
  })();
  // Never write into the classic game's storage, even on a shared hostname.
  // If an upgrade fails, leave the old records untouched and retry on the next launch.
  let importedSettings: ReturnType<typeof sanitizeCurbsideSettings> | undefined;
  if (profile && !custom) {
    try {
      carryClassicProgress(localStorage, savePrefix);
      const original = profile.getItem('curbside.settings');
      if (original && !profile.getItem('fresnel-curbside-v5')) {
        importedSettings = sanitizeCurbsideSettings(JSON.parse(original));
      }
    } catch (error) {
      console.warn('[Curbside] Could not carry over the classic campaign', error);
      if (profile.getItem('classic-copy-v1') === 'copying' || savePrefix === 'curbside:/curbside/:') {
        throw new Error('Save transfer paused. Check your browser storage and the classic save version. Your previous saves are intact.');
      }
    }
  }
  let restoring = false;
  /** Another place is on screen: what this one knows of the save grows old, so it writes nothing. */
  let waiting = true;
  host.whenLive(() => (waiting = false));
  let storySaveTimer = 0;
  const nightRun = !custom && urlParams.get('afterhours') === '1' && !urlParams.has('demo') && !urlParams.has('bench') && !urlParams.has('look') ? new NightCircuit(profile ?? undefined, currentMapId) : null;
  const save = new SaveStore(savePrefix + 'fresnel-curbside-v5', 5, {
    cash: 500,
    totalCred: 0,
    bestCred: 0,
    deliveries: 0,
    foundPackages: [] as number[],
    passedJobs: [] as string[],
    passedFrenzies: [] as string[],
    racesWon: 0,
    exportsDone: [] as string[],
    exportSeed: 1,
    taxiCompleted: 0,
    chaosMedal: false,
    ownedUpgrades: [] as string[],
    /** Days gone by, on every map alike (`CitizenRoster.day`). */
    day: 0,
    stamps: [] as string[],
    gangRespect: {} as Record<string, number>,
    settings: { sound: true, musicVol: 0.42, sfxVol: 0.65, dayCycle: true, crtFilter: false, cameraStyle: 'overhead', touchSteering: 'point', leftHanded: false } as CurbsideSettings,
    perks: { tough: 0, vest: 0, bodywork: 0, nitro: 0, slippery: 0, ghost: 0, hustler: 0, banker: 0 } as Record<ParityPerkId, number>,
  });
  // Task 35 (UI port phase 3): 1:1 original Curbside save (`curbside.save` + `curbside.player` shared wallet).
  // Original saves load directly; if only legacy `fresnel-curbside-v5` exists, seed from it so nothing is lost.
  const hasOriginalSave = (() => {
    try { return !!profile && hasCurbsideSave(profile, currentMapId); }
    catch { return false; }
  })();
  const storySave: CurbsideSaveData = loadCurbsideSave(
    profile,
    currentMapId,
  );
  if (!hasOriginalSave) {
    storySave.cash = save.data.cash ?? 500;
    storySave.cred.total = save.data.totalCred ?? 0;
    storySave.best.free = Math.max(storySave.best.free ?? 0, save.data.bestCred ?? 0);
    storySave.packages = [...(save.data.foundPackages ?? [])];
    storySave.missions = [...(save.data.passedJobs ?? [])];
    storySave.frenzies = [...(save.data.passedFrenzies ?? [])];
    storySave.exports.done = [...(save.data.exportsDone ?? [])];
    storySave.unlocks = [...(save.data.ownedUpgrades ?? [])];
    storySave.respect = { ...(save.data.gangRespect ?? {}) };
    for (const p of STORY_PERKS) {
      const r = save.data.perks?.[p.id] ?? 0;
      if (r > 0) storySave.cred.perks[p.id] = r;
    }
    // From now on the wallet is what counts, so it must not wait empty for the first save.
    storeCurbsideSave(storySave, profile, currentMapId);
  } else {
    // The rest of the game reads its own store, so that has to say what this map's save does.
    const perks = Object.fromEntries(STORY_PERKS.map((p) => [p.id, rankOf(storySave.cred, p.id)])) as Record<ParityPerkId, number>;
    save.save({ ...progressFor(storySave, save.data), perks });
  }

  timer.lap('save + settings');
  loadProgress.begin('world');
  await host.breathe();
  timer.lap('(paint)');
  const sky = await inSteps(GameSky.build(scene, pipeline, {
    hour: currentMapMeta.defaultHour,
    shadowMapSize: sunShadowOf(pipeline.tier).size,
    shadowHalfSpan: 72,
    shadowAhead: sunShadowOf(pipeline.tier).ahead,
    // Volumetric cloud 3D noise textures (~5 s CPU on phone!) are only used on WebGPU High/Ultra (`sky3d.ts`).
    clouds: isSky3dEligible(pipeline.isWebGPU, pipeline.tier),
    skyExtras: pipeline.tier !== 'phone',
    // Curbside's 12 keyframes light the scene (sun / moon, fill, shadows, IBL, exposure).
    timeOfDay: 'keyframes',
    skyKeys,
    paceEnv: true,
  }), rest);
  /** On a phone: the main memory's copies of the shapes and pictures the graphics have (`dropCpuData.ts`). */
  const dropUploaded = (): void => {
    if (pipeline.tier !== 'phone') return;
    cpuTextureTrackerOf(pipeline.renderer).release(scene);
    releaseUploadedCpuAttributes(scene, pipeline.renderer);
  };
  /** Pause shader-book compiles around a GPU stage so submits never wait behind overlapping async compiles. */
  const withoutShaders = async <T>(fn: () => Promise<T>): Promise<T> => {
    await host.holdShaders?.();
    try {
      return await fn();
    } finally {
      host.releaseShaders?.();
    }
  };
  /** The sky's light, no more of it at a time than the graphics and a world being played meanwhile can take. */
  const skyLight = (): Promise<void> => host.wait(withoutShaders(async () => {
    await sky.prepareEnvironment(async () => {
      if (pipeline.isWaiting && !pipeline.alone) await gpuIdle(pipeline.renderer);
      else await pipeline.graphicsCaughtUp();
      await rest("the sky's light");
    });
    if (!pipeline.isWaiting || pipeline.alone) await pipeline.graphicsCaughtUp();
  }));
  await skyLight();
  /**
   * v6.5.0: the original's game clock (`TimeOfDay`: a day in `CYCLE_SECONDS`), advanced on the render frame's dt (not
   * the sim step) and copied into `sky.hour`; the TIME button glides it (`slewTo`) instead of snapping.
   */
  timer.lap('world: sky');
  await rest();
  const clock = new TimeOfDay(currentMapMeta.defaultHour);
  const collision = new CollisionWorld(24);
  // v6.1.0: the original's stunt ramps and kickers (`ramps.ts`: its placement rules on its own road centrelines,
  // then fitted onto the straight roads Fresnel draws; none on the City, whose blocks are too short). props.glb draws
  // them (`ramp` / `kicker` / `pier_ramp`) through the prop instancer, in place of the map's own ramp props
  // (Northridge's quarry, which the placement includes).
  // On the map as it was made: dice rolled along every road place them, and one road more would move them all.
  const curbsideRamps = curbsideRampsFor(mapAsMade as unknown as RampMapSource);
  await rest('ramps');
  /**
   * v6.3.0 / curved-traffic: the roads a stinger squares itself across (the original's road-graph lookup,
   * `SurfaceRoads`), keeping each edge's `via` curve points so stingers square themselves across curved roads too.
   */
  const stingerRoads: SurfaceRoads | null = (() => {
    const src = cityData as unknown as RampMapSource;
    if (!src.roads?.edges?.length) return null;
    const lines = new Centrelines(src);
    return new SurfaceRoads(src.roads.nodes, lines.edges.map((e) => ({ a: e.a, b: e.b, kind: e.kind, width: e.width, xs: e.xs, zs: e.zs, deck: e.deck })));
  })();
  await rest('where stingers lie');
  const cityBuildData: CityMapFile = {
    ...cityData,
    // 6.10.1: the bridges' curves in the engine's road graph (traffic and lanes on the causeways over the water).
    roads: withLiveLinks(withCausewayShapeNodes(cityData)),
    props: [...(cityData.props ?? []).filter((p) => !isRampProp(p.kind)), ...rampProps(curbsideRamps)],
  };
  // 6.8.0: flame trees (original `islandDressing.ts`): a third of the yard trees and every other median palm.
  if (place.flameTrees) cityBuildData.props = withFlameTrees(cityData as unknown as Parameters<typeof withFlameTrees>[0], cityBuildData.props ?? []);
  // Task 32 (map leftovers): 1:1 power lines (poles + catenary wire mesh), yard clutter (tier-filtered for phone budget),
  // and traffic-light lens glows at night (emitted into CarFx's shared GlowSprites batch with 0 extra draws).
  timer.lap('world: ramps, roads');
  await rest();
  const leftoverGraph = graphFromMap(cityData);
  await rest('the road graph');
  const leftoverField = await inSteps(mapFieldSteps(cityData, leftoverGraph), rest);
  /**
   * Hills (`island/terrain.ts`): the game plays on a flat map, and this raises everything drawn by the land under it.
   * Installed before anything compiles.
   */
  const terrain = await inSteps(terrainSteps(cityData, leftoverGraph, leftoverField), rest);
  const lift = terrain ? await inSteps(WorldLift.buildSteps(terrain), rest) : null;
  if (terrain) await rest('hills');
  // The roads over the water: their decks, rails, lamps and towers, and the feet the sea foams round.
  const causewayPlan = planCauseways(leftoverGraph, leftoverField, place.ground.ownCauseways ? (x, z) => (lift ? lift.height(x, z) - lift.ground(x, z) : 0) : null);
  // A flat town's shaders read a land as well, one that is 0 everywhere, and are the hilly towns' own: from Port Sterling
  // to Palmera 130 were compiled on the road that differed in nothing else.
  // Where there is a book of shaders (`roadShaders.ts`): elsewhere a flat town keeps the shorter ones.
  if (!lift && (urlParams.get('levelLand') ?? (BOOKS.includes(pipeline.tier) ? '1' : '0')) !== '0') WorldLift.level(scene);
  if (terrain && lift) {
    lift.install(scene, pipeline.renderer);
    await rest('the bridges, planned');
    for (const [i, w] of (await inSteps(cliffWallSteps(terrain, leftoverGraph, cityData.terrain?.spans), rest)).entries()) {
      collision.addBoxCenter(`cliff-${i}`, (w.minX + w.maxX) / 2, (w.minZ + w.maxZ) / 2, w.maxX - w.minX, w.maxZ - w.minZ, 'solid', 40);
      if (i % 256 === 255) await rest('cliff walls');
    }
    await rest('cliff walls');
  }
  /** How far above the flat world the land at (x, z) is drawn, m, and the street's surface as drawn: for marks on the screen. */
  const landAt = lift ? (x: number, z: number) => lift.at(x, z) : undefined;
  const drawnSurface = lift ? (x: number, z: number) => citySurfaceHeight(x, z) + lift.at(x, z) : citySurfaceHeight;
  const mapPower = planMapPowerLines(cityData, leftoverGraph, leftoverField);
  const powerLinesMesh = createPowerLines(mapPower);
  // (The City's run under its streets: no wires, no mesh.)
  if (powerLinesMesh.visible) scene.add(powerLinesMesh);
  await rest('power lines');
  // One run of dice places what stands in all the yards: on the map as it was made, or a road laid later (`links.ts`)
  // would change them all.
  const linked = mapAsMade !== cityData;
  const madeGraph = linked ? graphFromMap(mapAsMade) : leftoverGraph;
  if (linked) await rest('the road graph');
  const madeField = linked ? await inSteps(mapFieldSteps(mapAsMade, madeGraph), rest) : leftoverField;
  const offLinks = linked ? clearOfLinks(currentMapId) : () => true;
  const allClutter = (await inSteps(mapClutterSteps(mapAsMade, madeGraph, madeField, mapPower.poles, mapPower.solids, leftoverGraph), rest)).filter((c) => offLinks(c.x, c.z));
  const activeClutter = filterClutterForTier(allClutter, pipeline.tier);
  cityBuildData.props = [
    ...(cityBuildData.props ?? []),
    ...mapPower.poles.map((p) => ({ kind: p.kind, x: p.x, z: p.z, heading: p.heading, scale: p.scale })),
    ...activeClutter.map((c) => ({ kind: c.kind, x: c.x, z: c.z, heading: c.heading, scale: c.scale, ...(c.tint !== undefined ? { tint: c.tint } : {}) })),
  ];
  if (useCoachwork && !custom && place.parks) cityBuildData.props = [...cityBuildData.props, ...boulevardPlants(cityBuildData.props)];
  if (!custom) cityBuildData.props = [...cityBuildData.props, ...plantsOf(mapAsMade, currentMapId)];
  // Last: which model a tree gets goes by its place in this list.
  cityBuildData.props = [...cityBuildData.props, ...closedRoadBarrels(leftoverGraph).map((b) => ({ kind: b.kind, x: b.x, z: b.z, heading: b.heading, scale: b.scale }))];
  /**
   * 6.8.0: the City's buildings dressed as the original dresses them (`cityPlan.ts` → `cityNeon.ts`): its wall paint,
   * roofs, awnings, shop neon and rooftop neon, in place of the builder's own dressing on those lots.
   */
  timer.lap('world: field, power lines, clutter');
  await rest();
  const cityNeon = await inSteps(
    cityNeonSteps(
      cityBuildData,
      headlights.neon && (pipeline.tier === 'high' || pipeline.tier === 'ultra')
        ? { neonHaloFade: headlights.neon.haloFade }
        : undefined,
    ),
    rest,
  );
  headlights.neon?.setSources(cityNeon?.sources ?? null);
  timer.lap('world: neon');
  await rest();
  const lotWalls = new Map<number, number>();
  cityNeon?.buildings.forEach((b) => lotWalls.set(b.lot, parseInt(wallColour(b).slice(1), 16)));
  // v6.6.0: the street furniture a car knocks flying is solid to people only (cars go through: `streetDamage.ts`).
  const city = await inSteps(MapCityBuilder.build(scene, cityBuildData, collision, {
    ...CURBSIDE_MAP_STYLE,
    knockable: (k) => k in KNOCKABLE,
    propsDrawnElsewhere: (k) => standsIn(place.foliage, k),
    styledLotDressing: cityNeon === null,
    lotWallColour: (_lot, i) => lotWalls.get(i),
    skipFlatMountains: !!place.ground.relief,
    // The original's island buildings (`island/islandBuildings.ts`) draw every map's unstyled lots.
    skipLotBuildings: !place.buildings.blocks,
    skipCivicBeacons: place.buildings.beacons === false,
    // Curbside's own are soft, stand on the port's roofs and go out with the power (`drawSearchlights`).
    skipSearchlights: true,
  }), rest);
  await rest('the city');
  // Set-back windows with rooms behind them (`src/world/facadeRooms.ts`); `?walls=0` keeps the tiled window texture.
  if (cityNeon && urlParams.get('walls') !== '0') {
    await inSteps(finishBuildingSteps(city.group, cityNeon.buildings, pipeline.tier === 'phone' || pipeline.tier === 'low'), rest);
  }
  if (cityNeon) scene.add(cityNeon.group);
  // Downtown's searchlights (`worldFx.ts`), on the roofs the port draws: the beams sweep in the glow batch at night.
  const searchlights = cityNeon
    ? planSearchlights(cityNeon.buildings, cityNeon.looks, (b) => getMapLotHeight(cityBuildData.lots[b.lot] as MapLotDef))
    : [];
  const searchlightHousings = buildSearchlightHousings(searchlights);
  if (searchlightHousings) scene.add(searchlightHousings);
  /**
   * 6.8.0: neon in the wet road (original `neonReflect.ts`, on every tier): each shop tube, roof tube and roof sign
   * mirrored under the road as the camera sees it, a streak in its colour; one draw. As wet as the street on every
   * tier: nothing else puts the neon in the road (`curbsideLookSettings`: no screen-space reflections yet).
   */
  timer.lap('world: city builder');
  await rest();
  const neonReflect = new NeonReflectRenderer(512);
  neonReflect.mesh.name = 'curbside-neon-reflect';
  // (Palmera's paving is painted and hides nothing, and its streaks are lit and placed for themselves.)
  const CITY_STREAKS = { y: Y_STREET_LIGHT, near: CURBSIDE_NEON_NEAR };
  (neonReflect.mesh.material as THREE.Material).userData.keepSceneVelocity = true;
  scene.add(neonReflect.mesh);
  timer.lap('world: neon reflect');
  loadProgress.set('world', 0.35);
  await host.breathe();
  timer.lap('(paint)');
  // Every town, every tier, no URL switch: single toroidal RGBA8 map read directly inside terrain & snow-covered road shaders.
  const reactGround: ReactingGround = buildReactingGround(pipeline.renderer, scene, {
    windowSize: 60,
    resolution: reactingGroundResolutionForTier(pipeline.tier),
    phone: pipeline.tier === 'phone' || pipeline.tier === 'low' || pipeline.tier === 'medium',
    kindAt: () => groundKindFor(placeFor(currentMapId).ground.tracks, weather.snowCover),
    attachOverlay: false,
    fiveLane: false,
    uniformKind: groundKindFor(placeFor(currentMapId).ground.tracks, 0),
    maxStamps: 256,
  });
  reactGround.mesh.name = 'curbside-react-ground';
  const trackEmitter = createCurbsideTrackEmitter();
  /** The wheels of this kind of vehicle: two in line under a bike, one wide trail under a snowmobile. */
  const trackWheels = (rec: TrackActorPose, arch: string): void => {
    const { rear, track } = WHEELS[arch as VehicleArchetype] ?? WHEELS.sedan;
    rec.wheels = track === 0 ? 2 : 4;
    rec.halfWidth = track;
    rec.wheelBase = rear;
    rec.width = arch === 'snowmobile' ? 0.4 : track === 0 ? 0.11 : 0.16;
  };
  const trackTrafficBuf: TrackActorPose[] = [];
  const trackPoliceBuf: TrackActorPose[] = [];
  const trackOfficerBuf: TrackFootPose[] = [];
  const trackPedBuf: TrackFootPose[] = [];
  const trackHullBuf: TrackHullPose[] = [];
  const trackPlayerCar: TrackActorPose = { slot: TRACK_SLOT_PLAYER_CAR, x: 0, z: 0, yaw: 0, slip: 0, tag: 0 };
  const trackPlayerFoot: TrackFootPose = { slot: TRACK_SLOT_PLAYER_FOOT, x: 0, z: 0 };
  const trackSnap: CurbsideTrackSnapshot = {
    focusX: 0, focusZ: 0, wetness: 0, snowRate: 0,
    playerCar: null, playerFoot: null,
    policeCars: trackPoliceBuf, policeCount: 0,
    beachedBoats: trackHullBuf, boatCount: 0,
    trafficCars: trackTrafficBuf, trafficCount: 0,
    officers: trackOfficerBuf, officerCount: 0,
    peds: trackPedBuf, pedCount: 0,
  };
  let trackPlayerCarTag = 0;
  let trackWasOnFoot = false;
  let trackLastCarArch: VehicleArchetype = 'sports';
  const j86NoGov = urlParams.get('governor') === '0';
  if (j86NoGov) pipeline.governor.enabled = false;
  const placeKit = place.kit ? await host.wait(place.kit()) : null;
  const visualParity = await inSteps(enhanceCurbsideVisualParity(scene, city, cityData, currentMapId, collision, cityNeon ? new Map(cityNeon.buildings.map((b, i) => [b.lot, { roof: cityNeon.looks[i].roof, colour: parseInt(roofColour(cityNeon.looks[i]).slice(1), 16) }])) : null, pipeline.tier, pipeline.isWebGPU ? 'webgpu' : 'webgl', !custom, placeKit, { graph: leftoverGraph, field: leftoverField, decks: laybyDecks(causewayPlan) }, rest, reactGround, wetSsr), rest);
  /**
   * 6.10.1: past each map's edge what the original shows: the sea out to the fog (`island/islandGround.ts`, the City's
   * too), Northridge's mountains; over it the original's sky dome (`island/sky.ts`) in place of the engine's.
   */
  city.group.getObjectByName('city-skyline-ring')?.removeFromParent();
  await rest('the island');
  const ownNeon = visualParity.own?.neon;
  const nightCity = place.afterHours.skyline && urlParams.get('afterhours') === '1' && cityNeon
    ? new AfterHours(cityNeon.buildings.map(b => ({ ...b, height: getMapLotHeight(cityBuildData.lots[b.lot] as MapLotDef) })), city.props?.lampPositions ?? [], pipeline.tier) : null;
  if (nightCity) {
    scene.add(nightCity.group);
  }
  if (place.look.sky.show === 'aurora') await prepareAurora(async () => rest());
  await inSteps(skyGradeSteps(tuning), rest);
  const skySun = { dir: sky.sunDir, hidden: 0 };
  const rainbowMode = urlParams.get('rainbow');
  const rainbowChance = new RainbowChance();
  const islandSky = createCurbsideSky(scene, sky.atmosphere.skyMesh, { tuning, uniforms: curbsideGrade }, nightCity?.sky, currentMapId, {
    cloud3d: sky3d.cloudSample,
    richClouds: wantsRichPaintedClouds(pipeline.isWebGPU, pipeline.tier, urlParams.get('richClouds')),
    hdrLift: hdrForce || pipeline.hdr.possible ? pipeline.hdrLift : undefined,
    sharedSky: sharedShadersOn(),
  });
  host.whenLive(() => sky3d.activate(sky, islandSky));
  await rest('the sky dome');
  // What lies past the fog at night: lamps, windows, traffic, the places the roads out lead to (`distantLights.ts`).
  // (After Hours' City has its own skyline.)
  const causeways = await inSteps(CurbsideCauseways.build({ scene, plan: causewayPlan, tier: pipeline.tier, collision, lift }), rest);
  const farLamps = lampHeads([...(city.props?.lampPositions ?? []), ...causewayPlan.posts]);
  const distantLights = nightCity ? null : new DistantLights({
    map: distantMap(cityData),
    lamps: farLamps,
    relief: visualParity.relief,
    heightOf: place.buildings.blocks ? (i) => getMapLotHeight(cityBuildData.lots[i] as MapLotDef) : undefined,
    signColour: (name) => SIGNS.find((s) => s.name === name)?.colour,
  }, leftoverGraph, pipeline.tier === 'phone' || pipeline.tier === 'low');
  if (distantLights) scene.add(distantLights.group);
  await rest('distant lights');
  // v6.5.0 (1:1 original `LampField` + `ubStreetLight`): every street lamp's head into the lamp table, read by the
  // shaders of the ground, walls, props, cars and people at night (no lights, no draws; on from dusk to dawn).
  const lampField = await inSteps(lampFieldSteps(farLamps, city.bounds.minX, city.bounds.minZ, city.bounds.maxX, city.bounds.maxZ), rest);
  host.whenLive(() => useLampField(lampField));
  await rest('the lamp table');
  // Swap untextured glowing civic roof beacons to instanced basic material on phone so they merge into OPQ basic.
  if (pipeline.tier === 'phone') {
    const swapped = new Map<THREE.Material, THREE.MeshBasicMaterial>();
    const beaconMeshes: THREE.Mesh[] = [];
    city.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
      const mat = m.material as THREE.MeshStandardNodeMaterial;
      if ((mat?.isMeshStandardNodeMaterial || (mat as unknown as { isMeshStandardMaterial?: boolean })?.isMeshStandardMaterial) && !mat.map && !mat.vertexColors && mat.emissiveIntensity >= 5) {
        beaconMeshes.push(m);
      }
    });
    const identity = new THREE.Matrix4();
    for (const m of beaconMeshes) {
      const mat = m.material as THREE.MeshStandardNodeMaterial;
      let next = swapped.get(mat);
      if (!next) {
        next = new THREE.MeshBasicMaterial({ color: mat.emissive.clone() });
        swapped.set(mat, next);
      }
      if (m.parent) {
        const inst = new THREE.InstancedMesh(m.geometry, next, 1);
        inst.setMatrixAt(0, identity);
        inst.instanceMatrix.needsUpdate = true;
        inst.position.copy(m.position);
        inst.rotation.copy(m.rotation);
        inst.scale.copy(m.scale);
        inst.name = m.name;
        m.parent.add(inst);
        m.parent.remove(m);
      } else {
        m.material = next;
      }
    }
    for (const old of swapped.keys()) old.dispose();
  }
  // Walls and road also take the light bars' red / blue wash and the blasts' orange flash (original `cityMesh.ts`).
  addWorldLightTo(city.group, { sirens: true, blasts: true });
  for (const o of scene.children) if (o.name === 'curbside-visual-parity' || o.name === 'curbside-city-look') addWorldLightTo(o, { sirens: true, blasts: true });
  if (searchlightHousings) addWorldLightTo(searchlightHousings, { sirens: true, blasts: true });
  /**
   * The sky lights the world as well as the cars: `worldSkylight` (again at the prewarm, for what loaded since).
   */
  const ambientFill = new THREE.AmbientLight(CURBSIDE_AMBIENT.colour, CURBSIDE_AMBIENT.intensity);
  curbsideFill(sky.hemi, ambientFill);
  scene.add(ambientFill);
  const blackout = new BlackoutLook(scene, sky, ambientFill);
  const lightWorldFromSky = () => {
    // (The props' group too: the street furniture and forest.glb's farm and lodge lit as the rest of the world.)
    for (const o of [city.group, ...(city.props ? [city.props.group] : []), ...scene.children.filter((c) => /^(curbside-(visual-parity|city-look|boats-marks|fracture-|flourishes)|scene-(boxes|cones)|fresnel-debris|searchlight|dogs-|seagulls|district-)/.test(c.name))]) {
      worldSkylight(o as unknown as Parameters<typeof worldSkylight>[0], scene.environment, CURBSIDE_SKYLIGHT);
    }
  };
  lightWorldFromSky();
  await rest("the street lamps' light");
  // 6.17: the camera draws only the instances in its view of the city-wide batches (traffic, signal orbs, roofs, neon,
  // street props …); shadows and reflections still draw them whole (docs/OCCLUSION_STUDY.md: 0.2–0.47 ms overhead).
  // The pedestrians' far batches and the effects are left out: their shaders place them.
  {
    const cull = pipeline.instanceCuller;
    for (const root of [city.group, ...scene.children.filter((c) => c.name === 'curbside-visual-parity' || c.name === 'curbside-city-look')]) cull.watch(root);
    cull.follow(visualParity.kerbs);
    for (const v of visualParity.own?.views ?? []) cull.follow(v);
    if (city.props) {
      cull.follow(city.props);
      cull.watch(city.props.group, (m) => {
        if (m.userData?.nearPropKind || m.name === 'street-furniture') return false;
        const tris = m.geometry.index ? m.geometry.index.count / 3 : (m.geometry.attributes.position?.count ?? 0) / 3;
        return tris >= 80
          ? { pad: 0.6, lod: { autoLevels: [{ maxPx: 22, ratio: 0.35 }], cullPx: 3.0, hysteresis: 1.15, minSavedTriangles: LOD_WORTH_A_DRAW } }
          : { pad: 0.6, lod: { cullPx: 3.0, hysteresis: 1.15 } };
      });
    }
    // Traffic and civic vehicles: their batches are the scene's own children, rebuilt when the traffic's models change.
    const vehicleBatch = (m: THREE.InstancedMesh) => {
      const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? '';
      if (!name.startsWith('fe-glb-traffic') && !name.startsWith('fe-civic-batch')) return false;
      const isPhoneTier = pipeline.tier === 'phone' || pipeline.tier === 'low';
      return {
        pad: 0.35,
        lod: isPhoneTier
          ? { autoLevels: [{ maxPx: 28, ratio: 0.28 }], cullPx: 3.0, hysteresis: 1.15, minSavedTriangles: LOD_WORTH_A_DRAW }
          : { autoLevels: [{ maxPx: 36, ratio: 0.32 }, { maxPx: 14, proxy: true, distantMaterial: true }], cullPx: 2.5, hysteresis: 1.15 },
      };
    };
    cull.watch(scene, vehicleBatch, { depth: 1 });
    // The small batches round the player: shopfronts, litter, blown-up cars' parts, contact shadows, animals. Drawn
    // whole they cost their draw and every triangle with the camera turned away.
    cull.watch(scene, (m) => VIEW_CULLED.test(m.name) && { pad: 0.3 }, { depth: 2 });
    if (urlParams.has('noviewcull')) cull.enabled = false;
    if (urlParams.has('nolod')) cull.lodEnabled = false;
  }
  await rest('view culling');
  /** The light bars nearest the view (`uSirens`) and the last blasts' flashes (`uBlasts`). */
  const sirenSlots = new SirenSlots();
  const blastFlashes = new BlastFlashes();
  if (urlParams.has('highbeam')) headlights.beams = 'high';
  let blackoutDogTimer = 0;
  let lastPowerCutRadius = 0;
  /** The City's power, block by block: only there is there a job that puts it out. */
  const powerGrid = !place.life.lightsOut ? null : new PowerGridController({
    areas: (cityData.areas ?? []).map((a, idx) => ({ id: (a as { id?: string }).id ?? `${a.style}-${idx}`, name: a.name, poly: a.poly })),
    generators: (cityData.lots ?? [])
      .filter((l) => l.kind === 'police' || l.kind === 'hospital')
      .map((l) => ({ id: l.id ?? l.kind ?? 'gen', x: l.x, z: l.z, radius: Math.max(30, Math.hypot(l.w, l.d) * 0.65 + 16) })),
    onBang: ({ x, z }) => {
      radioAudio.playTransformerBang();
      audio.playWeaponSfx('explosion', x, z);
      blastFlashes.flash(x, z);
      exposureFlash = Math.max(exposureFlash, 0.16);
    },
  });
  const graph = city.graph;

  // Full Curbside Parity Directors (Economy, Wanted/Police, Missions, Frenzies, Chaos Run, Side Jobs, Living City, Townsfolk)
  let cash = save.data.cash ?? 500;
  let currentCarArch: VehicleArchetype = 'sports';
  let currentCarHex = 0xc8342b;
  let paused = false;
  let observeMode = false;
  let lifeSeconds = 0;
  let lifeCash = 0;
  let lifeKnockouts = 0;
  let lifeWrecks = 0;
  let currentDialogue: { speaker: string; text: string; timer: number } | null = null;
  const scoreKeeper = new ScoreKeeper();
  const wantedDirector = new WantedDirector();
  const missionEngine = new MissionEngine(mapContent, save.data.passedJobs ?? [], { x: cityData.places.spawn?.x ?? 0, z: cityData.places.spawn?.z ?? 0 });
  const frenzyEngine = new FrenzyEngine(save.data.passedFrenzies ?? []);
  /** What is done on this map. The engines also hold the other maps' (jobs and frenzies come along between them). */
  const doneHere = (list: readonly { id: string }[], passed: ReadonlySet<string>): Set<string> => new Set(list.filter((x) => passed.has(x.id)).map((x) => x.id));
  const jobsDoneHere = (): Set<string> => doneHere(missionEngine.allJobs, missionEngine.passedIds);
  const frenziesDoneHere = (): Set<string> => doneHere(mapContent.frenzies ?? [], frenzyEngine.passedIds);
  const chaosRun = new ChaosRunEngine();
  const activities = new ActivityProgress(missionEngine, frenzyEngine, chaosRun, (def, payout) => {
    storySave.frenzies = [...frenzyEngine.passedIds];
    save.save({ passedFrenzies: storySave.frenzies });
    earnCash(payout, 'frenzy beaten: ' + frenzyGoal(def.goal, def.target));
    flushStorySave();
    radioAudio.playSting('pass');
  });
  function awardScore(label: string, points: number): number {
    const earned = scoreKeeper.add(label, points);
    activities.score(earned, scoreKeeper.chainMult);
    return earned;
  }
  let driftSeconds = 0;
  const sideJobs = new SideJobsEngine();
  await rest('missions');
  const livingCity = new LivingCityDirector(scene);
  pipeline.registerPrewarm(livingCity.placeLife.props.boxes, livingCity.placeLife.props.cones);
  livingCity.setupMapBiome(currentMapMeta, curbsideAssetBase);
  await rest("the town's life");
  const citizenRoster = new CitizenRoster(
    cityData.seed || 1337,
    ((cityData as unknown as { lots?: { x: number; z: number; w?: number; d?: number; h?: number; style?: string; kind?: string }[] }).lots) ?? [],
    cityData.places,
    (wx, wz) => city.areaMap.lookup(wx, wz).name || currentMapMeta.name,
    !!place.life.beachwear,
  );
  await rest('its people');
  const citizenMemory = new CitizenMemory(citizenRoster);
  citizenRoster.day = Math.max(0, Math.floor(Number(save.data.day) || 0));
  citizenMemory.restore(storySave.town);
  const townNews = new TownNews((wx, wz) => city.areaMap.lookup(wx, wz).name || currentMapMeta.name);
  const barkSystem = new BarkSystem(citizenRoster, townNews, place.life.barks);
  const speechOverlay = new SpeechBubbleOverlay(document.body);
  barkSystem.onSay = (b) => {
    const p = crowd.pedestrians[b.pedId];
    if (!p || !b.aloud) return;
    citySounds.say(b.speakerFirst, b.pedId, b.text, p.x, p.z, b.cue === 'gunfire' || b.cue === 'fleeing');
  };
  const gangDirector = new GangDirector(
    scene,
    ((mapContent as unknown as { gangs?: MapGangJson[] }).gangs) ?? [],
    save.data.gangRespect,
    () => 0,
  );
  let gunfireBarkTimer = 0;
  let streetBarkTick = 0;
  let searchTipAt = -Infinity;
  let talkTargetPed: SidewalkPed | null = null;
  let exportList = generateExportList(save.data.exportSeed ?? 1);
  const ownedUpgrades = new Set<string>(save.data.ownedUpgrades ?? []);
  const exportsDoneSet = new Set<string>(save.data.exportsDone ?? []);
  const stampsSet = new Set<string>(save.data.stamps ?? []);
  const savedSettings = (): CurbsideSettings => ({
    sound: save.data.settings?.sound !== false,
    reduceMotion: save.data.settings?.reduceMotion ?? lessMotion.matches,
    batterySaver: save.data.settings?.batterySaver === true,
    musicVol: save.data.settings?.musicVol ?? 0.42,
    sfxVol: save.data.settings?.sfxVol ?? 0.65,
    scoreVol: save.data.settings?.scoreVol ?? 0.8,
    radioVol: save.data.settings?.radioVol ?? 0.8,
    voiceVol: save.data.settings?.voiceVol ?? 0.8,
    pauseMusic: save.data.settings?.pauseMusic === true,
    sound3d: save.data.settings?.sound3d !== false,
    station: save.data.settings?.station,
    dayCycle: save.data.settings?.dayCycle ?? true,
    crtFilter: save.data.settings?.crtFilter ?? false,
    hdr: save.data.settings?.hdr === 'full' ? 'full' : save.data.settings?.hdr === 'soft' ? 'soft' : 'off',
    cameraStyle: save.data.settings?.cameraStyle ?? 'overhead',
    touchSteering: save.data.settings?.touchSteering === 'classic' ? 'classic' : 'point',
    leftHanded: save.data.settings?.leftHanded === true,
    // 6.6.1's look speed and invert were saved but never read back; 6.6.2's handling (Settings → Handling).
    lookSensitivity: save.data.settings?.lookSensitivity,
    invertY: save.data.settings?.invertY,
    handling: sanitizeHandling(save.data.settings?.handling),
    driving: driveMode(save.data.settings?.driving),
    horizontalStick: save.data.settings?.horizontalStick === true,
    ...savedReading(save.data.settings),
  });
  const settings = savedSettings();
  let pacing = new PhonePacing(urlParams, settings.batterySaver);
  /** What a frame may take: the display's 60 a second, or half that to save the battery, and a little. */
  const setPace = () => {
    if (host.picture.adapts) pipeline.governor.targetMs = (SMOOTH_MS * 60) / (pacing.frameCap || 60);
  };
  setPace();
  if (importedSettings) {
    settings.leftHanded = importedSettings.leftHanded;
    settings.touchSteering = importedSettings.steering === 'classic' ? 'classic' : 'point';
    settings.crtFilter = importedSettings.screenFilter;
    settings.musicVol = importedSettings.musicVolume;
    settings.sfxVol = importedSettings.sfxVolume;
    settings.sound = importedSettings.masterVolume > 0;
    save.save({ settings });
  }
  if (settings.crtFilter) document.body.classList.add('crt-on');
  const levelChange = new LevelChange(() => pipeline.tier);
  const sound = new CurbsideSound(audio, radioAudio, settings, () => paused || levelChange.busy, () => host.soundOpened());
  const earlySound = await soundAhead(host, audio, sound, rest, (context) => {
    if (audio.output) audio.kit.step(context, audio.output, 0);
  });
  host.whenLive(() => (host.heard() ? sound.activate() : sound.sync()));
  citySounds.voiceLevel = (settings.voiceVol ?? 0.8) / 0.8;
  audio.kit.plain = settings.sound3d === false;
  // Capture even when a thumb control consumes the event. Touch browsers may only grant playback on release.
  const activateSound = (event: Event) => {
    if (!event.isTrusted) return;
    const t = performance.now();
    sound.activate();
    // (Should it take long, the frame after it says so.)
    const ms = performance.now() - t;
    if (ms >= 1) pipeline.perf.noteBehind(ms, 'sound: opened by a touch');
  };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) {
    window.addEventListener(type, activateSound, { capture: true, passive: true });
  }

  // The menus' own sounds, whatever the game is doing behind them.
  const uiAudio = new UiAudio(() => audio.context, () => (settings.sound ? settings.sfxVol : 0), () => sound.activate());
  host.whenLive(() => (MenuNav.feedback = (event) => uiAudio.ui(event === 'move' ? 'move' : 'click')));

  // ---- Original Curbside's touch controls (layout, look, buttons) on the engine's VirtualController
  const pad = mountCurbsidePad({
    root: document.body,
    out: controls.touch,
    tuning: touchTune,
    haptics,
    // The demo walker (CharacterActor) walks at 4.2 m/s and sprints at 7.4: the stick walks to 0.6, then ramps to a run.
    walkSpeed: 4.2,
    runSpeed: 7.4,
    leftHanded: settings.leftHanded,
    steering: settings.touchSteering,
  });
  controls.steering = settings.touchSteering;
  controls.addResetHook(() => pad.reset());
  blockBrowserGestures([pipeline.renderer.domElement, pad.layer]);
  /** How the display's own buttons are pressed: like the round ones, with the same tick. */
  const hudTap: OnTapOptions = { hud: true, press: () => haptics.touch(true) };
  // The pause button and the radio's "now playing" card.
  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'hud-pause';
  pauseBtn.setAttribute('aria-label', 'Pause');
  pauseBtn.innerHTML = ICONS.pause;
  document.getElementById('topbar')!.append(pauseBtn);
  const radioCard = document.createElement('div');
  radioCard.id = 'radio';
  radioCard.hidden = true;
  radioCard.innerHTML = `
    <div class="radio-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="radio-text"><small></small><b></b><span class="radio-song"></span></div>`;
  hudSlot('obj').append(radioCard);
  document.body.dataset.scene = 'play';
  document.body.dataset.device = controls.lastDevice;

  // Shared Procedural PBR detail maps for Curbside landmarks, characters & crates (zero extra draw calls!)
  await rest('missions, people, the pad');
  const urbanMetalMaps = createUrbanMetalPbrMaps(128);
  const fabricMaps = createFabricPbrMaps(128);

  function ensureMeshBoxUvs(geo: THREE.BufferGeometry, scale = 2.4): void {
    if (geo.getAttribute('uv')) return;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) return;
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
      if (ay >= ax && ay >= az) { uvs[i * 2] = px * scale; uvs[i * 2 + 1] = pz * scale; }
      else if (ax >= az) { uvs[i * 2] = pz * scale; uvs[i * 2 + 1] = py * scale; }
      else { uvs[i * 2] = px * scale; uvs[i * 2 + 1] = py * scale; }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  function applyFabricPbr(mat: THREE.MeshStandardMaterial): void {
    mat.map = fabricMaps.map;
    mat.roughnessMap = fabricMaps.roughnessMap;
    mat.bumpMap = fabricMaps.bumpMap;
    mat.bumpScale = 0.032;
    mat.roughness = 1.0;
    mat.needsUpdate = true;
  }

  await rest('detail textures');
  // ---- Stunt ramps and kickers (v6.1.0, 1:1 original `world/ramps.ts`): solid sides and backs in a world of their own
  // (the original's `rampGrid`: a car lined up on the front drives through onto the slope), the painted wedges until
  // props.glb's models are in, and the approach chevrons on the road.
  const rampWorld = new CollisionWorld(16);
  addRampSolids(rampWorld, curbsideRamps);
  const rampMesh = new CurbsideRampMesh(scene, curbsideRamps);

  // ---- Signs on the roads to other places, and the places' names on the way in.
  const roadSigns = new RoadSigns(scene, cityData, (w) => CURBSIDE_MAPS[w as CurbsideMapId]?.name ?? w, collision);

  /** Ground height for things drawn standing on it (peds, debris, the parked car): the ramps' slopes, else 0. */
  function citySurfaceHeight(x: number, z: number): number {
    return curbsideRamps.length > 0 ? rampSurfaceHeight(x, z, curbsideRamps) : 0;
  }

  /** The height people are drawn standing at: on the street, the pavement or a ramp as they are seen (`people/ground.ts`). */
  const streetHeight = (x: number, z: number): number => Math.max(citySurfaceHeight(x, z), visualParity.island.laid.paved(x, z));
  /** Somebody's body where they are drawn, on their feet: a step up or down takes a moment, somebody put elsewhere doesn't. */
  const standOn = (who: Somebody, dt: number): void => {
    who.stand(streetHeight, dt);
    who.model.root.position.set(who.x, who.y, who.z);
    // Whoever stands and waits is turned already.
    const { rotation } = who.model.root;
    if (rotation.y !== who.yaw || rotation.x !== 0 || rotation.z !== 0) rotation.set(0, who.yaw, 0);
  };

  /**
   * v6.6.2: instanced landmarks (spray bays, payphones) drawn only within `radius` of the camera: each frame the
   * instances in range are packed first and the bounds refitted, so the batch is frustum-culled like the separate
   * meshes it replaced and costs no draw with none near.
   */
  const nearPacked: { mesh: THREE.InstancedMesh; all: THREE.Matrix4[] }[] = [];
  const nearPackAt = new THREE.Vector3();
  function packNear(x: number, z: number, radius: number): void {
    const r2 = radius * radius;
    for (const { mesh, all } of nearPacked) {
      let n = 0;
      for (const m of all) {
        nearPackAt.setFromMatrixPosition(m);
        if ((nearPackAt.x - x) ** 2 + (nearPackAt.z - z) ** 2 <= r2) mesh.setMatrixAt(n++, m);
      }
      if (n !== mesh.count || n > 0) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (n > 0) mesh.computeBoundingSphere();
      }
      mesh.visible = n > 0;
    }
  }

  // ---- Exact 4 Pay 'n' Spray Bays from city.json!
  const SPRAY_BAYS = (cityData.places.sprays ?? [{ x: -224, z: -144, heading: Math.PI }]).map((s) => ({ x: s.x, z: s.z, heading: s.heading }));
  const phoneArcade = pipeline.tier === 'phone';
  const arcadeNeon = (color: number, emissive: number, emissiveIntensity: number, roughness = 0.3, metalness = 0): THREE.MeshStandardNodeMaterial | THREE.MeshBasicMaterial =>
    phoneArcade
      ? new THREE.MeshBasicMaterial({ color: emissive })
      : new THREE.MeshStandardNodeMaterial({ color, emissive, emissiveIntensity, roughness, metalness });
  const sprayMat = arcadeNeon(0x3ef0a0, 0x22e88a, 4.5, 0.25);
  const sprayCanopyMat = new THREE.MeshStandardNodeMaterial(phoneArcade
    ? { color: 0x334155, roughness: 0.72, metalness: 0.42 }
    : {
      color: 0x334155,
      map: urbanMetalMaps.map,
      roughnessMap: urbanMetalMaps.roughnessMap,
      bumpMap: urbanMetalMaps.bumpMap,
      bumpScale: 0.05,
      roughness: 1.0,
      metalness: 0.42,
    });
  // v6.6.2: the bays' arches, canopies and pads as one instanced draw each (12 draws for 4 bays, all seen in low views).
  {
    const n = Math.max(1, SPRAY_BAYS.length);
    const arches = new THREE.InstancedMesh(new THREE.TorusGeometry(4.2, 0.26, 10, 24, Math.PI), sprayMat, n);
    const canopies = new THREE.InstancedMesh(new THREE.BoxGeometry(8.6, 0.35, 7.6), sprayCanopyMat, n);
    const pads = new THREE.InstancedMesh(
      new THREE.RingGeometry(2.8, 3.8, 24).rotateX(-Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color: 0x3ef0a0, side: THREE.DoubleSide, transparent: true, opacity: 0.55, forceSinglePass: true, depthWrite: false }),
      n,
    );
    const d = new THREE.Object3D();
    SPRAY_BAYS.forEach((sb, i) => {
      d.rotation.set(0, sb.heading, 0);
      d.position.set(sb.x, 0.1, sb.z);
      d.updateMatrix();
      arches.setMatrixAt(i, d.matrix);
      d.position.set(sb.x, 4.35, sb.z);
      d.updateMatrix();
      canopies.setMatrixAt(i, d.matrix);
      d.position.set(sb.x, 0.10, sb.z);
      d.updateMatrix();
      pads.setMatrixAt(i, d.matrix);
    });
    for (const m of place.buildings.ownSpray ? [pads] : [arches, canopies, pads]) {
      m.count = SPRAY_BAYS.length;
      m.computeBoundingSphere();
      scene.add(m);
      nearPacked.push({ mesh: m, all: Array.from({ length: SPRAY_BAYS.length }, (_, i) => m.getMatrixAt(i, new THREE.Matrix4())) });
    }
  }

  // ---- 18 Floating Rotating Pickups & Curbside Weapon Crates (upgraded with `pickups.glb`!)
  type PickupKind =
    | 'cash' | 'nitro' | 'repair' | 'ammo'
    | 'pistol' | 'smg' | 'shotgun' | 'grenade' | 'molotov' | 'rocket' | 'horn' | 'taser' | 'stinger' | 'smoke';
  interface PickupItem {
    kind: PickupKind;
    x: number;
    z: number;
    group: THREE.Group;
    fallback: THREE.Mesh;
    respawn: number;
  }
  const PICKUP_GLB_NAMES: Record<PickupKind, string> = {
    cash: 'cash',
    nitro: 'ammo_box',
    repair: 'health_kit',
    ammo: 'ammo_box',
    pistol: 'crate_pistol',
    smg: 'crate_smg',
    shotgun: 'crate_shotgun',
    grenade: 'crate_grenade',
    molotov: 'crate_molotov',
    rocket: 'crate_rocket',
    horn: 'crate_horn',
    taser: 'crate_taser',
    stinger: 'crate_stinger',
    smoke: 'crate_smoke',
  };
  const PICKUP_KINDS_ROTATION: PickupKind[] = [
    'cash', 'pistol', 'nitro', 'smg', 'repair', 'shotgun',
    'ammo', 'grenade', 'cash', 'molotov', 'nitro', 'rocket',
    'repair', 'taser', 'horn', 'stinger', 'smoke', 'ammo',
  ];
  const PICKUP_COLORS: Record<PickupKind, number> = {
    cash: 0x3ef0a0, nitro: 0x38e8ff, repair: 0x60a5fa, ammo: 0xfacc15,
    pistol: 0xf59e0b, smg: 0xfbbf24, shotgun: 0xf97316, grenade: 0xef4444,
    molotov: 0xff6b1a, rocket: 0xdc2626, horn: 0x38bdf8, taser: 0x67e8f9,
    stinger: 0xeab308, smoke: 0xcbd5e1,
  };
  const realRoadNodes = graph.realNodes();
  const pickups: PickupItem[] = [];
  const pickupGeo = new THREE.OctahedronGeometry(0.62, 0);
  for (let i = 0; i < PICKUP_KINDS_ROTATION.length; i++) {
    const node = realRoadNodes[(i * 3 + 2) % realRoadNodes.length];
    const kind = PICKUP_KINDS_ROTATION[i];
    const col = PICKUP_COLORS[kind];
    const g = new THREE.Group();
    const m = new THREE.Mesh(
      pickupGeo,
      arcadeNeon(col, col, 3.0),
    );
    g.add(m);
    g.position.set(node.x, 1.05, node.z);
    scene.add(g);
    pickups.push({ kind, x: node.x, z: node.z, group: g, fallback: m, respawn: 0 });
  }

  let isPhoneTier = pipeline.tier === 'phone';
  /** The paint of a map's own parked vehicles (a spot with an archetype: Northridge's snowmobiles; original `islandWorld.ts` `OWN_PAINT`). */
  const OWN_PAINT: Partial<Record<VehicleArchetype, number>> = { snowmobile: 0xc8342b, atv: 0x3d8f4a, snowplough: 0xe8782a };
  const mapParkingSpots = (cityData as CityMapFile & { parking?: { x: number; z: number; heading: number; archetype?: string }[] }).parking?.map((p) =>
    p.archetype && p.archetype in VEHICLE_SPECS
      ? { x: p.x, z: p.z, heading: p.heading, archetype: p.archetype, ...(OWN_PAINT[p.archetype as VehicleArchetype] !== undefined ? { paint: OWN_PAINT[p.archetype as VehicleArchetype] } : {}) }
      : { x: p.x, z: p.z, heading: p.heading },
  );

  // v6.2.0 loose ground (1:1 original `world/looseGround.ts`): what each car's tyres are on (a map's country ground,
  // its gravel and dirt roads; Northridge only: the other maps have none and drive as before) and the grip that gives
  // what it runs on (tyres, a quad's knobblies, a snowmobile's skis) at the weather's wetness and snow cover.
  const curbsideGround = await inSteps(curbsideGroundSteps(cityData as unknown as GroundMapSource, (id) => id in CURBSIDE_MAPS), rest);
  const vehicleSurfaces = curbsideGround ? new VehicleSurfaces(curbsideGround.sampler) : null;
  const bayWeather: BayWeatherState | null = bayLaunchWeather(host.search);
  let localStorm: CurbsideStorm | null = null;
  const stormFront = createStormFrontFromSearch(host.search, bayWeather);
  let activeBayWeather: BayWeatherState | null = bayWeather;
  const roadmapWeather = !bayWeather && isRoadmapEnabled(host.search)
    ? new RoadmapWeatherController(parseRoadmapWeatherOptions(host.search))
    : null;
  const driver = new SportDrive(driveMode(settings.driving), usesSportDrive(urlParams));
  const sportDrive = driver.sportKit ? driver : null;
  const feedback = new RoadFeedback();
  const roadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  controls.addResetHook(() => feedback.reset());
  let sportWheels: ReturnType<typeof attachSportWheels> = null;
  let surfaceFilm: ReturnType<typeof weatherPlayerCar> = null;
  /** The last car's film, until the next change of car: let go before the new one is drawn, the pipeline both use goes. */
  let spentFilm: ReturnType<typeof weatherPlayerCar> = null;
  function resetSportCar() {
    if (surfaceFilm) {
      spentFilm?.dispose();
      spentFilm = surfaceFilm;
      surfaceFilm = null;
    }
    driver.reset();
    feedback.reset();
    sportWheels?.dispose();
    sportWheels = null;
  }
  const phoneWeather = usesPhoneWeatherBudget(urlParams) ? new PhoneWeatherBudget() : null;
  const roadmapWeatherHud = roadmapWeather && urlParams.get('metrics') === '1' ? new RoadmapWeatherHud() : null;
  let lastRoadmapSnap: RoadmapWeatherSnapshot | null = roadmapWeather ? roadmapWeather.snapshot() : null;
  /** Where the cycle's showers are. Null on the routes with a weather of their own. */
  const storm = stormMode || bayWeather || roadmapWeather ? null : new PassingStorm();
  const stormSky = { cloud: 0, bank: storm?.bank ?? { x: 0, z: 1, much: 0 }, flash: 0 };
  /** `stepVehicle`'s `ground` for a car of `archetype` at `s` (undefined: a map without country ground). */
  function groundUnder(s: { x: number; z: number }, archetype: string): { grip: number; top: number } | undefined {
    const local = localStorm?.road(s.x, s.z);
    const under = local ?? storm?.road(s.x, s.z);
    const base = vehicleSurfaces?.gripOf(s, archetype, under?.wetness ?? weather.wetness, under?.cover ?? weather.snowCover);
    if (local) return stormGrip(local, base);
    // Country ground knows about wet already; After Hours keeps its grip whatever the weather.
    if (storm && !nightRun) return base ?? wetGrip(storm.road(s.x, s.z));
    if (activeBayWeather) return applyBayWeatherGround(base, activeBayWeather);
    return roadmapWeather ? roadmapWeather.applyGround(base, lastRoadmapSnap?.ground) : base;
  }

  /** Props standing in a car parked at (x, z) facing `heading` (the traffic's own kerbside spots skip them). */
  function kerbsideBlocked(x: number, z: number, heading: number): boolean {
    const sn = Math.sin(heading);
    const cs = Math.cos(heading);
    const cx = Math.floor(x / PROP_CELL), cz = Math.floor(z / PROP_CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) for (const p of propsAt.get(`${ix},${iz}`) ?? []) {
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz > PROP_CELL * PROP_CELL) continue;
      if (Math.abs(dx * sn + dz * cs) < 2.6 + 0.45 && Math.abs(dx * cs - dz * sn) < 1.05 + 0.45) return true;
    }
    return false;
  }
  /** The map's props by the square they stand in, m (as far as one can be in a parked car's way). */
  const PROP_CELL = 4;
  const propsAt = new Map<string, MapPropDef[]>();
  for (const p of cityData.props ?? []) {
    const key = `${Math.floor(p.x / PROP_CELL)},${Math.floor(p.z / PROP_CELL)}`;
    const there = propsAt.get(key);
    if (there) there.push(p);
    else propsAt.set(key, [p]);
  }
  timer.lap('world: look, edges, collision');
  loadProgress.set('world', 0.6);
  await host.breathe();
  timer.lap('(paint)');
  const traffic = new TrafficSystem(scene, graph, LOAD_SIZES.full.moving, citySurfaceHeight, {
    profile: place.streets.traffic,
    parkedCount: LOAD_SIZES.full.parked,
    // The islands' few roads can't take a city's worth of cars.
    metresPerCar: place.streets.metresPerCar,
    always: place.streets.always,
    // Whatever is on the road with the player where they come from comes in with them.
    guests: linked ? { archetypes: guestCars(currentMapId), each: 8 } : undefined,
    parkingSpots: mapParkingSpots,
    // v6.6.2: no kerbside spot over the map's props (a parked car's box, 2.6 × 1.05 m half-sizes, plus 0.45 m).
    parkingBlocked: (x, z, heading) => kerbsideBlocked(x, z, heading),
    seed: cityData.seed || 1337,
    // v5.0.0 hybrid traffic: woken (hit/shoved/PIT-ed) cars run the 1:1 `stepVehicle` with their archetype's own handling.
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
      // v6.1.0: a woken car rides the ramps, takes hard landings and meets their solid sides like any other car.
      afterStep: (a, landed) => {
        if (landed > 0) {
          const hurt = landingDamage(landed);
          if (hurt > 0) traffic.damageAgent(a, hurt, landed, false);
          // v6.4.0: the body slams down and bounces (1:1 original 'land' event, from 3 m/s).
          if (landed > 3) carFx.land(a, landed);
        }
        if (curbsideRamps.length > 0) rideRamps(a.sim, curbsideRamps);
      },
      // v6.6.0, 1:1 original `Knockables.step` / `Poles.step`: before its walls, a woken car knocks furniture flying
      // and snaps lamp posts (a bike bounces off).
      beforeWalls: (a) => {
        trafficKnock.agent = a;
        trafficKnock.canSnap = !isBike(a.archetype as VehicleArchetype);
        streetDamage.car(a.sim, trafficKnock);
      },
      collideExtra: (a, from) => {
        if (curbsideRamps.length > 0 && !a.sim.airborne && a.sim.y <= 0 && !enteringRamp(a.sim, curbsideRamps)) {
          collideVehicleStatic(a.sim, rampWorld, undefined, from);
        }
      },
      // v6.2.0: woken cars on the loose ground too, and a hard crash throws a bike's rider off.
      groundFor: (a) => groundUnder(a.sim, a.archetype),
      onCrash: (a, impact, other) => {
        if (other) livingCity?.rows.collided(a, other, impact);
        // v6.4.0: the body jolts (1:1 original `crash` event's `DrivingFx.crash`, at the car: no contact point here).
        if (impact > CRASH_EVENT_MIN) {
          carFx.crash(a.sim.x, a.sim.z, impact);
          pedAi?.emit('crash', a.sim.x, a.sim.z, { isPlayerSource: false });
        }
        if (isBike(a.archetype as VehicleArchetype) && bikeThrows(impact)) throwTrafficRider(a, impact, false);
      },
    },
  });
  if (isPhoneTier) traffic.setCastShadows(false);
  await rest('traffic');
  const crowd = new SidewalkCrowdSim(graph, LOAD_SIZES.full.crowd, {
    seed: cityData.seed || 1337,
    inset: 1.5,
    blocked: (wx, wz) => collision.resolveCircle(wx, wz, 0.36).hit,
    districtLookup: (wx, wz) => classifyDistrictName(city.areaMap.lookup(wx, wz).name),
    profile: CURBSIDE_CROWD_PROFILE,
    spread: true,
  });
  const missionCast = new MissionCast(traffic, crowd);
  let pedAi: CurbsidePedAiRuntime | null = new CurbsidePedAiRuntime(crowd, {
    seed: cityData.seed || 1337,
    districtAt: (wx, wz) => classifyDistrictName(city.areaMap.lookup(wx, wz).name),
    onCarAlarm: (ax, az) => {
      if (Math.hypot(ax - (onFoot ? player.position.x : car.position.x), az - (onFoot ? player.position.z : car.position.z)) < 48) {
        audio.playWeaponSfx('carHorn', ax, az);
      }
    },
  });
  traffic.wreckApproach = trafficYieldFactor;
  traffic.crossingBusyPredicate = (edgeId) => crowd.isEdgeCrossingBusy(edgeId);
  await rest('the crowd');
  // Where in its step each of them starts: from the place's seed, not from how many random numbers loading took.
  const strides = new SeededRandom(cityData.seed || 1337);
  const characterBodies = new CharacterBodies(scene, curbsideAssetBase, {
    ...CURBSIDE_CHARACTER_BODIES,
    lod: curbsideCharacterLod(pipeline.tier),
    castShadows: !isPhoneTier,
    shadowCapacity: 320,
    shadowLift: Y_STREET_SHADOW,
    weaponCapacity: 64,
    cacheBust: CURBSIDE_VERSION,
    rng: () => strides.next(),
    // Officers and thrown out drivers climb out of a car by the motion the player has for it.
    moreClips: (_kind, rig) => boardClips(bodySkeleton(rig)),
  });
  await rest('people');
  let crowdRngState = (cityData.seed || 1337) >>> 0;
  const nextCrowdRand = (): number => {
    crowdRngState = (Math.imul(crowdRngState, 1664525) + 1013904223) >>> 0;
    return crowdRngState / 4294967296;
  };
  const activeStreetCitizens = new Set<number>();
  const pedModels: CharacterModel[] = [];
  for (let i = 0; i < crowd.pedestrians.length; i++) {
    const p = crowd.pedestrians[i];
    const cit = citizenRoster.pickCitizenNear(p.x, p.z, sky.hour, activeStreetCitizens, nextCrowdRand);
    p.citizenId = cit.id;
    activeStreetCitizens.add(cit.id);
    const m = characterBodies.create(cit.body, citizenRoster.outfitAt(cit, sky.hour));
    m.root.position.set(p.x, streetHeight(p.x, p.z), p.z);
    m.root.rotation.y = p.yaw;
    scene.add(m.root);
    pedModels.push(m);
    if (i % 2 === 1) await rest('people');
  }
  await rest('people');
  /** Where each of them is drawn, and the bodies the nearest ones have for themselves (`people/near.ts`). */
  const walkers = pedModels.map((m, i) => new Somebody(i, m));
  const nearPeople = new NearPeople(pipeline.tier, (x, z) => Math.max(citySurfaceHeight(x, z), visualParity.island.laid.underfoot(x, z)));
  await rest('people');
  /**
   * 6.9.0: pedestrians knocked down go down on the active ragdoll (`./pedRagdolls.ts`), within the tier's budget shared
   * with the player (who always comes first); past it the simple ragdoll, then the clip fall as before.
   */
  const pedRagdolls = new PedRagdolls(pipeline.tier, streetHeight);
  /** What last hit each pedestrian (`onPedHit`), for their ragdoll's reaction when the crowd sim puts them down. */
  const pedKnockHints = new WeakMap<SidewalkPed, { cause: PedKnockCause; fromX: number; fromZ: number; hitY: number; at: number }>();
  /** Pedestrians seen down (the knock is the edge). */
  const pedSeenDown = new WeakSet<SidewalkPed>();
  /** The player's claim on the ragdoll budget (while their ragdoll is on). */
  let playerRagdollClaimed = false;
  const refreshPedModelAppearance = (p: SidewalkPed): void => {
    const pm = pedModels[p.id];
    if (!pm) return;
    barkSystem.hushPed(p.id);
    if (p.citizenId >= 0) activeStreetCitizens.delete(p.citizenId);
    const cit = citizenRoster.pickCitizenNear(p.x, p.z, sky.hour, activeStreetCitizens, nextCrowdRand);
    p.citizenId = cit.id;
    activeStreetCitizens.add(cit.id);
    pm.reset();
    characterBodies.setBody(pm, cit.body);
    pm.setOutfit(citizenRoster.outfitAt(cit, sky.hour));
  };
  const applyGangMemberLook = (p: SidewalkPed, body: BodyKind, shirtHex: number, pantsHex: number): void => {
    const pm = pedModels[p.id];
    if (!pm) return;
    pm.reset();
    characterBodies.setBody(pm, body);
    const base = randomCrowdOutfit(body, nextCrowdRand, false);
    pm.setOutfit({
      ...base,
      shirt: shirtHex,
      pants: pantsHex,
      accent: shirtHex,
      // Gang colours: striped shirt (pattern 2) + shades (face 1)
      look: { ...(base.look ?? { hair: 0, hat: 0, back: 0, pattern: 0 }), pattern: 2, face: 1 },
    });
  };
  const crowdSeedOrigin = cityData.places.spawn ?? graph.nodes[0] ?? { x: 0, z: 0 };
  for (const label of crowd.seedAroundSteps(crowdSeedOrigin.x, crowdSeedOrigin.z, refreshPedModelAppearance)) {
    await rest(label);
  }

  // Phase 5 (v4.9.0): Stray Dogs & Leashed Dog Walkers, Coastal Seagulls & Northridge 8-Species Wildlife Herds!
  await rest('people');
  const dogPack = new DogPackSystem(scene, crowd.network, isPhoneTier ? 6 : 8, 2);
  dogPack.onDogBark = (d) => {
    const ref = onFoot ? player.position : car.position;
    if (Math.hypot(d.x - ref.x, d.z - ref.z) < 28 && settings.sfxVol > 0.05) audio.playChime(2);
  };
  const seagullFlock = new SeagullFlockSystem(scene, isPhoneTier ? 8 : 12, crowdSeedOrigin.x, crowdSeedOrigin.z);
  // Not in the water, not on the side of a cliff, not on the road in the fog between two places.
  const steep = (x: number, z: number) => !!lift && Math.hypot(lift.slope(x, z, 1, 0), lift.slope(x, z, 0, 1)) > 0.55;
  const waysOut = crossingRoads({ id: currentMapId, roads: cityData.roads as unknown as { nodes: { link?: string }[] } }, leftoverGraph);
  const footing = visualParity.waterAt || lift || waysOut.length ? (x: number, z: number) => !visualParity.waterAt?.(x, z) && !steep(x, z) && !onWayOut(waysOut, x, z) : undefined;
  const wildlife = new WildlifeHerdSystem(scene, graph, place.life.wild, { species: NORTHRIDGE_SPECIES, stands: footing });

  // Visible GPU-skinned riders for AI traffic scooters & ATVs (0 extra draw calls — shares CharacterBatch('ped_slim')!)
  const scooterRiders: CharacterModel[] = Array.from({ length: 6 }, () => {
    const m = characterBodies.create('ped_slim', randomCrowdOutfit('ped_slim', nextCrowdRand, !!place.life.beachwear));
    m.riding = true;
    m.root.visible = false;
    scene.add(m.root);
    return m;
  });

  // Emissive windshield phone-screen glow for `distracted` drivers (`render/driversLook.ts` parity, 1 draw call)
  const distractedPhoneCap = 16;
  const distractedPhoneMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.18, 0.26),
    new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide, fog: false }),
    distractedPhoneCap,
  );
  distractedPhoneMesh.frustumCulled = false;
  distractedPhoneMesh.name = 'driver-phones';
  distractedPhoneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(distractedPhoneMesh);
  const phoneDummy = new THREE.Object3D();

  /** Borrow the farthest off-screen pedestrian slot to physically eject a carjacked / knocked-off / bailing driver! */
  function ejectTrafficDriver(ag: { x: number; z: number; yaw: number; trait?: string }, provokePlayer: boolean, knockDown = false, temper?: SidewalkPed['temper']): SidewalkPed | null {
    const refPos = onFoot ? player.position : car.position;
    let bestPed: SidewalkPed | null = null;
    let bestD2 = -1;
    for (let i = 0; i < crowd.pedestrians.length; i++) {
      const p = crowd.pedestrians[i];
      if (p.sceneLocked) continue;
      const d2 = (p.x - refPos.x) ** 2 + (p.z - refPos.z) ** 2;
      if (d2 > bestD2) {
        bestD2 = d2;
        bestPed = p;
      }
    }
    if (!bestPed) return null;
    const doorX = ag.x - Math.cos(ag.yaw) * 1.65;
    const doorZ = ag.z + Math.sin(ag.yaw) * 1.65;
    const safe = collision.resolveCircle(doorX, doorZ, 0.42);
    bestPed.x = safe.x;
    bestPed.z = safe.z;
    bestPed.yaw = ag.yaw + Math.PI * 0.5;
    bestPed.hp = 100;
    bestPed.injured = false;
    bestPed.burning = 0;
    bestPed.suspect = false;
    bestPed.temper = temper ?? (ag.trait === 'hothead' ? 'fighter' : ag.trait === 'speeder' ? 'armed' : 'calm');
    refreshPedModelAppearance(bestPed);
    carExits.drop(walkers[bestPed.id]);
    if (knockDown) {
      crowd.hurtPed(bestPed, 35, ag.x, ag.z, 2.6, []);
    } else {
      pedModels[bestPed.id]?.stagger(0.45);
    }
    if (provokePlayer) {
      crowd.provoke(bestPed, refPos.x, refPos.z);
    } else {
      crowd.scare(bestPed, ag.x, ag.z, 6.0);
    }
    return bestPed;
  }

  /**
   * v6.6.1: road-ragers come for the player (1:1 original `draggedOut.ts` rager, `roadRageDoor.ts`): within reach of
   * the player on foot, or of the player's car stood still, a rager may pull up and get out. On foot they square up
   * at once; at the wheel they run to the driver's door and, after a beat to floor it, haul the player out onto the
   * ground, then fight them or shout and go.
   */
  function stepRoadRagers(dt: number): void {
    const inCar = !onFoot;
    if (rageDoor.tick(dt, inCar, car.speed) && !ended && !autoDemo && playerHealth.health > 0) {
      const at = inCar ? car.position : player.position;
      for (const a of traffic.agents) {
        if (a.rageTimer <= 0 || a.isPolice || !a.occupied || a.wrecked || a.tipped || isBike(a.archetype as VehicleArchetype)) continue;
        if (Math.hypot(a.x - at.x, a.z - at.z) > RAGE_REACH || !rageDoor.tryRager(a, simTime)) continue;
        if (!rageGoesForDoor(a.trait, rageDoor.rand())) continue;
        // Pull up and get out: the chase is over, the car left in the lane with its hazards on.
        a.rageTimer = 0;
        a.occupied = false;
        a.speed = 0;
        a.hazards = true;
        const outcome = rageDragOutcome(a.trait, rageDoor.rand());
        const ped = ejectTrafficDriver(a, !inCar, false, 'fighter');
        if (!ped) break;
        if (inCar) {
          ped.sceneLocked = true;
          ped.mode = 'walk';
          rageDoor.run = { pedId: ped.id, outcome, running: 0, atDoor: 0 };
        } else rageDoor.ended.onFoot++;
        audio.playWeaponSfx('carHorn');
        showToast(inCar ? 'Road rage: the driver is coming for your door' : 'Road rage: the driver wants a word');
        break;
      }
    }
    const run = rageDoor.run;
    if (!run) return;
    const ped = crowd.pedestrians[run.pedId];
    const release = (provoke: boolean) => {
      rageDoor.run = null;
      if (!ped) return;
      ped.sceneLocked = false;
      const pp = onFoot ? player.position : car.position;
      if (provoke) crowd.provoke(ped, pp.x, pp.z);
      else crowd.resumeWalking(ped);
    };
    if (!ped || ped.mode === 'down' || ended) {
      release(false);
      return;
    }
    // They got out themselves: square up to them there.
    if (onFoot) {
      rageDoor.ended.onFoot++;
      release(run.outcome === 'fight');
      return;
    }
    run.running += dt;
    const door = driverDoorPosition(playerPhys);
    const dx = door.x - ped.x;
    const dz = door.z - ped.z;
    const d = Math.hypot(dx, dz);
    if (Math.abs(car.speed) >= DOOR_STILL || run.running > RUN_FOR) {
      // Floored it, or never got there: shouts after them and goes.
      rageDoor.ended.gaveUp++;
      release(false);
      return;
    }
    if (d > AT_DOOR) {
      const step = Math.min(d, RAGER_RUN * dt);
      const moved = collision.resolveCircle(ped.x + (dx / d) * step, ped.z + (dz / d) * step, 0.34);
      ped.x = moved.x;
      ped.z = moved.z;
      ped.vx = (dx / d) * RAGER_RUN;
      ped.vz = (dz / d) * RAGER_RUN;
      ped.speed = RAGER_RUN;
      ped.yaw = Math.atan2(dx, dz);
      return;
    }
    ped.vx = ped.vz = ped.speed = 0;
    ped.yaw = Math.atan2(car.position.x - ped.x, car.position.z - ped.z);
    if ((run.atDoor += dt) < YANK_AFTER) return;
    // The yank (original `Player.draggedOut`): out on the ground by the door, on their back, no harm done.
    pedModels[ped.id]?.punch(0);
    toggleOnFoot();
    const out = collision.resolveCircle(door.x, door.z, 0.52);
    player.position.set(out.x, citySurfaceHeight(out.x, out.z), out.z);
    player.resetInterpolation();
    const ax = out.x - car.position.x;
    const az = out.z - car.position.z;
    const al = Math.hypot(ax, az) || 1;
    player.triggerRagdoll(new THREE.Vector3(ax / al, 0.45, az / al), DRAG_THROW);
    knockdown.knock(DRAG_STUN);
    shakeCamera(0.35);
    audio.playSound('door', 0.6);
    audio.playSound('hurt');
    rageDoor.ended.yanked++;
    showToast(run.outcome === 'fight' ? 'Dragged out, and they want a fight' : 'Dragged out of the car');
    release(run.outcome === 'fight');
  }

  /**
   * A traffic bike crashed hard (1:1 original `main.ts` `throwRider`, at an impact over `BIKE_THROW_IMPACT`): it's
   * left on its side (`TrafficSystem.tipOver`) and whoever was riding it is thrown off over the bars, flung on along
   * the way it was going and knocked flat 2.5 s. `byPlayer`: the player rammed it (they pick a fight).
   */
  function throwTrafficRider(a: TrafficAgent, impact: number, byPlayer: boolean): void {
    const s = a.sim;
    const fromX = s.x - s.vx;
    const fromZ = s.z - s.vz;
    const rider = a.occupied && !a.parked;
    if (!traffic.tipOver(a) || !rider) return;
    const refPos = onFoot ? player.position : car.position;
    let ped: SidewalkPed | null = null;
    let bestD2 = -1;
    for (let i = 0; i < crowd.pedestrians.length; i++) {
      const p = crowd.pedestrians[i];
      if (p.sceneLocked) continue;
      const d2 = (p.x - refPos.x) ** 2 + (p.z - refPos.z) ** 2;
      if (d2 > bestD2) {
        bestD2 = d2;
        ped = p;
      }
    }
    if (!ped) return;
    const door = driverDoorPosition(s);
    const safe = collision.resolveCircle(door.x, door.z, 0.42);
    ped.x = safe.x;
    ped.z = safe.z;
    ped.yaw = s.heading;
    ped.hp = 100;
    ped.injured = false;
    ped.burning = 0;
    ped.suspect = false;
    ped.temper = a.trait === 'hothead' ? 'fighter' : a.trait === 'speeder' ? 'armed' : 'calm';
    refreshPedModelAppearance(ped);
    crowd.knockDown(ped, fromX, fromZ, throwPush(impact), 2.5);
    if (byPlayer) crowd.provoke(ped, refPos.x, refPos.z);
  }

  /**
   * The player's bike crashed hard (1:1 original `main.ts` `throwRider`, an impact over `BIKE_THROW_IMPACT`): they're
   * thrown off over the bars by the driver's side, flung on along the way the bike was going (`throwPush`), knocked
   * flat `BIKE_THROW_STUN` s and hurt `BIKE_THROW_HURT` per m/s of impact (player health, armour first: `PlayerHealth`);
   * any stunt in the air is void; the bike is left on its side, scraping to a stop, until they get back on.
   */
  function throwPlayerOffBike(impact: number): void {
    if (onFoot || playerTipped) return;
    const s = playerPhys;
    const fromX = s.x - s.vx;
    const fromZ = s.z - s.vz;
    playerTipped = true;
    playerLean = 0;
    toggleOnFoot();
    const door = driverDoorPosition(s);
    const safe = collision.resolveCircle(door.x, door.z, 0.52);
    player.position.set(safe.x, citySurfaceHeight(safe.x, safe.z), safe.z);
    player.yaw = s.heading;
    player.resetInterpolation();
    const dx = safe.x - fromX;
    const dz = safe.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    player.triggerRagdoll(new THREE.Vector3(dx / d, 0.45, dz / d), throwPush(impact));
    knockdown.knock(BIKE_THROW_STUN);
    stunts.cancel();
    shakeCamera(0.5);
    audio.playImpact(Math.min(1, impact / 18));
    if (!autoDemo) hurtPlayer(impact * BIKE_THROW_HURT);
  }

  // ---- v6.3.0 Phase 2: the original's vehicle damage (`systems/damage.ts`, `game/combat.ts` blasts and fires,
  // `render/fxDriving.ts` smoke / fire / wrecks, `effects.ts` explosions with `debris.glb` parts, stingers) over the
  // player's car, traffic and police (./carDamage.ts).

  /** The cars the damage pipeline sees this step (refilled by `gatherDamageCars`; the records are reused). */
  const damageCars: DamageCar[] = [];
  let ownDamageCar: DamageCar | null = null;
  /** The player's own car as the damage pipeline sees it (made on first use: `playerPhys` comes later in the file). */
  function ownDC(): DamageCar {
    return (ownDamageCar ??= { kind: 'own', sim: playerPhys, damage: ownCar, archetype: 'sports', paintHex: 0, wreckAge: 0, floor: 0, index: -1, occupied: false });
  }
  const trafficDamageCars: DamageCar[] = [];
  const policeDamageCars: DamageCar[] = [];

  /** Every car in the world now: the player's own, traffic (not borrowed by a scene) and police units (with their husks). */
  function gatherDamageCars(): DamageCar[] {
    damageCars.length = 0;
    const own = ownDC();
    own.archetype = currentCarArch;
    own.paintHex = currentCarHex;
    own.wreckAge = ownWreckAge;
    own.floor = 0;
    own.occupied = !onFoot;
    damageCars.push(own);
    const agents = traffic.agents;
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      if (a.away || (a.sceneLocked && !missionCast.tag(a))) continue;
      let c = trafficDamageCars[i];
      if (!c) c = trafficDamageCars[i] = { kind: 'traffic', sim: a.sim, damage: a.damage, archetype: 'sedan', paintHex: 0, wreckAge: 0, floor: 0, index: i, occupied: false };
      c.sim = a.sim;
      c.damage = a.damage;
      c.archetype = (a.archetype in VEHICLE_SPECS ? a.archetype : 'sedan') as VehicleArchetype;
      c.paintHex = a.paintHex;
      c.wreckAge = a.wreckAge;
      c.floor = 0;
      damageCars.push(c);
    }
    for (let u = 0; u < policeUnits.length; u++) {
      const pol = policeUnits[u];
      if (!pol.active && !pol.husk) continue;
      let c = policeDamageCars[u];
      if (!c) c = policeDamageCars[u] = { kind: 'police', sim: pol.phys, damage: pol.phys.damage, archetype: 'police', paintHex: POLICE_PAINT_HEX, wreckAge: 0, floor: 0, index: u, occupied: false };
      c.sim = pol.phys;
      c.damage = pol.phys.damage;
      c.archetype = pol.phys.archetype;
      c.paintHex = pol.boundHex || POLICE_PAINT_HEX;
      c.wreckAge = pol.wreckAge;
      damageCars.push(c);
    }
    return damageCars;
  }

  /** A car's velocity was changed by a blast: traffic wakes onto physics. */
  function onBlastShove(c: DamageCar): void {
    if (c.kind === 'traffic') traffic.wake(traffic.agents[c.index]);
  }

  /** Knocked flat by a blast on foot (original `Player.knockDown(x, z, 6, 2)`): thrown away from it, down 2 s. */
  function knockPlayerDown(x: number, z: number, speed: number, stun: number): void {
    if (!onFoot) return;
    const dx = player.position.x - x;
    const dz = player.position.z - z;
    const d = Math.hypot(dx, dz) || 1;
    player.triggerRagdoll(new THREE.Vector3(dx / d, 0.45, dz / d), speed);
    knockdown.knock(stun);
  }

  /**
   * A blast of `kind` at (x, z) on the cars and the player (1:1 original `Combat.blast`): the player on foot is hurt
   * by the falloff and knocked down (in a car, the car takes it: the one they're in throws them clear itself); every
   * car within the radius catches fire on a short fuse or takes the falloff, and is shoved. `source`: the car that
   * blew up, if any.
   */
  function vehicleBlast(kind: BlastKind, x: number, z: number, byPlayer: boolean, source: DamageCar | null): void {
    const b = BLASTS[kind];
    if (onFoot && !ended && !autoDemo) {
      const dist = Math.hypot(player.position.x - x, player.position.z - z);
      if (dist < b.radius) {
        hurtPlayer(blastFalloff(dist, b.radius, b.playerDamage));
        knockPlayerDown(x, z, 6, 2);
      }
    }
    carDamage.blastCars(kind, x, z, byPlayer, simTime, gatherDamageCars(), source, onBlastShove);
    // v6.6.0 (1:1 original `BreachSystem`): a wall within reach is breached (never in the attract-style auto demo).
    if (!autoDemo) streetDamage.blast(kind, x, z);
    // v6.5.0: its flash on the walls and road (1:1 original `Effects.explode` → `uBlasts`).
    blastFlashes.flash(x, z);
    // 6.8.0: and on the screen (original fxDirector `onExplosion`: a blast out of sight doesn't flash it).
    const at = onFoot ? player.position : car.position;
    const close = Math.max(0, 1 - Math.hypot(at.x - x, at.z - z) / 55);
    if (!settings.reduceMotion && close > 0) exposureFlash = Math.max(exposureFlash, 0.12 + 0.75 * close);
    // v6.4.0: nearby bodies hop and tumble (1:1 original fxDirector `onExplosion`: `BLAST_RADIUS` + 3 m, the car that
    // blew up hardest).
    carFx.blast(x, z);
  }

  /**
   * A car burnt down and blew up (1:1 original `explode` → `Combat.vehicleExploded`): charred (the wear shader's
   * soot), the explosion with its `debris.glb` parts, any charge on it goes too, the blast (`BLASTS.car`: 9 m, cars
   * within 4.8 m set alight, so a jam ripples), and KABOOM within 60 m of the player unless it was their own car.
   */
  function carExploded(c: DamageCar, trafficRef: TrafficAgent | null, policeRef: PoliceUnit | null): void {
    const x = c.sim.x;
    const z = c.sim.z;
    const ownBlast = c.kind === 'own' && (!onFoot || ownLeftBurning);
    // Wrecked some other way with a charge on it: the charge goes up too, and it's the player's.
    if (weapons.dropChargesOn(trafficRef, policeRef) > 0) markPlayerHit(c.damage, simTime);
    const byPlayer = ownBlast || blamesPlayer(c.damage, simTime);
    carDamage.explosion(x, z, c.floor, c.paintHex);
    const here = onFoot ? player.position : car.position;
    const d = Math.hypot(x - here.x, z - here.z);
    if (d < 320) audio.playWeaponSfx('explosion', x, z);
    shakeCamera(Math.max(0, 0.75 - d / 60));
    // Your own car going up isn't a crime (what it takes with it is: original `heat.ts`).
    weapons.blastPeople(x, z, 'car', byPlayer && !ownBlast);
    makeNoise('blast', x, z, byPlayer);
    pedAi?.emit('explosion', x, z, { isPlayerSource: byPlayer && !ownBlast });
    vehicleBlast('car', x, z, byPlayer, c);
    if (byPlayer && c.kind !== 'own' && !ended && !autoDemo && (!blastCar || trafficRef !== blastCar)) activities.event('wreck', 1, missionCast.tag(trafficRef));
    if (trafficRef !== blastCar && !ownBlast && !ended && d < BOOM_SCORE_RANGE) {
      awardScore('KABOOM', 500);
      syncScoreHud();
    }
  }

  /**
   * The player's car burnt down and blew up (1:1 original `Combat.vehicleExploded` → `Player.ownCarExploded`): with
   * them in it, thrown clear out of the driver's side at `OWN_CAR_THROW_SPEED`, down `OWN_CAR_STUN` s and hurt
   * `OWN_CAR_BLAST_DAMAGE` once (armour first; not also caught in the blast). Losing your own ride scores nothing. The
   * car is left a charred wreck nobody gets back into.
   */
  function explodeOwnCar(): void {
    ownWreckAge = 0;
    if (!playerCarInst) car.setPaintColor(0x1a1716, 0.15);
    const inside = !onFoot;
    gatherDamageCars();
    carExploded(ownDC(), null, null);
    // Already off it (thrown from a bike, or got out in time): an empty car going up.
    if (!inside) return;
    const s = playerPhys;
    stunts.cancel();
    toggleOnFoot();
    const door = driverDoorPosition(s);
    const safe = collision.resolveCircle(door.x, door.z, 0.52);
    player.position.set(safe.x, citySurfaceHeight(safe.x, safe.z), safe.z);
    player.yaw = s.heading;
    player.resetInterpolation();
    const dx = safe.x - s.x;
    const dz = safe.z - s.z;
    const d = Math.hypot(dx, dz) || 1;
    player.triggerRagdoll(new THREE.Vector3(dx / d, 0.45, dz / d), OWN_CAR_THROW_SPEED);
    // The same knocked-flat timer as a bike throw-off: back up after OWN_CAR_STUN s.
    knockdown.knock(OWN_CAR_STUN);
    if (!ended) playerHealth.ownCarExploded();
  }

  /** The contact of car-on-car crashes between NPC cars (police and traffic), for the damage split. */
  const carContact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };

  /**
   * Two NPC cars crashed at `impact` (1:1 original: the rammer takes less than the car it hits, the heavier car less
   * than the lighter; `carContact` holds who brought the speed). `a` is a police car; the other (`bArch`) another
   * police car (`bDamage`) or a traffic car (`agent`).
   */
  function crashDamageBoth(a: PhysicsCarState, bArch: VehicleArchetype, impact: number, bDamage: DamageState | null, agent?: TrafficAgent): void {
    const ma = VEHICLE_SPECS[a.archetype].mass;
    const mb = VEHICLE_SPECS[bArch].mass;
    applyCarDamage(a.damage, crashDamage(impact, carContact.closingA, carContact.closingB, ma, mb));
    const hitB = crashDamage(impact, carContact.closingB, carContact.closingA, mb, ma);
    if (agent) traffic.damageAgent(agent, hitB, impact, false);
    else if (bDamage) applyCarDamage(bDamage, hitB);
  }

  /** A police unit's car blew up: the blast, and (the player's doing) the original's heat and Fresnel's police rewards. */
  function policeCarExploded(u: number): void {
    const pol = policeUnits[u];
    const c = gatherDamageCars().find((d) => d.kind === 'police' && d.index === u);
    if (!c) return;
    pol.wreckAge = 0;
    const byPlayer = blamesPlayer(pol.phys.damage, simTime) || weapons.stuckCharges.some((ch) => ch.policeRef === pol);
    carExploded(c, null, pol);
    if (!byPlayer || ended) return;
    addHeat(1.0, true, 'Police Vehicle Destroyed', 'copCarWrecked');
    const turfGain = gangDirector.onCopHurtOnTurf(classifyDistrictName(city.areaMap.lookup(pol.pos.x, pol.pos.z).name), 3);
    if (turfGain) {
      save.save({ gangRespect: gangDirector.exportRespect() });
      queueStorySave();
      showToast(`${turfGain.gangName} respect +3 (${turfGain.respect})`);
    }
    const bonus = Math.round(300 * credMultiplier());
    cred += bonus;
    awardScore('COP WRECKED', 500);
    if (cred > save.data.bestCred) save.save({ bestCred: cred });
    syncScoreHud();
    showToast(`Police cruiser wrecked · +${bonus} cred`);
  }

  /** The player on foot against the cars' bodies (`collidePedVehicle`): their radius (the character's), and scratch. */
  const PLAYER_FOOT_RADIUS = 0.48;
  const footPed = { x: 0, z: 0 };
  const footNormal = { x: 0, z: 0 };

  /** The vehicles that aren't traffic, for traffic's body checks (`TrafficSystem.externalBodies`), refilled each step. */
  const trafficBodies: VehicleState[] = [];

  /**
   * 6.6.1: the player's car left standing (on foot) moves on its own sim: its speed and spin die away (Fresnel's parked
   * brake), a shove slides it, its walls stop it, and the car is drawn there.
   */
  function stepLeftCar(dt: number): void {
    const k = Math.exp(-dt * 6);
    playerPhys.vx *= k;
    playerPhys.vz *= k;
    playerPhys.yawRate *= k;
    const fromX = playerPhys.x, fromZ = playerPhys.z;
    playerPhys.x += playerPhys.vx * dt;
    playerPhys.z += playerPhys.vz * dt;
    playerPhys.heading = wrapAngle(playerPhys.heading + playerPhys.yawRate * dt);
    collideCurbsideStatic(playerPhys, collision, fromX, fromZ);
    car.position.x = playerPhys.x;
    car.position.z = playerPhys.z;
    car.yaw = playerPhys.heading;
    car.speed = 0;
    // `update` eases it toward the ground from where it is, and a sinking one is drawn under that.
    if (ownCarSinking()) car.position.y = playerPhys.y;
    car.update(dt, null, sky.lightDir, sky.sunColor, sky.night, [], collision);
    playerPhys.x = car.position.x;
    playerPhys.z = car.position.z;
    car.speed = forwardSpeed(playerPhys);
  }

  /** Is it open ground, straight from one point to the other, for someone on foot? */
  function clearWalk(x0: number, z0: number, x1: number, z1: number): boolean {
    const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.7);
    for (let k = 1; k < steps; k++) {
      if (collision.queryRadius(x0 + ((x1 - x0) * k) / steps, z0 + ((z1 - z0) * k) / steps, 0.3).length > 0) return false;
    }
    return true;
  }

  // Where the town's people can be (`placeLife.ts`): this map's places, its waterside and woods, and out of the camera.
  const lifePlaces = placesOf(cityData as unknown as Parameters<typeof placesOf>[0], currentMapId);
  const lifeShore = (x: number, z: number) => visualParity.shoreAt?.(x, z) ?? 99;
  const lifeWoods = (x: number, z: number) => {
    let trees = 0;
    for (const f of visualParity.forestSolids) if (f.shape === 'circle' && Math.abs(f.x - x) < 11 && Math.abs(f.z - z) < 11 && ++trees >= 3) return true;
    return false;
  };
  const lifeLook = new THREE.Vector3();
  const lifeInView = (x: number, z: number) => {
    camera.getWorldDirection(lifeLook);
    const dx = x - camera.position.x, dz = z - camera.position.z;
    const d = Math.hypot(dx, dz), flat = Math.hypot(lifeLook.x, lifeLook.z);
    // Looking down on the street, what is near is in the picture, whichever way it lies.
    if (flat < 0.5) return Math.hypot(x - camera.position.x, z - camera.position.z) < 48;
    return dx * lifeLook.x + dz * lifeLook.z > d * flat * 0.45;
  };

  /** What the sims are told about the cars each step: sirens for traffic, vehicles for the crowd, cars for the police to steer round. */
  const sirens = new Refilled(() => ({ x: 0.5, z: 0.5, vx: 0.5, vz: 0.5 }));
  const crowdCars = new Refilled<CrossingVehicleView>(() => ({ x: 0.5, z: 0.5, vx: 0.5, vz: 0.5, halfWidth: 1.5, halfLength: 2.5, heading: 0.5, body: undefined }));
  const dogRunners = new Refilled<DogRunnerView>(() => ({ x: 0.5, z: 0.5, vx: 0.5, vz: 0.5 }));
  const swerveCars = new Refilled(() => ({ x: 0.5, z: 0.5 }));

  const sceneCarWas = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, yawRate: 0, spin: 0, slide: 0 };
  /**
   * `s` against a car a street scene holds (an ice-cream van at the kerb, a wreck on the hook): it stands like a wall,
   * so the scene goes on. Returns the impact, m/s (0: only touching), or -1 if they are clear of each other.
   */
  function hitSceneCar(s: PhysicsCarState, a: TrafficAgent): number {
    const t = a.sim;
    if (!bodiesMayTouch(s, t)) return -1;
    const x = s.x, z = s.z;
    for (const k of Object.keys(sceneCarWas) as (keyof typeof sceneCarWas)[]) sceneCarWas[k] = t[k];
    const hit = collideCurbsideCars(s, t, carContact, (a.archetype in VEHICLE_SPECS ? a.archetype : 'sedan') as VehicleArchetype);
    Object.assign(t, sceneCarWas);
    if (hit <= 0 && s.x === x && s.z === z) return -1;
    if (hit > CRASH_EVENT_MIN) carFx.crash(carContact.x, carContact.z, hit);
    return hit;
  }

  /**
   * 6.6.1 (1:1 original: every pair of vehicles collides): the pairs the per-unit passes don't cover. A burnt-out
   * police car against traffic and the other husks, and the player's car left standing (on foot) against the police.
   * Each is shoved (a traffic car wakes) and both take the crash (nobody's doing).
   */
  function collideLeftoverPairs(): void {
    for (let u = 0; u < policeUnits.length; u++) {
      const pol = policeUnits[u];
      if (!pol.husk) continue;
      const s = policeForce.slots[u].phys;
      for (let t = 0; t < traffic.agents.length; t++) {
        const ta = traffic.agents[t];
        if (ta.away) continue;
        if (ta.sceneLocked) {
          hitSceneCar(s, ta);
          continue;
        }
        const tx = ta.sim.x, tz = ta.sim.z;
        const hit = collideCurbsideCars(s, ta.sim, carContact, ta.archetype as VehicleArchetype);
        if (hit > 0 || tx !== ta.sim.x || tz !== ta.sim.z) traffic.wake(ta);
        if (hit > CRASH_EVENT_MIN) carFx.crash(carContact.x, carContact.z, hit);
        if (hit > 0) crashDamageBoth(s, ta.archetype as VehicleArchetype, hit, null, ta);
      }
      for (let v = 0; v < u; v++) {
        if (!policeUnits[v].husk) continue;
        const other = policeForce.slots[v].phys;
        const hit = collideCurbsideCars(s, other, carContact);
        if (hit > 0) crashDamageBoth(s, other.archetype, hit, other.damage);
      }
      pol.pos.set(s.x, s.y, s.z);
      pol.yaw = s.heading;
      pol.group.position.copy(pol.pos);
      pol.group.rotation.y = pol.yaw;
    }
    if (!onFoot || playerPhys.y > 0.8) return;
    for (let u = 0; u < policeUnits.length; u++) {
      const pol = policeUnits[u];
      if (!pol.active) continue;
      const s = policeForce.slots[u].phys;
      const hit = collideCurbsideCars(s, playerPhys, carContact);
      if (hit > CRASH_EVENT_MIN) carFx.crash(carContact.x, carContact.z, hit);
      if (hit > 0) crashDamageBoth(s, playerPhys.archetype, hit, ownCar);
    }
    car.position.x = playerPhys.x;
    car.position.z = playerPhys.z;
    car.yaw = playerPhys.heading;
  }

  /**
   * One step of a police car left to burn, then its charred wreck (v6.3.0): it rolls to a stop on its own (burst
   * tyres and all), meets the walls and the player's car, burns down and goes up (`policeCarExploded`), and once it has
   * smouldered out (`WRECK_SMOULDER`) and is 60 m from the player, its slot is let go.
   */
  function stepPoliceHusk(u: number, dt: number): void {
    const pol = policeUnits[u];
    const slot = policeForce.slots[u];
    const s = slot.phys;
    const d = s.damage;
    if (stepDamage(d, dt)) policeCarExploded(u);
    else if (d.wrecked) pol.wreckAge += dt;
    const here = onFoot ? player.position : car.position;
    if (d.wrecked && pol.wreckAge > WRECK_SMOULDER && Math.hypot(s.x - here.x, s.z - here.z) > 60) {
      pol.husk = false;
      pol.group.visible = false;
      policeForce.releaseHusk(u);
      return;
    }
    const fromX = s.x;
    const fromZ = s.z;
    const landed = slot.tipped ? stepTipped(s, VEHICLE_SPECS[s.archetype], dt, undefined, groundUnder(s, s.archetype)) : stepCurbsideCar(s, NO_PEDALS, dt, d, groundUnder(s, s.archetype));
    if (landed > 0) applyCarDamage(d, landingDamage(landed));
    const huskWall = collideCurbsideStatic(s, collision, fromX, fromZ, crashAt);
    applyCarDamage(d, impactDamage(huskWall));
    if (huskWall > CRASH_EVENT_MIN) carFx.crash(crashAt.x, crashAt.z, huskWall);
    // 6.6.1: the player's car left standing too (1:1 original: every pair; the driver's share only while driving).
    if (playerPhys.y <= 0.8) {
      const impact = collideCurbsideCars(playerPhys, s, pitContact);
      if (!autoDemo && !onFoot && impact > 7) sportWheels?.dent(playerPhys, pitContact, impact);
      if (impact > CRASH_EVENT_MIN) carFx.crash(pitContact.x, pitContact.z, impact);
      if (impact > 0) {
        const mp = VEHICLE_SPECS[playerPhys.archetype].mass;
        const mc = VEHICLE_SPECS[s.archetype].mass;
        applyCarDamage(ownCar, autoDemo ? 0 : crashDamage(impact, pitContact.closingA, pitContact.closingB, mp, mc) * (onFoot ? 1 : PLAYER_CRASH_SHARE));
        applyCarDamage(d, crashDamage(impact, pitContact.closingB, pitContact.closingA, mc, mp));
        if (!onFoot) markPlayerHit(d, simTime);
        car.position.x = playerPhys.x;
        car.position.z = playerPhys.z;
      }
    }
    pol.hp = d.health;
    pol.pos.set(s.x, s.y, s.z);
    pol.yaw = s.heading;
    pol.speed = forwardSpeed(s);
    pol.group.position.copy(pol.pos);
    if (slot.tipped) pol.group.position.y += TIPPED_LIFT;
    pol.group.rotation.set(slot.tipped ? 0 : rampBodyPitch(s), pol.yaw, slot.tipped ? TIPPED_ROLL : 0);
  }

  /**
   * A car ran over a stinger and its tyres burst (1:1 original `Combat.burst`): traffic stamps on the brake and sits
   * (`stungStall`), police limp on; the player's strip blames them; spiking a police car is SPIKED.
   */
  function onStingerBurst(c: DamageCar, st: { byPlayer: boolean }, speed: number): void {
    const own = c.kind === 'own';
    let police = c.kind === 'police';
    if (c.kind === 'traffic') {
      const a = traffic.agents[c.index];
      police = a.isPolice;
      traffic.wake(a);
      if (a.occupied && a.rageTimer <= 0) a.stall = stungStall(Math.random);
    }
    if (st.byPlayer && !own) markPlayerHit(c.damage, simTime);
    const here = onFoot ? player.position : car.position;
    if (Math.hypot(c.sim.x - here.x, c.sim.z - here.z) < 60) {
      audio.playImpact(Math.min(1, 0.4 + speed / 30), c.sim.x, c.sim.z);
      particles.burst({ x: c.sim.x, y: 0.3, z: c.sim.z, count: 12, speedMax: 6, colorStart: 0x3a3a3a, colorEnd: 0x111111, additive: false });
    }
    if (own) showToast('Tyres blown: you are on the rims');
    if (!st.byPlayer || own || !police || ended) return;
    awardScore('SPIKED', 300);
    syncScoreHud();
    showToast('Spiked: the cruiser is on its rims');
  }

  /** Standing in a molotov's fire on foot: hurt in ticks (original `stepFires`: 14 / s, every 0.3 s). */
  let firePlayerTimer = 0;
  /** The "on fire" warning was shown for this fire. */
  let ownBurnWarned = false;

  interface DroppedLoot {
    x: number;
    z: number;
    weapon: 'pistol' | 'smg';
    cash: number;
    life: number;
    mesh: THREE.Mesh;
  }
  const droppedLootPickups: DroppedLoot[] = [];
  const droppedLootGeo = new THREE.BoxGeometry(0.42, 0.16, 0.28);
  function spawnDroppedLoot(x: number, z: number, weapon: 'pistol' | 'smg', cashAmt: number): void {
    if (droppedLootPickups.length >= 16) {
      const old = droppedLootPickups.shift()!;
      old.mesh.removeFromParent();
      (old.mesh.material as THREE.Material).dispose();
    }
    const col = weapon === 'smg' ? 0xf59e0b : 0x38bdf8;
    const mesh = new THREE.Mesh(
      droppedLootGeo,
      arcadeNeon(col, col, 2.2, 0.3, 0.6),
    );
    mesh.position.set(x, citySurfaceHeight(x, z) + 0.32, z);
    scene.add(mesh);
    droppedLootPickups.push({ x, z, weapon, cash: cashAmt, life: 25, mesh });
  }
  timer.lap('world: traffic, people, police');
  loadProgress.set('world', 0.85);
  await host.breathe();
  timer.lap('(paint)');
  const particles = new ParticleSystem(scene, isPhoneTier ? 220 : 512, isPhoneTier ? 220 : 512);
  // The park water (fountains, sprinklers; `worldFx.ts`), only where the map has some (the City): a pool of its
  // own, as the shared one is sized for smoke and steam (a fountain in view keeps ~170 drops in the air).
  const parkWaterPlan = planParkWater(cityBuildData as unknown as ParkWaterMap);
  const sprayParticles = parkWaterPlan.fountains.length || parkWaterPlan.sprinklers.length
    ? new ParticleSystem(scene, isPhoneTier ? 256 : 768, isPhoneTier ? 128 : 384)
    : null;
  const parkSpray = sprayParticles ? new ParkSpray(parkWaterPlan.fountains, parkWaterPlan.sprinklers, sprayParticles) : null;
  await rest();
  const decals = new DecalSystem(scene, isPhoneTier ? 160 : 360, { nightUniform: worldLight.night });
  const debris = new DebrisSystem(scene, { maxChunks: isPhoneTier ? 60 : 140, heightAt: citySurfaceHeight });
  /** Flying chunks and the searchlights' housings, up on their roofs, cast no sun shadow on phones: two draws each. */
  const smallShadows = () => {
    for (const o of [debris.mesh, ...(searchlightHousings?.children ?? [])]) o.castShadow = pipeline.tier !== 'phone';
  };
  smallShadows();
  const flashes = new DynamicFlashLights();
  const volFireLight = new VolumeFireLight(flashes);
  const allowVolFire = urlParams.get('volfire') !== '0';
  /** The benchmark measures the fire itself, not its compiling; `?volfire=wait` is for other checks. */
  const fireWaits = urlParams.get('volfire') === 'wait' || urlParams.has('bench');
  /**
   * 6.9.0: explosions, fire, smoke, sparks and muzzle flashes on the engine's effects layer (`./curbsideFx.ts`:
   * `EffectsSystem` + the SFX Lab flipbooks), drawn after TAA and motion blur, before bloom and the grade. One per tier
   * (its budget, its atlases: 128 px cells on phone, low and medium, 256 px on high and ultra), loaded and compiled
   * behind the loading screen (`prewarmCurbside`).
   */
  let curbsideFx = new CurbsideFx(pipeline.tier, sky3d.letThrough);
  /** `?flares=`: the lens flares' strength, 0 for none. */
  const flareStrength = Math.max(0, Number(urlParams.get('flares') ?? 1) || 0);
  curbsideFx.flares.strength = flareStrength;
  pipeline.setLateLayer(curbsideFx.system);
  const fxAtlasBase = curbsideAssetUrl('vfx/sfxlab/');
  /** The current effects layer's atlases, loaded (once per layer) before a prewarm draws them. */
  let fxAtlasesFor: CurbsideFx | null = null;
  let fxAtlasesInFlight: { fx: CurbsideFx; done: Promise<void> } | null = null;
  async function loadFxAtlases(): Promise<void> {
    if (fxAtlasesFor === curbsideFx) return;
    const fx = curbsideFx;
    // (A tier changed meanwhile has a layer of its own to load.)
    if (fxAtlasesInFlight?.fx === fx) return fxAtlasesInFlight.done;
    await fxAtlasesInFlight?.done.catch(() => {});
    const done = (async () => {
      let ktx2: KTX2Loader | null = null;
      try {
        ktx2 = mapKtx2(pipeline, curbsideAssetUrl('render-lab/basis/'));
      } catch (err) {
        console.warn('[Curbside] KTX2 unavailable, the effects use the WebP atlases:', err);
      }
      await fx.loadAtlases(fxAtlasBase, ktx2);
      // The transcoder's workers are for this alone: not kept through play (nor two maps' at once on the way across).
      endMapAssets(pipeline);
      fxAtlasesFor = fx;
    })().finally(() => { if (fxAtlasesInFlight?.fx === fx) fxAtlasesInFlight = null; });
    fxAtlasesInFlight = { fx, done };
    return done;
  }
  // Start downloading/transcoding the effects flipbooks right away on first boot instead of waiting until prewarm.
  if (!host.rest) void loadFxAtlases().catch(() => { /* asked for again before the prewarm */ });
  /** Ultra's volumetric fire, compiled beside the game. Every fire is sprites until it is there, as on the other levels. */
  function lightFireInPlay(): void {
    if (allowVolFire && !fireWaits && !halted) void curbsideFx.loadFireVolume(pipeline.renderer, volFireLight, camera, true);
  }
  /** A new tier, a new effects layer (its budget and atlases); the tier change's prewarm loads and compiles it. */
  function swapFxTier(t: QualityTier): void {
    if (curbsideFx.tier === t) return;
    const before = curbsideFx;
    curbsideFx = new CurbsideFx(t, sky3d.letThrough);
    if (fxAtlasesFor === before && curbsideFx.takeAtlases(before)) fxAtlasesFor = curbsideFx;
    before.dispose();
    curbsideFx.flares.strength = flareStrength;
    carDamageDeps.fx = curbsideFx;
    pipeline.setLateLayer(curbsideFx.system);
  }
  /** v6.3.0: blown-up cars' `debris.glb` parts (one instanced draw; the GLB arrives with the other assets). */
  const carDebris = new CarPartDebris({ capacity: isPhoneTier ? 48 : 96, heightAt: citySurfaceHeight });
  scene.add(carDebris.mesh);
  /** v6.3.0: the original's vehicle damage pipeline (blasts, fires, stingers, smoke / fire / wreck effects). */
  const portDetail = useCoachwork && !custom && place.buildings.fronts === 'port';
  const fronts = portDetail ? new StreetFronts(scene, portFronts(cityData.lots)) :
    useCoachwork && cityNeon && place.buildings.fronts === 'neon'
    ? new StreetFronts(scene, cityNeon.buildings.map(b => ({ ...b, height: getMapLotHeight(cityBuildData.lots[b.lot] as MapLotDef) }))) : null;
  const fracture = useCoachwork ? new CurbsideFracture(scene, isPhoneTier || pipeline.tier === 'low', citySurfaceHeight) : null;
  const harborShot = !custom && place.ground.quay && urlParams.get('quay') === '1';
  const shopStyle = ['cafe', 'florist', 'records', 'garage'].indexOf(urlParams.get('shop') || '');
  let shopShot: ReturnType<StreetFronts['findShop']>;
  const park = !custom && place.parks && urlParams.get('park') === '1'
    ? cityBuildData.surfaces.find(s => s.id === 'park-4-5' && s.poly.length === 4) : undefined;
  const garden = park ? { x: (park.poly[0][0] + park.poly[2][0]) / 2, z: (park.poly[0][1] + park.poly[2][1]) / 2 } : null;
  let shopSeconds = 0;
  let blastCar: TrafficAgent | undefined;
  let blastAt = -1;
  const inPreview = () => blastPreview ? shopSeconds < 7 : garden || harborShot ? shopSeconds < 8 : !!fronts && (collapse || shopStyle >= 0) && shopSeconds < 6;
  let nextImpact = 2;
  let shotBlasted = false;
  let coachwork = false;
  const carDamageDeps = { fracture, particles, flashes, decals, debris, carDebris, rand: Math.random, fxScale: loadSizesOf(pipeline.tier).fx, fx: curbsideFx as CurbsideFxSink | null };
  const carDamage = new CurbsideCarDamage(carDamageDeps);
  /**
   * v6.6.0 Curbside Phase 5 (1:1 original `Knockables` / `KnockFx`, `Poles` / `PoleFx`, `Breaches` / `Destruction`):
   * furniture knocked flying, lamp posts snapped (their light out), blasts breaching walls.
   */
  await rest('effects, storefronts');
  let ownPieces: StreetPieces | null = null;
  let pendingPiecesPrepare: (() => void) | null = null;
  /**
   * Furniture that breaks into its own pieces, with the limits of `t`, made a little at a time with `pause` in between.
   * Null if it can't be: furniture flies off whole then. When `deferPrepare` is true (first boot), registers the mesh
   * for prewarm immediately (0 mid-play compiles) and runs the 9 Voronoi fractures right after driving starts.
   */
  async function makeOwnPieces(t: QualityTier, pause: Rest, deferPrepare = false): Promise<StreetPieces | null> {
    const { props } = city;
    if (!props) return null;
    let own: StreetPieces | null = null;
    try {
      // (A file of its own: the first download can do without it.)
      const { StreetPieces } = await host.wait(import('./ownPieces'));
      own = new StreetPieces(scene, t, citySurfaceHeight, props.furnitureMaterial ?? undefined);
      pipeline.registerPrewarm(own.pieces.mesh);
      if (deferPrepare) {
        const made = own;
        pendingPiecesPrepare = () => {
          if (halted) return;
          void inSteps(made.prepare(props), nowAndThen(() => host.breathe())).catch((e) => {
            console.warn('[Curbside] deferred furniture fracture failed:', e);
          });
        };
      } else {
        await inSteps(own.prepare(props), pause);
      }
      return own;
    } catch (e) {
      console.warn('[Curbside] furniture will not break into pieces:', e);
      dropOwnPieces(own);
      return null;
    }
  }
  /** Goes straight on for a frame's time, then waits for what `wait` returns. */
  function nowAndThen(wait: () => Promise<void>): Rest {
    let since = performance.now();
    return () => performance.now() - since < 16 ? undefined : wait().then(() => { since = performance.now(); });
  }
  function dropOwnPieces(own: StreetPieces | null): void {
    if (!own) return;
    pipeline.unregisterPrewarm(own.pieces.mesh);
    own.dispose();
  }
  const streetDamage = new CurbsideStreetDamage({
    fracture,
    own: () => ownPieces,
    viewer: () => (onFoot ? player.position : car.position),
    scene,
    city,
    collision,
    particles,
    debris,
    decals,
    tier: () => pipeline.tier,
    time: () => worldLight.time.value,
    cars: () => rubbleCars(),
    playerCar: () => (onFoot ? null : playerPhys),
    onCrash: (x, z, impact, mine) => {
      if (mine && !autoDemo && !ended) activities.event('smash');
      if (impact > CRASH_EVENT_MIN) carFx.crash(x, z, impact);
      const here = onFoot ? player.position : car.position;
      if (mine || Math.hypot(x - here.x, z - here.z) < 60) audio.playImpact(Math.min(1, impact / 18), x, z);
    },
  });
  /** The cars rubble feels (their sims): the player's, the police, the traffic. Reused. */
  const rubbleCarList: PhysicsCarState[] = [];
  function rubbleCars(): readonly PhysicsCarState[] {
    rubbleCarList.length = 0;
    if (!onFoot) rubbleCarList.push(playerPhys);
    for (const pol of policeUnits) if (pol.active) rubbleCarList.push(pol.phys);
    for (const a of traffic.agents) if (!a.away) rubbleCarList.push(a.sim as PhysicsCarState);
    return rubbleCarList;
  }
  /** A knock's say for the player's car, a police car, a woken traffic car (reused; set before each `car`). */
  const playerKnock: CarKnockContext = {
    canSnap: true,
    mine: true,
    hurt: (amount) => {
      if (autoDemo) return;
      const hit = amount * PLAYER_CRASH_SHARE;
      applyCarDamage(ownCar, hit);
      if (hit > 0) markPlayerHit(ownCar, simTime);
    },
  };
  const policeKnock: CarKnockContext & { damage: DamageState | null } = {
    canSnap: true,
    mine: false,
    damage: null,
    hurt(amount) {
      if (this.damage) applyCarDamage(this.damage, amount);
    },
  };
  const trafficKnock: CarKnockContext & { agent: TrafficAgent | null } = {
    canSnap: true,
    mine: false,
    agent: null,
    hurt(amount, closing) {
      if (this.agent) traffic.damageAgent(this.agent, amount, closing, false);
    },
  };
  // v6.4.0 Curbside Phase 3 (1:1 original `fxCarBody` / `fxDriving` / `vehicleBatch` lights / `carSound`): every car's
  // body springs, stitched skid ribbons, smoke / dust / spray, headlight cones, tail lights, trails, underglow,
  // indicators, hazards and beacons (two draws for all of them), and the player's engine and tyres.
  const carFx = new CurbsideCarFx(scene, particles, citySurfaceHeight);
  const carAudio = new CarEngineAudio((arch) => createEngine(arch as VehicleArchetype));
  if (earlySound) carAudio.prepare(earlySound);
  const carSound = createCarSound();
  // Their two batches compile behind the loading screen (empty until the first car moves, skids or night falls).
  pipeline.registerPrewarm(...carFx.meshes);
  // The tyres' smoke and the crashes' sparks go to whichever effects layer the tier has now.
  carFx.smoke = (e) => curbsideFx.emit(e);
  carFx.spark = (x, y, z, scale, dx, dz, burst) => curbsideFx.sparks(x, y, z, scale, dx, dz, burst);
  /** A crash under this closing speed raises no `crash` event (1:1 original `CRASH_EVENT_MIN`), m/s. */
  const CRASH_EVENT_MIN = 2.5;
  /** Where a car met a wall (`collideCurbsideStatic`'s contact). */
  const crashAt = { x: 0, z: 0 };
  let lastDriveThrottle = 0;
  let lastDriveSteer = 0;
  const policeView: GroundViewRect = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  const pedCullView: CullBounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  const carFxView = { minX: -60, maxX: 60, minZ: -60, maxZ: 60 };
  const profiler = new EngineProfiler({ pipeline, sky, open: new URLSearchParams(host.search).get('profiler') === '1' });
  // More near-field flakes and streaks on the storm route. Both remain instanced
  // and follow the same per-tier particle fraction as the normal launch.
  await rest('street damage, car effects');
  // Job 369: brighten Curbside's own wind-slanted rain streaks inside the nearest 2 cars' headlight cones.
  // Omitted on Phone so Phone's shader & pipeline layout stay 100% unchanged.
  // Dust is left out on purpose (no dust puffs sit inside the quiet rainy-night headlight beams).
  const beamRainActive = beamRainSwitch && !isPhoneTier;
  const weather = new WeatherSystem(
    scene,
    stormMode ? 1680 : 560,
    stormMode ? 1320 : 280,
    beamRainActive ? { headlightCones: 2 } : undefined,
  );
  // Phase 6: the original's timed weather cycle drives the rain and snow (`curbsidePhase6.ts`); the button holds a mode.
  const curbsideWeather = new CurbsideWeather(currentMapId);
  const defaultWeather: CurbsideWeatherMode = 'auto';
  if (lastRoadmapSnap) {
    curbsideWeather.cycle.restore({
      raining: lastRoadmapSnap.rain > 0.01,
      rain: lastRoadmapSnap.rain,
      wetness: lastRoadmapSnap.wetness,
      target: lastRoadmapSnap.rain,
      timer: 1e9,
      snowing: false,
      snow: 0,
      cover: 0,
    });
    roadmapWeatherHud?.update(lastRoadmapSnap);
  } else if (storySave.weather && !urlParams.has('rain')) {
    curbsideWeather.restore(storySave.weather);
  }
  curbsideWeather.drive(weather);

  // ---- 40 Exact Hidden Packages from city.json (1 InstancedMesh draw call!)
  const packageDefs = cityData.content?.packages ?? [];
  const foundPkgSet = new Set<number>(save.data.foundPackages ?? []);
  await rest('weather');
  const pkgMesh = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.68, 0),
    arcadeNeon(0xffd166, 0xffb703, 3.8, 0.2, 0.6),
    Math.max(1, packageDefs.length),
  );
  pkgMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(pkgMesh);
  const pkgDummy = new THREE.Object3D();

  // ---- 4 Exact Ringing Payphones from city.json!
  const payphoneDefs = cityData.content?.payphones ?? [];
  // One instanced draw for the booths and one for their rings.
  {
    const n = Math.max(1, payphoneDefs.length);
    const kiosk = phoneKiosk();
    const booths = new THREE.InstancedMesh(kiosk.geometry, kiosk.material, n);
    const rings = new THREE.InstancedMesh(
      new THREE.RingGeometry(1.6, 2.2, 18).rotateX(-Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color: 0x38e8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.65, forceSinglePass: true, depthWrite: false }),
      n,
    );
    const d = new THREE.Object3D();
    payphoneDefs.forEach((ph, i) => {
      d.position.set(ph.x, 1.18, ph.z);
      d.updateMatrix();
      booths.setMatrixAt(i, d.matrix);
      d.position.set(ph.x, 0.10, ph.z);
      d.updateMatrix();
      rings.setMatrixAt(i, d.matrix);
      collision.addBoxCenter(`phone-${ph.id}`, ph.x, ph.z, 1.15, 1.15, 'prop', 2.4);
    });
    for (const m of [booths, rings]) {
      m.count = payphoneDefs.length;
      m.computeBoundingSphere();
      scene.add(m);
      nearPacked.push({ mesh: m, all: Array.from({ length: payphoneDefs.length }, (_, i) => m.getMatrixAt(i, new THREE.Matrix4())) });
    }
  }
  let phoneCooldown = 0;

  // ---- 6 Exact Street Races from city.json!
  const streetRace = new StreetRace(cityData.content?.races ?? [], missionEngine);
  const raceRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.8, 0.24, 10, 28, Math.PI),
    arcadeNeon(0x38e8ff, 0x38e8ff, 5.2),
  );
  raceRing.visible = false;
  scene.add(raceRing);

  const countRacesWon = (): number => streetRace.list.filter((r) => storySave.raceTimes[r.id] !== undefined).length;

  function startRace(idx: number): void {
    if (ended) return;
    if(nightRun?.active)leaveNight();
    const line = streetRace.start(idx, simTime, eventRoute ? routeWas : objectivePos);
    if (!line) return;
    const r = streetRace.race!;
    // Beside their own car, or they would get into whichever stands next to them.
    if (onFoot) player.position.set(car.position.x, car.position.y, car.position.z);
    warpTo(line.from.x, line.from.z);
    car.yaw = playerPhys.heading = Math.atan2(line.to.x - line.from.x, line.to.z - line.from.z);
    car.speed = 0;
    camRig.yaw = car.yaw + Math.PI;
    raceGate(line.from);
    raceRing.visible = true;
    radioAudio.playSting('go');
    showToast(`Street race: ${r.name} · ${r.points.length} gates${missionEngine.activeJob ? ' · Your job waits for you' : ''}`);
  }
  /** The marker and the arch to the next gate, seen from `from`. */
  function raceGate(from: { x: number; z: number }): void {
    const to = streetRace.next!;
    showMarker(to);
    raceRing.position.set(to.x, 0.2, to.z);
    raceRing.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
  }
  /** The race is over, won or not: the job that waited goes on, and so does the way to it. */
  function endRace(): void {
    if (!streetRace.active) return;
    raceRing.visible = false;
    routeBack(streetRace.end());
  }
  /** The marker goes where it belongs: the job's place, the fare's or the call's, else the next delivery's. */
  function routeBack(before = { x: objectivePos.x, z: objectivePos.z }): void {
    const to = streetRace.whereTo(sideJobs, before);
    if (to) showMarker(to);
    else pickNextObjective();
    routeTimer = 0;
  }

  // Player GT Coupe & 17-Joint IK/Ragdoll Explorer at exact Curbside spawn (Glass Heights!)
  const startPos = cityData.places.spawn;
  const startNode = graph.nearestNode(startPos.x, startPos.z) ?? graph.nodes[0];
  const start = custom ? startPos : startOf(place, startPos);
  const car = new VehicleActor(scene, citySurfaceHeight, new THREE.Vector3(start.x, 0, start.z), -5, { simpleMaterials: pipeline.tier === 'phone' });
  car.setPaintColor(0x0b6b66, 0.88);
  /** How far over the water a quay, a pier or a bridge lifts whatever is drawn beside it, m, on a map in relief. */
  const raisedAt = lift ? (x: number, z: number): number => ((visualParity.shoreAt?.(x, z) ?? 0) < 0 ? lift.height(x, z) - lift.ground(x, z) : 0) : undefined;
  /** The place's own jetties and what lies in its water, and every pier there is. */
  const waterside = place.waterside?.(cityData, visualParity.island.graph);
  const piers = [...piersOf(cityData, place.buildings.deck), ...(waterside?.piers ?? [])];
  /** What the player stands on: the street, or a pier's planks. */
  const footHeight = (x: number, z: number): number => Math.max(citySurfaceHeight(x, z), pierHeight(piers, x, z));
  /** The same as it is drawn. */
  const treadHeight = (x: number, z: number): number => Math.max(footHeight(x, z), visualParity.island.laid.paved(x, z));
  const player = new CharacterActor(scene, footHeight, new THREE.Vector3(startPos.x, 0, startPos.z));
  player.group.visible = false;
  car.group.userData.moves = player.group.userData.moves = true;

  // ---- Authentic 1:1 Curbside Police Force (10 Dynamic Vehicle Slots + 14 Rigged `cop.glb` Officers + 5★ Helicopter!)
  const policeForce = new CurbsidePoliceForce(10, 14);

  interface PoliceUnit {
    slotIndex: number;
    group: THREE.Group;
    fallbackRoot: THREE.Group;
    glbRoot: THREE.Group | null;
    bikeRiderModel: CharacterModel | null;
    boundArch: VehicleArchetype | '';
    boundHex: number;
    pos: THREE.Vector3;
    yaw: number;
    speed: number;
    steerAngle: number;
    roll: number;
    /** A police bike's lean as it follows its turns (uncapped; `roll` draws it). */
    lean: number;
    hp: number;
    stunTimer: number;
    frontWheels: THREE.Object3D[];
    barL: THREE.MeshStandardMaterial;
    barR: THREE.MeshStandardMaterial;
    sirenBlues: THREE.MeshStandardMaterial[];
    sirenReds: THREE.MeshStandardMaterial[];
    archetype: VehicleArchetype;
    phys: PhysicsCarState;
    active: boolean;
    /**
     * v6.3.0: a burning or burnt-out police car left where it stopped (the crew bailed out; the slot is held until
     * it has smouldered out of sight): drawn, collided with, charred once it blew up.
     */
    husk: boolean;
    /** Seconds since it blew up. */
    wreckAge: number;
    /** Its look: age and grime (fleets are kept clean). */
    wear: number;
    /** Its GLB instance (the wear shader's input), or null on the fallback boxes. */
    inst: VehicleInstanceHandle | null;
    /** Its light bar is running (on duty with heat). */
    sirenOn: boolean;
  }

  interface OfficerVisual {
    model: CharacterModel;
    boundSwat: boolean | null;
    boundSkin: number;
    ragdollProxy: RagdollPed;
    wasDown: boolean;
    knockHint: { fromX: number; fromZ: number; cause: PedKnockCause; hitY: number; at: number } | null;
  }

  function createPoliceVisualSlot(slotIndex: number): PoliceUnit {
    const slot = policeForce.slots[slotIndex];
    const g = new THREE.Group();
    const fallbackRoot = new THREE.Group();
    // Crisp white doors/roof + dark fenders fallback before GLB arrives
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.64, 4.3), phoneArcade ? new THREE.MeshBasicMaterial({ color: 0x111827 }) : new THREE.MeshStandardNodeMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.25 }));
    body.position.y = 0.52;
    body.castShadow = true;
    const doors = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.58, 1.95), phoneArcade ? new THREE.MeshBasicMaterial({ color: POLICE_PAINT_HEX }) : new THREE.MeshStandardNodeMaterial({ color: POLICE_PAINT_HEX, roughness: 0.3, metalness: 0.2 }));
    doors.position.set(0, 0.54, -0.05);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.50, 2.0), phoneArcade ? new THREE.MeshBasicMaterial({ color: POLICE_PAINT_HEX }) : new THREE.MeshStandardNodeMaterial({ color: POLICE_PAINT_HEX, roughness: 0.3, metalness: 0.2 }));
    cab.position.set(0, 1.02, -0.18);
    const barL = (phoneArcade ? new THREE.MeshBasicMaterial({ color: 0x3b82f6 }) : new THREE.MeshStandardNodeMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 6.0 })) as unknown as THREE.MeshStandardMaterial;
    const barR = (phoneArcade ? new THREE.MeshBasicMaterial({ color: 0xef4444 }) : new THREE.MeshStandardNodeMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 6.0 })) as unknown as THREE.MeshStandardMaterial;
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.24), barL);
    bl.position.set(-0.34, 1.35, -0.15);
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.24), barR);
    br.position.set(0.34, 1.35, -0.15);
    fallbackRoot.add(body, doors, cab, bl, br);
    g.add(fallbackRoot);
    g.visible = false;
    g.userData.moves = true;
    scene.add(g);

    return {
      slotIndex,
      group: g,
      fallbackRoot,
      glbRoot: null,
      bikeRiderModel: null,
      boundArch: '',
      boundHex: 0,
      pos: new THREE.Vector3(9999, 0, 9999),
      yaw: 0,
      speed: 0,
      steerAngle: 0,
      roll: 0,
      lean: 0,
      hp: slot.phys.damage.health,
      stunTimer: 0,
      frontWheels: [],
      barL,
      barR,
      sirenBlues: [barL],
      sirenReds: [barR],
      archetype: slot.archetype,
      phys: slot.phys,
      active: false,
      husk: false,
      wreckAge: 0,
      wear: 0,
      inst: null,
      sirenOn: false,
    };
  }

  function createOfficerVisualSlot(): OfficerVisual {
    const model = characterBodies.create('cop', {
      shirt: COP_OUTFIT_HEX.shirt,
      pants: COP_OUTFIT_HEX.pants,
      shoes: COP_OUTFIT_HEX.shoes,
      hair: COP_OUTFIT_HEX.hair,
      skin: 0xe0ac84,
    });
    model.root.visible = false;
    scene.add(model.root);
    return {
      model,
      boundSwat: null,
      boundSkin: -1,
      ragdollProxy: createOfficerRagdollProxy(),
      wasDown: false,
      knockHint: null,
    };
  }

  const policeUnits: PoliceUnit[] = policeForce.slots.map((_, idx) => createPoliceVisualSlot(idx));
  const officerVisuals: OfficerVisual[] = policeForce.officers.map(() => createOfficerVisualSlot());
  const carExits = new WaysOut(OPEN_DOORS[pipeline.tier], streetHeight, roomAt);
  const crew = new Crew(officerVisuals.map((v) => v.model), carExits);
  const everybody: readonly Somebody[] = [...walkers, ...crew.officers];
  const curbsideBustMeter = new CurbsideBustMeter();
  const playerPhys: PhysicsCarState = createPhysicsCar(currentCarArch, start.x, start.z, start.heading);
  /** PIT MANOEUVRE credit (original `systems/pit.ts`): pays once the victim has really slewed `>= 1.2 rad`. */
  const pitCredit = new PitCredit<object>();
  const pitSpun: object[] = [];
  const pitSims = new Map<object, PhysicsCarState | TrafficAgent['sim']>();
  const pitContact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };
  /**
   * The player (contact's car A) drove into the other car: they brought most of the closing speed, and real speed.
   * A cop ramming or PIT-ing the player is not the player ramming police.
   */
  const playerRammed = (c: CarContact) => c.closingA > 6 && c.closingA > c.closingB + 1;

  // ---- 5★ Police Searchlight Helicopter (`HELI_FROM = 5`, spinning `heli_rotor_main` & `heli_rotor_tail`, spotlight & gunner ring!)
  await rest('the player, police cars');
  const heliGroup = new THREE.Group();
  heliGroup.rotation.order = 'YXZ';
  const heliFallback = new THREE.Group();
  const heliBody = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.4), phoneArcade ? new THREE.MeshBasicMaterial({ color: 0xf2f2f2 }) : new THREE.MeshStandardNodeMaterial({ color: 0xf2f2f2, roughness: 0.35, metalness: 0.25 }));
  const heliTail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 3.6), phoneArcade ? new THREE.MeshBasicMaterial({ color: 0x1e3a8a }) : new THREE.MeshStandardNodeMaterial({ color: 0x1e3a8a, roughness: 0.4 }));
  heliTail.position.set(0, 0.2, -3.6);
  const heliRotor = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.08, 0.24), phoneArcade ? new THREE.MeshBasicMaterial({ color: 0x94a3b8 }) : new THREE.MeshStandardNodeMaterial({ color: 0x94a3b8 }));
  heliRotor.position.set(0, 0.92, 0.2);
  const heliTailRotorFallback = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.14), phoneArcade ? new THREE.MeshBasicMaterial({ color: 0x94a3b8 }) : new THREE.MeshStandardNodeMaterial({ color: 0x94a3b8 }));
  heliTailRotorFallback.position.set(0.26, 0.3, -5.2);
  heliFallback.add(heliBody, heliTail, heliRotor, heliTailRotorFallback);
  heliGroup.add(heliFallback);
  heliGroup.visible = false;
  heliGroup.userData.moves = true;
  scene.add(heliGroup);

  let heliGlbMainRotor: THREE.Object3D | null = null;
  let heliGlbTailRotor: THREE.Object3D | null = null;
  let heliLamps: HelicopterLamps | null = null;
  let heliVisualAltitude = 20;
  let heliVisualPitch = 0;
  let heliVisualBank = 0;
  let heliLastHeading = 0;

  // Ground Spotlight Pool (`SPOT_RADIUS = 7.5m`) + 5★ Door Gunner Closing Laser Warning Ring!
  const heliSpotGroup = new THREE.Group();
  const spotPoolTex = createLightPoolTexture(64);
  const heliSpotDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(SPOT_RADIUS * 2.35, SPOT_RADIUS * 2.35).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ map: spotPoolTex, color: 0xdbeafe, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const heliSpotRing = new THREE.Mesh(
    new THREE.RingGeometry(SPOT_RADIUS * 0.94, SPOT_RADIUS * 1.02, 32).rotateX(-Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0xbfdbfe, transparent: true, opacity: 0.42, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  heliSpotGroup.add(heliSpotDisc, heliSpotRing);
  heliSpotGroup.position.y = 0.11;
  heliSpotGroup.visible = false;
  scene.add(heliSpotGroup);

  const gunnerAimGroup = new THREE.Group();
  const gunnerRingMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e, transparent: true, opacity: 0.85, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const gunnerRingMesh = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.0, 28).rotateX(-Math.PI * 0.5), gunnerRingMat);
  const gunnerDotMat = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.9, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const gunnerDotMesh = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16).rotateX(-Math.PI * 0.5), gunnerDotMat);
  gunnerAimGroup.add(gunnerRingMesh, gunnerDotMesh);
  gunnerAimGroup.position.y = 0.11;
  gunnerAimGroup.visible = false;
  scene.add(gunnerAimGroup);

  // ---- Complete Curbside Arsenal & Combat System (Fists + 11 GLB Weapons + Projectiles + C4 + Stingers!)
  const weapons = new CurbsideWeapons({
    scene,
    collision,
    particles,
    decals,
    debris,
    flashes,
    get fx() { return curbsideFx; },
    audio,
    traffic: traffic.agents,
    peds: crowd.pedestrians,
    police: policeUnits,
    officers: policeForce.officers,
    heliPos: heliGroup.position,
    get heliActive() { return heliGroup.visible && policeForce.heli.active; },
    onAddHeat: (amt, againstPolice, crime) => addHeat(amt, againstPolice ?? false, undefined, crime as CrimeKind | undefined),
    onAddCred: (amt, reason) => {
      const bonus = Math.round(amt * credMultiplier());
      cred += bonus;
      if (cred > save.data.bestCred) save.save({ bestCred: cred });
      syncScoreHud();
      showToast(`+$${bonus} ${reason}`);
    },
    onCameraShake: (amt) => shakeCamera(amt),
    onToast: (msg) => showToast(msg),
    onPedHit: (ped, _stunSec, fatal, damage, knockPush, fromX, fromZ, isFire, cause, hitY, byPlayer = true) => {
      const cp = ped as SidewalkPed;
      // 6.9.0: how their ragdoll reacts if this puts them down.
      {
        const at = onFoot ? player.position : car.position;
        const kc: PedKnockCause = cause === 'shot' ? 'shot' : cause === 'blast' ? 'blast' : cause === 'melee' ? 'melee' : 'other';
        pedKnockHints.set(cp, { cause: kc, fromX: fromX ?? at.x, fromZ: fromZ ?? at.z, hitY: hitY ?? 1.2, at: simTime });
      }
      // Knocking down or shooting a 911 witness caller immediately drops the phone call!
      if (byPlayer && wantedDirector.cancelWitnessIfPed(cp.id, cp.x, cp.z)) {
        showToast('The call never went through. You are clean');
      }
      const attackerPos = onFoot ? player.position : car.position;
      const fx = fromX ?? attackerPos.x;
      const fz = fromZ ?? attackerPos.z;
      if (isFire) {
        cp.burning = Math.max(cp.burning, 4.2);
      }
      const hitEvents: CrowdCombatEvent[] = [];
      const res = crowd.hurtPed(cp, damage ?? (fatal ? 100 : 34), fx, fz, knockPush ?? 0, hitEvents);
      if (res !== 'ko') {
        crowd.provoke(cp, attackerPos.x, attackerPos.z);
      }
      const pm = pedModels[cp.id];
      if (pm) {
        pm.flash();
        if (res === 'hit') pm.stagger(0.3);
      }
      for (const ev of hitEvents) {
        if (ev.kind === 'weaponDrop') spawnDroppedLoot(ev.x, ev.z, ev.weapon as 'pistol' | 'smg', ev.cash);
      }
      if (!byPlayer) return;
      if (cp.citizenId >= 0) {
        citizenMemory.note(cp.citizenId, res === 'ko' ? MEMORY_DELTA.hospital : MEMORY_DELTA.hurt, res === 'ko' ? F_HOSPITAL : F_HURT, sky.hour, true);
        if (res === 'ko') {
          barkSystem.hushPed(cp.id);
          citizenRoster.dischargeAt[cp.citizenId] = citizenRoster.day * 24 + sky.hour + 12;
        } else {
          barkSystem.say(cp.id, cp.citizenId, 'hurt', sky.hour, nextCrowdRand, true);
        }
      }
      if (cp.gangId) {
        const gRes = gangDirector.onMemberHurtByPlayer(cp.gangId, cp.x, cp.z, res === 'ko', crowd, attackerPos.x, attackerPos.z);
        save.save({ gangRespect: gangDirector.exportRespect() });
        queueStorySave();
        showToast(`${sentence(cp.gangId.toUpperCase())} respect ${gRes.respect} · ${gRes.standing}`);
      }
      if (res === 'ko') {
        activities.event('knockdown', 1, missionCast.tag(cp));
        pedAi?.emit('ragdoll', cp.x, cp.z, { isPlayerSource: true, sourceId: cp.id });
        const cashGain = Math.round((cp.suspect ? 150 : 25) * credMultiplier());
        cred += cashGain;
        cash += cp.suspect ? 120 : 15;
        lifeCash += cp.suspect ? 120 : 15;
        if (cp.suspect) {
          cp.suspect = false;
          awardScore('CITIZEN ARREST', 400);
          showToast('Suspect down · +$120');
        }
        syncScoreHud();
      }
    },
    onOfficerDamaged: (off, dmg, stunSec, byPlayer = true) => {
      off.hp -= dmg;
      off.stunTimer = Math.max(off.stunTimer, stunSec);
      const ov = officerVisuals[off.id];
      if (ov) {
        ov.model.flash();
        ov.model.stagger(0.32);
      }
      if (off.hp <= 0 && off.mode !== 'down') {
        off.mode = 'down';
        if (ov) {
          const at = onFoot ? player.position : car.position;
          const wId = weapons.current.id;
          const cause: PedKnockCause =
            wId === 'fists' ? 'melee'
              : wId === 'grenade' || wId === 'rocket' || wId === 'charge' || wId === 'molotov' ? 'blast'
                : 'shot';
          ov.knockHint = { fromX: at.x, fromZ: at.z, cause, hitY: 1.25, at: simTime };
        }
        spawnDroppedLoot(off.x, off.z, off.isSwat ? 'smg' : 'pistol', 40);
        if (!byPlayer) return;
        addHeat(1.0, true, 'Officer Down', 'copDown');
        const turfGain = gangDirector.onCopHurtOnTurf(classifyDistrictName(city.areaMap.lookup(off.x, off.z).name), 2);
        if (turfGain) {
          save.save({ gangRespect: gangDirector.exportRespect() });
          queueStorySave();
          showToast(`${turfGain.gangName} respect +2 (${turfGain.respect})`);
        }
        activities.event('knockdown');
        awardScore('OFFICER DOWN', 350);
        const bonus = Math.round(150 * credMultiplier());
        cred += bonus;
        syncScoreHud();
      }
    },
    // v6.3.0: hits on a police car wear its health down (1:1 original `applyDamage`): it smokes, catches fire at 20%
    // (the crew bails out and leaves it), and goes up 4.44 s later (`policeCarExploded`).
    onPoliceDamaged: (unit, dmg) => {
      const pol = unit as PoliceUnit;
      applyCarDamage(pol.phys.damage, dmg);
      markPlayerHit(pol.phys.damage, simTime);
      pol.hp = pol.phys.damage.health;
    },
    onBlast: (kind, x, z, byPlayer) => vehicleBlast(kind, x, z, byPlayer, null),
    onChargeOnCar: (trafficRef, policeRef) => {
      const d = trafficRef ? trafficRef.damage : policeRef ? (policeRef as PoliceUnit).phys.damage : null;
      if (!d || d.wrecked) return false;
      markPlayerHit(d, simTime);
      ignite(d, DETONATE_FUSE);
      return true;
    },
    get stingerRoads() {
      return stingerRoads;
    },
    onTrafficDamaged: (ag, dmg, impactSpd) => {
      traffic.damageAgent(ag, dmg, impactSpd ?? 5.0, true);
    },
    // 6.6.1: the player's own car, while they're out of it, takes bullets too (1:1 original: any car not being driven).
    leftCar: () => (onFoot && playerPhys.y <= 0.8 ? { sim: playerPhys, damage: ownCar } : null),
    onLeftCarDamaged: (dmg) => {
      if (autoDemo) return;
      applyCarDamage(ownCar, dmg);
      markPlayerHit(ownCar, simTime);
    },
    onHeliDamaged: (dmg) => {
      policeForce.heli.hp -= dmg;
      if (policeForce.heli.hp <= 0 && policeForce.heli.active) {
        // 6.9.0: the fireball and its smoke on the effects layer.
        curbsideFx.blast('heli', heliGroup.position.x, heliGroup.position.y, heliGroup.position.z, 10);
        pedAi?.emit('explosion', heliGroup.position.x, heliGroup.position.z, { isPlayerSource: true });
        audio.playWeaponSfx('explosion', heliGroup.position.x, heliGroup.position.z);
        const bonus = Math.round(500 * credMultiplier());
        cred += bonus;
        awardScore('CHOPPER DOWN', 1200);
        if (cred > save.data.bestCred) save.save({ bestCred: cred });
        syncScoreHud();
        policeForce.heli.hp = 220;
        policeForce.heli.downTimer = 30;
        policeForce.heli.active = false;
        heliGroup.visible = false;
        heliSpotGroup.visible = false;
        gunnerAimGroup.visible = false;
        showToast(`Police helicopter down · +${bonus} cred`);
      }
    },
    onWaterHit: (x, z) => {
      if (!curbsideSea || !visualParity.waterAt?.(x, z, 0)) return false;
      curbsideSea.splash(x, z, 0.58, 0.65);
      return true;
    },
  });
  camera.add(weapons.fpRoot);
  weapons.fpRoot.visible = false;

  // ---- Load High-Detail Curbside Blender GLBs (`vehicles.glb`, `heli.glb`, `player*.glb`, `ped_*.glb`, `cop.glb`)
  // curbsideAssetBase hoisted above for async map loading!
  await rest('the helicopter, pickups');
  const charAssets = new AssetLibrary();
  let vehLib: VehicleGlbLibrary | null = null;
  const PLAYER_ARCHETYPES: { id: string; label: string; color: number }[] = [
    { id: 'sports', label: 'Sports', color: 0x0ea5a4 },
    { id: 'muscle', label: 'Muscle', color: 0xd9383a },
    { id: 'police', label: 'Police', color: POLICE_PAINT_HEX },
    { id: 'taxi', label: 'Taxi', color: 0xf5c518 },
    { id: 'pickup', label: 'Pickup', color: 0x2563eb },
    { id: 'limo', label: 'Limo', color: 0xe2e8f0 },
    { id: 'meta', label: 'GT Meta', color: 0x0b6b66 },
    ...(useCoachwork ? [
      { id: 'sedan', label: 'Sedan', color: 0xa6b2c8 },
      { id: 'police_suv', label: 'Police SUV', color: POLICE_PAINT_HEX },
      { id: 'wagon', label: 'Wagon', color: 0x1c7055 },
    ] as const : []),
  ];
  const requestedCar = useCoachwork ? urlParams.get('vehicle') : null;
  const preview = Object.values(VEHICLE_ARCHETYPE_SPECS).find(spec => spec.id === requestedCar);
  if (preview && !PLAYER_ARCHETYPES.some(({ id }) => id === preview.id)) {
    PLAYER_ARCHETYPES.push({ id: preview.id, label: preview.label, color: preview.defaultHex });
  }
  let playerCarIdx = Math.max(0, PLAYER_ARCHETYPES.findIndex(({ id }) => id === requestedCar));
  /** Moves the player's body into boats and out of them, and the body itself. */
  let boarding: BoatBoarding | null = null;
  let playerModel: THREE.Object3D | null = null;
  /** The body as it is seen (`people/playerBody.ts`), and the bones the game's own falls move. */
  let playerBody: PlayerBody | null = null;
  let playerBones: THREE.Object3D | null = null;
  const playerLibraries = new Map<string, ReturnType<typeof playerLibrary>>();
  const playerNow: PlayerNow = { x: 0, y: 0, z: 0, yaw: 0, on: 'ground', aims: false, hold: null, kneels: false, led: null, lift: 0, seat: null };
  const playerSeatAt = { on: scene as THREE.Object3D, x: 0, y: 0, z: 0 };
  let playerAvatarIdx = 0; // 0 = player.glb, 1 = player_f.glb
  /** On trial: somebody else's body for the player (visitors.ts). */
  let playerFigure: import('./visitors').Figure | undefined;
  /** The player's vehicle model (vehicles.glb) and its rider's seat (`<arch>_seat`: a bike, quad or snowmobile), or null. */
  let playerCarRoot: THREE.Object3D | null = null;
  /** The player's car's GLB instance (its wear-shader input: `wear`), or null on the procedural car. */
  let playerCarInst: VehicleInstanceHandle | null = null;
  let playerSeat: THREE.Vector3 | null = null;
  /** v6.2.0 two-wheelers (1:1 original): the player's bike's lean, whether it's lying on its side, and how long the rider thrown off it stays down (s). */
  let playerLean = 0;
  let playerTipped = false;
  /**
   * v6.6.1: the player's knockdown timer and get-up watchdog (blasts 2 s, own car 2.5 s, bike throw-off 1.6 s, any
   * other ragdoll 2 s; never more than 4 s after the last knock): `knockdown.ts`.
   */
  const knockdown = new PlayerKnockdown();
  /** v6.6.1: the road-rager coming for the player (`roadRageDoor.ts`). */
  const rageDoor = new RoadRageDoor();

  /**
   * Put the player in a car of `arch`: its 1:1 handling, footprint and max health follow. `health`: the
   * car's own (a stolen car keeps its damage); left out, a fresh car at full health.
   */
  /**
   * The player's car becomes a fresh `arch` in `paintHex`; or, taking a car over (`from`: a stolen car's damage and
   * wear), that car as it is: its health, its fire, its burst tyres, its look (1:1 original: it is the same vehicle).
   */
  function applyArchetypeVehicle(arch: VehicleArchetype, paintHex?: number, from?: { damage: DamageState; wear: number }): void {
    const sp = VEHICLE_ARCHETYPE_SPECS[arch];
    resetSportCar();
    // Off the old model before it goes; a fresh vehicle stands upright.
    player.dismount();
    playerCarRoot = null;
    playerCarInst = null;
    playerSeat = null;
    playerLean = 0;
    playerTipped = false;
    currentCarArch = arch;
    currentCarHex = paintHex ?? sp.defaultHex;
    car.maxSpeed = sp.maxSpeed * 0.72;
    car.boostMaxSpeed = sp.maxSpeed * 1.02;
    car.accel = sp.accel;
    car.turnRate = sp.turnRate + 0.4;
    setCarArchetype(playerPhys, arch);
    resetDamage(ownCar, sp.maxHp);
    ownWreckAge = 0;
    ownLeftBurning = false;
    ownWear = carWear(arch, wearRoll(ownWearRolls++));
    if (from) {
      ownCar.health = Math.min(ownCar.maxHealth, from.damage.health);
      ownCar.burning = from.damage.burning;
      ownCar.flat = from.damage.flat;
      ownCar.pull = from.damage.pull;
      ownCar.lastPlayerHit = from.damage.lastPlayerHit;
      ownWear = from.wear;
    }
    if (!vehLib) {
      car.attachCustomModel(null);
      car.setPaintColor(currentCarHex, 0.86);
      return;
    }
    const inst = vehLib.createInstance(arch, currentCarHex);
    if (inst) {
      // The player's car never runs a light bar (1:1 original: a taken police car or ambulance goes dark).
      for (const m of [...inst.sirenBlueMats, ...inst.sirenRedMats]) m.emissiveIntensity = 0;
      playerCarRoot = inst.root;
      playerCarInst = inst;
      if (sportDrive && sportCars.has(arch)) sportWheels = attachSportWheels(inst.root, vehLib.roots.get(arch), sportDrive);
      if (nightCity) harbourFinish(inst.root, nightCity.sky);
      if (coachwork) surfaceFilm = weatherPlayerCar(inst.root, arch);
      playerSeat = isBike(arch) ? inst.seatAnchor : null;
      car.attachCustomModel(inst.root, {
        frontWheels: inst.frontWheels,
        paintMats: inst.paintMats,
        headMats: inst.headMats,
        tailMats: inst.tailMats,
      });
    }
  }

  function applyPlayerCarModel(idx: number): void {
    playerCarIdx = ((idx % PLAYER_ARCHETYPES.length) + PLAYER_ARCHETYPES.length) % PLAYER_ARCHETYPES.length;
    const spec = PLAYER_ARCHETYPES[playerCarIdx];
    if (spec.id === 'meta' || !vehLib) {
      resetSportCar();
      player.dismount();
      playerCarRoot = null;
      playerSeat = null;
      playerTipped = false;
      currentCarArch = 'sports';
      currentCarHex = spec.color;
      playerCarInst = null;
      if (ownCar.wrecked || ownCar.burning) mendOwnCar();
      car.attachCustomModel(null);
      car.setPaintColor(spec.color, 0.88);
      return;
    }
    applyArchetypeVehicle(spec.id as VehicleArchetype, spec.color);
  }

  const VARIANT_PARTS = new Set([
    'afro', 'bandana', 'bandanaknot', 'brim', 'bucket', 'bucketbrim', 'bun',
    'cappeak', 'crop', 'crown', 'hair', 'hairback', 'longback', 'ponytail',
    'shades', 'sunhat', 'visorband', 'visorpeak', 'backpack', 'bag', 'pack', 'strap',
  ]);

  function applyCharacterLook(
    root: THREE.Object3D,
    kind: string,
    look: { hair: number; hat: number; back: number; shades: boolean },
  ): void {
    if (kind === 'cop') return; // Uniformed officer already has clean cap, badge & belt
    const prefix = `${kind}_`;
    const keep = new Set<string>();
    // Hair: 0 own, 1 crop, 2 afro, 3 bun, 4 bald, 5 long
    if (look.hair === 0) { keep.add('hair'); keep.add('hairback'); keep.add('ponytail'); }
    else if (look.hair === 1) { keep.add('crop'); }
    else if (look.hair === 2) { keep.add('afro'); }
    else if (look.hair === 3) { keep.add('hair'); keep.add('bun'); }
    else if (look.hair === 5) { keep.add('hair'); keep.add('longback'); }
    // Hat: 0 none, 1 beanie, 2 cap, 3 sunhat, 4 visor, 5 bucket, 6 bandana
    if (look.hat === 1) { keep.add('crown'); }
    else if (look.hat === 2) { keep.add('crown'); keep.add('cappeak'); }
    else if (look.hat === 3) { keep.add('sunhat'); keep.add('brim'); }
    else if (look.hat === 4) { keep.add('visorband'); keep.add('visorpeak'); }
    else if (look.hat === 5) { keep.add('bucket'); keep.add('bucketbrim'); }
    else if (look.hat === 6) { keep.add('bandana'); keep.add('bandanaknot'); }
    // Back: 0 none, 1 backpack, 2 shoulder bag
    if (look.back === 1) { keep.add('pack'); keep.add('backpack'); }
    else if (look.back === 2) { keep.add('bag'); keep.add('strap'); }
    if (look.shades) keep.add('shades');

    root.traverse((o) => {
      if (!o.name.startsWith(prefix)) return;
      const suffix = o.name.slice(prefix.length);
      if (VARIANT_PARTS.has(suffix)) {
        o.visible = keep.has(suffix);
      }
    });
  }

  /** Storm Rescue's own boat (`external/storm-rescue/blender/`), for the rescue boats on this map. */
  async function loadRescueSeven(): Promise<THREE.Object3D | null> {
    await charAssets.loadManifest(curbsideAssetBase, ['rescue_seven'], CURBSIDE_VERSION);
    return charAssets.clone('rescue_seven');
  }

  /** The player's body in this frame: on their feet, at a helm or astride, in the air, in the water, down or climbing. */
  function drawPlayer(dt: number, climber: THREE.Object3D | null, atHelm: boolean, wet: boolean, hidden: boolean): void {
    if (!playerBody || !playerModel) return;
    const astride = !onFoot && !!playerCarRoot && !!playerSeat, cars = playerBody.cars;
    if (playerBody.entering && onFoot) playerBody.turnBack(player.renderPosition.x, player.renderPosition.z);
    else if (playerBody.entering && (hidden || cars.at !== playerCarRoot)) cars.stop(playerBody);
    // Touch the pedals, or be hit, and they are in.
    if (playerBody.entering && (playerPedals || Math.abs(car.speed) > AT_REST || !car.grounded)) cars.now();
    if (cars.at && !cars.at.parent) playerBody.carGone();
    if (hidden || !(onFoot || astride || playerBody.entering)) {
      // Nobody sees them get out: they are out.
      cars.stop(playerBody);
      if (playerModel.visible) {
        playerModel.visible = false;
        playerBody.elsewhere();
      }
      cars.swing(dt);
      return;
    }
    playerModel.visible = true;
    const n = playerNow, at = player.renderPosition, seated = astride || (atHelm && !climber);
    n.x = at.x;
    n.z = at.z;
    n.y = wet ? inSea(at.x, at.z) : at.y;
    n.yaw = player.renderYaw;
    n.on = wet ? 'water' : player.isGrounded || !onFoot ? 'ground' : 'air';
    n.hold = onFoot && !life.inCustody ? weapons.current.aimClip : null;
    n.aims = playerAims || controls.fireHeld;
    n.kneels = life.kneeling;
    n.led = player.ragdoll ? playerBones : climber;
    n.lift = player.ragdoll ? treadHeight(at.x, at.z) - footHeight(at.x, at.z) : 0;
    n.seat = null;
    if (seated) {
      const s = playerSeatAt, seat = astride ? playerSeat! : boats!.seatAt;
      s.on = astride ? playerCarRoot! : boats!.seat;
      s.x = seat.x;
      s.y = seat.y - RIDE_HIP;
      s.z = seat.z;
      n.seat = s;
    }
    // Nobody riding casts a shadow of their own, and on a phone nobody does.
    const casts = !seated && pipeline.tier !== 'phone';
    if (casts !== playerCasts || playerShadowsOf !== playerModel || playerHolds !== weapons.current) {
      playerCasts = casts;
      playerShadowsOf = playerModel;
      playerHolds = weapons.current;
      playerModel.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = casts; });
    }
    playerBody.update(dt, n);
  }
  /** The player's car as one whose door somebody uses: with a door, on its wheels and at rest. Null for any other. */
  function doorCar(): DoorCar | null {
    const mesh = playerCarRoot?.children[0] as THREE.Mesh | undefined;
    if (!mesh?.isMesh || !mesh.geometry.hasAttribute('aPartKind') || playerSeat || playerTipped || firstPerson) return null;
    if (!car.grounded || playerPhys.y > 0.05 || Math.abs(car.speed) > AT_REST || ownCar.wrecked || ownCarSinking()) return null;
    return { root: playerCarRoot!, mesh };
  }
  /** Whether somebody can stand there: no wall, and no other car. */
  function roomAt(x: number, z: number): boolean {
    const at = collision.resolveCircle(x, z, 0.26);
    if (Math.hypot(at.x - x, at.z - z) > 0.08) return false;
    for (const a of traffic.agents) {
      if (!a.away && carOver(a.archetype, a.x, a.z, a.yaw, x, z)) return false;
    }
    return true;
  }
  /** A car of this kind, there, has the spot under it, or so near that nobody stands there. */
  function carOver(archetype: string, cx: number, cz: number, yaw: number, x: number, z: number): boolean {
    const dx = x - cx, dz = z - cz;
    if (Math.abs(dx) + Math.abs(dz) > 9) return false;
    const d = carFx.dimsOf(archetype), sn = Math.sin(yaw), cs = Math.cos(yaw), ahead = dx * sn + dz * cs;
    return Math.abs(dx * cs - dz * sn) < d.halfWidth + 0.24 && ahead < d.front + 0.24 && ahead > -d.rear - 0.24;
  }
  /** Somebody at `fromX`, `fromZ` can go and stand there: not in a wall or a car, nor through one. */
  function wayTo(x: number, z: number, fromX: number, fromZ: number): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(x - fromX, z - fromZ) / 0.4));
    // Whoever stands close to a car may walk away from it.
    for (let i = n; i > (n > 1 ? 1 : 0); i--) {
      const px = fromX + ((x - fromX) * i) / n, pz = fromZ + ((z - fromZ) * i) / n;
      if (!roomAt(px, pz) || carOver(currentCarArch, playerPhys.x, playerPhys.z, playerPhys.heading, px, pz)) return false;
      for (const { active, slotIndex, archetype } of policeUnits) {
        const { phys } = policeForce.slots[slotIndex];
        if (active && carOver(archetype, phys.x, phys.z, phys.heading, px, pz)) return false;
      }
    }
    return true;
  }
  /** The door of a car they get in or out by: one for all of them. */
  const playerDoor = new CarDoor(new THREE.MeshBasicNodeMaterial(), null, likeFilm);
  let playerPedals = false;

  // ---- The people as they are drawn
  /** A siren further from the camera than this turns nobody's head, m. */
  const SIREN_NEAR = 45;
  /** The police let officers out while the car still rolls to a stop, below this, m/s. */
  const STILL_ROLLS = 3;
  const sirenAt = new THREE.Vector3();
  const drawnAt = { x: 0, z: 0 };
  const personAt = new THREE.Sphere(new THREE.Vector3(), 1.2);
  /** Half a metre more than `flushAll` keeps of a person on a phone, m: whoever is drawn has been posed. */
  const DRAWN_AT_MOST = 3.5;
  let inSight: THREE.Frustum;
  /** Somebody is drawn in this frame: whether the camera sees them, and from how far. */
  function seePerson(who: Somebody, dt: number): void {
    personAt.center.set(who.x, who.y + 0.95, who.z);
    personAt.radius = DRAWN_AT_MOST;
    who.inView = !isPhoneTier || inSight.intersectsSphere(personAt);
    personAt.radius = 1.2;
    nearPeople.see(who, personAt.center.distanceTo(camera.position), who.inView && inSight.intersectsSphere(personAt), dt);
  }
  /** The player in the hands of the police, as the officers beside them see it. */
  const heldPlayer: { -readonly [K in keyof Held]: Held[K] } = {
    x: 0, z: 0, yaw: 0, kneels: false,
    left: { shoulder: new THREE.Vector3(), arm: new THREE.Vector3() }, right: { shoulder: new THREE.Vector3(), arm: new THREE.Vector3() },
  };
  function playerHeld(): Held | null {
    const c = playerBody?.character;
    if (!life.inCustody || !c || !playerModel?.visible) return null;
    heldPlayer.x = c.x;
    heldPlayer.z = c.z;
    heldPlayer.yaw = c.yaw;
    heldPlayer.kneels = life.kneeling && !player.ragdoll;
    for (const side of ['left', 'right'] as const) {
      const { shoulder, arm } = heldPlayer[side], end = side === 'left' ? 'L' : 'R';
      c.boneAt(`upperArm${end}`, shoulder);
      c.boneAt(`lowerArm${end}`, arm);
      // On top of the one, and round the other from outside.
      arm.lerp(shoulder, 0.35);
      shoulder.y += 0.09;
    }
    return heldPlayer;
  }
  /** The officers' places in this frame: out of their cars, after somebody, round the one they hold. */
  function drawOfficers(dt: number, alpha: number): void {
    carExits.swing(dt);
    crew.hold(playerHeld(), wayTo);
    for (let i = 0; i < crew.officers.length; i++) {
      const off = policeForce.officers[i], o = crew.officers[i], { model } = o;
      model.root.visible = off.active;
      if (!off.active) {
        if (o.shown) {
          crew.drop(o);
          o.hide();
        }
        continue;
      }
      if (off.mode === 'down' || off.knocked > 0) {
        crew.drop(o);
        o.lies(off.x, off.z, off.yaw);
      } else {
        const unit = off.unitSlot >= 0 && !o.shown && off.mode !== 'roadblock' ? policeUnits[off.unitSlot] : null, mesh = unit?.glbRoot?.children[0] as THREE.Mesh | undefined;
        if (unit?.group.visible && mesh?.isMesh && Math.abs(unit.speed) < STILL_ROLLS && !unit.phys.damage.wrecked) carExits.getsOut(o, { root: unit.glbRoot!, mesh }, off.x, off.z);
        crew.draw(o, off.x, off.z, off.yaw, alpha, dt);
      }
      model.cowering = off.mode === 'cough' || off.stunTimer > 0;
      const weapon = off.isSwat ? 'smg' : 'pistol';
      if (o.part === 'left' || o.part === 'right') model.hold(null);
      else model.hold(weapon, !o.part && !carExits.busy(o) && (off.mode === 'shoot' || off.mode === 'roadblock'));
      seePerson(o, dt);
    }
  }
  function poseOfficers(dt: number): void {
    for (let i = 0; i < crew.officers.length; i++) {
      const off = policeForce.officers[i], o = crew.officers[i];
      if (!off.active) continue;
      const down = off.mode === 'down' || off.knocked > 0;
      crew.hands(o, life.inCustody ? heldPlayer : null);
      standOn(o, dt);
      o.model.update(dt, o.pace, down, down ? officerVisuals[i].ragdollProxy.timer : Infinity, Math.hypot(o.x - camera.position.x, o.z - camera.position.z) < 110);
    }
  }
  let playerCasts = true;
  let playerShadowsOf: THREE.Object3D | null = null;
  let playerHolds: typeof weapons.current | null = null;
  /** Something points the player this way or that, whichever way they walk. */
  let playerAims = false;

  function applyPlayerAvatar(idx: number): void {
    playerAvatarIdx = idx % 2;
    const name = playerAvatarIdx === 0 ? 'player' : 'player_f';
    const own = playerFigure, clips = own?.clips ?? charAssets.getAnimations(name);
    const sk = own?.body() ?? charAssets.cloneSkinned(name, { cloneMaterials: true, castShadow: true, receiveShadow: true });
    if (!sk) return;
    if (!own) {
      // The player is always close to the camera: the near model only (people.glb's `lod` 1 parts are for the crowd).
      keepHumanoidLod(sk, 0);
      applyCharacterLook(sk, name, { hair: 0, hat: 0, back: 0, shades: true });
      // Crisp street outfit palette + woven twill fabric PBR texture on player model!
      sk.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        ensureMeshBoxUvs(m.geometry, 3.2);
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.name.endsWith('_shirt')) { mat.color.setHex(playerAvatarIdx === 0 ? 0x0ea5e9 : 0xec4899); applyFabricPbr(mat); }
        else if (mat.name.endsWith('_pants')) { mat.color.setHex(0x1e293b); applyFabricPbr(mat); }
        else if (mat.name.endsWith('_shoes')) { mat.color.setHex(0xe2e8f0); applyFabricPbr(mat); }
        else if (mat.name.endsWith('_accent')) { mat.color.setHex(0xf59e0b); applyFabricPbr(mat); }
        else if (mat.name.endsWith('_skin')) { mat.color.setHex(0xe2b494); mat.roughness = 0.68; }
        else if (mat.name.endsWith('_hair')) { mat.color.setHex(0x261c15); mat.bumpMap = fabricMaps.bumpMap; mat.bumpScale = 0.02; mat.roughness = 0.84; }
        else if (mat.name.endsWith('_lens')) { mat.color.setHex(0x0b0f17); mat.roughness = 0.08; mat.metalness = 0.9; }
      });
      // One skinned mesh per material instead of a mesh per body part: ~7 draws for the player, not ~30.
      mergeRigidParts(sk);
    }
    // Falls, seats and everything the game does with the player move bones nobody sees; the body follows them.
    const bones = own?.bones() ?? charAssets.cloneSkinned(name)!, drawn: THREE.Object3D[] = [];
    bones.traverse((o) => { if ((o as THREE.Mesh).isMesh) drawn.push(o); });
    for (const o of drawn) o.removeFromParent();
    playerBones = bones;
    player.attachSkinnedModel(bones);
    const kept = own ? 'figure' : name;
    let library = playerLibraries.get(kept);
    if (!library) playerLibraries.set(kept, (library = playerLibrary(sk, clips)));
    playerBody?.dispose();
    playerBody = new PlayerBody(sk, library, treadHeight, (x, z) => Math.max(footHeight(x, z), visualParity.island.laid.underfoot(x, z)), playerDoor);
    playerModel?.removeFromParent();
    sk.visible = false;
    scene.add(sk);
    // A skeleton of their own to climb in and out of boats with, and to swim.
    const climber = (boats || waterQuery) && (own?.bones() ?? charAssets.cloneSkinned(name));
    boarding = climber ? new BoatBoarding({ rig: climber, clips }, {
      dry: dryAt, ground: treadHeight, water: (x, z) => seaField?.heightAt(x, z) ?? 0, raised: raisedAt,
    }, RIDE_HIP, (x, z) => {
      splashAt(x, z, 0.6, 1);
      audio.playSound('splash', 0.45, { gain: 0.5, rate: 1.25 });
    }) : null;
    playerModel = sk;
    // Mount Curbside held weapon socket onto the player GLB's right hand (the humanoid rig's `gripR` frame).
    const grip = sk.getObjectByName(HUMANOID_GRIP_R);
    if (grip?.parent) {
      weapons.heldRoot.position.copy(grip.position);
      weapons.heldRoot.quaternion.copy(grip.quaternion);
      grip.parent.add(weapons.heldRoot);
    }
  }

  /** Attach or hot-swap the exact Blender `vehicles.glb` model (`#f2f2f2` white police + decals, `#1b1f27` SWAT, + GPU-batched bike rider!) on a duty slot. */
  function syncPoliceUnitVisualModel(pol: PoliceUnit, arch: VehicleArchetype, paintHex: number): void {
    if (!vehLib) return;
    if (pol.boundArch === arch && pol.boundHex === paintHex && pol.glbRoot) return;
    if (pol.bikeRiderModel) {
      pol.bikeRiderModel.dispose();
      pol.bikeRiderModel = null;
    }
    if (pol.glbRoot) {
      pol.group.remove(pol.glbRoot);
      pol.glbRoot = null;
    }
    const inst = vehLib.createInstance(arch, paintHex) ?? vehLib.createInstance('police', POLICE_PAINT_HEX);
    if (!inst) return;
    if (isPhoneTier) {
      inst.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = false;
      });
    }
    // If this unit is a `cop_bike`, mount a uniformed `cop.glb` CharacterModel in the `'Ride'` pose on `cop_bike_seat` (0 extra draw calls — shares CharacterBatch('cop')!)
    if (arch === 'cop_bike') {
      const rider = characterBodies.create('cop', {
        shirt: COP_OUTFIT_HEX.shirt,
        pants: COP_OUTFIT_HEX.pants,
        shoes: COP_OUTFIT_HEX.shoes,
        hair: COP_OUTFIT_HEX.hair,
        skin: 0xe0ac84,
      });
      rider.riding = true;
      // Hips on the seat (1:1 original `streetLife.ts` `sit`: the Ride clip's hips `RIDE_HIP` above its root).
      const anchor = inst.seatAnchor ?? new THREE.Vector3(0, 0.86, -0.28);
      rider.root.position.set(anchor.x, anchor.y - RIDE_HIP, anchor.z);
      rider.update(0.05, 0, false, Infinity, true);
      inst.root.add(rider.root);
      pol.bikeRiderModel = rider;
    }
    pol.fallbackRoot.visible = false;
    pol.group.add(inst.root);
    pol.glbRoot = inst.root;
    pol.inst = inst;
    pol.wear = carWear(arch, wearRoll(ownWearRolls++));
    pol.frontWheels = inst.frontWheels;
    pol.sirenBlues = inst.sirenBlueMats.length > 0 ? inst.sirenBlueMats : [pol.barL];
    pol.sirenReds = inst.sirenRedMats.length > 0 ? inst.sirenRedMats : [pol.barR];
    pol.boundArch = arch;
    pol.boundHex = paintHex;
    pol.archetype = arch;
  }

  let glbModelsLoaded = false;
  /** The parked civic fleets' batches (their sun shadows follow the tier). */
  const civicFleetMeshes: THREE.InstancedMesh[] = [];
  const materialSize = isPhoneTier || pipeline.tier === 'low' ? 512 : 1024;
  const parkPack = place.parks && urlParams.get('materials') !== '0' && cityBuildData.surfaces.some(s => s.kind === 'park')
    ? timer.span('asset: park materials', loadStreetTiles(curbsideAssetBase, materialSize, CURBSIDE_VERSION, undefined, parkSurfaces, pipeline.tier))
    : Promise.resolve(null);
  // Use normal map lighting outside the staged previews as well. Mobile
  // keeps the lighter original shader for dry runs unless explicitly enabled.
  const roadFinish = portDetail || detail || (useCoachwork && (!isPhoneTier || !!stormMode || urlParams.get('rain') === '1'));
  const tilePack = roadFinish && urlParams.get('materials') !== '0'
    ? timer.span('asset: street materials', loadStreetTiles(curbsideAssetBase, materialSize, CURBSIDE_VERSION, undefined, undefined, pipeline.tier))
    : Promise.resolve(null);
  // Job 324: calm tiling normal maps trial, strictly OFF by default (?normalMaps=1 enables).
  const useNormalMaps = urlParams.get('normalMaps') === '1';
  const normalsPack = useNormalMaps
    ? timer.span('asset: street normals', loadStreetNormals(curbsideAssetBase, CURBSIDE_VERSION, pipeline.tier))
    : Promise.resolve(null);
  /** Stains, patches and posters, asked for early so that nothing waits for them. Without them the town opens clean. */
  const wearFiles = place.ground.marks && !custom && urlParams.get('decals') !== '0'
    ? timer.span('asset: street marks', import('./streetDecals').then(async (marks) => ({
      marks, pictures: await marks.streetPictures(pipeline.tier === 'phone' || pipeline.tier === 'low'),
    }))).catch((e) => {
      console.warn('[Curbside] no marks on the streets:', e);
      return null;
    })
    : null;
  let finishes: ReturnType<typeof applyStreetMaterials> | null = null;
  /**
   * The models are taken in as they arrive. Got ready behind another map, this function rests on the way, and what
   * takes them in uses things declared all the way down it: they are asked for once it is through.
   */
  let throughBoot = (): void => {};
  const through = new Promise<void>((r) => (throughBoot = r));
  const bootThrough = host.rest ? through : null;
  const takeInAssets = async () => {
    const loadParkPack = () => parkPack.then(pack => { if (pack) setParkTiles(scene, pack.tiles); });
    const loadFronts = () => fronts ? timer.span('asset: storefronts', new GLTFLoader().loadAsync(`${curbsideAssetBase}facades.glb?v=${CURBSIDE_VERSION}`)
      .then(async g => {
        const atlas = urlParams.get('materials') === '0' ? undefined :
          await pictureLoader({ once: true }).loadAsync(`${curbsideAssetBase}materials/shops-${materialSize}.webp?v=${CURBSIDE_VERSION}`)
            .catch(e => { console.warn('[Curbside] using plain shop glazing', e); return undefined; });
        fronts.install(g.scene, atlas);
      }).catch(e => console.warn('[Curbside] optional storefronts unavailable', e))) : Promise.resolve();
    const loadFracture = () => fracture ? timer.span('asset: fracture', new GLTFLoader().loadAsync(`${curbsideAssetBase}fracture.glb?v=${CURBSIDE_VERSION}`)
      .then(g => { if (fracture.setParts(g.scene)) pipeline.registerPrewarm(...fracture.meshes); }).catch(e => console.warn('[Curbside] optional fracture detail unavailable', e))) : Promise.resolve();
    const loadVehicles = () => (earlyFleet ? through.then(() => earlyFleet) : timer.span('asset: vehicles.glb', loadFleet(
      useCoachwork, curbsideAssetBase, CURBSIDE_VERSION, pipeline.tier === 'phone' || pipeline.tier === 'low', rest,
    ))).then(({ lib, coachwork: installed }) => inSteps((function* (): Steps<void> {
      coachwork = installed;
      vehLib = lib;
      // All 25 models share their merged geometry between the garage and traffic.
      traffic.attachVehicleArchetypes(lib.instancedGeometries, lib.decals);
      if (isPhoneTier) traffic.setCastShadows(false);
      // Each model's lamps and size, for its headlight cones, tail lights and underglow.
      yield 'models: cars in traffic';
      let cabins = 0;
      for (const one of lib.instancedGeometries) {
        carFx.setModels(new Map([one]));
        yield 'models: lamps on the cars';
        const [, g] = one;
        const theirs = doorOf(g, 1);
        doorOf(g, -1);
        if (theirs) playerDoor.ready(g, theirs);
        // The browser knows how after a few; each is made when its door opens.
        if (cabins < 3 && theirs && likeFilm(theirs)) { cabins++; playerDoor.cabinReady(); }
        yield 'models: doors of the cars';
      }
      // Resolve the requested vehicle through the normal garage path.
      applyPlayerCarModel(playerCarIdx);
      yield "models: the player's car";
      // 3. Upgrade all Police Force vehicle slots to crisp black-and-white (`#f2f2f2`) / SWAT (`#1b1f27`) GLB models!
      policeUnits.forEach((pol) => {
        const slot = policeForce.slots[pol.slotIndex];
        syncPoliceUnitVisualModel(pol, slot.archetype, slot.paintHex);
      });
      yield 'models: police cars';
      for (const [arch, times] of [['police', 2], ['police_suv', 1], ['swat', 1]] as const) {
        const g = lib.instancedGeometries.get(arch);
        if (g) yield* carExits.ready(g, times);
      }
      // 4. Upgrade Parked Civic Fleet at Police HQ, Fire Station & Hospital (1 draw call each WITH multi-part trim & decals!)
      let placedFleet = 0;
      const civicDummy = new THREE.Object3D();
      const placeCivicBatched = (bays: readonly { x: number; z: number; heading: number }[] | undefined, arch: string, hex: number) => {
        if (!bays || bays.length === 0) return;
        const geo = lib.instancedGeometries.get(arch);
        if (geo) {
          const mat = lib.createBatchMaterial(hex);
          const inst = new THREE.InstancedMesh(geo, mat, bays.length);
          inst.castShadow = !isPhoneTier;
          inst.receiveShadow = true;
          civicFleetMeshes.push(inst);
          for (let i = 0; i < bays.length; i++) {
            civicDummy.position.set(bays[i].x, 0, bays[i].z);
            civicDummy.rotation.set(0, bays[i].heading, 0);
            civicDummy.scale.set(1, 1, 1);
            civicDummy.updateMatrix();
            inst.setMatrixAt(i, civicDummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
          scene.add(inst);
          placedFleet += bays.length;
          return;
        }
        for (const b of bays) {
          const inst = lib.createInstance(arch, hex);
          if (!inst) continue;
          inst.root.position.set(b.x, 0, b.z);
          inst.root.rotation.y = b.heading;
          scene.add(inst.root);
          placedFleet++;
        }
      };
      placeCivicBatched(cityData.places.police?.bays, 'police', POLICE_PAINT_HEX);
      placeCivicBatched(cityData.places.fire?.bays, 'firetruck', 0xc81e1e);
      placeCivicBatched(cityData.places.hospital?.bays, 'ambulance', 0xf8fafc);
      if (placedFleet > 0 && city.civicFleetFallbackMesh) {
        city.civicFleetFallbackMesh.visible = false;
        city.civicFleetFallbackMesh.removeFromParent();
        city.civicFleetFallbackMesh.geometry.dispose();
      }
    })(), rest)).catch((e) => console.warn('[Curbside] vehicles.glb load failed, keeping procedural cars:', e));

    const loadChars = () => timer.span('asset: characters', charAssets.loadManifest(curbsideAssetBase, ['heli', 'player', 'player_f', 'ped_coat', 'ped_slim', 'ped_stocky', 'cop', 'pigeon', 'crow'], CURBSIDE_VERSION, isPhoneTier ? { sequential: true } : undefined).then(async () => {
      // Upgrade 5★ Police Helicopter (`heli.glb`) — bind BOTH `heli_rotor_main` (Y spin) & `heli_rotor_tail` (X spin) + strobes!
      const hModel = charAssets.clone('heli', { cloneMaterials: true, castShadow: false, receiveShadow: false });
      if (hModel) {
        heliFallback.visible = false;
        heliLamps = packHelicopter(hModel);
        heliGroup.add(hModel);
        heliGlbMainRotor = hModel.getObjectByName('heli_rotor_main') ?? hModel.getObjectByName('rotor') ?? hModel.getObjectByName('main_rotor') ?? null;
        heliGlbTailRotor = hModel.getObjectByName('heli_rotor_tail') ?? hModel.getObjectByName('tail_rotor') ?? null;
      }
      // Upgrade Player Character (pedestrians, officers & bike riders draw via GPU-skinned CharacterBodies!)
      const figure = playerFigure ? null : charAssets.cloneSkinned('player');
      if (figure && !playerLibraries.has('player')) playerLibraries.set('player', await inSteps(playerLibrarySteps(figure, charAssets.getAnimations('player')), rest));
      applyPlayerAvatar(0);
      // Spawn flock of 14 circling city pigeons & crows above Glass Heights & plazas!
      // v6.6.2: each kind baked into one instanced draw (a bird was 4–5 part draws: up to 25 in a low view).
      const birdFlocks = new Map<string, THREE.InstancedMesh | null>();
      const flockOf = (kind: 'crow' | 'pigeon'): THREE.InstancedMesh | null => {
        if (!birdFlocks.has(kind)) {
          const tpl = charAssets.clone(kind, { castShadow: false, receiveShadow: false });
          const inst = tpl ? bakeInstancedModel(tpl, 14, `ambient-${kind}s`) : null;
          if (inst) {
            // Culled on its bounds, refitted each frame round where the birds are (`ambientFlocks`).
            scene.add(inst);
            ambientFlocks.push(inst);
          }
          birdFlocks.set(kind, inst);
        }
        return birdFlocks.get(kind)!;
      };
      for (let i = 0; i < 14; i++) {
        const kind = i % 3 === 0 ? 'crow' : 'pigeon';
        const flock = flockOf(kind);
        let bird: THREE.Object3D | null = null;
        if (flock) {
          bird = new THREE.Object3D();
          ambientBirdSlots.push({ flock, slot: flock.count++ });
        } else {
          bird = charAssets.clone(kind, { castShadow: false, receiveShadow: false });
          if (!bird) continue;
          scene.add(bird);
          ambientBirdSlots.push(null);
        }
        bird.scale.setScalar(1.35);
        ambientBirds.push({
          mesh: bird,
          cx: startNode.x + ((i * 73) % 180) - 90,
          cz: startNode.z + ((i * 59) % 180) - 90,
          radius: 16 + (i % 5) * 8,
          alt: 11 + (i % 4) * 5.5,
          speed: (0.28 + (i % 4) * 0.08) * (i % 2 === 0 ? 1 : -1),
          phase: i * 0.9,
        });
      }
    }));
    const loadProps = () => timer.span('asset: props', (city.props ? upgradeCanopy(city.props, curbsideAssetBase, CURBSIDE_VERSION, currentMapId, detail || (useCoachwork && (!place.buildings.blocks || !isPhoneTier)), rest, isPhoneTier) : undefined)
      ?.then(async () => {
        // The ramp and kicker models replace the painted wedges (as in the original), once they're drawn.
        if (city.props?.hasGlbKind('ramp') || city.props?.hasGlbKind('kicker')) rampMesh.useGlbModels();
        // v6.6.0: what props.glb draws can now be knocked flying or snapped (the original's `look.props.loaded`).
        streetDamage.propsLoaded();
        if (city.props) {
          // Detailed near-camera Horrd CC0 street furniture (shared atlas: 1024 phone / 2048 desktop; ?furniture=old disables for A/B).
          if (urlParams.get('furniture') !== 'old') {
            const atlasSz = isPhoneTier ? '1024' : '2048';
            const q = `?v=${encodeURIComponent(CURBSIDE_VERSION)}`;
            await city.props.attachNearFurniture({
              glbUrl: `${curbsideAssetBase}street_furniture.glb${q}`,
              albedoUrl: `${curbsideAssetBase}street_furniture_albedo_${atlasSz}.jpg${q}`,
              normalUrl: `${curbsideAssetBase}street_furniture_normal_${atlasSz}.webp${q}`,
              ormUrl: `${curbsideAssetBase}street_furniture_orm_${atlasSz}.jpg${q}`,
              emissiveUrl: `${curbsideAssetBase}street_furniture_emissive_${atlasSz}.jpg${q}`,
              radius: isPhoneTier ? 28 : 38,
              once: true,
              ...(isPhoneTier ? { maxAtlasSize: 512 } : {}),
            }).catch((e) => console.warn('[Curbside] near street furniture skipped:', e));
          }
          canopyWind?.attach(city.props.glbGroup);
          if (place.weatheredLogs) {
            // Soften raw bright cut-log end caps (wood_end) on sawmill decks/piles so they don't blow out white in sunlight.
            city.props.glbGroup.traverse((o) => {
              const kind = o.userData?.propKind;
              if (kind !== 'log_deck' && kind !== 'log_pile') return;
              const col = (o as THREE.InstancedMesh).geometry?.getAttribute('color') as THREE.BufferAttribute | undefined;
              const pos = (o as THREE.InstancedMesh).geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
              if (!col || !pos) return;
              for (let i = 0; i < col.count; i++) {
                const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
                if (r > 0.55 && g > 0.35 && r - b > 0.25) {
                  const ring = 0.85 + 0.15 * Math.sin((pos.getY(i) * 14 + pos.getX(i) * 9) * 2.1);
                  col.setXYZ(i, r * 0.42 * ring, g * 0.34 * ring, b * 0.26 * ring);
                }
              }
              col.needsUpdate = true;
            });
          }
          if (useCoachwork) ownPieces = await makeOwnPieces(pipeline.tier, host.rest ? rest : nowAndThen(() => host.breathe()), !host.rest);
        }
      })
      .catch((e) => console.warn('[Curbside] props.glb load failed, keeping procedural props:', e)) ?? Promise.resolve());
    const loadWildlife = () => timer.span('asset: wildlife', wildlife.upgradeFromGlb(`${curbsideAssetBase}${WILDLIFE_GLB}?v=${CURBSIDE_VERSION}`));
    const loadWeapons = () => timer.span('asset: weapons', weapons.loadGlb(`${curbsideAssetBase}weapons.glb?v=${CURBSIDE_VERSION}`).catch((e) =>
      console.warn('[Curbside] weapons.glb load failed:', e),
    ));
    // The original's dressing models (boats, lighthouse, firehouse: `island/islandModels.ts`).
    const loadIsland = () => timer.span('asset: island models', visualParity.ready);
    const loadPickups = () => timer.span('asset: pickups', new GLTFLoader().loadAsync(`${curbsideAssetBase}pickups.glb?v=${CURBSIDE_VERSION}`).then((gltf) => {
      const byName = new Map<string, THREE.Object3D>();
      for (const c of gltf.scene.children) byName.set(c.name, c);
      // One mesh a crate, one material for them all (crate PBR detail over the parts' own colours).
      const crateMaterial = onePartMaterial('pickups', {
        map: urbanMetalMaps.map, roughnessMap: urbanMetalMaps.roughnessMap, bumpMap: urbanMetalMaps.bumpMap, bumpScale: 0.035,
        metalness: 0, side: THREE.DoubleSide,
      });
      const merged = new Map<string, THREE.Mesh | null>();
      for (const pk of pickups) {
        const name = PICKUP_GLB_NAMES[pk.kind];
        const tpl = byName.get(name);
        if (!tpl) continue;
        if (!merged.has(name)) {
          tpl.traverse((o) => { if ((o as THREE.Mesh).isMesh) ensureMeshBoxUvs((o as THREE.Mesh).geometry, 2.8); });
          merged.set(name, onePart(tpl, crateMaterial));
        }
        const crate = merged.get(name)?.clone();
        if (!crate) continue;
        crate.scale.setScalar(1.35);
        pk.fallback.visible = false;
        pk.group.add(crate);
      }
    }).catch((e) => console.warn('[Curbside] pickups.glb load failed:', e)));
    // v6.3.0: blown-up cars shed debris.glb's parts (door, hood, bumper, wheel, panels) in their paint.
    const loadDebris = () => timer.span('asset: debris', new GLTFLoader().loadAsync(`${curbsideAssetBase}debris.glb?v=${CURBSIDE_VERSION}`).then((gltf) => {
      if (!carDebris.setParts(gltf.scene)) console.warn('[Curbside] debris.glb is missing car parts: blasts throw chunks only.');
    }).catch((e) => console.warn('[Curbside] debris.glb load failed:', e)));
    if (isPhoneTier) {
      // On phone, decode/install models one after another so transient GLB + texture buffers never stack.
      await tilePack;
      await loadParkPack();
      await loadIsland();
      await loadVehicles();
      await loadProps();
      await loadChars();
      await loadFronts();
      await loadFracture();
      await loadWildlife();
      await loadWeapons();
      await loadPickups();
      await loadDebris();
    } else {
      await Promise.all([
        tilePack,
        loadParkPack(),
        loadFronts(),
        loadFracture(),
        loadVehicles(),
        loadChars(),
        loadProps(),
        loadWildlife(),
        loadWeapons(),
        loadIsland(),
        loadPickups(),
        loadDebris(),
      ]);
    }
    glbModelsLoaded = true;
  };
  const curbsideAssetsReady = bootThrough ? bootThrough.then(takeInAssets) : takeInAssets();

  const wearColour = new THREE.Color();
  /**
   * v6.3.0: per frame, the cars drawn one by one (the player's, police units) get their wear-shader input: wear,
   * bodywork damage, seed, charred (traffic batches write theirs per instance). And the sun and night the livery's
   * retroreflection reads.
   */
  function syncCarWear(): void {
    setCarLookLight(sky.lightDir, sky.night);
    if (sportWheels && ownCar.health >= ownCar.maxHealth) sportWheels.repair();
    if (playerCarInst) {
      wearColour.setHex(currentCarHex);
      const grime = surfaceFilm?.state;
      const wear = grime ? Math.min(1, ownWear + (1-ownWear)*(.21*grime.dirt+.32*grime.mud)) : ownWear;
      playerCarInst.wear.set(wear, bodyworkDamage(ownCar), wearSeed(wearColour.r, wearColour.b, ownWear), ownCar.wrecked ? 1 : 0);
    }
    for (const pol of policeUnits) {
      if (!pol.inst || !pol.group.visible) continue;
      const d = pol.phys.damage;
      wearColour.setHex(pol.boundHex || POLICE_PAINT_HEX);
      pol.inst.wear.set(pol.wear, bodyworkDamage(d), wearSeed(wearColour.r, wearColour.b, pol.wear), d.wrecked ? 1 : 0);
    }
  }

  // Task 37: solid collision boxes for closed-road jersey barriers (e.g. Northridge's closed north road).
  addBarrierSolids(collision, visualParity.barrierSolids);

  // A country map's forest (trunks, rocks, logs) and its farm / mill / junkyard props stop cars and people.
  for (let i = 0; i < visualParity.forestSolids.length; i++) {
    if (i % 256 === 255) await rest('solids');
    const f = visualParity.forestSolids[i];
    if (f.shape === 'circle') collision.addCircle(`forest-${i}`, f.x, f.z, f.r, 'tree', f.h);
    else collision.addOrientedBox(`forest-${i}`, f.x, f.z, f.hx * 2, f.hz * 2, f.heading, 'prop', f.h);
  }

  await rest('solids');
  // What grows here (`foliage/`): the map's plants and woods, and what the place plants besides.
  const foliage = place.foliage ? await inSteps(CurbsideFoliage.plant(custom ? editedFoliage(place.foliage) : place.foliage, { map: cityData, props: cityBuildData.props, graph: visualParity.island.graph, field: visualParity.island.field, forest: visualParity.island.forest, land: lift, own: visualParity.own }, pipeline.tier, { renderer: pipeline.renderer, reactGround, envMap: scene.environment }), rest) : null;
  if (foliage && lift) {
    // Past where trees are drawn as trees: plain crowns, the hills' own colour, and the lake's picture of them.
    visualParity.island.canopy?.paint(foliage.plants, place.foliage!.season);
    treesTo.value = foliage.reach;
    await rest('the woods from afar');
    const far = createFarWoods(foliage.plants, place.foliage!.season, FAR_CROWNS[pipeline.tier]);
    if (far) { scene.add(far.root ?? far.mesh); pipeline.instanceCuller?.follow(far); }
    await rest('the woods from afar');
  }
  if (foliage) {
    scene.add(foliage.group);
    for (const [i, f] of foliage.solids.entries()) {
      if (f.shape === 'circle') collision.addCircle(`plant-${i}`, f.x, f.z, f.r, 'tree', f.h);
      else collision.addOrientedBox(`plant-${i}`, f.x, f.z, f.hx * 2, f.hz * 2, f.heading, 'prop', f.h);
      if (i % 512 === 511) await rest('plants in the scene');
    }
  }

  // Task 37: 1:1 swimming in the sea & car sinking (`waterPhysics.ts`: original `src/systems/water.ts`).
  const waterQuery: WaterQuery | null = visualParity.waterAt && visualParity.shoreAt
    ? {
        wet: (x, z, y = 0) => visualParity.waterAt!(x, z, y) && !(waterside && pierHeight(waterside.piers, x, z)),
        shore: (x, z) => visualParity.shoreAt!(x, z),
      }
    : null;
  const playerSinkBody = { sim: playerPhys };
  const playerSinking = waterQuery
    ? new Sinking<typeof playerSinkBody>({ wet: (x, z, y = 0) => waterQuery.wet(x, z, y) && waterQuery.shore(x, z) < -2 })
    : null;
  /** Metres of water over the ground this moment, the waves on a beach included; a road through it is dry. */
  const depthAt = waterQuery
    ? (x: number, z: number): number => {
        const coast = waterQuery.shore(x, z);
        if (coast > WAVES_REACH || (coast < -0.8 ? !waterQuery.wet(x, z) : leftoverGraph.onRoad(x, z))) return 0;
        return waterDepth(x, z, coast, visualParity.sandAt?.(x, z) ?? -100, worldLight.time.value);
      }
    : null;
  /** The own car out of the sea again: where the map starts. */
  function salvageOwnCar(): void {
    const sp = cityData.places.spawn ?? { x: 0, z: 0 };
    playerSinking?.forget(playerSinkBody);
    resetCarMotion(playerPhys);
    playerPhys.x = sp.x;
    playerPhys.z = sp.z;
    car.position.set(sp.x, citySurfaceHeight(sp.x, sp.z), sp.z);
    car.resetInterpolation();
  }
  /** The own car in deep water, once a step, whether anybody still sits in it or not. How far down it is, m. */
  function sinkOwnCar(dt: number): number {
    if (!playerSinking) return 0;
    playerSinking.step([playerSinkBody], dt, {
      splash: () => { audio.playSound('splash', 0.75); },
      bail: () => {
        if (onFoot) return;
        toggleOnFoot();
        showToast(`The car is sinking. You are in the ${place.air.mist === 'mountain' ? 'water' : 'sea'}`);
      },
      gone: salvageOwnCar,
    });
    return playerSinking.depth(playerSinkBody);
  }
  const ownCarSinking = (): boolean => !!playerSinking?.sinking(playerSinkBody);
  let playerSwimming = false;
  let playerWading = false;
  let wasPlayerSwimming = false;

  /** The cars' effects frame (reused). */
  const carFxFrame: CarFxFrame = {
    dt: 0, time: 0, player: null, throttle: 0, handbrake: false, focusX: 0, focusZ: 0, view: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
    night: 0, wetness: 0, rain: 0, snow: 0, scale: 1, surfaceAt: null, lawnAt: null, wetAt: visualParity.waterAt,
    depthAt, washAt: waterQuery ? (x, z) => waterQuery.shore(x, z) < WAVES_REACH && !leftoverGraph.onRoad(x, z) : null,
  };
  /**
   * Phase 6 (`curbsidePhase6.ts`): the City's night steam and the bodies on the water (their foam in the island water,
   * their spray), through the shared particles: no draws of their own.
   */
  // (The original's vents replace the map builder's own road steam.)
  city.group.getObjectByName('city-steam-vents')?.removeFromParent();
  await rest('plants in the scene');
  const phase6 = new CurbsidePhase6World({ mapId: currentMapId, seed: cityData.seed || 1337, tier: pipeline.tier, scene, particles, waterAt: visualParity.waterAt,
    ...(depthAt && { depthAt }), floaters: visualParity.island.floaters,
    onSplash: (x, z, strength, kind) => audio.playSound('splash', 0, { x, z, gain: (kind === 'swimmer' ? 0.3 : 0.35) + 0.65 * strength, rate: kind === 'swimmer' ? 1.3 : 1.08 - 0.15 * strength }),
  });
  await rest('swimmers, wakes, things afloat');
  // Storm Rescue's sea (`StormSea` + `FoamField`) on every coastal/flat-lake Curbside map (0 extra draws on water maps).
  const seaLamps: CurbsideSeaLamp[] = [];
  for (let i = 0; i < farLamps.length; i += 2) {
    const lx = farLamps[i], lz = farLamps[i + 1];
    seaLamps.push({ x: lx, y: citySurfaceHeight(lx, lz) + 6.2, z: lz });
  }
  const curbsideSea: CurbsideSea | null = usesStormSea(currentMapId, cityData)
    ? await inSteps(CurbsideSea.build({
        mapId: currentMapId,
        map: cityData,
        graph: visualParity.island.graph,
        field: visualParity.island.field,
        tier: pipeline.tier,
        scene,
        foam: phase6.wakes?.field ?? null,
        feet: causewayPlan.feet,
        lamps: seaLamps,
        skyCloudSample: sky3d.mirroredClouds,
      }), rest)
    : null;
  // A lake among hills has no sea of its own, only its level: the whole map is worked out flat and lifted when drawn.
  const lake = !curbsideSea && lift ? lakeOf(cityData) : null;
  let lakeClock = 0;
  const seaField: SeaField | null = curbsideSea?.field ?? (lake ? {
    ...coastalSea({ shoreAt: await inSteps(lakeShoreSteps(lake), rest), time: () => lakeClock, chop: 0.02 }),
    get foam() { return phase6.wakes?.field ?? null; },
  } : null);
  /** Something hits the water there. */
  const splashAt = (x: number, z: number, strength: number, radius: number): void => {
    if (curbsideSea) curbsideSea.splash(x, z, strength, radius);
    else if (seaField && seaField.depthAt(x, z) > 0.05) seaField.foam?.patch({ x, z, radius, grow: radius * 1.15, life: 1.4, strength, churn: strength * 0.55 });
  };
  /** The view behind the boat the player steers, and whether it was in use the frame before. */
  const boatView = new BoatChase(camera, (x, z) => seaField?.heightAt(x, z) ?? 0, citySurfaceHeight);
  let boatViewOn = false;
  let crewDice = 7919;
  const crewRand = (): number => (crewDice = (crewDice * 48271) % 2147483647) / 2147483647;
  const causewaysFrame: CausewaysFrame = {
    dt: 0, time: 0, night: 0, storm: 0, eye: camera.position, far: 0, x: 0, z: 0, speed: 0, spray: null,
    splash: (x, z) => {
      curbsideSea?.splash(x, z, 0.85, 2.2);
      audio.playSound('splash', 0, { x, z, gain: 0.6, rate: 0.8 });
    },
  };
  /** Somebody who fishes off a bridge: one of the crowd, by the boats' dice, that drops nothing when they go. */
  const anglerBody = () => {
    const batch = characterBodies.batches.ped_slim, theirs = batch.rng;
    batch.rng = crewRand;
    const body = characterBodies.create('ped_slim', randomCrowdOutfit('ped_slim', crewRand));
    batch.rng = theirs;
    return body;
  };
  if (seaField) await inSteps(named('boats: their shapes', boatModelSteps()), rest);
  const harbour = seaField ? await inSteps(Harbour.steps({
    map: { piers }, ...(waterside?.solids && { solids: waterside.solids }), graph: visualParity.island.graph, sea: seaField, bounds: islandBounds(cityData, visualParity.island.graph),
    boats: planIslandLandmarks(cityData).filter((p) => p.kind.startsWith('boat_')), spawn: cityData.places.spawn ?? { x: 0, z: 0 },
    raised: raisedAt,
  }), rest) : null;
  // The boats on it (`curbsideBoats.ts`): moored ones to take, a little traffic, and the player at a helm.
  const boats: CurbsideBoats | null = seaField && harbour ? new CurbsideBoats({
    scene,
    harbour,
    saved: storySave.boats,
    traffic: pipeline.tier === 'phone' ? 3 : 4,
    range: pipeline.tier === 'phone' ? 160 : 420,
    shadows: pipeline.tier !== 'phone',
    seven: loadRescueSeven,
    record: { bestRace: () => storySave.raceTimes['sea-buoys'], rescued: () => storySave.seaRescued === true },
    news: (game, n) => {
      if (n.started) {
        radioAudio.playSting('go');
        showToast(game === 'race' ? 'Buoy race: round them all and back' : 'People in the water! Come alongside slowly, then bring them in');
      } else if (n.gate) audio.playChime(2);
      else if (n.picked) showToast(boats?.rescue?.waiting.length ? `${n.picked} aboard` : 'All aboard. Back to the yellow buoy');
      else if (n.end) {
        if (n.end.how === 'won') {
          if (game === 'race') storySave.raceTimes['sea-buoys'] = Math.min(storySave.raceTimes['sea-buoys'] ?? Infinity, Math.round(n.end.seconds * 1000));
          else storySave.seaRescued = true;
          earnCash(n.end.reward);
          audio.playChime(3);
          showToast(`${game === 'race' ? `Finished in ${n.end.seconds.toFixed(1)} s` : 'Everybody is ashore'} · $${n.end.reward}`);
        } else showToast(n.end.how === 'late' ? (game === 'race' ? 'Too slow. The race is over' : 'Too late. The coastguard has them') : game === 'race' ? 'You left the race' : 'The coastguard takes over');
      }
    },
    events: {
      slam: (b, speed, x, z) => {
        splashAt(x, z, Math.min(1, speed / 9), b.radius);
        if (b === boats?.aboard) {
          audio.playSound('splash', 0, { x, z, gain: Math.min(0.8, speed / 12), rate: 0.85 });
          if (!settings.reduceMotion) {
            curbsideCam.addTrauma(Math.min(0.35, speed * 0.03));
            boatView.shake(Math.min(0.55, speed * 0.055));
          }
          haptics.pulse(Math.min(1, speed / 12), 50);
        }
      },
      hit: (b, speed) => {
        carFx.crash(b.hull.position.x, b.hull.position.z, speed);
        if (b === boats?.aboard && !settings.reduceMotion) {
          curbsideCam.addTrauma(Math.min(0.55, speed * 0.05));
          boatView.shake(Math.min(0.9, 0.2 + speed * 0.08));
        }
      },
      turnedBack: (b, bridge) => { if (b === boats?.aboard) showToast(bridge ? 'The current under there is too strong. Turn back' : 'Nothing but open sea out there. Turn back'); },
      burning: (b) => { if (b === boats?.aboard) showToast(`The ${BOAT_NAMES[b.kind]} is on fire. Get off!`); },
      sinking: (b) => {
        if (b === boats?.aboard) leaveBoat();
        curbsideFx.blast('rocket', b.hull.position.x, seaField.heightAt(b.hull.position.x, b.hull.position.z), b.hull.position.z, 6);
        audio.playWeaponSfx('explosion', b.hull.position.x, b.hull.position.z);
      },
    },
    crowd: {
      hip: RIDE_HIP,
      make: (kind) => {
        // With dice of their own: how many boats one sees must not change the crowd ashore.
        const body = kind === 'police' ? 'cop' : 'ped_slim', batch = characterBodies.batches[body], theirs = batch.rng;
        batch.rng = crewRand;
        const m = characterBodies.create(body, kind === 'police'
          ? { shirt: COP_OUTFIT_HEX.shirt, pants: COP_OUTFIT_HEX.pants, shoes: COP_OUTFIT_HEX.shoes, hair: COP_OUTFIT_HEX.hair, skin: 0xe0ac84 }
          : randomCrowdOutfit('ped_slim', crewRand, !!place.life.beachwear));
        batch.rng = theirs;
        return m;
      },
      splash: (x, z) => splashAt(x, z, 0.6, 1),
    },
    thrown: (_, vx, vy, vz) => {
      if (!boarding || !playerModel) return;
      const to = boarding.throw(playerModel, vx, vy, vz), dry = dryAt(to.x, to.z);
      leaveBoat(false, dry ? null : to);
      if (!dry) return;
      // Onto the pier, or the sand: no water to break it.
      player.triggerRagdoll(new THREE.Vector3(vx, vy, vz).normalize(), Math.hypot(vx, vz));
    },
  }) : null;
  await rest('boats');
  const boatFrustum = new THREE.Frustum(), boatViewM = new THREE.Matrix4();
  const seaSpotOrigin = new THREE.Vector3();
  const seaSpotFwd = new THREE.Vector3();
  const seaSpotDir = new THREE.Vector3();
  const seaSpotColor = new THREE.Color(1.0, 0.9, 0.72);
  // Inexpensive visual flourishes (litter, shell casings, brake pools, exhaust, footstep splashes, steam, motes, lens drops, ped shadows).
  const flourishes = new CurbsideFlourishes({
    scene,
    tier: pipeline.tier,
    mapId: currentMapId,
    citySeed: cityData.seed || 1337,
    groundAt: citySurfaceHeight,
    waterAt: visualParity.waterAt,
  });
  await rest('flourishes');
  /** The braking car whose wash is being drawn, one after the other. */
  const brakingCar = [{ x: 0, z: 0, yaw: 0, brake: 0, rear: 0, halfWidth: 0, y: 0 }];
  function brakeGlow(g: Parameters<typeof flourishes.addBrakeGlows>[0], x: number, z: number, yaw: number, brake: number, archetype: string): void {
    if (brake <= 0.12) return;
    const [b] = brakingCar, d = carFx.dimsOf(archetype);
    b.x = x;
    b.z = z;
    b.yaw = yaw;
    b.brake = brake;
    b.rear = d.rear;
    b.halfWidth = d.halfWidth;
    b.y = citySurfaceHeight(x, z);
    flourishes.addBrakeGlows(g, GLOW.tailWash, brakingCar, weather.wetness, sky.night, GLOW.disc, simTime);
  }
  const pedShadowScratch: PedShadowInput[] = [];
  const pedShadowPool: { x: number; y: number; z: number; scale: number }[] = [];
  let pedShadowCount = 0;
  const shadeUnder = (x: number, y: number, z: number, scale: number): void => {
    const at = (pedShadowPool[pedShadowCount] ??= { x: 0, y: 0, z: 0, scale: 1 });
    at.x = x;
    at.y = y;
    at.z = z;
    at.scale = scale;
    pedShadowScratch[pedShadowCount++] = at;
  };
  // The midnight fireworks over downtown (`worldFx.ts`): streaks in the effects particles, flashes in the glows.
  const fireworks = new Fireworks({ firework: (x, y, z, r, gr, b) => curbsideFx.firework(x, y, z, r, gr, b) });
  // Planes and blimps passing over by day, as shadows on the island's ground and buildings (`ubCloudShade`),
  // on Northridge 40% of them water bombers (the original's WATER_BOMBERS; its engine drone isn't ported).
  const flyovers = new Flyovers(islandFlyer.value);
  if (place.life.bombers) flyovers.bombers = place.life.bombers;
  const halosOn = urlParams.get('halos') !== '0';
  const lampHalos = { air: 0, strength: 0, reach: 0, maxHalos: 0, compact: false };
  carFxFrame.extraGlows = (g, view) => {
    drawSearchlights(g, GLOW, searchlights, simTime, sky.night, 1, weather.rainIntensity, hasPower);
    fireworks.glows(g, GLOW, weather.wetness);
    city.signalGlows(g, camera.position.x, camera.position.z, pipeline.tier === 'phone' ? 95 : 160, sky.night);
    // Atmospheric Mie halos round street lamps in mist and rain (0 extra draws via GlowSprites; `?halos=0` off).
    if (halosOn) {
      const air = Math.max(weather.rainIntensity, worldLight.mist.value);
      const overheadNow = settings.cameraStyle === 'overhead' && !firstPerson && !observeMode && !inTitleView();
      const strength = lampHaloAmount(sky.night, weather.rainIntensity, worldLight.mist.value) * (overheadNow ? 0.5 : 1) * (1 - 0.85 * (powerGrid?.isBlackout ? 1 : 0));
      const small = pipeline.tier === 'phone';
      lampHalos.air = air;
      lampHalos.strength = strength;
      lampHalos.reach = small ? 65 : 115;
      lampHalos.maxHalos = small ? 28 : 64;
      lampHalos.compact = small;
      emitLampHalos(g, farLamps, camera.position, citySurfaceHeight, lampLit, lampHalos);
    }
    // Blackout details (0 extra draws via GlowSprites): pedestrian phone torches in dark blocks + dark crew van reflectors!
    if (sky.night > 0.35 && (powerGrid?.isBlackout || lastPowerCutRadius > 0)) {
      const fx = onFoot ? player.position.x : car.position.x;
      const fz = onFoot ? player.position.z : car.position.z;
      const reach2 = (pipeline.tier === 'phone' ? 58 : 85) ** 2;
      let shown = 0;
      const cap = pipeline.tier === 'phone' ? 14 : 28;
      for (let i = 0; i < crowd.pedestrians.length && shown < cap; i++) {
        const p = crowd.pedestrians[i];
        if (p.mode === 'down' || (p.id & 3) !== 0) continue;
        if ((p.x - fx) ** 2 + (p.z - fz) ** 2 > reach2 || hasPower(p.x, p.z)) continue;
        const gy = citySurfaceHeight(p.x, p.z);
        const tx = p.x + Math.sin(p.yaw) * 0.42;
        const tz = p.z + Math.cos(p.yaw) * 0.42;
        g.addFacing(tx, gy + 1.15, tz, p.yaw, 0.34, 0.34, 0.72 * sky.night, 0.84 * sky.night, 1.0 * sky.night, GLOW.disc, 'both');
        g.addFlat(tx + Math.sin(p.yaw) * 0.8, gy + 0.08, tz + Math.cos(p.yaw) * 0.8, p.yaw, 1.4, 1.8, 0.14 * sky.night, 0.16 * sky.night, 0.22 * sky.night, GLOW.disc);
        shown++;
      }
    }
    const dark = crewVan.car;
    if (dark?.lightsOut && !dark.away) {
      // No lights on it: its reflectors in the player's beams, and its brakes.
      const gy = citySurfaceHeight(dark.x, dark.z);
      const sx = Math.sin(dark.yaw), cz = Math.cos(dark.yaw);
      const rear = carFx.dimsOf(dark.archetype).rear + 0.02;
      const rearX = dark.x - sx * rear, rearZ = dark.z - cz * rear;
      const mine = headlights.slots.slots[0];
      const lit = mine.key === playerPhys
        ? evalHeadlightBeam(rearX, gy + 0.72, rearZ, -sx, 0, -cz, mine.x, mine.y, mine.z, mine.fx, mine.fy, mine.fz, mine.rx, mine.rz, mine.strength * mine.weight, mine.mode, mine.mask)
        : 0;
      const glint = Math.min(2.2, 0.12 + lit * 0.65 + (dark.braking ? 0.55 : 0));
      for (const side of [-0.72, 0.72]) {
        g.addFacing(rearX + cz * side, gy + 0.78, rearZ - sx * side, dark.yaw, 0.42 + glint * 0.12, 0.42 + glint * 0.12, 1.15 * glint, 0.05 * glint, 0.04 * glint, GLOW.disc, 'both');
      }
    }
    // Soft elongated red brake-light ground washes for every vehicle class (0 new draws via FlatGlows)
    if (!onFoot) brakeGlow(g, playerPhys.x, playerPhys.z, playerPhys.heading, carFx.lamps(playerPhys, ownCar.wrecked, true).brake, currentCarArch);
    for (let i = 0; i < traffic.agents.length; i++) {
      const a = traffic.agents[i];
      if (!a.away && a.sim && a.occupied && !a.parked) brakeGlow(g, a.x, a.z, a.yaw, carFx.lamps(a, a.wrecked, true).brake, a.archetype);
    }
    for (let i = 0; i < policeUnits.length; i++) {
      const pol = policeUnits[i];
      if (!pol.active) continue;
      const pSim = policeForce.slots[pol.slotIndex].phys;
      brakeGlow(g, pSim.x, pSim.z, pSim.heading, carFx.lamps(pSim, pol.husk, true).brake, pol.archetype);
    }
  };
  const sprayRgb = { r: 1, g: 1, b: 1 };
  /** A car near the view, if it is in the water: by its own size and wheels. */
  function floatCar(kind: string, id: number | null, s: VehicleState, archetype: string, focus: { x: number; z: number }, sunk = 0): void {
    if (Math.abs(s.x - focus.x) > 30 || Math.abs(s.z - focus.z) > 30 || s.airborne || s.y > 0.3) return;
    const d = carFx.dimsOf(archetype), w = WHEELS[archetype as VehicleArchetype] ?? WHEELS.sedan;
    phase6.addCar(id === null ? kind : kind + id, s.x, s.z, s.heading, s.vx, s.vz, d.front + d.rear, d.halfWidth * 2, w.rear, w.track, sunk);
  }
  function stepPhase6(dt: number): void {
    phase6.beginBodies();
    const focus = onFoot ? player.position : car.position;
    if (onFoot) phase6.addSwimmer('player', player.position.x, player.position.z, player.yaw, Math.abs(player.speed));
    floatCar('car', null, playerPhys, currentCarArch, focus, playerSinking ? playerSinking.depth(playerSinkBody) / SINK_DEPTH : 0);
    for (const a of traffic.agents) if (!a.away) floatCar('t', a.id, a.sim, a.archetype, focus);
    for (const pol of policeUnits) if (pol.active) floatCar('p', pol.slotIndex, policeForce.slots[pol.slotIndex].phys, pol.archetype, focus);
    // The see-through (tilt and chase views), and a forest's crowns between the overhead camera and the player.
    const lowView = firstPerson || hoodView;
    aimSeeThrough({
      on: !inPreview() && seeThroughOn({ angled: settings.cameraStyle === 'overhead' && curbsideCam.angled !== null, chase: settings.cameraStyle === 'chase', firstPerson: lowView }),
      alive: !ended, x: focus.x, z: focus.z, y: focus.y, driving: !onFoot, speed: Math.abs(car.speed), eye: camera.position,
      forest: (place.life.wild || foliage !== null) && settings.cameraStyle === 'overhead' && !lowView,
    });
    fireworks.update(dt, sky.hour, carFxView);
    flyovers.update(dt, sky.hour, focus.x, focus.z);
    phase6.frame({ dt, time: simTime, night: sky.night, tier: pipeline.tier, particleScale: loadSizesOf(pipeline.tier).fx, view: carFxView, focusX: focus.x, focusZ: focus.z, spray: sprayLight(sky.skyState.skyColor, sky.skyState.hemiIntensity, sky.skyState.lightColor, sky.skyState.lightIntensity, sprayRgb, sky.night), windX: ((localStorm?.sample.windX ?? 2.2) + (storm?.here.windX ?? 0)) * 0.5, windZ: ((localStorm?.sample.windZ ?? 0.8) + (storm?.here.windZ ?? 0)) * 0.5, bindWake: !pipeline.isWaiting });
  }
  const scatterPool: HeadlightScatterCone[] = [
    { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, range: 34, cosOuter: Math.cos(0.46), r: 1, g: 0.92, b: 0.76, strength: 0 },
    { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, range: 34, cosOuter: Math.cos(0.46), r: 1, g: 0.92, b: 0.76, strength: 0 },
  ];
  const scatterOut: HeadlightScatterCone[] = [];
  const EMPTY_SCATTER_CONES: readonly HeadlightScatterCone[] = [];
  const mirageCamFwd = new THREE.Vector3();
  const shining: HeadlightCar = { key: playerPhys, x: 0, y: 0, z: 0, front: 0, mask: 3, high: false, cool: 0, strength: 1 };
  /** What the cars' headlights light this frame (`carHeadlights.ts`): the player's and the nearest others'. */
  function stepHeadlights(dt: number): void {
    const focus = onFoot ? player.position : car.renderPosition;
    headlights.begin(focus.x, focus.z, sky.night);
    const c = shining;
    if (!onFoot && !ownCar.wrecked) {
      c.key = playerPhys;
      c.x = car.renderPosition.x;
      c.y = car.renderPosition.y;
      c.z = car.renderPosition.z;
      c.front = carFx.dimsOf(currentCarArch).front;
      c.mask = lampsWorking(ownCar.health, false, 0);
      c.high = headlights.high;
      c.cool = 0.45;
      c.strength = 1;
      headlights.player(c, car.group.quaternion);
    }
    if (sky.night > 0.01) {
      for (const a of traffic.agents) {
        if (a.away || a.wrecked || a.lightsOut || !a.occupied || a.parked) continue;
        if ((a.x - focus.x) ** 2 + (a.z - focus.z) ** 2 > 75 * 75) continue;
        c.key = a;
        c.x = a.x;
        c.y = citySurfaceHeight(a.x, a.z) + (a.loose ? a.sim.y : 0);
        c.z = a.z;
        c.front = carFx.dimsOf(a.archetype).front;
        c.mask = lampsWorking(a.damage.health, false, a.id);
        c.high = false;
        c.cool = (a.id & 3) === 0 ? 0.65 : 0.1;
        c.strength = 0.85;
        headlights.other(c, a.yaw, a.pitch ?? 0, a.roll ?? 0);
      }
      for (let u = 0; u < policeUnits.length; u++) {
        const pol = policeUnits[u];
        if (!pol.active || !pol.group.visible || pol.husk) continue;
        const { phys } = policeForce.slots[pol.slotIndex];
        c.key = phys;
        c.x = phys.x;
        c.y = citySurfaceHeight(phys.x, phys.z) + phys.y;
        c.z = phys.z;
        c.front = carFx.dimsOf(pol.archetype).front;
        c.mask = lampsWorking(phys.damage.health, phys.damage.wrecked, u + 1);
        c.high = pol.sirenOn;
        c.cool = 0.7;
        c.strength = 0.95;
        headlights.other(c, phys.heading);
      }
    }
    headlights.sees(sky.hemi, sky.sun);
    headlights.end(dt, { rain: weather.rainIntensity, fog: eventFog, dust: Math.min(1, Math.abs(car.speed) / 36) * 0.25 });
    if (headlights.neon && cityNeon) {
      headlights.neon.update(focus.x, focus.y, focus.z, dt, sky.night, neonPowerAt);
    }
    if (beamRainActive) {
      scatterOut.length = 0;
      if (beamRainLiveOn && sky.night > 0.02 && weather.rainIntensity > 0.02) {
        const cap = headlights.slots.slots.length;
        let playerIdx = -1;
        let nearestIdx = -1;
        let nearestD2 = Infinity;
        for (let i = 0; i < cap; i++) {
          const st = headlights.slots.slots[i];
          if (!st.key || st.strength * st.weight <= 0.02 || st.mask <= 0) continue;
          if (st.key === playerPhys) {
            playerIdx = i;
          } else {
            const dx = st.x - car.position.x;
            const dz = st.z - car.position.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < nearestD2) {
              nearestD2 = d2;
              nearestIdx = i;
            }
          }
        }
        const ordered = [playerIdx, nearestIdx].filter((k) => k >= 0);
        for (const k of ordered) {
          const st = headlights.slots.slots[k];
          const eff = st.strength * st.weight;
          const high = st.mode > 0.5;
          const cOut = scatterPool[scatterOut.length];
          cOut.x = st.x; cOut.y = st.y; cOut.z = st.z;
          cOut.dx = st.fx; cOut.dy = st.fy + (high ? 0.03 : -0.02); cOut.dz = st.fz;
          cOut.range = high ? 50 : 34;
          cOut.cosOuter = Math.cos(high ? 0.36 : 0.46);
          cOut.r = 1.0 - 0.14 * st.colorMix;
          cOut.g = 0.91 + 0.02 * st.colorMix;
          cOut.b = 0.74 + 0.26 * st.colorMix;
          cOut.strength = eff * (high ? 1.5 : 1.25);
          scatterOut.push(cOut);
        }
      }
      if (scatterOut.length > 0) {
        weather.setHeadlightCones(scatterOut, {
          gain: sky.night * Math.min(1, weather.rainIntensity * 1.35) * 1.85,
          fog: eventFog,
        });
      } else {
        weather.setHeadlightCones(EMPTY_SCATTER_CONES, { gain: 0 });
      }
    }
  }
  const surfaceUnder = curbsideGround ? (x: number, z: number) => curbsideGround.sampler(x, z, 0) : null;
  const trafficLamps = { brake: 0, head: 0 };
  // Traffic cars carry the bodies' poses and the render-side lamps (the original draws every car the same way).
  // Instanced traffic disables mesh-level frustum culling. On phones keep a
  // generous margin around each GLB (even a 12 m bus) for its lean and shadow.
  const vehicleView = new THREE.Frustum();
  const vehicleProjection = new THREE.Matrix4();
  const vehicleBounds = new THREE.Sphere(new THREE.Vector3(), 10);
  let cullTraffic = false;
  traffic.visualHooks = {
    visible(a, y) {
      if (!cullTraffic) return true;
      vehicleBounds.center.set(a.x, y + 1.4, a.z);
      return vehicleView.intersectsSphere(vehicleBounds);
    },
    pose: (a, o) => {
      if (!a.tipped) applyBodyPose(o, carFx.pose(a));
    },
    lamps: (a) => {
      const l = carFx.lamps(a, a.wrecked, a.occupied && !a.parked);
      trafficLamps.brake = l.brake;
      trafficLamps.head = l.on;
      return trafficLamps;
    },
  };

  /** A street lamp that shines: it has power, and stands. */
  const lampLit = (x: number, z: number): boolean => hasPower(x, z) && !streetDamage.poleFx?.lampDown(x, z);
  // Power factor for deferred neon lights (`?neonLight=1`): follows block-by-block `powerGrid` and event `setPowerCut`.
  const neonPowerAt = (x: number, z: number): number => {
    const grid = powerGrid ? powerGrid.powerValueAt(x, z) : 1;
    if (grid <= 0) return 0;
    if (lastPowerCutRadius > 0 && !hasPower(x, z)) return 0;
    return grid;
  };
  const boatGlare = (boat: object, at: THREE.Vector3, ahead: number | null): void => curbsideFx.flares.boat(boat, at, sky.night, ahead);
  /** The glare of this frame's lights on the lens (`lampFlares.ts`): the cars add theirs in `updateCarFx`, the sky its disc. */
  function offerLampFlares(seen: number): void {
    const { flares } = curbsideFx, night = sky.night;
    flares.land = landAt ?? null;
    carFx.flares = flares;
    flares.begin(camera.position, curbsideGrade.u0.value.x, seen, Math.max(weather.rainIntensity, eventFog * 0.6), settings.reduceMotion === true);
    if (seen <= 0) return;
    flares.street(farLamps, citySurfaceHeight, lampLit, night, weather.rainIntensity);
    boats?.eachLamp(camera.position, 160, boatGlare);
    if (heliGroup.visible) flares.helicopter(heliGroup, policeForce.heli, night);
  }
  /**
   * v6.4.0 (1:1 original `fx.update` → `DrivingFx.update` + `CarBatch.flush`'s lights): every car's body springs,
   * skid ribbons, smoke, dust, spray and lights this render frame, then each drawn car takes its body pose; the
   * player's engine and tyres follow their car. `dt` 0 while paused.
   */
  function updateCarFx(dt: number): void {
    carFx.begin();
    // The player's car (driven, or parked where they left it).
    const own = carFx.car();
    own.key = playerPhys;
    own.archetype = currentCarArch;
    own.sim = playerPhys;
    own.visible = (car.group.visible || hoodView) && !playerTipped;
    own.charred = ownCar.wrecked;
    own.wrecked = ownCar.wrecked;
    own.flat = ownCar.flat ?? 0;
    own.siren = false;
    own.signal = 0;
    own.hazards = false;
    own.alarmAge = -1;
    own.paint = currentCarHex;
    own.ground = citySurfaceHeight(playerPhys.x, playerPhys.z);
    own.driven = false;
    // v6.6.2: the player at the wheel keeps the lamps on (`lampsOn`).
    own.atWheel = !onFoot && !ownCar.wrecked;
    own.headlightMask = lampsWorking(ownCar.health, ownCar.wrecked, 0);
    stepHeadlights(dt);
    for (const pol of policeUnits) {
      if (!pol.group.visible) continue;
      const slot = policeForce.slots[pol.slotIndex];
      const c = carFx.car();
      c.key = slot.phys;
      c.archetype = pol.archetype;
      c.sim = slot.phys;
      c.visible = !slot.tipped;
      c.charred = slot.phys.damage.wrecked;
      c.wrecked = slot.phys.damage.wrecked;
      c.flat = slot.phys.damage.flat ?? 0;
      c.siren = pol.sirenOn && pol.active;
      c.signal = 0;
      c.hazards = false;
      c.alarmAge = -1;
      c.paint = pol.boundHex;
      c.ground = citySurfaceHeight(slot.phys.x, slot.phys.z);
      c.driven = pol.active;
    }
    for (const a of traffic.agents) {
      const c = carFx.car();
      c.key = a;
      c.archetype = (a.archetype in VEHICLE_SPECS ? a.archetype : 'sedan') as VehicleArchetype;
      c.sim = a.sim;
      c.visible = !a.away && !a.tipped;
      c.charred = a.wrecked;
      c.wrecked = a.wrecked;
      c.flat = a.damage.flat ?? 0;
      c.siren = !a.wrecked && !a.parked && (a.emergency || (a.isPolice && a.panicTimer > 0));
      c.signal = traffic.signalOf(a);
      c.hazards = a.hazards;
      c.alarmAge = a.alarmTimer > 0 ? 10 - a.alarmTimer : -1;
      c.paint = a.paintHex;
      c.ground = citySurfaceHeight(a.x, a.z);
      c.driven = a.occupied && !a.parked;
      c.lightsOut = !!a.lightsOut;
      c.headlightMask = lampsWorking(a.damage.health, a.wrecked, a.id);
    }
    const f = carFxFrame;
    f.dt = dt;
    f.time = simTime;
    f.player = onFoot ? null : playerPhys;
    f.throttle = autoDemo ? lastSnap.moveY : lastDriveThrottle;
    f.handbrake = !onFoot && lastSnap.handbrake;
    const focus = onFoot ? player.position : car.renderPosition;
    f.focusX = focus.x;
    f.focusZ = focus.z;
    f.view = carFxView;
    f.night = sky.night;
    f.wetness = weather.wetness;
    f.rain = weather.rainIntensity;
    f.snow = weather.snowCover;
    f.scale = loadSizesOf(pipeline.tier).fx;
    carFx.smokeAll = pipeline.tier !== 'phone' && pipeline.tier !== 'low';
    carFx.smokeRate = carFx.smokeAll ? 160 : 40;
    f.surfaceAt = surfaceUnder;
    f.sirens = sirenSlots;
    f.eye = camera.position;
    f.ownView = hoodView ? playerPhys : null;
    carFx.update(f);
    const lamps = carFx.lamps(playerPhys, ownCar.wrecked, !onFoot);
    if (surfaceFilm) {
      const { x, z } = playerPhys;
      surfaceFilm.update({
        dt, rain: f.rain, wetness: f.wetness, speed: car.speed,
        offroad: groundMud(surfaceUnder?.(x, z), (visualParity.sandAt?.(x, z) ?? -1) > 0 && !leftoverGraph.onRoad(x, z)),
        reduceMotion: !!settings.reduceMotion, steer: Math.abs(lastDriveSteer) > .08,
        suspension: !!sportDrive?.active, braking:lamps.brake, damage:bodyworkDamage(ownCar),
      }, car.group.visible && !hoodView && !ownCar.wrecked);
    }

    // The bodies' poses onto the cars drawn one by one (traffic takes theirs through its hooks).
    if ((car.group.visible || hoodView) && !playerTipped) {
      const base = carFx.pose(playerPhys);
      const pose = !onFoot ? driver.pose(base) : base;
      applyBodyPose(car.group, pose);
      if (sportDrive?.active && !hoodView) sportWheels?.update(pose);
    }
    else car.group.scale.set(1, 1, 1);
    // Front wheels: the stick's steer (1:1 original `-steer × 0.5`, the player's car only), brake lights from its motion.
    car.syncLooks(dt, sky.lightDir, sky.sunColor, sky.night, onFoot ? 0 : -(driver.active ? driver.steer : lastDriveSteer) * 0.5, lamps.brake, lamps.on);
    for (const pol of policeUnits) {
      if (!pol.group.visible) continue;
      const slot = policeForce.slots[pol.slotIndex];
      pol.group.position.copy(pol.pos);
      if (slot.tipped) {
        pol.group.position.y += TIPPED_LIFT;
        pol.group.rotation.set(0, pol.yaw, TIPPED_ROLL);
        pol.group.scale.set(1, 1, 1);
        continue;
      }
      pol.group.rotation.set(rampBodyPitch(slot.phys), pol.yaw, pol.roll);
      applyBodyPose(pol.group, carFx.pose(slot.phys));
    }
    cullTraffic = pipeline.tier === 'phone';
    if (cullTraffic) {
      camera.updateMatrixWorld();
      vehicleProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      vehicleView.setFromProjectionMatrix(vehicleProjection, camera.coordinateSystem);
    }
    traffic.refreshVisuals();

    // The player's engine, gearbox and tyres (1:1 original `GameAudio.updateCar`), on the loose ground's crunch.
    const driving = !onFoot && !ownCar.wrecked && !ended;
    carAudio.update(
      audio.context,
      audio.output,
      driving
        ? describeCarSound(carSound, playerPhys, { throttle: f.throttle, handbrake: f.handbrake }, currentCarArch, surfaceUnder ? crunchOf(surfaceUnder(playerPhys.x, playerPhys.z)) : 0)
        : null,
      dt,
    );
  }

  // ---- What the music follows (`radioAudio.ts`) ----
  radioAudio.lite = pipeline.tier === 'phone' || pipeline.tier === 'low';
  radioAudio.restoreDial(settings.station);
  radioAudio.localStation(currentMapId);
  /** No roof to keep the radio in. */
  const openTop: ReadonlySet<string> = new Set(['scooter', 'cop_bike', 'atv', 'snowmobile']);
  const signalAt = radioSignal(cityData as Parameters<typeof radioSignal>[0]);
  const inCar: NonNullable<MusicScene['car']> = { open: false, speed: 0, signal: 1 };
  const parkedCar: NonNullable<MusicScene['parked']> = { distance: 0, pan: 0 };
  const musicScene: MusicScene = { map: currentMapId, theme: place.air.score, hour: 12, night: 0, rain: 0, car: null, parked: null, race: false, job: null, afterHours: false };
  /** The last second counted out loud, 0 when nothing is running out. */
  let countedDown = 0;
  function sceneForMusic(): MusicScene {
    const m = musicScene;
    m.hour = sky.hour;
    m.night = sky.night;
    m.rain = localStorm ? 0.5 : weather.rainIntensity;
    inCar.open = openTop.has(currentCarArch);
    inCar.speed = vehicleSpeed(playerPhys);
    inCar.signal = signalAt(car.position.x, car.position.z);
    m.car = onFoot ? null : inCar;
    m.parked = onFoot && !ownCar.wrecked ? parkedCar : null;
    if (m.parked) {
      const dx = car.position.x - player.position.x, dz = car.position.z - player.position.z;
      parkedCar.distance = Math.hypot(dx, dz);
      // Which side it is on: along the camera's own right.
      const e = camera.matrixWorld.elements;
      parkedCar.pan = (dx * e[0] + dz * e[2]) / Math.max(4, parkedCar.distance);
    }
    const job = missionEngine.activeJob;
    m.race = streetRace.active || chaosRun.active || frenzyEngine.active !== null;
    m.job = job ? missionEngine.stepIdx / Math.max(1, job.steps.length) : null;
    m.event = events.intensity;
    m.afterHours = nightRun?.active === true;
    return m;
  }
  citySounds.onVoice = (seconds, scanner) => radioAudio.makeRoom(scanner ? 'scanner' : 'voice', seconds);
  audio.onBlast = (x, z) => {
    const at = onFoot ? player.position : car.position;
    radioAudio.makeRoom('blast', 0.35, 1 - Math.hypot((x ?? at.x) - at.x, (z ?? at.z) - at.z) / 160);
  };

  // ---- What the street sounds like this frame (`citySounds.ts`) ----
  const heardEngine = { hz: 0, load: 0, diesel: false, slide: 0, speed: 0 };
  const heardCars = new Refilled<PassingCar>(() => ({ id: 1, x: 0.5, z: 0.5, vx: 0.5, vz: 0.5, speed: 0.5, diesel: false }));
  const heardSirens = new Refilled<SirenSound>(() => ({ id: 1, x: 0.5, z: 0.5, vx: 0.5, vz: 0.5, kind: 'police' }));
  const heardAlarms = new Refilled(() => ({ id: 1, x: 0.5, z: 0.5 }));
  const heardFires = new Refilled(() => ({ id: 1, x: 0.5, z: 0.5 }));
  const hearAt = (list: Refilled<{ id: number; x: number; z: number }>, id: number, x: number, z: number): void => {
    const at = list.next();
    at.id = id;
    at.x = x;
    at.z = z;
  };
  const heardBoat = { x: 0.5, z: 0.5, vx: 0.5, vz: 0.5 };
  const heardHeli = { x: 0.5, y: 0.5, z: 0.5, vx: 0.5, vz: 0.5 };
  const heardDir = new THREE.Vector3();
  await rest('small effects');
  const soundsAround = new SoundsAround(currentMapId, cityData, leftoverGraph, { surface: surfaceUnder, sand: visualParity.sandAt, forest: visualParity.forestSolids });
  const heard: CityHeard = {
    dt: 0, x: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0, live: true, night: 0, rain: 0, gust: 0,
    shore: new WideSound([12, 32, 60], [0.16, 0.1, 0.05]), brook: new WideSound(), falls: new WideSound(), road: new WideSound(),
    place: soundsAround.place, footing: 'paved', trees: 0, crowd: null, bar: null, hearth: null,
    engine: null, walking: 0, sirens: heardSirens.list, cars: heardCars.list, alarms: heardAlarms.list, fires: heardFires.list, heli: null,
  };
  // Houses, sheds and cliffs muffle what is behind them.
  const { options: soundOptions } = audio.kit;
  let soundLines = 0;
  soundOptions.walls = {
    blocked: (ax, ay, az, bx, by, bz) => {
      soundLines++;
      return collision.blocks(ax, ay, az, bx, by, bz, SOUND_WALL_TAGS, SOUND_WALL_HEIGHT);
    },
  };
  const seaAt = (x: number, z: number): number => (waterQuery!.wet(x, z) ? 1 : 0);
  const hearBoat = (id: string, name: string, p: Readonly<THREE.Vector3>, v: Readonly<THREE.Vector3>, gain: number, rate: number): void => {
    heardBoat.x = p.x;
    heardBoat.z = p.z;
    heardBoat.vx = v.x;
    heardBoat.vz = v.z;
    audio.kit.loop(id, name, moving(heardBoat, gain, rate));
  };
  let tunnelIn = 0, tunnel = 0, loudestRoad = 0;
  function stepCitySounds(dt: number, live: boolean): void {
    if (!audio.isEnabled) return;
    citySounds.load((file) => `${curbsideAssetBase}${file}?v=${CURBSIDE_VERSION}`, placeFor(currentMapId).air.pack);
    carAudio.synthLevel = citySounds.recorded ? 0.3 : 1;
    const small = pipeline.tier === 'phone' || pipeline.tier === 'low';
    soundOptions.voices = small ? 16 : 24;
    soundOptions.loops = small ? 10 : 16;
    const at = onFoot ? player.position : car.position;
    camera.getWorldDirection(heardDir);
    // Looking straight down, "ahead" is the top of the screen.
    if (Math.hypot(heardDir.x, heardDir.z) < 0.3) heardDir.set(0, 1, 0).applyQuaternion(camera.quaternion);
    heard.dt = dt;
    heard.live = live;
    heard.x = at.x;
    heard.z = at.z;
    heard.dirX = heardDir.x;
    heard.dirZ = heardDir.z;
    // Left on the screen is left in the ear, in every view. It follows a turn a little late, so that a shaking or
    // swinging camera does not swing the sound; from above, "behind" is only the bottom of the screen.
    heard.ease = firstPerson ? 0.08 : 0.2;
    heard.behind = firstPerson ? 1 : settings.cameraStyle === 'overhead' ? 0 : 0.5;
    const hull = boats?.aboard?.hull;
    heard.vx = hull ? hull.velocity.x : onFoot ? Math.sin(player.yaw) * player.speed : playerPhys.vx;
    heard.vz = hull ? hull.velocity.z : onFoot ? Math.cos(player.yaw) * player.speed : playerPhys.vz;
    heard.night = sky.night;
    heard.rain = localStorm ? 0 : weather.rainIntensity;
    heard.gust = storm ? Math.hypot(storm.here.windX, storm.here.windZ) : 0;
    const m = carAudio.model;
    heard.engine = m && !m.cranking ? heardEngine : null;
    if (m) {
      heardEngine.hz = m.hz;
      heardEngine.load = m.load;
      heardEngine.diesel = isDiesel(currentCarArch);
      heardEngine.slide = playerPhys.airborne ? 0 : Math.abs(lateralSpeed(playerPhys));
      heardEngine.speed = vehicleSpeed(playerPhys);
    }
    heard.wading = phase6.wading;
    heard.paddling = playerWading || (onFoot && !!depthAt && depthAt(at.x, at.z) > 0.02);
    heard.walking = onFoot && !player.ragdoll && !playerSwimming && player.position.y < citySurfaceHeight(at.x, at.z) + 0.15 ? Math.abs(player.speed) : 0;
    if (waterQuery) heard.shore.look(audio.kit.ear, seaAt, audio.kit.plain ? null : soundOptions.walls!, 1);
    heardCars.clear();
    heardSirens.clear();
    heardAlarms.clear();
    heardFires.clear();
    for (const a of traffic.agents) {
      if (a.away || Math.abs(a.x - at.x) > 260 || Math.abs(a.z - at.z) > 260) continue;
      if (!a.wrecked && !a.parked && (a.emergency || (a.isPolice && a.panicTimer > 0))) {
        const s = heardSirens.next();
        s.id = a.id;
        s.x = a.x;
        s.z = a.z;
        s.vx = Math.sin(a.yaw) * a.speed;
        s.vz = Math.cos(a.yaw) * a.speed;
        s.kind = a.archetype === 'firetruck' ? 'fire' : a.archetype === 'ambulance' ? 'ambulance' : 'police';
      }
      if (Math.abs(a.x - at.x) > ROAD_REACH || Math.abs(a.z - at.z) > ROAD_REACH) continue;
      if (a.alarmTimer > 0 && !a.wrecked) hearAt(heardAlarms, a.id, a.x, a.z);
      if (a.damage.burning) hearAt(heardFires, a.id, a.x, a.z);
      if (a.parked || a.wrecked || !a.occupied) continue;
      const c = heardCars.next();
      c.id = a.id;
      c.x = a.x;
      c.z = a.z;
      c.vx = Math.sin(a.yaw) * a.speed;
      c.vz = Math.cos(a.yaw) * a.speed;
      c.speed = Math.abs(a.speed);
      c.diesel = isDiesel(a.archetype);
    }
    for (const pol of policeUnits) {
      if (!pol.active || !pol.sirenOn) continue;
      const s = heardSirens.next();
      // (The traffic's own count up from nothing.)
      s.id = -1 - pol.slotIndex;
      s.x = pol.pos.x;
      s.z = pol.pos.z;
      s.vx = pol.phys.vx;
      s.vz = pol.phys.vz;
      s.kind = wantedDirector.stars >= 3 && pol.slotIndex % 2 === 1 ? 'yelp' : 'police';
    }
    if (ownCar.burning) hearAt(heardFires, -1, car.position.x, car.position.z);
    // The nearest cars each on their own, the rest together from the side they are on.
    const near = pipeline.tier === 'phone' ? 3 : 5, cars = nearestFirst(heardCars.list, at.x, at.z, near);
    roadOf(heard.road, audio.kit.ear, cars, near);
    loudestRoad = Math.max(loudestRoad, heard.road.level);
    if (cars.length > near) cars.length = near;
    nearest(heardSirens.list, at.x, at.z, 3);
    nearest(heardAlarms.list, at.x, at.z, 1);
    nearest(heardFires.list, at.x, at.z, 2);
    // (Down in the road with its rotor stopped, it is silent.)
    heard.heli = heliGroup.visible && (policeForce.heli.active || (eventHeli?.rotor ?? 0) > 1) ? heardHeli : null;
    heardHeli.x = heliGroup.position.x;
    heardHeli.y = heliGroup.position.y;
    heardHeli.z = heliGroup.position.z;
    heardHeli.vx = policeForce.heli.active ? policeForce.heli.vx : 0;
    heardHeli.vz = policeForce.heli.active ? policeForce.heli.vz : 0;
    soundsAround.update(heard, dt, crowd.pedestrians, sky.hour);
    if ((tunnelIn -= dt) <= 0) {
      tunnelIn = 0.25;
      tunnel = 1 - signalAt(at.x, at.z);
    }
    // Houses close on both sides give the street a little echo; a tunnel has walls of its own (`soundDesks.ts`).
    audio.kit.space?.room(0.2 * audio.kit.space.enclosed * (1 - tunnel));
    audio.tunnel.step(dt, tunnel, audio.context, audio.output, pipeline.tier === 'phone' || pipeline.tier === 'low');
    citySounds.frame(heard);
    for (const sc of livingCity.activeScenes) {
      if (live && sc.kind === 'fire_call' && sc.phase === 'onsite') audio.kit.loop('hose', 'hose', spot(sc.x, sc.z));
    }
  }

  // ---- Realism Atmosphere Layer: Grounded Car Contact Shadows, Night Streetlamp Light Pools & Ambient Birds!
  interface AmbientBird { mesh: THREE.Object3D; cx: number; cz: number; radius: number; alt: number; speed: number; phase: number; }
  const ambientBirds: AmbientBird[] = [];
  /** Each ambient bird's instance in its kind's baked flock (`bakeInstancedModel`), or null when drawn as its own model. */
  const ambientBirdSlots: ({ flock: THREE.InstancedMesh; slot: number } | null)[] = [];
  const ambientFlocks: THREE.InstancedMesh[] = [];

  const initialLampColor = worldLight.lampColor.value.clone();
  // Warm white LED spill. Keep the same tint on the wet road, bodywork and pedestrians.
  const streetLamp = new THREE.Color(0xffdeaf).multiplyScalar(0.78);
  await rest('the sounds around');
  const contactShadowTex = createContactShadowTexture(64);
  const contactShadowGeo = new THREE.PlaneGeometry(2.55, 5.15);
  contactShadowGeo.rotateX(-Math.PI * 0.5);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.62,
    fog: false,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const totalShadowCars = 1 + policeUnits.length + traffic.agents.length;
  const carShadowMesh = new THREE.InstancedMesh(contactShadowGeo, contactShadowMat, totalShadowCars);
  carShadowMesh.frustumCulled = false;
  carShadowMesh.renderOrder = 0.55;
  carShadowMesh.name = 'car-shadows';
  scene.add(carShadowMesh);

  // v6.5.0: the lamps' light pools are the analytic lamp table now (`useLampField`), on walls and cars too.
  // Transparent ground decals & FX skip the depth/normal pre-pass and the volumetrics (they are drawn in the main pass).
  pipeline.hideFromPrePass(
    carShadowMesh,
    characterBodies.contactShadows.mesh,
    decals.mesh,
    weather.rainMesh,
    weather.snowMesh,
    ...particles.meshes,
    ...(sprayParticles?.meshes ?? []),
  );

  await rest('shadows under cars');
  // Glowing Delivery / Drop-Off Beacon Column
  const beaconGroup = new THREE.Group();
  beaconGroup.name = 'delivery-beacon';
  const beaconRingMat = arcadeNeon(0xff4fd8, 0xff4fd8, 3.2);
  const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.16, 10, 32), beaconRingMat);
  beaconRing.rotation.x = Math.PI * 0.5;
  beaconRing.position.y = 0.22;
  const beaconBeamMat = new THREE.MeshBasicNodeMaterial({
    color: 0xff4fd8, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  beaconBeamMat.opacityNode = uv().y.oneMinus().pow(2.2).mul(0.24);
  const beaconBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.5, 14, 16, 1, true), beaconBeamMat);
  beaconBeam.position.y = 7;
  beaconGroup.add(beaconRing, beaconBeam);
  scene.add(beaconGroup);

  let objectivePos = new THREE.Vector3();
  let markerColour = tokenColours();
  // (Styles count for nothing in a page that waits: `standbyPage.ts`.)
  host.whenLive(() => (markerColour = tokenColours()));
  let routeTimer = 0;

  /** To a place of a job, a fare or a call. A race on the way keeps the marker: `routeBack` finds this again after it. */
  function routeMission(target: { x: number; z: number } | null): void {
    if (target && !streetRace.active) showMarker(target);
  }
  function showMarker(target: { x: number; z: number }): void {
    objectivePos.set(target.x, 0, target.z);
    beaconGroup.position.copy(objectivePos);
    routeTimer = 0;
  }
  /** The road there is a passenger's (`events`), not a delivery's. */
  let eventRoute = false;
  /** Where the route went before, and where `events` sent it instead. */
  const routeWas = { x: 0, z: 0 }, routeLent = { x: 0, z: 0 };
  let cred = 0;
  let deliveries = 0;
  let heat = 0;
  let evadeTimer = 0;
  let bustProgress = 0;
  /**
   * v6.3.0: the player's car's damage (its own, not the player's: in a car, hits land here), the 1:1 original
   * `DamageState` (`playerPhys.damage`): smoke at 60%, fire at 20% for good (4.44 s to bail out), then the blast.
   */
  const ownCar: DamageState = playerPhys.damage;
  /** Seconds since the player's car blew up (its wreck burns out and smoulders). */
  let ownWreckAge = 0;
  /** Their car was already on fire when they got out (original `Player.leftBurning`): its blast is still their own car going up. */
  let ownLeftBurning = false;
  /** The player's car's look: age and grime (rolled per car, `carWear`). */
  let ownWear = 0;
  /** Player cars rolled so far (their own run of the original's wear roll). */
  let ownWearRolls = 1000;
  /**
   * v6.2.1: the player's own health and armour (1:1 original `game/player.ts`: `src/combat/playerHealth.ts`). On
   * foot every hit lands here; in a car only the car blowing up under them does (`explodeOwnCar`). 0 is WASTED.
   */
  const playerHealth = new PlayerHealth({ onDied: () => triggerEndRun('WASTED'), onHurt: (e) => hurtVignette.flash(e.amount) });
  /** 6.7.2: BUSTED's hold (pulled out of the car, cuffed 3.5 s) and where each life ends up (`lifeRespawn.ts`). */
  const life = new CurbsideLife(curbsideLifeSpawns(cityData.places));
  /** Hurt the player (armour first); nothing lands once the run has ended. */
  function hurtPlayer(amount: number): void {
    if (!ended) playerHealth.hurt(amount);
  }
  /** This life's max health (original `applyUpgrades`): 100, + TOUGH SKIN (shop), + 15 per TOUGH perk rank. */
  function playerMaxHealth(): number {
    return MAX_HEALTH + (ownedUpgrades.has('armour') ? TOUGH_SKIN_HEALTH : 0) + PER_RANK.tough * (save.data.perks?.tough ?? 0);
  }
  /** A new life (the first, or a respawn): full max health, then KEVLAR's armour (25 per rank; none without it). */
  function startPlayerLife(): void {
    playerHealth.maxHealth = playerMaxHealth();
    playerHealth.respawn();
    playerHealth.addArmour(PER_RANK.vest * (save.data.perks?.vest ?? 0));
  }
  startPlayerLife();
  /** The player's car back to full health, no fire, whole tyres (a respawn, the Auto Demo), its scorch painted over. */
  function mendOwnCar(): void {
    const wasWreck = ownCar.wrecked;
    resetDamage(ownCar);
    ownWreckAge = 0;
    ownLeftBurning = false;
    if (wasWreck && !playerCarInst) car.setPaintColor(currentCarHex, 0.86);
  }
  /**
   * The player's nitro tank (v6.1.0, 1:1 original `game/nitro.ts`): starts half full, fills only by driving with style
   * (drifting, near misses, stunts) and from Fresnel's ⚡ nitro pickups; no passive recharge.
   */
  const nitro = new Nitro();
  /** The original's near-miss check (traffic and police the player's car shaves past at speed). */
  const nearMisses = new NearMissTracker<object>();
  /** Stunt scoring for the player's car (1:1 `StuntTracker`). */
  const stunts = new StuntTracker();
  /** Original `townNews`: a stunt worth this many points gets talked about. */
  const TALKED_ABOUT_STUNT = 2000;
  /** The player's car's landing speed this step (0: none), for the damage and effects after every car has moved. */
  let playerLanded = 0;
  /** No pedals: the player's empty car coasting (got out mid-air). */
  const NO_PEDALS = { throttle: 0, steer: 0, handbrake: false } as const;
  let sprayTimer = 0;
  let paintIdx = 3;
  let onFoot = false;
  // The session starts in the car, but `CurbsideInput` starts in the 'foot' context: without this, Space was both the
  // handbrake and fire/punch until the first exit and re-entry.
  controls.setDriving(!onFoot);
  let simTime = 0;
  let hitCooldown = 0;
  let ended = false;
  let lastDistrictId = '';
  let radioIdx = 0;

  function credMultiplier(): number {
    return 1 + (save.peek().perks?.hustler ?? 0) * 0.25;
  }

  function pickNextObjective(): void {
    const cur = car.position;
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < realRoadNodes.length; i++) {
      const n = realRoadNodes[i];
      const d = Math.hypot(n.x - cur.x, n.z - cur.z);
      if (d > 65 && d < 185) {
        const score = d + ((i * 37 + deliveries * 53) % 75);
        if (score > bestScore) { bestScore = score; bestIdx = i; }
      }
    }
    const n = realRoadNodes[bestIdx];
    objectivePos.set(n.x, 0, n.z);
    beaconGroup.position.set(n.x, 0, n.z);
  }
  pickNextObjective();

  await rest("the player's life");
  const camRig = new GameCameraRig(camera, citySurfaceHeight);
  function shakeCamera(amount: number) {
    if (settings.reduceMotion) return;
    camRig.addShake(amount);
    curbsideCam.addTrauma(amount * 0.6);
  }
  const chaseFeel: ChaseFeel = { surge: 1, speed: 1, lean: 1, shake: 1 };
  camRig.yaw = start.heading + Math.PI;
  camRig.pitch = 0.24;
  camRig.distance = 10.2;
  car.yaw = start.heading;
  playerPhys.heading = start.heading;
  const curbsideCam = new CurbsideCameraRig(camera);
  /**
   * v6.6.1: first-person look input (pointer-locked mouse, touch drags on the look half, the right stick). 6.7.2: the
   * chase / third-person view orbits on it too, and a drag on the bare screen between the touch controls counts.
   */
  const fpLook = new FirstPersonLook(pipeline.renderer.domElement, () => document.querySelector('.aim-zone'), () => pad.layer);
  fpLook.attach();
  // Double-tap on the right half snaps the third-person camera cleanly behind the player/car with a subtle haptic tick.
  fpLook.onDoubleTap = () => {
    if (firstPerson || settings.cameraStyle === 'overhead') return;
    camRig.yaw = (onFoot ? player.renderYaw : car.renderYaw) + Math.PI;
    camRig.pitch = 0.24;
    fpLookState.yaw = camRig.yaw;
    fpLookState.pitch = camRig.pitch;
    fpLookState.idle = 99;
    haptics.pulse(0.18, 22);
  };
  function applyLookSettings(): void {
    fpLook.sensitivity = settings.lookSensitivity ?? 1;
    fpLook.invertY = settings.invertY === true;
    fpLook.leftHanded = settings.leftHanded;
  }
  applyLookSettings();
  /** 6.6.2 Settings → Handling, live: the keys' / stick's steer shaping, the player's grip, the cameras' follow. */
  const playerHandling = handlingTuning(sanitizeHandling(settings.handling));
  function applyHandlingSettings(): void {
    const h = sanitizeHandling(settings.handling);
    handlingTuning(h, playerHandling);
    driver.mode = driveMode(settings.driving);
    controls.steerShaping = drivingShaping(h, driver.mode);
    camRig.chaseFollowRate = chaseRate(driver.mode);
    camRig.chaseFollowStiffness = h.cameraFollow;
    curbsideCam.followRate = CURBSIDE_FOLLOW_RATE * h.cameraFollow;
  }
  applyHandlingSettings();
  const fpLookState: LookState = { yaw: 0, pitch: 0, idle: 0 };
  const fpLookDelta = { x: 0, y: 0 };

  await rest('cameras');
  // The unexpected and the everyday (docs/curbside-events.md).
  let eventFog = 0;
  let eventHeli: { x: number; y: number; z: number; yaw: number; pitch: number; bank: number; rotor: number } | null = null;
  const eventMoment = { weekday: 0, raining: 0, lightning: 0, radio: false, held: false };
  const midnight = new Midnight(clock.hour);
  /** Midnight. A clock put back by hand, or on arrival from another map, is not a day gone by. */
  const countDay = (): void => {
    if (midnight.passed(clock.hour)) save.save({ day: ++citizenRoster.day });
  };
  /** At a job, a race or side work other than Lights Out. */
  const elsewhereOnDuty = (): boolean => missionEngine.activeJob !== null || streetRace.active || sideJobs.taxiActive || sideJobs.serviceRole !== 'none' || chaosRun.active || frenzyEngine.active !== null;
  const onDuty = (): boolean => lightsOut?.active === true || elsewhereOnDuty();
  const eventAreaAt = (x: number, z: number): string => areaTitle(city.areaMap.lookup(x, z).name || currentMapMeta.name);
  /** Animals an event has now. */
  const eventBeasts = new Set<(typeof wildlife.animals)[number]>();
  const eventModels = await inSteps(eventModelSteps(), rest);
  const events = new CurbsideEvents({
    scene,
    models: eventModels,
    life: place.life,
    seed: ((cityData.seed || 1337) ^ Number(urlParams.get('seed') ?? Date.now())) >>> 0,
    phone: isPhoneTier,
    shops: shopsOf(
      citizenRoster.places,
      ((cityData as unknown as { lots?: { x: number; z: number; rot?: number; w?: number; d?: number }[] }).lots) ?? [],
      (x, z) => { const n = graph.nearestLane(x, z, 40); return n && graph.lanePosition(n.edge, n.t, 0); },
      (x, z) => collision.resolveCircle(x, z, 0.45),
    ),
    hooks: {
      toast: (text) => showToast(text),
      scanner: (text) => {
        hud.scanner(text);
        wantedDirector.lastScannerLine = text;
        wantedDirector.scannerTimer = 7;
        radioAudio.playScannerPip();
      },
      say: (who, text, seconds) => showDialogue(who, text, seconds),
      sting: (name) => radioAudio.playSting(name),
      // Watched from the air (Observe), it is the camera that is there: the player neither gains nor loses by it.
      pay: (amount, reason) => { if (!observeMode) earnCash(amount, reason); },
      heat: (stars, reason) => { if (!observeMode) addHeat(stars, false, reason); },
      hurt: (amount) => { if (observeMode) return; if (onFoot) hurtPlayer(amount); else applyCarDamage(ownCar, amount); },
      drag: (share) => {
        if (observeMode) return;
        const k = Math.pow(Math.max(0.02, share), 1 / 60);
        playerPhys.vx *= k;
        playerPhys.vz *= k;
        car.speed *= k;
      },
      shake: shakeCamera,
      sound: (name, x, z, gain, rate) => { audio.kit.play(name, spot(x, z, gain, rate)); },
      loop: (key, name, x, z, gain, rate) => { audio.kit.loop(key, name, spot(x, z, gain, rate)); },
      blast: (size, x, z) => {
        curbsideFx.blast(size === 'car' ? 'rocket' : size, x, citySurfaceHeight(x, z), z, size === 'grenade' ? 5 : 9);
        curbsideSea?.splash(x, z, size === 'grenade' ? 0.85 : 1.0, size === 'grenade' ? 1.6 : 2.5);
        audio.playWeaponSfx('explosion', x, z);
        weapons.blastPeople(x, z, size, false);
        pedAi?.emit('explosion', x, z, { isPlayerSource: false });
        vehicleBlast(size, x, z, false, null);
        livingCity.services.report(x, z);
        makeNoise('blast', x, z, false);
      },
      sparks: (x, y, z, scale) => curbsideFx.sparks(x, y, z, scale),
      firework: (x, y, z, red, green, blue) => curbsideFx.firework(x, y, z, red, green, blue),
      solid: (id, at) => {
        collision.remove(id);
        if (at) collision.addOrientedBox(id, at.x, at.z, at.w, at.l, at.yaw, 'prop', at.h);
      },
      guide: (to) => {
        if (to) {
          if (!eventRoute) { routeWas.x = objectivePos.x; routeWas.z = objectivePos.z; }
          eventRoute = true;
          routeMission(to);
          routeLent.x = to.x;
          routeLent.z = to.z;
          return;
        }
        eventRoute = false;
        // A job, a fare or a race begun meanwhile has already sent it somewhere of its own.
        if (objectivePos.x === routeLent.x && objectivePos.z === routeLent.z) routeMission(routeWas);
      },
      power: (x, z, r) => {
        if (r > 0 && lastPowerCutRadius === 0) {
          radioAudio.playTransformerBang();
          blastFlashes.flash(x, z);
        }
        lastPowerCutRadius = r;
        setPowerCut(x, z, r);
      },
      fog: (amount) => { eventFog = amount; },
      heli: (at) => { eventHeli = at; },
      heliFree: () => !policeForce.heli.active,
      shark: (at) => { if (livingCity.sharkSystem) livingCity.sharkSystem.lead = at; },
      hasShark: () => livingCity.sharkSystem !== null,
      beast: (kind, x, z, back) => {
        if (back) { eventBeasts.delete(back); return null; }
        const a = wildlife.animals.find((w) => w.kind === kind && w.mode !== 'down' && !eventBeasts.has(w));
        if (!a) return null;
        eventBeasts.add(a);
        a.x = x;
        a.z = z;
        return a;
      },
      gossip: (lines, x, z) => townNews.report(lines, x, z),
      remember: (p, delta) => {
        if (p.citizenId < 0 || observeMode) return;
        citizenMemory.note(p.citizenId, delta, delta < 0 ? F_WITNESS : F_TIPPED, sky.hour, Math.abs(delta) >= 20);
        if (delta >= 30 && p.mode === 'walk') barkSystem.say(p.id, p.citizenId, 'fond', sky.hour, nextCrowdRand, true);
      },
      areaAt: eventAreaAt,
      busy: onDuty,
    },
  });
  pipeline.registerPrewarm(...events.props.meshes);
  pipeline.hideFromPrePass(...events.props.clear);
  await rest('events');
  /** Something loud at (x, z): events, birds, dogs and the herds hear it. */
  function makeNoise(kind: NoiseKind, x: number, z: number, byPlayer: boolean): void {
    events.noise(kind, x, z, byPlayer);
    if (kind === 'blast') dogPack.scareFromGunshot(x, z);
    wildlife.scareFromGunshot(x, z, kind === 'blast' ? 130 : kind === 'shot' ? 75 : 36);
  }
  const observeSandbox = new ObserveSandbox({
    getHour: () => clock.hour,
    setHour: (h) => {
      clock.set(h);
      sky.hour = clock.hour;
      timeBtn.textContent = h >= 20 || h < 6 ? 'Night Neon' : h >= 16 ? 'Sunset' : 'Day';
    },
    getDayCycle: () => settings.dayCycle,
    setDayCycle: (on) => applyCurbsideSettingsPatch({ dayCycle: on }),
    setWeather: (mode) => {
      curbsideWeather.force(mode, true);
      weatherBtn.textContent = mode[0].toUpperCase() + mode.slice(1);
    },
    setWanted: (stars) => {
      const pos = onFoot ? player.position : car.position;
      wantedDirector.setHeatDirect(stars, pos.x, pos.z);
      heat = wantedDirector.heat;
      syncScoreHud();
    },
    getWanted: () => wantedDirector.stars,
    teleportTargets: () => {
      const p = onFoot ? player.position : car.position;
      const out = [
        { label: 'Player', x: p.x - 10, y: Math.max(8, p.y + 8), z: p.z + 14 },
        { label: 'Downtown', x: 0, y: 34, z: 48 },
      ];
      if (parkWaterPlan.fountains.length > 0) {
        const f = parkWaterPlan.fountains[0];
        out.push({ label: 'Park / Trees', x: f.x - 18, y: 12, z: f.z + 22 });
      }
      out.push({ label: 'High Overview', x: p.x + 85, y: 68, z: p.z + 95 });
      return out;
    },
    onScenario: (id, aim) => {
      if (id === 'blast') {
        const gy = citySurfaceHeight(aim.x, aim.z);
        curbsideFx.carExplosion(aim.x, gy, aim.z, 0xe84824, 0);
        streetDamage.blast('rocket', aim.x, aim.z);
        window.setTimeout(() => {
          curbsideFx.blast('grenade', aim.x + 7, citySurfaceHeight(aim.x + 7, aim.z + 3), aim.z + 3, 6);
        }, 320);
        window.setTimeout(() => {
          curbsideFx.blast('rocket', aim.x - 6, citySurfaceHeight(aim.x - 6, aim.z - 5), aim.z - 5, 8);
        }, 680);
        showToast('Blast chain');
      } else if (id === 'chase') {
        wantedDirector.setHeatDirect(4, aim.x, aim.z);
        heat = wantedDirector.heat;
        syncScoreHud();
        showToast('Four-star chase');
      } else if (id === 'firefight') {
        pedAi?.emit('gunshot', aim.x, aim.z, { isPlayerSource: true });
        curbsideFx.sparks(aim.x, 1.4, aim.z, 1.2, aim.fx, aim.fz);
        wantedDirector.setHeatDirect(2, aim.x, aim.z);
        heat = wantedDirector.heat;
        syncScoreHud();
        showToast('Firefight');
      } else if (id === 'fireworks') {
        const baseY = 26;
        for (let i = 0; i < 5; i++) {
          window.setTimeout(() => {
            const ox = aim.x + (i - 2) * 14;
            const oz = aim.z + ((i % 2) * 2 - 1) * 8;
            curbsideFx.firework(ox, baseY + (i % 3) * 6, oz, 1.0, 0.35 + (i % 3) * 0.25, 0.4 + ((i + 1) % 3) * 0.3);
          }, i * 240);
        }
        showToast('Fireworks');
      } else if (id === 'rainyDusk') {
        clock.set(18.75);
        sky.hour = clock.hour;
        curbsideWeather.force('storm', true);
        weatherBtn.textContent = 'Storm';
        timeBtn.textContent = 'Sunset';
        showToast('Rain at dusk');
      } else if (id === 'race') {
        leaveObserve();
        startRace(streetRace.index + 1);
      }
    },
    events: () => events.list,
    onEvent: (id) => {
      if (!events.start(id)) return showToast('There’s nowhere for that here');
      const at = events.where(id);
      if (!at) return;
      // Over there, and a little above it.
      const { cam } = observeSandbox;
      const d = Math.hypot(at.x - cam.x, at.z - cam.z) || 1;
      cam.yaw = Math.atan2(cam.x - at.x, cam.z - at.z);
      cam.x = at.x + ((cam.x - at.x) / d) * 26;
      cam.z = at.z + ((cam.z - at.z) / d) * 26;
      cam.y = citySurfaceHeight(at.x, at.z) + 11;
      cam.pitch = -0.36;
    },
    onExit: () => {
      leaveObserve();
      showToast('Back to the street');
    },
  });
  function leaveObserve(): void {
    observeMode = false;
    observeSandbox.leave();
  }
  if (urlParams.get('observe') === '1') {
    observeMode = true;
    // The camera has yet to be placed: start behind the car, looking a little down (dead level, the island's ground
    // was seen drawn over the street).
    camera.position.set(car.position.x, 8, car.position.z + 14);
    camera.rotation.set(-0.22, 0, 0);
    camera.updateMatrixWorld();
    observeSandbox.enter(camera);
  }
  /** The first-person view sits on the player's vehicle (its hood / bars): the vehicle itself is hidden from it. */
  let hoodView = false;
  const hoodEyeOff: EyeOffset = { x: 0, y: 0, z: 0 };
  const hoodEyeAt = new THREE.Vector3();
  curbsideCam.snapTo(car.position.x, car.position.z, 28);

  const isCompact = window.innerWidth <= 760;
  await rest('the sandbox');
  // Drawn at 200 px whatever the stage shows it at, sharp on a phone's screen.
  const radar = new MinimapRadar(graph, {
    size: 200, worldRadius: 122, headingUp: true, pixelRatio: Math.min(2, window.devicePixelRatio || 1), frameless: true,
    water: cityData.surfaces?.filter((s) => s.kind === 'water').map((s) => s.poly),
    theme: { ground: '#141b1d', water: '#1d4450', rings: 'transparent', road: '#8b999d', roadEdge: '#2b3639', route: '#ffc629', objective: '#ffc629', player: '#f3efe4', ink: '#14110a', glyphFont: "'Barlow Condensed', sans-serif" },
  });
  document.getElementById('radar-wrap')!.appendChild(radar.canvas);

  // HUD & UI refs
  const hudEl = document.getElementById('hud')!;
  // Touch tuning (Original Curbside Diagnostics → TOUCH TUNING): with ?debug=1 the −/+ sheet sits in the HUD panel;
  // the values apply live and persist in `curbside.tune` (`curbsideDemo.touchTune.summary()` lists what to bake in).
  if (touchTune.enabled) hudEl.append(createTuningPanel(touchTune).el);
  const menuBtn = document.getElementById('menu-btn')!;
  const mapBtn = document.getElementById('map-btn')!;
  const autoBtn = document.getElementById('auto-btn')!;

  // Fit WorldMap tightly around the 5 city districts (ignoring the east highway stub)
  let mapMinX = Infinity, mapMaxX = -Infinity, mapMinZ = Infinity, mapMaxZ = -Infinity;
  for (const area of cityData.areas) {
    for (const [ax, az] of area.poly) {
      if (ax < mapMinX) mapMinX = ax;
      if (ax > mapMaxX) mapMaxX = ax;
      if (az < mapMinZ) mapMinZ = az;
      if (az > mapMaxZ) mapMaxZ = az;
    }
  }
  const mapSpan = Math.max(mapMaxX - mapMinX, mapMaxZ - mapMinZ) + 24;
  const mapCx = (mapMinX + mapMaxX) * 0.5;
  const mapCz = (mapMinZ + mapMaxZ) * 0.5;
  const worldMapBounds = {
    minX: mapCx - mapSpan * 0.5,
    maxX: mapCx + mapSpan * 0.5,
    minZ: mapCz - mapSpan * 0.5,
    maxZ: mapCz + mapSpan * 0.5,
  };

  await rest('the radar');
  /** Everything marked on the maps that stays put, and the packages still to find. */
  function placeMarkers(boatsToo = false): Marker[] {
    const { police, fire, hospital } = cityData.places;
    const out: Marker[] = SPRAY_BAYS.map((b) => ({ kind: 'spray', x: b.x, z: b.z }));
    if (police) out.push({ kind: 'police', x: police.x, z: police.z });
    if (fire) out.push({ kind: 'fire', x: fire.x, z: fire.z });
    if (hospital) out.push({ kind: 'hospital', x: hospital.x, z: hospital.z });
    if (boatsToo) for (const b of boats?.free ?? []) out.push({ kind: 'boat', x: b.hull.position.x, z: b.hull.position.z, name: BOAT_NAMES[b.kind] });
    if (boats?.race) out.push({ kind: 'race', ...boats.race.start, name: 'BUOY RACE' });
    if (boats?.rescue) out.push({ kind: 'trouble', ...boats.rescue.start, name: 'PEOPLE IN THE WATER' });
    for (const p of payphoneDefs) out.push({ kind: 'phone', x: p.x, z: p.z });
    for (const r of streetRace.list) if (r.points[0]) out.push({ kind: 'race', x: r.points[0][0], z: r.points[0][1], name: r.name });
    packageDefs.forEach((p, i) => {
      if (!foundPkgSet.has(i)) out.push({ kind: 'package', x: p.x, z: p.z });
    });
    if (livingCity.activeIncident) out.push({ kind: 'trouble', x: livingCity.activeIncident.x, z: livingCity.activeIncident.z });
    if (events.mark) out.push({ kind: 'trouble', x: events.mark.x, z: events.mark.z });
    return out;
  }
  /** The map opened over play, so closing it goes back there and not to the pause menu. */
  let mapOverPlay = false;
  const worldMap = new TownMap(
    document.body,
    {
      name: atlasPlace(currentMapId)?.name ?? currentMapMeta.name,
      streets: graph,
      bounds: worldMapBounds,
      areas: cityData.areas,
      surfaces: cityData.surfaces,
      lots: cityData.lots,
      markers: () => placeMarkers(true),
      at: () => (onFoot ? player.position : car.position),
      onWorldMap: () => frontDoor.openWorldMap(),
      onOpen: () => {
        mapOverPlay = !paused;
        if (mapOverPlay) setFrontDoorPaused(true);
        frontDoor.openPanel(worldMap);
      },
      onClose: () => {
        frontDoor.closePanel(worldMap);
        if (mapOverPlay) setFrontDoorPaused(false);
      },
      onPick: (px, pz, travel) => {
        const at = graph.nearestNode(px, pz);
        const tx = at ? at.x : px;
        const tz = at ? at.z : pz;
        mapOverPlay = true;
        if (travel) {
          ashore();
          car.position.set(tx - 4, 0, tz);
          car.speed = 0;
          car.resetInterpolation();
          if (onFoot) player.position.set(tx, 0, tz);
          player.resetInterpolation();
          cityPilot.reset();
          cutFromBlack();
          showToast(`You are in ${properName(city.getDistrictAt(tx, tz).name)}`);
        } else {
          endRace();
          showMarker({ x: tx, z: tz });
          showToast(`Route set to ${properName(city.getDistrictAt(tx, tz).name)}`);
        }
      },
    },
    uiAudio,
  );
  function toggleTownMap(): void {
    if (worldMap.open) worldMap.back();
    else if (!ended && !frontDoor.inTitle && !parityModal.isOpen && (!paused || frontDoor.stack.top === frontDoor.pause)) worldMap.show(controls.lastDevice !== 'touch');
  }
  mapBtn.insertAdjacentHTML('afterbegin', ICONS.map);
  onTap(mapBtn, toggleTownMap, hudTap);
  const viewBtn = document.getElementById('view-btn')!;
  let firstPerson = false;
  function syncViewButton(): void {
    const mode = firstPerson ? 'firstPerson' : settings.cameraStyle;
    const label = firstPerson ? 'First-person' : mode === 'overhead' ? 'Top-down' : 'Chase';
    viewBtn.dataset.mode = mode;
    viewBtn.setAttribute('aria-label', `Switch camera, current view ${label}`);
  }
  function setCameraMode(mode: 'overhead' | 'chase' | 'firstPerson'): void {
    firstPerson = mode === 'firstPerson';
    if (!firstPerson) fpLook.reset();
    if (mode === 'overhead') {
      // (The chase view looks with the mouse too.)
      fpLook.releaseLock();
      settings.cameraStyle = 'overhead';
      player.group.visible = onFoot;
      weapons.fpRoot.visible = false;
      curbsideCam.snapTo(onFoot ? player.position.x : car.position.x, onFoot ? player.position.z : car.position.z);
    } else {
      settings.cameraStyle = 'chase';
      camera.up.set(0, 1, 0);
      camera.fov = 60;
      camera.updateProjectionMatrix();
      if (firstPerson) {
        camRig.mode = 'firstPerson';
        camRig.pitch = 0.0;
        camRig.yaw = (onFoot ? player.yaw : car.yaw) + Math.PI;
      } else {
        camRig.mode = onFoot ? 'thirdPerson' : 'chase';
        camRig.pitch = 0.24;
      }
    }
    syncViewButton();
  }
  function cycleCameraMode(): void {
    if (!firstPerson && settings.cameraStyle === 'overhead') {
      setCameraMode('chase');
      showToast('Chase camera');
    } else if (!firstPerson) {
      setCameraMode('firstPerson');
      showToast('First-person camera');
    } else {
      setCameraMode('overhead');
      showToast('Top-down camera');
    }
  }
  syncViewButton();
  onTap(viewBtn, () => cycleCameraMode(), hudTap);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'v') cycleCameraMode();
  });
  const padBtn = document.getElementById('pad-btn')!;
  const debugBtn = document.getElementById('debug-btn')!;
  await rest('the town map');
  /** Once its loop starts. */
  const atStart: (() => void)[] = [];
  const debugDiag = new DebugDiagnostics({
    appName: 'Curbside City',
    version: CURBSIDE_VERSION,
    pipeline,
    open: new URLSearchParams(host.search).get('debug') === '1',
    getState: () => ({
      mode: onFoot ? 'onFoot' : 'driving',
      view: firstPerson ? '1P' : settings.cameraStyle === 'overhead' ? 'TopDown' : 'Chase',
      tier: pipeline.tier,
      weapon: weapons.current.label,
      ammo: weapons.current.id === 'fists' ? 'inf' : weapons.currentAmmo,
      c4: weapons.stuckCharges.length,
      heat: Number(heat.toFixed(1)),
      cred,
      carHp: Math.round(ownCar.health),
      hp: Math.ceil(playerHealth.health),
      armour: Math.ceil(playerHealth.armour),
      pos: onFoot
        ? `${player.position.x.toFixed(1)},${player.position.y.toFixed(2)},${player.position.z.toFixed(1)}`
        : `${car.position.x.toFixed(1)},${car.position.y.toFixed(2)},${car.position.z.toFixed(1)}`,
      ragdoll: player.ragdoll,
      grounded: onFoot ? player.isGrounded : car.grounded,
      airborne: playerPhys.airborne,
      nitro: Number(nitro.charge.toFixed(3)),
      ramps: curbsideRamps.length,
      glb: glbModelsLoaded,
      propsGlb: city.props?.glbKindsLoaded ?? 0,
      picture: host.picture.report,
      homeScreen: homeScreenReport(),
      start: startReport(),
      cutShort: moments.told,
    }),
    where: () => {
      const at = onFoot ? player.position : car.position;
      return {
        map: currentMapId, x: at.x, z: at.z,
        by: frontDoor?.inTitle ? 'title' : onFoot ? 'on foot' : 'driving',
        'km/h': Math.round(Math.abs(onFoot ? player.speed : car.speed) * 3.6),
        view: `view ${firstPerson ? 'first-person' : settings.cameraStyle === 'overhead' ? 'top-down' : 'chase'}`,
        weather: weather.snowIntensity > 0.05 ? 'snow' : weather.rainIntensity > 0.05 ? 'rain' : 'dry',
        hour: `${String(Math.floor(clock.hour)).padStart(2, '0')}:${String(Math.floor((clock.hour % 1) * 60)).padStart(2, '0')}`,
      };
    },
    onErrorCountChange: (errs) => {
      debugBtn.classList.toggle('err', errs > 0);
      debugBtn.textContent = errs > 0 ? `Debug (${errs})` : 'Debug';
    },
    loading: () => ({ steps: timer.record.steps, notes: { map: timer.record.map, how: timer.record.how, ...timer.record.notes } }),
    // The page's first place counts from here, its loading too. One that takes over from another counts once it plays:
    // what lies between the two is a loading screen, or the last place's frames.
    whenLive: (fn) => (host.skipTitle ? void atStart.push(fn) : fn()),
    page: host.record,
  });
  host.ifLetGo?.(() => debugDiag.dispose());
  onTap(debugBtn, () => {
    const open = debugDiag.toggle();
    debugBtn.classList.toggle('on', open);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F3' || e.key === '`') {
      e.preventDefault();
      const open = debugDiag.toggle();
      debugBtn.classList.toggle('on', open);
    }
  });
  const miniFpsEl = document.getElementById('mini-fps')!;
  const miniHeatEl = document.getElementById('mini-heat')!;
  const statsEl = document.getElementById('stats')!;
  const credEl = document.getElementById('cred')!;
  const heatEl = document.getElementById('heat')!;
  const pkgsEl = document.getElementById('pkgs')!;
  const bestEl = document.getElementById('best')!;
  const districtLbl = document.getElementById('district-lbl')!;
  const weaponHudEl = document.getElementById('weapon-hud')!;
  const crosshairEl = document.getElementById('crosshair')!;
  const ctrlEl = document.getElementById('controls')!;

  const scoreHud = new ScoreHudWidget(hudSlot('score'));
  const hud = new CurbsideHud(scoreHud.root);
  const showToast = (msg: string): void => hud.toast(msg);
  let areaCard: AreaCardWidget | null = null;
  let stampBanner: StampBanner | null = null;
  let progressHud: CurbsideProgressHud | null = null;

  function showAreaCard(name: string): void {
    if (!inPreview()) areaCard?.show(properName(name), '');
  }

  // Closed by default on every screen (including the title screen); toggleable via `Menu` / `H`.
  let menuOpen = false;
  function setMenuOpen(open: boolean): void {
    if (!engineTools) open = false;
    menuOpen = open;
    hudEl.inert = !open;
    hudEl.classList.toggle('hidden', !open);
    menuBtn.textContent = open ? 'Hide' : 'Menu';
    menuBtn.classList.toggle('on', open);
  }
  onTap(menuBtn, () => setMenuOpen(!menuOpen));
  setMenuOpen(menuOpen);

  /** Test / debug hooks (`curbsideDemo.fireOnce`, `jumpOnce`): one queued press each. */
  let fireQueued = false;
  let jumpQueued = false;

  function cycleWeapon(dir: 1 | -1 = 1): void {
    const w = weapons.cycle(dir, !onFoot);
    syncControlsUi();
    showToast(`${w.label}${w.id === 'fists' ? '' : ` · ${weapons.getAmmo(w.id)}`}`);
  }

  function selectWeaponSlot(idx: number): void {
    const w = weapons.selectIndex(idx, !onFoot);
    syncControlsUi();
    showToast(`${w.label}${w.id === 'fists' ? '' : ` · ${weapons.getAmmo(w.id)}`}`);
  }

  function honkCarHorn(): void {
    if (isDiesel(currentCarArch) && audio.kit.play('horn_truck')) { /* the big ones' own */ } else audio.playWeaponSfx('carHorn');
    makeNoise('horn', car.position.x, car.position.z, true);
    let scared = 0;
    for (const p of crowd.pedestrians) {
      const d = Math.hypot(p.x - car.position.x, p.z - car.position.z);
      if (d < 14) {
        crowd.scare(p, car.position.x, car.position.z, 2.8);
        scared++;
      }
    }
    for (const ag of traffic.agents) {
      const d = Math.hypot(ag.x - car.position.x, ag.z - car.position.z);
      if (d < 14) { ag.speed *= 0.35; ag.braking = true; }
    }
    showToast(scared > 0 ? `Horn: ${scared} ${scared === 1 ? 'person' : 'people'} jumped` : 'Beep beep');
  }

  /** G / BOOM / D-pad down (Original Curbside): sets the sticky charges off, nothing else. */
  function detonateCharges(): void {
    if (!weapons.hasLiveCharges) return;
    weapons.detonateCharges();
    syncControlsUi();
  }

  function triggerDetonateOrHorn(): void {
    if (weapons.hasLiveCharges) {
      weapons.detonateCharges();
      syncControlsUi();
    } else if (!onFoot) {
      honkCarHorn();
    } else {
      showToast('No sticky C4 planted. Throw some first');
    }
  }

  onTap(weaponHudEl, () => cycleWeapon(1), hudTap);

  // The demo's 🕹️ Pad button forces the touch controls on a desktop (they show by themselves on touch).
  const syncPadBtn = () => {
    const on = document.body.dataset.pad === 'on';
    padBtn.classList.toggle('on', on);
    padBtn.textContent = on ? 'Pad on' : 'Pad';
  };
  onTap(padBtn, () => {
    if (document.body.dataset.pad === 'on') delete document.body.dataset.pad;
    else document.body.dataset.pad = 'on';
    syncPadBtn();
  });
  syncPadBtn();

  function syncControlsUi(): void {
    const driveW = !onFoot ? weapons.getDriveByWeapon() : null;
    const shownW = onFoot ? weapons.current : (driveW ?? weapons.current);
    hud.setWeapon(shownW.id, shownW.label, shownW.id === 'fists' ? null : weapons.getAmmo(shownW.id), weapons.stuckCharges.length);
    crosshairEl.classList.toggle('show', (onFoot && !player.ragdoll && shownW.mode !== 'melee') || firstPerson);

  }

  /** A borrowed service vehicle's tool (Original Curbside systems/serviceTools.ts toolFor). */
  function serviceToolFor(arch: VehicleArchetype): ToolKind | null {
    return arch === 'firetruck' ? 'hose' : arch === 'ice_cream_van' ? 'chime' : arch === 'tow_truck' ? 'winch' : arch === 'garbage_truck' ? 'tip' : null;
  }

  /**
   * What the door button / E / Y does on foot: 'car' with a car to get into in reach (it pulses), 'talk' with
   * only a person beside you (TALK), else 'none'. The reach is toggleOnFoot's (traffic and cruisers 5.8 m, your
   * own car 5.5 m).
   */
  function doorTarget(): 'car' | 'talk' | 'none' {
    if (boats && (boats.aboard || boats.near(player.position.x, player.position.z))) return 'car';
    const px = player.position.x;
    const pz = player.position.z;
    if (!ownCar.wrecked && !ownCarSinking() && Math.hypot(px - car.position.x, pz - car.position.z) < OWN_CAR_REACH) return 'car';
    for (const ag of traffic.agents) if (!ag.wrecked && Math.abs(ag.x - px) < 5.8 && Math.abs(ag.z - pz) < 5.8 && Math.hypot(ag.x - px, ag.z - pz) < 5.8) return 'car';
    for (const pol of policeUnits) if (pol.active && Math.hypot(pol.pos.x - px, pol.pos.z - pz) < 5.8) return 'car';
    for (const p of crowd.pedestrians) if (p.mode !== 'down' && Math.abs(p.x - px) < 2.2 && Math.abs(p.z - pz) < 2.2 && Math.hypot(p.x - px, p.z - pz) < 2.2) return 'talk';
    return 'none';
  }

  /** Enter / exit (E / F / Enter, Y, the door button); on foot beside only a person, TALK to them. */
  function doorAction(): void {
    const target = onFoot && !player.ragdoll ? doorTarget() : 'car';
    earlyDoor.drop();
    if (target === 'talk') openNearestCitizenTalk();
    else {
      toggleOnFoot(true);
      if (target === 'none' && onFoot) earlyDoor.press();
    }
  }
  /** The door button a step too far away: kept for a moment, so that running up to a car and pressing just works. */
  const earlyDoor = new KeptPress();

  /** Any gun (not fists) with ammo: ⇄ shows. */
  function ownsGun(): boolean {
    for (const w of WEAPON_SPECS) if (w.id !== 'fists' && weapons.getAmmo(w.id) > 0) return true;
    return false;
  }

  /** Per frame: the touch layer and HUD follow the game (Original Curbside main.ts: touch.setWeapon / setDetonate / setMode, carButtons.update). */
  function syncTouchHud(): void {
    const body = document.body;
    const sceneNow = frontDoor?.inTitle ? 'title' : paused || ended || parityModal.isOpen ? 'pause' : 'play';
    if (body.dataset.scene !== sceneNow) body.dataset.scene = sceneNow;
    const dev = controls.lastDevice;
    if (body.dataset.device !== dev) body.dataset.device = dev;
    const mouseAimNow = onFoot && !autoDemo && controls.mouseAimLive() ? 'mouse' : '';
    if ((body.dataset.aim ?? '') !== mouseAimNow) body.dataset.aim = mouseAimNow;
    const cur = weapons.current;
    const gun = cur.id === 'fists' ? null : (cur.id as IconWeapon);
    pad.setWeapon(gun, gun !== null || ownsGun(), cur.mode === 'throw');
    pad.setDetonate(weapons.hasLiveCharges && !autoDemo);
    const target = onFoot && !player.ragdoll ? doorTarget() : 'none';
    pad.setMode(onFoot && !boats?.aboard ? 'foot' : 'car', target !== 'none', target === 'talk' ? 'TALK' : undefined);
    const dbw = onFoot ? null : weapons.getDriveByWeapon();
    const helm = boats?.aboard;
    pad.updateCar(dbw ? (dbw.id as IconWeapon) : null, helm ? helm.sprint : nitro.charge, helm ? helm.sprint > 0.3 : nitro.ready, onFoot ? null : serviceToolFor(currentCarArch), !!helm);
  }

  // In the pause hub, Enter / Space confirm through `controls` (navigateMenu): stop the browser activating the
  // focused button a second time.
  window.addEventListener(
    'keydown',
    (e) => {
      if (parityModal.isOpen && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && (e.target as HTMLElement | null)?.tagName === 'BUTTON') e.preventDefault();
    },
    { capture: true },
  );

  /** Keyboard / pad navigation of Story & Modes: to the nearest control that way; left and right turn a slider. */
  function navigateMenu(cmd: NavCommand): void {
    if (cmd === 'back') {
      parityModal.close();
      return;
    }
    const items = Array.from(document.querySelectorAll<HTMLElement>('#parity-modal :is(button, input):not([disabled])')).filter((b) => b.offsetParent !== null);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) {
      // In at the tab that is showing.
      (document.querySelector<HTMLElement>('#parity-modal .pm-tab.on') ?? items[0])?.focus();
      return;
    }
    const here = items[at];
    if (cmd === 'confirm') {
      here.click();
      return;
    }
    if (here instanceof HTMLInputElement && here.type === 'range' && (cmd === 'left' || cmd === 'right')) {
      if (cmd === 'left') here.stepDown();
      else here.stepUp();
      here.dispatchEvent(new Event('input'));
      return;
    }
    const next = items[selectNearestNavIndex(at, items.map((el) => el.getBoundingClientRect()), cmd)];
    if (!next) return;
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
    MenuNav.feedback?.('move');
  }

  await rest('HUD: buttons');
  const cityPilot = new AutopilotDriver({ rayRange: 18, cruiseThrottle: 0.90, allowBoost: true });
  let autoDemo = new URLSearchParams(host.search).get('demo') === 'auto';
  let autoClock = 0;
  function setAutoDemo(on: boolean): void {
    autoDemo = on;
    // The Auto Demo plays in god mode (nothing hurts the player), in a car that runs.
    playerHealth.invulnerable = on;
    if (on && (ownCar.wrecked || ownCar.burning)) mendOwnCar();
    cityPilot.reset();
    autoBtn.classList.toggle('auto-on', on);
    autoBtn.textContent = on ? 'Stop autopilot' : 'Autopilot';
    if (on) {
      if (onFoot) toggleOnFoot();
      setMenuOpen(false);
      delete document.body.dataset.pad;
      syncPadBtn();
      showToast('The car is driving itself. Stop autopilot to take over');
    }
  }
  onTap(autoBtn, () => setAutoDemo(!autoDemo));

  const cashEl = document.getElementById('cash');
  await rest('the autopilot');
  /** 6.7.2 (1:1 original): the siren light at the screen's edges, the hurt vignette and the big-moment edge flash. */
  const wantedEdge = new WantedEdge(document.body);
  const hurtVignette = new HurtVignette(document.body);
  const fxOverlay = new FxOverlay(document.body);
  let shownChainMult = 1;

  function earnCash(amount: number, reason?: string): void {
    cash = Math.max(0, Math.round(cash + amount));
    if (amount > 0) lifeCash += amount;
    save.save({ cash });
    queueStorySave();
    progressHud?.setCash(cash, amount);
    syncScoreHud();
    if (reason && amount > 0) showToast(`+$${amount.toLocaleString('en-US')} · ${reason}`);
  }

  function awardStamp(id: string): void {
    if (stampsSet.has(id)) return;
    const def = STAMPS.find((s) => s.id === id);
    if (!def) return;
    stampsSet.add(id);
    save.save({ stamps: [...stampsSet] });
    radioAudio.playSting('stamp');
    earnCash(def.bonusCash);
    stampBanner?.show(sentence(def.title), def.bonusCash);
  }

  function showDialogue(speaker: string, text: string, dur = 4.6): void {
    currentDialogue = { speaker, text, timer: dur };
    hud.dialogue(speaker, text);
  }

  function syncScoreHud(): void {
    heat = wantedDirector.heat;
    if (engineTools) {
      if (cashEl) cashEl.textContent = `CASH: $${cash.toLocaleString()}`;
      credEl.textContent = `CRED: ${cred}`;
      const stars = wantedDirector.stars;
      const starStr = `${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`;
      heatEl.textContent = wantedDirector.witness
        ? `HEAT: 911 (${wantedDirector.witness.timer.toFixed(1)}s)`
        : `HEAT: ${starStr}`;
      miniHeatEl.textContent = wantedDirector.witness ? `911 ${starStr}` : starStr;
      const blinkOpacity =
        stars > 0 && wantedDirector.state === 'searching'
          ? (Math.sin(wantedDirector.blinkPhase) > -0.15 ? '1' : '0.35')
          : '1';
      heatEl.style.opacity = blinkOpacity;
      miniHeatEl.style.opacity = blinkOpacity;
      pkgsEl.textContent = `PKGS: ${foundPkgSet.size}/${packageDefs.length}`;
      bestEl.textContent = `BEST: ${save.peek().bestCred}`;
    }
    scoreHud.update(scoreKeeper.score, save.peek().bestCred, scoreKeeper.chainMult, scoreKeeper.lastFeed);
  }
  syncScoreHud();

  bus.on('delivery', ({ earned, totalCred, streak }) => {
    earnCash(Math.round(earned * 0.5));
    awardScore('DELIVERY', 400);
    if (totalCred > save.data.bestCred) save.save({ bestCred: totalCred, deliveries: save.data.deliveries + 1 });
    syncScoreHud();
    showToast(`Delivered · +$${Math.round(earned * 0.5)} · +${earned} cred · ${streak} in a row`);
  });
  bus.on('stunt', (st) => {
    // The original's `score.award('stunt', points)` (all bonus, on the combo chain) under the jump's own label.
    const pts = awardScore(st.label, st.points);
    if (st.points >= BIG_STUNT_POINTS) fxOverlay.edgeFlash(BIG_STUNT_FLASH, 0.8);
    // The town talks about the big ones (original `townNews`: TALKED_ABOUT_STUNT 2000 points).
    if (st.points >= TALKED_ABOUT_STUNT) townNews.note('stunt', st.x, st.z);
    for (const p of crowd.pedestrians) {
      if (p.mode !== 'down' && p.citizenId >= 0 && Math.hypot(p.x - st.x, p.z - st.z) < 26) {
        const mood = citizenMemory.moodOf(p.citizenId, sky.hour);
        barkSystem.say(p.id, p.citizenId, mood === 'cold' || mood === 'hostile' ? 'tut' : 'cheer', sky.hour, nextCrowdRand, true);
        break;
      }
    }
    if (st.distance >= 45) awardStamp('airmail');
    syncScoreHud();
    showToast(`${st.label} · +${pts} · ${st.airtime.toFixed(1)} s · ${st.distance.toFixed(0)} m${st.spin >= 150 ? ` · ${Math.round(st.spin)}°` : ''}`);
  });
  bus.on('spray', ({ paintName }) => {
    wantedDirector.clearHeat();
    wantedDirector.hideRoadblock();
    syncScoreHud();
    showToast(`Resprayed ${paintName}. Repaired, and nobody is looking for you`);
  });
  bus.on('heatChanged', () => syncScoreHud());

  function nearestPoliceObserveDist(x: number, z: number): number {
    let best = 999;
    const smoke = weapons.getSmokeView();
    const observe = (px: number, pz: number) => {
      const d = Math.hypot(x - px, z - pz);
      if (d < best && d <= 60 && hasPoliceLineOfSight(collision, smoke, px, pz, x, z)) best = d;
    };
    for (const slot of policeForce.slots) {
      if (!slot.inDuty || !slot.aboard || slot.tipped || slot.dismissed || slot.phys.damage.wrecked) continue;
      observe(slot.phys.x, slot.phys.z);
    }
    for (const off of policeForce.officers) {
      if (!off.active || off.mode === 'down' || off.stunTimer > 0 || off.knocked > 0) continue;
      if (off.unitSlot >= 0 && policeForce.slots[off.unitSlot].dismissed) continue;
      observe(off.x, off.z);
    }
    for (const ag of traffic.agents) {
      if (!ag.isPolice || ag.wrecked || !ag.occupied) continue;
      observe(ag.x, ag.z);
    }
    return best;
  }

  function addHeat(amount: number, againstPolice = false, reason = 'Disturbance', crime?: CrimeKind): void {
    const prev = wantedDirector.stars;
    const pos = onFoot ? player.position : car.position;
    const needsWitness = !crime || crime === 'carTheft' || crime === 'carjack' || crime === 'assault';
    const nearestCop = !prev && needsWitness ? nearestPoliceObserveDist(pos.x, pos.z) : 999;
    const district = city.areaMap.lookup(pos.x, pos.z).name || currentMapMeta.name;
    const carLabel = boats?.aboard ? BOAT_NAMES[boats.aboard.kind] : `${colourNameFromHex(currentCarHex)} ${VEHICLE_ARCHETYPE_SPECS[currentCarArch].label}`;

    const res = crime
      ? wantedDirector.commitCrime({
          crime,
          x: pos.x,
          z: pos.z,
          nearestCopDist: nearestCop,
          peds: crowd.pedestrians,
          canWitness: (x, z) => hasPoliceLineOfSight(collision, weapons.getSmokeView(), x, z, pos.x, pos.z),
          district,
          carLabel,
          reason,
        })
      : wantedDirector.reportCrime({
          x: pos.x,
          z: pos.z,
          deltaStars: amount,
          againstPolice: againstPolice || amount >= 1.1,
          nearestCopDist: nearestCop,
          reason,
          district,
          carLabel,
          peds: crowd.pedestrians,
        });

    heat = wantedDirector.heat;
    if (crime === 'gunfire' || crime === 'shootCop') {
      gunfireBarkTimer = 3.2;
      dogPack.scareFromGunshot(pos.x, pos.z);
      events.noise('shot', pos.x, pos.z, true);
      livingCity.services.report(pos.x, pos.z);
      townNews.note('shooting', pos.x, pos.z);
      for (const p of crowd.pedestrians) {
        if (p.mode !== 'down' && p.citizenId >= 0 && Math.hypot(p.x - pos.x, p.z - pos.z) < 24) {
          citizenMemory.note(p.citizenId, MEMORY_DELTA.witness, F_WITNESS, sky.hour, false);
          barkSystem.say(p.id, p.citizenId, 'gunfire', sky.hour, nextCrowdRand, true);
          break;
        }
      }
    } else if (crime === 'explosion' || crime === 'copCarWrecked') {
      gunfireBarkTimer = 4.0;
      makeNoise('blast', pos.x, pos.z, true);
      townNews.note('blast', pos.x, pos.z);
    } else if (crime === 'carjack' || crime === 'carTheft' || crime === 'copCarStolen') {
      townNews.note('carjack', pos.x, pos.z);
      for (const p of crowd.pedestrians) {
        if (p.mode !== 'down' && p.citizenId >= 0 && Math.hypot(p.x - pos.x, p.z - pos.z) < 22) {
          barkSystem.say(p.id, p.citizenId, 'carjack', sky.hour, nextCrowdRand, true);
          break;
        }
      }
    }
    if (res.witnessStarted) {
      if (wantedDirector.witness?.pedId !== undefined) {
        const wp = crowd.pedestrians[wantedDirector.witness.pedId];
        if (wp && wp.citizenId >= 0) barkSystem.say(wp.id, wp.citizenId, 'snitch', sky.hour, nextCrowdRand, true);
      }
      showToast('A witness is calling the police. Get 45 m away');
      syncScoreHud();
      return;
    }
    if (wantedDirector.stars >= 3 && wantedDirector.stars > prev) {
      townNews.note('chase', pos.x, pos.z);
    }
    if (res.scannerLine) {
      hud.scanner(res.scannerLine);
      radioAudio.playScannerPip();
      citySounds.dispatch(res.scannerLine);
    }
    syncScoreHud();
    if (wantedDirector.stars !== prev) {
      bus.emit('heatChanged', { heat: wantedDirector.stars });
      const lvl = wantedDirector.stars;
      if (lvl >= 5) awardStamp('public-enemy');
      if (lvl === 3) showToast('Three stars: roadblocks, and they will ram you');
      else if (lvl === 4) showToast('Four stars: SWAT, shooting from their cars');
      else if (lvl === 5) showToast('Five stars: a helicopter with a gunner');
      else if (lvl > prev) showToast(lvl === 1 ? 'One star: the police are on their way' : 'Two stars: more cars are coming');
    }
  }

  const STORY_PERK_BY_ID = Object.fromEntries(STORY_PERKS.map((p) => [p.id, p])) as Record<StoryPerkId, StoryPerkDef>;
  const WASTED_RESPAWN_SECONDS = 3.0;
  const BUSTED_RESPAWN_SECONDS = 3.5;
  const PERK_PICK_AFTER_SECONDS = 1.7;

  await rest('HUD: overlays');
  const wastedScreen = new CurbsideWastedScreen(document.body);
  const perkCard = new CurbsidePerkCard(document.body);
  const dialogueCard = new CurbsideDialogueCard(document.body);
  // Phase 5 (UI port): 1:1 ProgressHud, ShopSheet, StatsSheet, ResultsCard, TalkPanel, ThreatIndicators,
  // and Engine UI Kit Phase 2 HUD widgets (Wanted, Score, Area, Stamp).
  const wantedHud = new WantedHudWidget(hudSlot('mid'));
  const hudAreas = [...document.querySelectorAll<HTMLElement>('#hud-stage .hs')];
  speechOverlay.hud = () => hudAreas;
  speechOverlay.thumbs = () => pad.layer.querySelectorAll('.tbtn, .pedal-pad, .stick-base');
  const escapeMeter = document.createElement('div');
  escapeMeter.className = 'escape-meter';
  escapeMeter.hidden = true;
  wantedHud.root.append(escapeMeter);
  areaCard = new AreaCardWidget(hudSlot('nav'));
  hudSlot('nav').prepend(areaCard.root);
  stampBanner = new StampBanner(hudSlot('obj'));
  progressHud = new CurbsideProgressHud(document.body, scoreHud.root, {
    cash: () => radioAudio.playSting('cash'),
  }, { objective: hudSlot('obj'), prompt: hudSlot('msg') });
  progressHud.holdBanners = () => ended || perkCard.isOpen;
  progressHud.setCash(cash, 0);
  scoreHud.update(scoreKeeper.score, save.data.bestCred, scoreKeeper.chainMult, scoreKeeper.lastFeed);
  const shopEntries: ShopEntry[] = SHOP_ITEMS.map((item) => ({
    id: item.id,
    name: item.name,
    blurb: item.blurb,
    price: item.price,
    unlockMission: item.after,
    upgrade: item.kind === 'upgrade',
  }));
  await rest('HUD: cards');
  const shopSheet = new CurbsideShopSheet(
    document.body,
    { back: () => {}, fail: () => radioAudio.playSting('fail') },
    shopEntries,
  );
  const statsSheet = new CurbsideStatsSheet(document.body, { back: () => {} });
  const resultsCard = new CurbsideResultsCard(document.body);
  const talkPanel = new CurbsideTalkPanel(document.body);
  const threatIndicators = new CurbsideThreatIndicators(document.body);
  const threatScratch: ThreatSource[] = [];
  let activeTalkCitizenId = -1;
  let lastWantedStars = 0;
  const coldOpen = new ColdOpenMachine();
  let coldOpenPlan: OpeningPlan | null = null;
  let coldOpenBusT = 0;
  let coldOpenChaseT = 0;
  let coldOpenCrashed = false;
  let coldOpenEntered = false;
  let endKind: 'WASTED' | 'BUSTED' = 'WASTED';
  let endRespawnLeft = -1;
  let perkPickIn = -1;

  // Build bus stops from map props (`bus_stop` / `bus_shelter`) for 1:1 cold-open stop selection.
  const openingBusStops: OpeningBusStop[] = (() => {
    const stops: OpeningBusStop[] = [];
    for (const p of cityData.props ?? []) {
      if (p.kind !== 'bus_stop' && p.kind !== 'bus_shelter') continue;
      const h = p.heading ?? 0;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      // Kerb is ~3.2 m to the right of the shelter facing the road.
      const rx = fz;
      const rz = -fx;
      stops.push({
        waitX: p.x,
        waitZ: p.z,
        stopX: p.x + rx * 3.2,
        stopZ: p.z + rz * 3.2,
        heading: Math.atan2(rx, rz),
        stopHeading: h,
        roomAhead: 36,
        laneOffset: 3.6,
      });
    }
    return stops;
  })();

  function simulateCrossingWanted(stars = 2) {
    const at = onFoot ? player.position : car.position;
    const hd = onFoot ? player.yaw : playerPhys.heading;
    wantedDirector.setHeatDirect(stars, at.x, at.z);
    heat = wantedDirector.heat;
    const spawned = policeForce.spawnCrossingPursuit(at.x, at.z, hd, stars);
    for (let u = 0; u < policeUnits.length; u++) {
      const sl = policeForce.slots[u];
      if (!sl.inDuty) continue;
      policeUnits[u].active = true;
      policeUnits[u].group.visible = true;
      policeUnits[u].group.position.set(sl.phys.x, sl.phys.y, sl.phys.z);
      policeUnits[u].group.rotation.y = sl.phys.heading;
    }
    syncScoreHud();
    return { stars, spawned };
  }

  const call = custom && missionEngine.allJobs.length ? document.createElement('output') : null;
  function townMessage(text: string) {
    if (!call || call.textContent === text) return;
    call.textContent = text;
    call.hidden = !text;
  }
  const customJobs = call ? new CustomJobs(missionEngine, missionCast, mapContent, {
    position: () => onFoot ? player.position : car.position,
    vehicle: () => ({ x: car.position.x, z: car.position.z, yaw: car.yaw, driving: !onFoot,
      archetype: currentCarArch, health: ownCar.wrecked ? 0 : ownCar.health / ownCar.maxHealth }),
    district: () => {
      const p = onFoot ? player.position : car.position;
      return classifyDistrictName(city.areaMap.lookup(p.x, p.z).name);
    },
    give: (weapon) => {
      const w = WEAPON_SPECS.find(w => w.id === weapon);
      if (!w) return;
      weapons.addAmmo(w.id, w.pickupAmmo);
      syncControlsUi();
      showToast(w.label + ' · +' + w.pickupAmmo);
    },
    message: townMessage,
    mend: () => { if (!ownCar.wrecked) mendOwnCar(); },
    applyArchetypeVehicle: id => {
      if (id !== currentCarArch) applyArchetypeVehicle(id as VehicleArchetype);
    },
    simulateCrossingWanted,
    setHeat: stars => {
      const p = onFoot ? player.position : car.position;
      wantedDirector.setHeatDirect(stars, p.x, p.z);
      heat = wantedDirector.heat;
      syncScoreHud();
    },
  }, graph) : undefined;
  if (call && customJobs) {
    call.id = 'town-call';
    call.style.cssText = 'position:fixed;top:26%;left:50%;transform:translateX(-50%);width:max-content;max-width:62vw;pointer-events:none;padding:6px 12px;border-radius:10px;color:#ffdf90;background:#0f1b29ef;font:600 14px/1.4 system-ui;text-align:center;z-index:10001';
    call.hidden = true;
    document.body.append(call);
    host.ifLetGo?.(() => call.remove());
    missionEngine.script = customJobs;
  }
  const openingJob = urlParams.get('job') ?? (bundled ? custom?.content?.jobs?.[0]?.id : undefined);
  let selectedCall = customJobs && (bundled || urlParams.get('testdrive') === '1')
    ? missionEngine.allJobs.find(j => j.id === openingJob)?.id : undefined;

  /** Where the marker of the open job stands. */
  const jobMark = { x: NaN, z: NaN };
  /** The marker goes to the job. A race keeps its gate until it is over. */
  function routeJob(): void {
    const to = missionEngine.getSnapshot()?.targetPos;
    if (!to || streetRace.active) return;
    jobMark.x = to.x;
    jobMark.z = to.z;
    routeMission(to);
  }
  /** A person or car on the move takes the marker along. */
  function followJob(): void {
    if (eventRoute || streetRace.active) return;
    const to = missionEngine.getSnapshot()?.targetPos;
    if (!to || Math.hypot(to.x - jobMark.x, to.z - jobMark.z) < 1) return;
    const far = Math.hypot(objectivePos.x - to.x, objectivePos.z - to.z) > 12;
    if (far) routeJob();
    else beaconGroup.position.set((jobMark.x = to.x), 0, (jobMark.z = to.z));
  }

  function startStoryJobById(jobId: string): boolean {
    const job = missionEngine.allJobs.find((j) => j.id === jobId);
    if (!job) return false;
    endRace();
    missionEngine.startJob(job);
    routeJob();
    return true;
  }

  /** A payphone at night has Lights Out to offer, once the side work is open, until it has been done. */
  const lightsOutRings = (): boolean =>
    lightsOut !== null && !storySave.missions.includes(LIGHTS_OUT_ID) && storySave.unlocks.includes(CURBSIDE_SIDE_MODES_UNLOCK) && sky.night > 0.5;

  /** `phone`: the payphone answered. On a map of somebody's own it rings with the jobs that map gives it. */
  function openPayphoneBriefing(jobId?: string, phone?: string): boolean {
    if (dialogueCard.isOpen) return false;
    if (!jobId && lightsOutRings()) {
      frontDoor.openPanel(dialogueCard);
      dialogueCard.show(
        'INCOMING CALL',
        LIGHTS_OUT_TITLE,
        [
          { who: 'VEX', text: 'Somebody wants this city dark. Midnight tonight, every district.' },
          { who: 'VEX', text: 'They leave by van, no lights. You have lights. Stop them, then switch the city back on.' },
        ],
        `+$${LIGHTS_OUT_REWARD.toLocaleString('en-US')}`,
        'TAKE THE JOB',
        controls.lastDevice !== 'touch',
        () => {
          frontDoor.closePanel(dialogueCard);
          phoneCooldown = 25;
          startLightsOut();
        },
      );
      return true;
    }
    if (custom && !jobId && phone !== undefined) {
      jobId = jobAtPhone(missionEngine.allJobs, phone, storySave.missions, storySave.stats.jobsReplayed, (a) => curbsideArcRings(a === 'night' ? 'night' : 'main', clock.hour))?.id;
      if (!jobId) return false;
    }
    const arc = curbsideArcRings('night', clock.hour) && !curbsideArcRings('main', clock.hour) ? 'night' : 'main';
    const nextMeta = jobId
      ? null
      : curbsideNextJob(arc, storySave.missions, storySave.stats.jobsReplayed, storySave.opening);
    const targetId = jobId ?? nextMeta?.job.id;
    const job = (targetId ? missionEngine.allJobs.find((j) => j.id === targetId) : null)
      ?? missionEngine.allJobs.find((j) => !storySave.missions.includes(j.id) && j.id !== CURBSIDE_OPENING_JOB_ID)
      ?? missionEngine.allJobs[0];
    if (!job) return false;
    const intro = job.intro && job.intro.length > 0
      ? job.intro
      : [{ who: 'VEX', text: `${job.title} — get it done and keep your head down.` }];
    frontDoor.openPanel(dialogueCard);
    dialogueCard.show(
      'INCOMING CALL',
      job.title,
      intro,
      `+$${job.reward.toLocaleString()}`,
      'TAKE THE JOB',
      controls.lastDevice !== 'touch',
      () => {
        frontDoor.closePanel(dialogueCard);
        endRace();
        missionEngine.startJob(job);
        routeJob();
        phoneCooldown = 25;
        showToast(`${sentence(job.title)}: follow the route`);
      },
      customJobs ? () => {
        frontDoor.closePanel(dialogueCard);
        townMessage('');
        phoneCooldown = 25;
        showToast('Answer a payphone when you want the job');
      } : null,
    );
    return true;
  }

  function startColdOpenSequence(): void {
    const sp = cityData.places.spawn ?? { x: 9.5, z: 9.5 };
    const fallbackStop: OpeningBusStop = {
      waitX: sp.x,
      waitZ: sp.z,
      stopX: sp.x + 3.2,
      stopZ: sp.z,
      heading: Math.PI * 0.5,
      stopHeading: 0,
      roomAhead: 36,
      laneOffset: 3.6,
    };
    const stop = pickOpeningStop(openingBusStops, sp.x, sp.z) ?? fallbackStop;
    coldOpenPlan = buildOpeningPlan(stop);
    coldOpenBusT = 0;
    coldOpenChaseT = 0;
    coldOpenCrashed = false;
    coldOpenEntered = false;
    coldOpen.start();
    ashore();
    if (!onFoot) toggleOnFoot();
    const standAt = collision.resolveCircle(coldOpenPlan.stand.x, coldOpenPlan.stand.z, 0.52);
    player.position.set(standAt.x, citySurfaceHeight(standAt.x, standAt.z), standAt.z);
    player.yaw = coldOpenPlan.stand.heading;
    player.speed = 0;
    player.resetInterpolation();
    curbsideCam.snapTo(standAt.x, standAt.z);
    // Place getaway sedan off-screen at getaway start; it will swerve into crash pose during the chase beat.
    resetCarMotion(playerPhys);
    playerPhys.x = coldOpenPlan.getaway.x;
    playerPhys.z = coldOpenPlan.getaway.z;
    playerPhys.heading = coldOpenPlan.getaway.heading;
    car.position.set(coldOpenPlan.getaway.x, citySurfaceHeight(coldOpenPlan.getaway.x, coldOpenPlan.getaway.z), coldOpenPlan.getaway.z);
    car.yaw = coldOpenPlan.getaway.heading;
    car.resetInterpolation();
    showToast('The bus is pulling in. Sirens down the block');
  }

  function flushStorySave(): void {
    if (restoring || waiting) return;
    storySave.cash = Math.max(0, Math.floor(cash));
    storySave.best.free = Math.max(storySave.best.free ?? 0, Math.floor(save.data.bestCred ?? 0), Math.floor(cred));
    storySave.packages = [...foundPkgSet].sort((a, b) => a - b);
    storySave.unlocks = [...new Set([...storySave.unlocks, ...ownedUpgrades])];
    storySave.exports.done = [...exportsDoneSet];
    storySave.respect = { ...storySave.respect, ...gangDirector.exportRespect() }; // Gangs this version hasn't got stay.
    if (!stormMode) storySave.weather = curbsideWeather.save();
    storySave.town = citizenMemory.save(sky.hour);
    const syncedPerks = { tough: 0, vest: 0, bodywork: 0, nitro: 0, slippery: 0, ghost: 0, hustler: 0, banker: 0 } as Record<ParityPerkId, number>;
    for (const p of STORY_PERKS) syncedPerks[p.id] = rankOf(storySave.cred, p.id);
    save.save({
      cash: storySave.cash,
      totalCred: storySave.cred.total,
      bestCred: storySave.best.free,
      foundPackages: storySave.packages,
      ownedUpgrades: storySave.unlocks,
      exportsDone: storySave.exports.done,
      gangRespect: storySave.respect,
      perks: syncedPerks,
    });
    if (boats) storySave.boats = boats.save();
    try {
      storeCurbsideSave(storySave, profile, currentMapId);
    } catch { /* ignore private browsing quota */ }
  }

  /** Soon, and once for several earnings in a row: a crash costs a second, not the session. */
  function queueStorySave(): void {
    storySaveTimer ||= window.setTimeout(() => {
      storySaveTimer = 0;
      flushStorySave();
    }, 1000);
  }

  const crewVan = new CrewVan(traffic);
  const lightsOut = powerGrid && new LightsOutController({
    powerGrid,
    getHour: () => clock.bound,
    setHour: (hour, now) => {
      if (now) clock.set(hour);
      else clock.slewTo(hour, 3);
    },
    setBlackoutAudio: (on) => radioAudio.setBlackout(on),
    onCall: (who, text) => {
      showDialogue(who, text, 5.5);
      radioAudio.playScannerPip();
    },
    onToast: (text) => showToast(text),
    onRestored: (at) => {
      const y = citySurfaceHeight(at.x, at.z);
      blastFlashes.flash(at.x, at.z);
      particles.burst({ x: at.x, y: y + 1.4, z: at.z, count: 40, speedMax: 12, colorStart: 0xfff1c2, colorEnd: 0x38e8ff, additive: true });
      audio.playChime(lightsOut!.restoredCount);
      radioAudio.playTransformerBang();
    },
    onReward: (reward, points) => {
      const again = storySave.missions.includes(LIGHTS_OUT_ID);
      if (!again) storySave.missions.push(LIGHTS_OUT_ID);
      const paid = again ? reward / 2 : reward;
      earnCash(paid, `job done: ${sentence(LIGHTS_OUT_TITLE)}`);
      awardScore(sentence(LIGHTS_OUT_TITLE), points);
      flushStorySave();
      radioAudio.playSting('pass');
      lightsOutEnded();
      if (dialogueCard.isOpen) return;
      frontDoor.openPanel(dialogueCard);
      dialogueCard.show(
        'MISSION PASSED',
        LIGHTS_OUT_TITLE,
        [{ who: 'VEX', text: 'A whole city in the dark, and you were the one with the lights on.' }],
        `+$${paid.toLocaleString('en-US')}`,
        'CONTINUE',
        controls.lastDevice !== 'touch',
        () => frontDoor.closePanel(dialogueCard),
      );
    },
    onFailed: (why, points) => {
      radioAudio.playSting('fail');
      lightsOutEnded();
      frontDoor.openPanel(resultsCard);
      resultsCard.show(
        { title: 'Lights Out', score: points, best: 0, newBest: false, medal: null, why, note: lightsOut!.checkpoint === 'restore' ? 'The van is stopped. You start at the substations' : 'You start from the beginning', rows: [] },
        {
          retry: () => { frontDoor.closePanel(resultsCard); lightsOut!.retry(); },
          freeRoam: () => frontDoor.closePanel(resultsCard),
          title: () => { frontDoor.closePanel(resultsCard); frontDoor.showTitle(save.data.bestCred); },
        },
        controls.lastDevice !== 'touch',
      );
    },
    onSpawnCrewVan: (round) => crewVan.start(round, onFoot ? player.position : car.position),
    onStepCrewVan: () => {
      const stopped = crewVan.step();
      return { x: crewVan.at.x, z: crewVan.at.z, hp: crewVan.health, stopped };
    },
    onReleaseCrewVan: () => crewVan.release(),
  });
  /** `?mission=lightsout`: straight into it. */
  let lightsOutFromUrl = lightsOut !== null && urlParams.get('mission') === 'lightsout';
  /** The marker goes back to the deliveries. */
  function lightsOutEnded(): void {
    if (missionEngine.activeJob || streetRace.active) return;
    pickNextObjective();
    routeTimer = 0;
  }
  function startLightsOut(): void {
    if (!lightsOut) return;
    if (elsewhereOnDuty()) {
      showToast('Finish what you have started first, then start Lights Out');
      return;
    }
    if (nightRun?.active) leaveNight();
    lightsOut.retry();
    radioAudio.playSting('go');
    showToast(controls.lastDevice === 'touch' ? 'Lights Out: your high beams come on in the dark' : 'Lights Out: your high beams come on in the dark, L switches them');
  }
  /** Each step: the job itself, and where it sends them. Anything else begun meanwhile ends it. */
  function stepLightsOut(dt: number, x: number, z: number): void {
    if (!lightsOut?.active) return;
    if (elsewhereOnDuty()) {
      lightsOut.cleanup('left');
      showToast('Lights Out is off. Answer a payphone at night to try again');
      return;
    }
    lightsOut.step(dt, x, z);
    const to = lightsOut.active ? lightsOut.snapshot().target : null;
    if (!to) return;
    // (The van moves: a new route now and then, not every step.)
    if (Math.hypot(objectivePos.x - to.x, objectivePos.z - to.z) > 12) routeMission(to);
    else beaconGroup.position.set(to.x, 0, to.z);
  }

  window.addEventListener('pagehide', (e) => {
    // (Kept in memory by the browser, the page comes back as it was.)
    if (!e.persisted) lightsOut?.cleanup('reload');
    flushStorySave();
  });
  // Phones often end a backgrounded tab without a `pagehide`.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushStorySave();
  });

  function openPerkOffer(): void {
    const c = storySave.cred;
    for (let payout = cashInMaxed(c); payout > 0; payout = cashInMaxed(c)) {
      cash += payout;
      showToast(`Level up · every perk is full · +$${payout}`);
    }
    if (pendingLevels(c) === 0 || !ended) {
      if (perkCard.isOpen) {
        frontDoor.closePanel(perkCard);
        perkCard.hide();
      }
      flushStorySave();
      if (ended && endRespawnLeft <= 0) respawnRun(endKind);
      return;
    }
    if (!perkCard.isOpen) frontDoor.openPanel(perkCard);
    const choices = offerFor(c).map((id) => ({ def: STORY_PERK_BY_ID[id], rank: rankOf(c, id) }));
    perkCard.show(c.picked + 1, choices, pendingLevels(c) - 1, controls.lastDevice !== 'touch', (id) => {
      if (!pickPerk(c, id)) return;
      showToast(`${STORY_PERK_BY_ID[id].name} ${rankOf(c, id)}/${PERK_RANKS}`);
      flushStorySave();
      openPerkOffer();
    });
  }

  /**
   * WASTED or BUSTED ends what the player was doing. Clearing the heat used to pass a "lose the heat" step on
   * respawn, and could pay the whole job out. The opening job goes on: no payphone offers it again.
   */
  function failActivities(): void {
    const job = missionEngine.activeJob;
    // What they were doing was the race: a job that waited behind it is still theirs, but one that had them lose the police.
    const race = streetRace.race;
    if (race && job && job.steps[missionEngine.stepIdx]?.kind !== 'loseHeat') showToast(`${race.name} is lost. ${sentence(job.title)} is still open`);
    else if (job && job.id !== CURBSIDE_OPENING_JOB_ID) {
      missionEngine.cancel();
      showToast(`${sentence(job.title)} failed. Answer a payphone to try again`);
    }
    if (lightsOut?.active) {
      lightsOut.cleanup(endKind === 'BUSTED' ? 'arrested' : 'wasted');
      showToast('Lights Out failed. Answer a payphone at night to try again');
    }
    sideJobs.endTaxi();
    sideJobs.endService();
    if (race) endRace();
    else if (!missionEngine.activeJob) pickNextObjective();
    routeTimer = 0;
  }

  function triggerEndRun(kind: 'WASTED' | 'BUSTED'): void {
    if (ended) return;
    ended = true;
    endKind = kind;
    if (kind === 'WASTED') life.died();
    failActivities();
    scoreKeeper.dropChain();
    radioAudio.playSting(kind === 'WASTED' ? 'wasted' : 'busted');
    const fx = perkEffects(storySave.cred);
    const lifeScore = Math.max(0, Math.floor(scoreKeeper.score));
    const pointsFine = kind === 'BUSTED' ? Math.round(lifeScore * 0.25) : 0;
    const prevBest = Math.max(storySave.best.free ?? 0, save.data.bestCred ?? 0);
    const newBest = lifeScore > prevBest && lifeScore > 0;
    storySave.best.free = Math.max(prevBest, lifeScore);
    const bill = computeLifeLostBill(cash, kind === 'BUSTED', fx.bills);
    cash = Math.max(0, cash - bill);
    const lifeCred = credForLife({ points: lifeScore, seconds: lifeSeconds, peakStars: wantedDirector.peakStars, cash: lifeCash });
    const beforeLvl = levelFor(storySave.cred.total).level;
    storySave.cred.total += lifeCred;
    const nowLvl = levelFor(storySave.cred.total);
    storySave.stats.playTime += lifeSeconds;
    if (kind === 'BUSTED') storySave.stats.busted += 1;
    else storySave.stats.wasted += 1;
    flushStorySave();

    const respawnIn = kind === 'BUSTED' ? BUSTED_RESPAWN_SECONDS : WASTED_RESPAWN_SECONDS;
    wastedScreen.show({
      variant: kind === 'BUSTED' ? 'busted' : 'wasted',
      fine: pointsFine,
      score: lifeScore,
      best: storySave.best.free,
      newBest,
      stats: { timeAlive: lifeSeconds, knockouts: lifeKnockouts, carsWrecked: lifeWrecks },
      respawnIn,
    });
    wastedScreen.bill(kind === 'BUSTED' ? 'CASH FINE' : 'HOSPITAL', bill);
    wastedScreen.cred(lifeCred, nowLvl.level, nowLvl.into, nowLvl.need, nowLvl.level > beforeLvl);
    endRespawnLeft = respawnIn;
    perkPickIn = pendingLevels(storySave.cred) > 0 ? PERK_PICK_AFTER_SECONDS : -1;
  }

  /**
   * 6.7.2 BUSTED (1:1 original `Heat.arrest` → `Player.arrest`): the police drag the player out of the car (the 6.6.1
   * road-rager door haul: thrown out by the driver's door) and hold them, kneeling cuffed, for 3.5 s; the wanted level
   * is cleared and nothing hurts them meanwhile. The end screen comes up over it, and the arrest plays on behind it
   * (`people/custody.ts`).
   */
  function startArrest(): void {
    if (ended || life.inCustody) return;
    const inCar = !onFoot;
    const door = driverDoorPosition(playerPhys);
    if (!life.arrest(inCar, { x: door.x, z: door.z, heading: playerPhys.heading })) return;
    playerHealth.arrested = true;
    curbsideBustMeter.reset();
    bustProgress = 0;
    heat = 0;
    wantedDirector.clearHeat();
    wantedDirector.hideRoadblock();
    stunts.cancel();
    if (inCar) {
      toggleOnFoot();
      const out = collision.resolveCircle(door.x, door.z, 0.52);
      player.position.set(out.x, citySurfaceHeight(out.x, out.z), out.z);
      player.yaw = playerPhys.heading;
      player.resetInterpolation();
      const ax = out.x - car.position.x;
      const az = out.z - car.position.z;
      const al = Math.hypot(ax, az) || 1;
      player.triggerRagdoll(new THREE.Vector3(ax / al, 0.45, az / al), DRAG_THROW);
      knockdown.knock(ARREST_HAUL_SECONDS);
      shakeCamera(0.35);
      audio.playSound('door', 0.6);
      showToast('Busted: dragged out of the car');
    } else showToast('Busted');
    player.speed = 0;
    triggerEndRun('BUSTED');
  }

  function respawnRun(kind: 'WASTED' | 'BUSTED' = 'WASTED'): void {
    ended = false;
    endRespawnLeft = -1;
    perkPickIn = -1;
    wastedScreen.hide();
    if (perkCard.isOpen) {
      frontDoor.closePanel(perkCard);
      perkCard.hide();
    }
    progressHud?.releaseBanner();
    talkPanel.hide();
    activeTalkCitizenId = -1;
    cred = Math.round(cred * 0.75);
    heat = 0;
    wantedDirector.clearHeat();
    wantedDirector.hideRoadblock();
    bustProgress = 0;
    lifeSeconds = 0;
    lifeCash = 0;
    lifeKnockouts = 0;
    lifeWrecks = 0;
    // CRED pays for one life: its points and its highest wanted level start over too.
    scoreKeeper.resetLife();
    wantedDirector.peakStars = 0;
    // 1:1 original `Player.respawn`: full max health (TOUGH SKIN, TOUGH), no armour but KEVLAR's.
    startPlayerLife();
    // A respawn: the starting tank; any jump in progress is void.
    nitro.reset();
    stunts.cancel();
    // 6.7.2 (1:1 original `Player.respawn`, "always on foot"): out of any car, ON FOOT on the police station's steps
    // (BUSTED, `releasePlayer`) or the hospital's (WASTED). The car stays where it was left (the original's `exit()`).
    // Respawn starts a new life with pristine ground (no leftover tracks from the previous life).
    trackEmitter.reset();
    reactGround.clear();
    const pose = life.respawnPose(kind);
    life.reset();
    // Respawn can be the last step before a render. Discard the sea offset immediately.
    playerSwimming = playerWading = wasPlayerSwimming = false;
    player.group.position.y = 0;
    ashore();
    if (!onFoot) toggleOnFoot();
    player.ragdoll = false;
    knockdown.clear();
    const at = collision.resolveCircle(pose.x, pose.z, 0.52);
    player.position.set(at.x, citySurfaceHeight(at.x, at.z), at.z);
    player.yaw = pose.heading;
    player.resetPose();
    player.resetInterpolation();
    camRig.yaw = pose.heading + Math.PI;
    camRig.snap();
    fpLookState.idle = 0;
    curbsideCam.snapTo(at.x, at.z);
    policeForce.resetAll();
    for (const pol of policeUnits) {
      pol.active = false;
      pol.husk = false;
      pol.group.visible = false;
      pol.stunTimer = 0;
    }
    weapons.stingers.clear();
    // v6.6.0: a fresh life: the furniture and lamp posts stand again, the walls are whole.
    streetDamage.reset();
    for (const o of crew.officers) {
      crew.drop(o);
      o.hide();
      o.model.root.visible = false;
      o.model.reset();
    }
    heliGroup.visible = false;
    heliSpotGroup.visible = false;
    gunnerAimGroup.visible = false;
    curbsideBustMeter.reset();
    cityPilot.reset();
    syncScoreHud();
    showToast(kind === 'BUSTED' ? 'Out of the police station. Keep it clean' : 'Out of hospital and back on the street');
  }

  function mkBtn(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    onTap(b, onClick);
    ctrlEl.appendChild(b);
    return b;
  }

  const modeBtn = mkBtn('Driving (E)', () => toggleOnFoot(true));
  /** Something to stand on beside a boat. */
  const dryAt = (x: number, z: number): boolean => !!waterQuery && !waterQuery.wet(x, z) && !collision.resolveCircle(x, z, 0.4).hit;
  /** Where the feet of whoever wades or swims are: up and down with the waves once they float. */
  function inSea(x: number, z: number): number {
    if (!waterQuery) return 0;
    const still = standHeight(waterQuery, 0, x, z, 0);
    return still + (seaField?.heightAt(x, z) ?? 0) * Math.min(1, -still / SWIM_DEPTH) - (raisedAt?.(x, z) ?? 0);
  }
  /** Off the boat: onto the pier or the sand beside it, else into the water. `climb`: seen to climb out, not just gone from the helm. */
  function leaveBoat(climb = false, thrown: { x: number; z: number } | null = null): void {
    if (!thrown) boarding?.stop();
    const boat = boats?.aboard, left = boats?.leave(dryAt);
    if (!boat || !left) return;
    const to = thrown ? { ...thrown, yaw: Math.atan2(thrown.x - boat.hull.position.x, thrown.z - boat.hull.position.z), dry: false } : left;
    const seen = climb && boat.alive && !!boarding && !!playerModel;
    if (seen) boarding!.leave(boat, playerModel!, { ...to, y: to.dry ? footHeight(to.x, to.z) : inSea(to.x, to.z) });
    player.dismount();
    player.position.set(to.x, to.dry ? footHeight(to.x, to.z) : 0, to.z);
    player.yaw = to.yaw;
    player.resetPose();
    player.resetInterpolation();
    if (!to.dry && !seen && !thrown) splashAt(to.x, to.z, 0.6, 1);
    controls.setDriving(false);
    controls.resetActions();
    syncControlsUi();
  }
  /** Before the player is put somewhere else: off any boat, and done with climbing. */
  function ashore(): void {
    if (boats?.aboard) leaveBoat();
    boarding?.stop();
  }
  /** The eyes of whoever sits at the helm. */
  const helmEye = (b: CurbsideBoats): THREE.Vector3 => hoodEyeAt.copy(boatModel(b.aboard!.kind).eye).applyMatrix4(b.seat.matrixWorld);
  const swimmerAt = new THREE.Vector3();
  /** At a helm: the boat stands in for the car the controls and cameras know. */
  const boatSim = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, slide: 0 };
  /** Own car's reach for getting in (the door prompt's, `doorTarget`), m. */
  const OWN_CAR_REACH = 5.5;
  /**
   * Get out, or in: a car within reach (traffic, police, the player's own). `byPlayer` (the door key / button): with
   * none in reach nothing happens; game code (a job start, the shop, the demo) puts the player in their car anywhere.
   */
  function toggleOnFoot(byPlayer = false): void {
    if (boats?.aboard) {
      leaveBoat(byPlayer);
      if (byPlayer) return;
    }
    if (byPlayer && boarding?.busy) return;
    boarding?.stop();
    const boat = byPlayer && onFoot && !player.ragdoll ? boats?.near(player.position.x, player.position.z) : null;
    if (boat && boats) {
      const thrown = boats.board(boat);
      if (playerModel) boarding?.board(boat, playerModel);
      camRig.yaw = boat.hull.yaw + Math.PI;
      controls.setDriving(true);
      controls.resetActions();
      syncControlsUi();
      showToast(`You took a ${BOAT_NAMES[boat.kind]}`);
      if (thrown || boat.kind === 'police') addHeat(boat.kind === 'police' ? 1 : 0.35, boat.kind === 'police', 'Stolen boat', boat.kind === 'police' ? 'copCarStolen' : 'carTheft');
      return;
    }
    if (!onFoot) {
      // Exit vehicle onto street — resolve against CollisionWorld so exiting beside a wall never clips inside!
      onFoot = true;
      // 1:1 original `Player.exit`: a car left on fire still goes up as the player's own.
      ownLeftBurning = ownCar.burning;
      player.dismount();
      player.group.visible = true;
      player.ragdoll = false;
      const ex = car.position.x + Math.cos(car.yaw) * 2.5;
      const ez = car.position.z - Math.sin(car.yaw) * 2.5;
      const safeExit = collision.resolveCircle(ex, ez, 0.52);
      player.position.set(safeExit.x, citySurfaceHeight(safeExit.x, safeExit.z), safeExit.z);
      player.yaw = car.yaw;
      player.resetPose();
      player.resetInterpolation();
      const left = byPlayer ? doorCar() : null;
      if (left) playerBody?.getOut(left, player.position.x, player.position.z, roomAt);
      camRig.mode = firstPerson ? 'firstPerson' : 'thirdPerson';
      modeBtn.textContent = 'On foot (E)';
      modeBtn.classList.add('on');
      // Original Curbside: the bindings follow foot / car, and held action buttons need a fresh press.
      controls.setDriving(false);
      controls.resetActions();
      syncControlsUi();
      return;
    }

    // On Foot -> Check if near a traffic car or police cruiser to CARJACK / STEAL (Curbside E/Enter)!
    const distOwnCar = Math.hypot(player.position.x - car.position.x, player.position.z - car.position.z);
    let stolenLabel: string | null = null, driver: SidewalkPed | null = null;

    // 1. Check nearby AI moving OR parked GLB vehicles within 5.8m (excluding charred 0-HP wrecks!)
    let bestTrafficIdx = -1;
    let bestTrafficD = 5.8;
    for (let i = 0; i < traffic.agents.length; i++) {
      const ag = traffic.agents[i];
      if (ag.wrecked || (!customJobs && missionCast.tag(ag))) continue;
      const d = Math.hypot(player.position.x - ag.x, player.position.z - ag.z);
      if (d < bestTrafficD) {
        bestTrafficD = d;
        bestTrafficIdx = i;
      }
    }
    if (bestTrafficIdx >= 0 && (bestTrafficD < distOwnCar - 0.8 || distOwnCar > 5.5)) {
      const ag = traffic.agents[bestTrafficIdx];
      const tag = missionCast.tag(ag);
      const named = tag && customJobs?.target(tag);
      const stolenArch = (named && named.archetype ? named.archetype : ag.archetype in VEHICLE_ARCHETYPE_SPECS ? ag.archetype : 'sedan') as VehicleArchetype;
      const wasOccupied = ag.occupied && !ag.parked;
      const wasParked = ag.parked;
      car.position.set(ag.x, citySurfaceHeight(ag.x, ag.z), ag.z);
      car.yaw = ag.yaw;
      car.speed = 0;
      car.resetInterpolation();
      resetCarMotion(playerPhys);
      playerPhys.x = ag.x;
      playerPhys.z = ag.z;
      playerPhys.heading = ag.yaw;
      applyArchetypeVehicle(stolenArch, ag.paintHex, { damage: ag.damage, wear: ag.wear });
      if (tag) missionCast.handoff(ag);
      customJobs?.take(tag);
      if (wasOccupied) {
        // A carjacked car is already running: its engine starts warm (1:1 original `carjack` event).
        activities.event('carjack');
        carAudio.carjacked();
        driver = ejectTrafficDriver(ag, true, false);
        addHeat(ag.isPolice ? 1.0 : 0.35, ag.isPolice, ag.isPolice ? 'Stolen Police Cruiser' : 'Carjacking', ag.isPolice ? 'copCarStolen' : 'carjack');
      } else {
        audio.playWeaponSfx('carHorn');
        addHeat(0.18, false, 'Grand Theft Auto', 'carTheft');
      }
      events.took(ag);
      crewVan.took(ag);
      if (wasParked) {
        // A map's own (Northridge's snowmobiles) leaves the world: the player has it now.
        traffic.takeParked(ag, player.position.x, player.position.z, 62, 138);
      } else {
        traffic.takeAgent(ag, player.position.x, player.position.z, 64, 132);
      }
      stolenLabel = VEHICLE_ARCHETYPE_SPECS[stolenArch].label.toUpperCase();
    } else {
      // 2. Check nearby active duty police cruisers within 5.8m (`loseCar` leaves crew on foot!)
      for (const pol of policeUnits) {
        if (!pol.active) continue;
        const d = Math.hypot(player.position.x - pol.pos.x, player.position.z - pol.pos.z);
        if (d < 5.8 && (d < distOwnCar - 0.8 || distOwnCar > 5.5)) {
          car.position.set(pol.pos.x, 0, pol.pos.z);
          car.yaw = pol.yaw;
          car.speed = 0;
          car.resetInterpolation();
          resetCarMotion(playerPhys);
          playerPhys.x = pol.pos.x;
          playerPhys.z = pol.pos.z;
          playerPhys.heading = pol.yaw;
          customJobs?.take();
          applyArchetypeVehicle(pol.archetype, pol.boundHex || POLICE_PAINT_HEX, { damage: pol.phys.damage, wear: pol.wear });
          carAudio.carjacked();
          policeForce.loseCar(pol.slotIndex);
          pol.active = false;
          pol.group.visible = false;
          stolenLabel = VEHICLE_ARCHETYPE_SPECS[pol.archetype].label.toUpperCase();
          addHeat(1.0, true, 'Stolen Police Cruiser', 'copCarStolen');
          break;
        }
      }
    }
    // Your own car blew up: nobody gets back into a wreck (1:1 original `Player.enter`).
    if (!stolenLabel && ownCar.wrecked) {
      showToast('That car is a wreck. Find another');
      return;
    }
    // Never back into the own car from across the map (after a bust, from the police station's steps).
    if (!stolenLabel && byPlayer && distOwnCar > OWN_CAR_REACH) return;
    if (!stolenLabel && ownCarSinking()) {
      // Nobody gets back into a car that is going down; the game puts them into it once it is out.
      if (byPlayer) return;
      salvageOwnCar();
    }

    onFoot = false;
    player.group.visible = false;
    player.ragdoll = false;
    // A bike on its side is stood back up (1:1 original `boardVehicle`).
    playerTipped = false;
    playerLean = 0;
    knockdown.clear();
    camRig.mode = firstPerson ? 'firstPerson' : 'chase';
    camRig.yaw = car.yaw + Math.PI - 0.14;
    modeBtn.textContent = 'Driving (E)';
    modeBtn.classList.remove('on');
    if (stolenLabel) showToast(`You took a ${stolenLabel}`);
    controls.setDriving(true);
    controls.resetActions();
    // Getting in: the radio's "now playing" card drops in (Original Curbside ui/radioToast.ts).
    showRadioCard();
    syncControlsUi();
    const taken = byPlayer ? doorCar() : null;
    if (taken) playerBody?.getIn(taken, roomAt);
    // Whoever sat there comes out by their door, the player's too if it is the same one.
    if (taken && driver && player.position.distanceTo(car.position) < 12) {
      const theirs = playerBody?.cars.sideOf(taken.root) ?? null, { x, z } = driver;
      if (carExits.getsOut(walkers[driver.id], taken, x, z, true, theirs) && walkers[driver.id].way!.shared) playerBody!.cars.early();
    }
  }

  const TIMES = [
    { label: 'Night Neon', hour: 21.8 },
    { label: 'Sunset', hour: 17.4 },
    { label: 'Day', hour: 13.5 },
  ];
  let timeIdx = 0;
  const timeBtn = mkBtn('Night Neon', () => {
    timeIdx = (timeIdx + 1) % TIMES.length;
    // v6.5.0: glide there (the sun, shadows, lamps and exposure move smoothly) instead of snapping.
    clock.slewTo(TIMES[timeIdx].hour, 1.5);
    timeBtn.textContent = TIMES[timeIdx].label;
  });

  const WEATHERS: CurbsideWeatherMode[] = ['auto', 'rain', 'storm', 'clear', 'snow'];
  let wIdx = Math.max(0, WEATHERS.indexOf(defaultWeather));
  const weatherBtn = mkBtn(defaultWeather[0].toUpperCase() + defaultWeather.slice(1), () => {
    wIdx = (wIdx + 1) % WEATHERS.length;
    curbsideWeather.force(WEATHERS[wIdx]);
    weatherBtn.textContent = WEATHERS[wIdx][0].toUpperCase() + WEATHERS[wIdx].slice(1);
  });

  const radioBtn = mkBtn(radioAudio.getStationLabel().split(' ')[0], () => cycleRadio());
  const carModelBtn = mkBtn(`${PLAYER_ARCHETYPES[playerCarIdx].label}`, () => {
    applyPlayerCarModel(playerCarIdx + 1);
    carModelBtn.textContent = `${PLAYER_ARCHETYPES[playerCarIdx].label}`;
    showToast(`Now driving: ${PLAYER_ARCHETYPES[playerCarIdx].label}`);
  });
  const avatarBtn = mkBtn('Avatar A', () => {
    applyPlayerAvatar(playerAvatarIdx + 1);
    avatarBtn.textContent = playerAvatarIdx === 0 ? 'Avatar A' : 'Avatar B';
    showToast(`Now playing: ${playerAvatarIdx === 0 ? 'Avatar A' : 'Avatar B'}`);
  });
  mkBtn('Next weapon (Q)', () => cycleWeapon(1));
  mkBtn('Refill weapons', () => {
    weapons.refillAll();
    syncControlsUi();
    audio.playChime(3);
    showToast('All weapons refilled');
  });
  mkBtn('Street race', () => startRace(streetRace.index + 1));
  const switchBeams = (): void => showToast(headlights.toggle() ? 'High beams' : 'Low beams');
  mkBtn('High beams', switchBeams);
  mkBtn('Story & Modes', () => parityModal.open('modes'));
  mkBtn('Shop', () => parityModal.open('shop'));
  mkBtn('Places', () => parityModal.open('maps'));

  function cycleRadio(): void {
    radioAudio.cycleStation();
    settings.station = radioAudio.dial ?? undefined;
    save.save({ settings });
    radioBtn.textContent = `${radioAudio.getStationLabel().split(' ')[0]}`;
    showRadioCard();
  }

  // The radio's "now playing" card (Original Curbside ui/radioToast.ts): drops in under ❚❚ on a station change
  // or getting into a car; tap it (touch) or press R (keyboard) / Select (pad) for the next station.
  let radioHideTimer = 0;
  let radioGoneTimer = 0;
  const radioHint = radioCard.querySelector('small')!;
  const radioName = radioCard.querySelector('b')!;
  const radioSong = radioCard.querySelector<HTMLElement>('.radio-song')!;
  function showRadioCard(): void {
    const np = radioAudio.getNowPlaying();
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    radioHint.textContent = `Now playing · ${coarse ? 'tap to tune' : 'R to tune'}`;
    radioName.textContent = np ? np.station : 'Radio off';
    radioSong.textContent = np ? `${np.title} — ${np.artist}` : '';
    radioSong.hidden = !np;
    window.clearTimeout(radioHideTimer);
    window.clearTimeout(radioGoneTimer);
    radioCard.hidden = false;
    // Next frame, so the slide-in transition runs from the hidden position.
    requestAnimationFrame(() => radioCard.classList.add('in'));
    radioHideTimer = window.setTimeout(() => {
      radioCard.classList.remove('in');
      radioGoneTimer = window.setTimeout(() => (radioCard.hidden = true), 400);
    }, 2600);
  }
  radioCard.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    cycleRadio();
  });

  const audioBtn = mkBtn(settings.sound ? 'Sound on' : 'Sound off', () => {
    const on = !settings.sound;
    applyCurbsideSettingsPatch({ sound: on });
    if (on) {
      const np = radioAudio.getNowPlaying();
      if (np) showToast(`${np.station}: ${np.title}, ${np.artist}`);
    }
  });

  audioBtn.classList.toggle('on', settings.sound);

  await rest('shop, opening, toolbar');
  // Mount Full Curbside Pause / Modes / Worlds / Shop / Exports / Garage / Progress / Settings / Talk-To Modal
  const parityModal = new ParityModalController({
    currentMapId,
    getCash: () => cash,
    getTotalCred: () => save.data.totalCred ?? 0,
    getPerks: () => save.data.perks,
    getOwnedUpgrades: () => ownedUpgrades,
    getPassedJobs: jobsDoneHere,
    getPassedFrenzies: frenziesDoneHere,
    getFoundPackages: () => foundPkgSet.size,
    getTotalPackages: () => packageDefs.length,
    getRacesWon: () => countRacesWon(),
    getTotalRaces: () => Math.max(1, mapContent.races?.length ?? 6),
    getExportsDone: () => exportsDoneSet,
    getExportList: () => exportList,
    getTaxiCompleted: () => save.data.taxiCompleted ?? 0,
    getChaosMedal: () => !!(save.data.chaosMedal),
    getStampsEarned: () => stampsSet,
    getAllJobs: () => missionEngine.allJobs,
    getAllFrenzies: () => mapContent.frenzies ?? [],
    getSettings: () => settings,
    getObserveMode: () => observeMode,
    // Original Curbside: pausing and resuming forget everything held (a thumb still down takes its stick back when it moves).
    onPauseChange: (p) => {
      paused = p;
      sound.sync();
      controls.resetAll();
    },
    onStartJob: (job: MapJobDef) => {
      endRace();
      const snap = missionEngine.startJob(job);
      routeJob();
      if (snap.dialogue.length > 0) showDialogue(snap.dialogue[0].who, snap.dialogue[0].text, 6.0);
      radioAudio.playSting('go');
      showToast(`${sentence(job.title)}: ${snap.stepText}`);
    },
    onStartFrenzy: (fz: MapFrenzyDef) => {
      driftSeconds = 0;
      frenzyEngine.start(fz);
      if (fz.gift && custom) {
        const w = WEAPON_SPECS.find(w => w.id === fz.gift);
        if (w) weapons.addAmmo(w.id, w.pickupAmmo);
      } else if (fz.gift) weapons.refillAll();
      radioAudio.playSting('go');
      showToast(`Frenzy: ${frenzyGoal(fz.goal, fz.target)} in ${fz.seconds} seconds`);
    },
    getLightsOut: () => (lightsOut ? { done: storySave.missions.includes(LIGHTS_OUT_ID), reward: LIGHTS_OUT_REWARD } : null),
    onStartLightsOut: startLightsOut,
    onStartChaosRun: () => {
      chaosRun.start();
      weapons.refillAll();
      radioAudio.playSting('go');
      showToast('Two minutes. 15,000 for bronze, 40,000 for silver, 80,000 for gold');
    },
    onStartTaxi: () => {
      endRace();
      applyArchetypeVehicle('taxi');
      if (onFoot) toggleOnFoot();
      const n = realRoadNodes[Math.floor(Math.random() * realRoadNodes.length)];
      const dist = Math.hypot(n.x - car.position.x, n.z - car.position.z);
      sideJobs.startTaxiFare(n.x, n.z, dist);
      routeMission(n);
      showToast('Taxi: follow the route to drop off your fare');
    },
    onStartService: (role) => {
      endRace();
      applyArchetypeVehicle(SERVICE_VEHICLES[role]);
      if (onFoot) toggleOnFoot();
      sideJobs.serviceRole = role;
      const n = realRoadNodes[Math.floor(Math.random() * realRoadNodes.length)];
      sideJobs.serviceTarget = { x: n.x, z: n.z };
      routeMission(n);
      if (role === 'icecream') radioAudio.playIceCreamChime();
      awardStamp('van-nicked');
      showToast(`${SERVICE_NAMES[role]}: go to the marked call`);
    },
    onToggleObserve: () => {
      observeMode = !observeMode;
      if (observeMode) {
        observeSandbox.enter(camera);
      } else {
        leaveObserve();
        showToast('Back to the street');
      }
    },
    currentMap: cityData,
    customDrive: !!custom,
    onImportCustomMap: (jsonText) => {
      sessionStorage.setItem(CUSTOM_MAP_KEY, jsonText);
      const u = new URL(location.href);
      u.searchParams.set('map', 'custom');
      u.searchParams.set('play', '1');
      u.searchParams.delete('afterhours');
      // Another map than the one Studio sent here: no way back to that draft, and progress of its own.
      u.searchParams.delete('studio');
      u.searchParams.delete('testdrive');
      location.assign(u.href);
    },
    onBuyItem: (item: ShopItem) => {
      if (cash < item.price) return 'Not enough cash!';
      cash -= item.price;
      progressHud?.setCash(cash, -item.price);
      if (item.kind === 'upgrade') {
        ownedUpgrades.add(item.id);
        save.save({ cash, ownedUpgrades: [...ownedUpgrades] });
        // TOUGH SKIN: the new max health at once, topped up to it (original `applyUpgrades(true)`).
        playerHealth.setMaxHealth(playerMaxHealth(), true);
      } else if (item.kind === 'armour') {
        playerHealth.addArmour(MAX_ARMOUR);
        save.save({ cash });
      } else if (item.kind === 'ammo') {
        weapons.refillAll();
        save.save({ cash });
      }
      flushStorySave();
      syncScoreHud();
      radioAudio.playSting('pass');
      showToast(`Bought: ${item.name}`);
      return 'Purchased!';
    },
    onSelectVehicle: (arch) => {
      applyArchetypeVehicle(arch);
      if (onFoot) toggleOnFoot();
      carModelBtn.textContent = `${VEHICLE_ARCHETYPE_SPECS[arch].label}`;
      showToast(`Now driving: ${sentence(VEHICLE_ARCHETYPE_SPECS[arch].label)}`);
    },
    onUpdateSettings: applyCurbsideSettingsPatch,
    getGangRespectSummary: () => {
      return gangDirector.gangs.map((g) => `${g.name}, ${g.turf}: ${gangDirector.getStanding(g.id)} (${gangDirector.getRespect(g.id)})`).join(' · ');
    },
    onExportSaveJson: () => {
      if (!profile) throw Error('Storage unavailable.');
      flushStorySave();
      return exportProfile(profile);
    },
    onRestoreSave: text => {
      if (!profile || custom) throw Error('Return to a campaign map to restore saves.');
      importProfile(profile, text);
      restoring = true;
      location.reload();
    },
  });

  function handleTalkChoiceId(choiceId: import('./citizensAndGangs').TalkChoiceId): void {
    const realCit = citizenRoster.people[activeTalkCitizenId] ?? citizenRoster.people[0];
    if (!realCit) {
      talkPanel.hide();
      return;
    }
    const res = evaluateTalkChoice(choiceId, realCit, citizenRoster, citizenMemory, townNews, sky.hour, cash, nextCrowdRand);
    if (res.cashDelta !== 0) earnCash(res.cashDelta);
    if (res.cashDelta > 0 && choiceId === 'threaten') {
      const pPos = onFoot ? player.position : car.position;
      townNews.note('mugging', pPos.x, pPos.z);
    }
    if (res.heatDelta > 0) addHeat(res.heatDelta, false, 'Mugging', 'assault');
    if (talkTargetPed) {
      const pos = onFoot ? player.position : car.position;
      if (res.provokeFight) crowd.provoke(talkTargetPed, pos.x, pos.z);
      else if (res.flee) crowd.scare(talkTargetPed, pos.x, pos.z, 6.0);
    }
    showDialogue(realCit.first, res.reply, 4.8);
    if (res.closePanel) {
      talkPanel.hide();
      activeTalkCitizenId = -1;
    } else {
      talkPanel.show(
        { name: `${realCit.first} ${realCit.last}`, role: realCit.title },
        { text: res.reply, said: CURBSIDE_TALK_CHOICES.find((c) => c.id === choiceId)?.label },
        cash >= 20,
        false,
      );
    }
  }
  talkPanel.onChoose = (choiceId) => handleTalkChoiceId(choiceId);

  function openNearestCitizenTalk(): void {
    const pos = onFoot ? player.position : car.position;
    let bestPed: SidewalkPed | null = null;
    let bestD = Infinity;
    for (let i = 0; i < crowd.pedestrians.length; i++) {
      const p = crowd.pedestrians[i];
      if (p.mode === 'down') continue;
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d < bestD) { bestD = d; bestPed = p; }
    }
    talkTargetPed = bestPed;
    const cid = bestPed && bestPed.citizenId >= 0 ? bestPed.citizenId : 0;
    const realCit = citizenRoster.people[cid] ?? citizenRoster.people[0];
    if (bestPed) {
      bestPed.speed = 0;
      bestPed.yaw = Math.atan2(pos.x - bestPed.x, pos.z - bestPed.z);
      barkSystem.say(bestPed.id, realCit.id, 'hello', sky.hour, nextCrowdRand, true);
    }
    activeTalkCitizenId = realCit.id;
    talkPanel.show(
      { name: `${realCit.first} ${realCit.last}`, role: realCit.title },
      { text: `${realCit.first} looks your way. What do you say?` },
      cash >= 20,
      false,
    );
  }

  function buildStatsModel(): StatsModel {
    const allJobs = missionEngine.allJobs;
    const passedJobs = jobsDoneHere();
    const allFrenzies = mapContent.frenzies ?? [];
    const passedFrenzies = frenziesDoneHere();
    const racesWon = countRacesWon();
    const totalRaces = Math.max(1, mapContent.races?.length ?? 6);
    const taxiFares = save.data.taxiCompleted ?? 0;
    const pct =
      computeCompletionPct({
        jobsPassed: passedJobs.size,
        totalJobs: allJobs.length,
        frenziesPassed: passedFrenzies.size,
        totalFrenzies: allFrenzies.length,
        packagesFound: foundPkgSet.size,
        totalPackages: packageDefs.length,
        racesWon,
        totalRaces,
        exportsDone: exportsDoneSet.size,
        taxiFares,
        chaosMedal: Boolean(save.data.chaosMedal),
      }) / 100;
    const lvl = levelFor(save.data.totalCred ?? 0);
    return {
      completion: pct,
      cash,
      sections: [
        {
          title: 'To do',
          rows: [
            { label: 'Jobs', value: `${passedJobs.size} / ${allJobs.length}`, bar: allJobs.length ? passedJobs.size / allJobs.length : 0 },
            { label: 'Frenzies', value: `${passedFrenzies.size} / ${allFrenzies.length}`, bar: allFrenzies.length ? passedFrenzies.size / allFrenzies.length : 0 },
            { label: 'Packages', value: `${foundPkgSet.size} / ${packageDefs.length}`, bar: packageDefs.length ? foundPkgSet.size / packageDefs.length : 0 },
            { label: 'Races', value: `${racesWon} / ${totalRaces}`, bar: totalRaces ? racesWon / totalRaces : 0 },
            { label: 'Taxi fares', value: `${taxiFares}` },
            { label: 'Chaos Run', value: save.data.chaosMedal ? 'Medal won' : 'No medal yet', medal: save.data.chaosMedal ? 'gold' : null },
          ],
          chips: {
            label: 'Cars for the docks',
            items: exportList.map((e) => ({ text: sentence(e.label), done: exportsDoneSet.has(e.id) })),
          },
        },
        {
          title: 'Reputation',
          rows: [
            { label: 'Cred level', value: String(lvl.level), bar: lvl.need ? lvl.into / lvl.need : 1 },
            { label: 'Best run', value: `${(save.data.bestCred ?? 0).toLocaleString()}` },
            { label: 'Stamps', value: `${stampsSet.size} / ${STAMPS.length}`, bar: STAMPS.length ? stampsSet.size / STAMPS.length : 0 },
            { label: 'Safehouse upgrades', value: `${ownedUpgrades.size}` },
          ],
        },
      ],
    };
  }

  function openShopSheet(): void {
    frontDoor.openPanel(shopSheet);
    shopSheet.open(
      {
        state: (id) => {
          const item = SHOP_ITEMS.find((s) => s.id === id);
          if (!item) return 'locked';
          return evaluateShopItemState(
            { id: item.id, price: item.price, unlockMission: item.after, upgrade: item.kind === 'upgrade' },
            { cash, ownedUpgrades, passedMissions: missionEngine.passedIds },
          );
        },
        buy: (id) => {
          const item = SHOP_ITEMS.find((s) => s.id === id);
          if (!item) return false;
          const st = evaluateShopItemState(
            { id: item.id, price: item.price, unlockMission: item.after, upgrade: item.kind === 'upgrade' },
            { cash, ownedUpgrades, passedMissions: missionEngine.passedIds },
          );
          if (st !== 'ok') return false;
          cash -= item.price;
          progressHud?.setCash(cash, -item.price);
          if (item.kind === 'upgrade') {
            ownedUpgrades.add(item.id);
            save.save({ cash, ownedUpgrades: [...ownedUpgrades] });
            playerHealth.setMaxHealth(playerMaxHealth(), true);
          } else if (item.kind === 'armour') {
            playerHealth.addArmour(MAX_ARMOUR);
            save.save({ cash });
          } else if (item.kind === 'ammo') {
            weapons.refillAll();
            save.save({ cash });
          }
          flushStorySave();
          syncScoreHud();
          radioAudio.playSting('pass');
          return true;
        },
        cash: () => cash,
      },
      () => frontDoor.closePanel(shopSheet),
      controls.lastDevice !== 'touch',
    );
  }

  function openProgressSheet(): void {
    frontDoor.openPanel(statsSheet);
    statsSheet.open(buildStatsModel(), () => frontDoor.closePanel(statsSheet), controls.lastDevice !== 'touch');
  }
  await rest('the city menu');
  // ---- Front-Door UI (Task 31: 1:1 Title, Pause, Options with Point/Classic, Character, How-to-Play, Countdown) ----
  const frontDoorSettingsStore = createCurbsideSettingsStore(profile);
  frontDoorSettingsStore.update({
    steering: settings.touchSteering === 'classic' ? 'classic' : 'directional',
    leftHanded: settings.leftHanded,
    musicVolume: settings.musicVol,
    sfxVolume: settings.sfxVol,
    screenFilter: settings.crtFilter,
  });
  haptics.enabled = frontDoorSettingsStore.current.haptics;
  let pauseReason: PauseReason = 'paused';
  let soundCheckTimer = 0;
  let frontDoor!: FrontDoor;

  function setFrontDoorPaused(next: boolean, reason: PauseReason = 'paused'): void {
    const changed = next !== paused;
    paused = next;
    pauseReason = reason;
    if (next) frontDoor.showPause(reason);
    else frontDoor.hidePause();
    if (!changed) return;
    controls.resetAll();
    sound.sync();
  }

  function applyCurbsideSettingsPatch(patch: Partial<CurbsideSettings>): void {
    Object.assign(settings, patch);
    if (patch.cameraStyle) setCameraMode(patch.cameraStyle);
    if (patch.batterySaver !== undefined) {
      pacing = new PhonePacing(urlParams, patch.batterySaver);
      loop.setFrameCap(pacing.frameCap);
      setPace();
    }
    save.save({ settings });
    sound.sync();
    citySounds.voiceLevel = (settings.voiceVol ?? 0.8) / 0.8;
    audio.kit.plain = settings.sound3d === false;
    if (patch.sound !== undefined) {
      if (patch.sound) sound.activate();
      audioBtn.textContent = settings.sound ? 'Sound on' : 'Sound off';
      audioBtn.classList.toggle('on', settings.sound);
    }
    document.body.classList.toggle('crt-on', settings.crtFilter);
    pad.setLeftHanded(settings.leftHanded);
    pad.setSteering(settings.touchSteering);
    controls.steering = settings.touchSteering;
    frontDoorSettingsStore.update({
      steering: settings.touchSteering === 'classic' ? 'classic' : 'directional',
      leftHanded: settings.leftHanded,
      musicVolume: settings.musicVol,
      sfxVolume: settings.sfxVol,
      screenFilter: settings.crtFilter,
    });
    applyLookSettings();
    applyHandlingSettings();
    applyReadingSettings();
  }

  /** Text size, words on screen, marker colours, motion and the driving display, on every screen at once. */
  function applyReadingSettings(): void {
    const on = document.documentElement.dataset;
    const mark = (key: string, value: string | false): void => {
      if (value) on[key] = value;
      else delete on[key];
    };
    mark('text', settings.textSize !== undefined && settings.textSize !== 'normal' && settings.textSize);
    mark('subtitles', settings.subtitles !== undefined && settings.subtitles !== 'on' && settings.subtitles);
    mark('markers', settings.safeColours === true && 'safe');
    mark('motion', settings.reduceMotion === true && 'reduced');
    markerColour = tokenColours();
    hud.mode = settings.hud ?? 'smart';
  }
  applyReadingSettings();

  const frontDoorSettingsSections = settingsSections({
    get settings() { return settings; },
    apply: applyCurbsideSettingsPatch,
    vibration: () => frontDoorSettingsStore.current.haptics,
    setVibration: (on) => { haptics.enabled = on; frontDoorSettingsStore.update({ haptics: on }); },
    handling: () => driver.mode,
    quality: () => host.picture.choice,
    setQuality: (choice) => host.picture.choose(choice),
    qualityLine: () => host.picture.line(pipeline.tier),
    batterySaver: () => pacing.frameCap === 30,
    setBatterySaver: (on) => {
      urlParams.delete('pace');
      applyCurbsideSettingsPatch({ batterySaver: on });
    },
    hdrPossible: () => pipeline.hdr.possible,
    testSound: () => {
      const btn = frontDoorSettingsSheet.root.querySelector('[data-setting="testSound"] button');
      const result = sound.test();
      if (!btn) return;
      btn.textContent = result;
      window.clearTimeout(soundCheckTimer);
      soundCheckTimer = window.setTimeout(() => { btn.textContent = 'Test sound'; }, 1200);
    },
    practice: () => {
      const url = new URL(location.href);
      url.searchParams.set('course', 'driving');
      url.searchParams.set('from', 'driving-settings');
      url.searchParams.set('handling', driver.mode);
      url.searchParams.set('horizontal', settings.horizontalStick ? '1' : '0');
      url.searchParams.set('left', settings.leftHanded ? '1' : '0');
      url.searchParams.set('rumble', haptics.enabled ? '1' : '0');
      url.searchParams.set('reduced', settings.reduceMotion ? '1' : '0');
      url.searchParams.set('volume', String(settings.sound ? settings.sfxVol : 0));
      window.open(url, '_blank', 'noopener');
    },
    replayOpening: () => {
      storySave.opening = false;
      coldOpen.phase = 'idle';
      flushStorySave();
      showToast('The opening plays next time you press Drive');
    },
    copyReport: async () => ((await debugDiag.copyReport()) ? 'Copied' : 'Not allowed'),
    shareSession: async () => ({ shared: 'Shared', saved: 'Saved', closed: '', nothing: 'Nothing yet' })[await debugDiag.saveSession()],
    version: CURBSIDE_GAME_VERSION,
    openVersions: () => frontDoor.openVersions(),
  });

  await rest('settings');
  const frontDoorSettingsSheet = new SettingsSheet(document.body, {
    title: 'Settings',
    sections: frontDoorSettingsSections,
    onClose: () => {
      frontDoor.closePanel(frontDoorSettingsSheet);
      // Once, on what they left it at: a press at a time goes past levels nobody wants loaded.
      const level = host.picture.settle();
      if (level && level !== levelChange.level) void applyTier(level);
    },
  });

  const frontDoorInput: FrontDoorInputSource = {
    get lastDevice(): InputDevice {
      return controls.lastDevice;
    },
    consumePause: () => (parityModal.isOpen || ended || dialogueCard.isOpen ? 0 : controls.consumePause()),
    consumeNav: () => (parityModal.isOpen || (ended && !perkCard.isOpen) ? null : controls.consumeNav()),
  };

  /** For the world map: this place as it is now, any other as its own save left it. */
  function placeStatus(id: string): PlaceStatus {
    if (id === currentMapId) {
      return {
        open: true,
        hour: clock.hour,
        weather: weather.snowIntensity > 0.05 ? 'snow' : weather.rainIntensity > 0.05 ? 'rain' : 'clear',
        progress: { jobs: jobsDoneHere().size, packages: foundPkgSet.size, races: countRacesWon() },
        visited: true,
      };
    }
    let text: string | null = null;
    try {
      text = localStorage.getItem(namespace + worldSaveKey(id));
    } catch {
      // Blocked storage: nothing is known of it.
    }
    const { weather: left, visited, ...progress } = progressFromSave(text);
    const open = Object.hasOwn(CURBSIDE_MAPS, id);
    return { open, hour: open ? CURBSIDE_MAPS[id as CurbsideMapId].defaultHour : 12, weather: left, progress, visited };
  }

  /** A cut: black, then the scene comes up. */
  const cutEl = document.createElement('div');
  cutEl.className = 'scene-cut';
  document.body.append(cutEl);
  function cutFromBlack(ms = 650): void {
    cutEl.animate?.([{ opacity: 1 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], { duration: ms, easing: 'ease-out' });
  }

  // Behind the title: the streets round where the player starts. A preview has its own camera.
  const titleCamera = new TitleCamera(planTitleShots(graph, car.position), citySurfaceHeight, {
    fade: (alpha) => frontDoor.title.setFade(alpha),
    shot: (shot) => frontDoor.title.showCaption(`${properName(city.getDistrictAt(shot.at.x, shot.at.z).name)} · ${atlasPlace(currentMapId)?.name ?? ''}`),
    still: () => settings.reduceMotion === true,
  });
  const inTitleView = (): boolean => frontDoor.inTitle && !observeMode && !inPreview();
  /** From the title's shot to the player's own camera. */
  function leaveTitleView(): void {
    setCameraMode(firstPerson ? 'firstPerson' : settings.cameraStyle);
    camRig.snap();
    cutFromBlack();
  }

  frontDoor = new FrontDoor(
    document.body,
    document.getElementById('paused')!,
    frontDoorInput,
    {
      startGame: () => {
        document.body.dataset.scene = 'play';
        leaveTitleView();
        setFrontDoorPaused(false);
        if (!storySave.opening && place.story.openingJob !== null && !urlParams.has('smoke') && !urlParams.has('bench')) {
          startColdOpenSequence();
        }
      },
      enterTitle: () => {
        document.body.dataset.scene = 'title';
        leaveObserve();
        setFrontDoorPaused(false);
        titleCamera.reset();
        frontDoor.showTitle(save.data.bestCred);
      },
      restart: () => {
        respawnRun('WASTED');
        if (!urlParams.has('bench')) {
          setFrontDoorPaused(true, 'rotate');
          frontDoor.countdown.start(() => setFrontDoorPaused(false));
        }
      },
      setPaused: setFrontDoorPaused,
      isPaused: () => paused,
      pauseReason: () => pauseReason,
      applyUpdate: () => location.reload(),
    },
    {
      version: CURBSIDE_GAME_VERSION,
      buildId: CURBSIDE_STANDALONE ? CURBSIDE_BUILD : `Fresnel ${ENGINE_VERSION}`,
      getCharacter: () => frontDoorSettingsStore.current.character,
      setCharacter: (c) => frontDoorSettingsStore.update({ character: c }),
      getTouchSettings: () => ({
        leftHanded: settings.leftHanded,
        steering: settings.touchSteering === 'classic' ? 'classic' : 'directional',
      }),
      onSettingsChange: (fn) => frontDoorSettingsStore.subscribe(() => fn()),
      settingsSheet: frontDoorSettingsSheet,
      world: {
        here: currentMapId,
        status: placeStatus,
        onGo: (id) => {
          // 6.18.0: in this page, straight into play there.
          flushStorySave();
          host.switchMap(id as CurbsideMapId, 'switch');
        },
      },
    },
    uiAudio,
  );
  frontDoor.pause.where = () => {
    const at = onFoot ? player.position : car.position;
    return `${properName(city.getDistrictAt(at.x, at.z).name)} · ${formatHour(clock.hour)} · $${cash.toLocaleString('en-US')}`;
  };

  const currentTitleOffer = (): TitleOffer =>
    titleOffer(
      { opening: storySave.opening, missions: storySave.missions, unlocks: storySave.unlocks },
      Boolean(frontDoorSettingsStore.current.testTools),
      { mapId: currentMapId },
    );

  if (!custom) frontDoor.title.addMode({
    id: 'afterhours', label: 'After Hours', icon: 'moon', sub: 'Three night drives',
    onSelect: () => { location.assign(location.pathname + '?map=' + currentMapId + '&afterhours=1'); }
  });
  if (!custom) frontDoor.title.addMode({
    id: 'street-detail', label: 'Street detail', icon: 'car', sub: place.title.detail,
    onSelect: () => { location.assign(location.pathname + '?map=' + currentMapId + '&detail=1&sport=1'); }
  });
  frontDoor.title.gateExtras(() => currentTitleOffer().extras);
  frontDoor.title.addMode({
    id: 'chaos',
    label: 'Chaos Run',
    icon: 'flame',
    sub: 'Two minutes, all points',
    shown: () => currentTitleOffer().sideModes,
    onSelect: () => {
      document.body.dataset.scene = 'play';
      setFrontDoorPaused(false);
      parityModal.open('modes');
    },
  });
  frontDoor.title.addStandardEntries({
    onMyMaps: () => {
      frontDoor.title.hide();
      document.body.dataset.scene = 'play';
      parityModal.open('maps');
    },
    onObserve: {
      sub: place.title.observe,
      activate: () => {
        document.body.dataset.scene = 'play';
        setFrontDoorPaused(false);
        setAutoDemo(true);
      },
      shown: () => currentTitleOffer().observe,
    },
  });
  frontDoor.pause.addButton('Observe', 'eye', () => {
    setFrontDoorPaused(false);
    setAutoDemo(true);
  }, () => currentTitleOffer().observe);
  frontDoor.pause.setMap(() => {
    worldMap.show(controls.lastDevice !== 'touch');
  });
  // A test drive from Studio (`studio/driveReturn.ts`): its way back is hidden while a menu is open.
  const editTown = document.getElementById('edit-town');
  if (editTown) frontDoor.pause.addCorner('Edit town', 'wrench', () => editTown.click());
  frontDoor.pause.addButton('World map', 'globe', () => frontDoor.openWorldMap());
  frontDoor.pause.addButton('Progress', 'medal', () => openProgressSheet());
  frontDoor.pause.addButton('Shop', 'bag', () => openShopSheet());
  frontDoor.pause.addButton('Story & Modes', 'book', () => {
    setFrontDoorPaused(false);
    parityModal.open('modes');
  });

  onTap(pauseBtn, () => {
    if (!ended && !frontDoor.inTitle) frontDoor.openPause();
  }, hudTap);
  onTap(document.getElementById('talk-btn')!, () => openNearestCitizenTalk(), hudTap);

  const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
  const roadMetres = roadMetresOf(graph.edges);
  /**
   * v6.6.2: size the load-sized pools to tier `t` (`LOAD_SIZES`): traffic and parked cars, the crowd, rain and snow,
   * the blasts' effects, and the phone tier's sun-shadow casters (traffic, people, police, civic fleets). Idempotent.
   */
  function applyLoadSizes(t: QualityTier): void {
    const z = loadSizesOf(t);
    isPhoneTier = t === 'phone';
    const at = onFoot ? player.position : car.position;
    const room = streetLoad(z, roadMetres);
    traffic.setDensity(z.moving, room.parked, at.x, at.z);
    crowd.setDensity(room.crowd);
    phoneWeather?.update(false, 0, 0);
    weather.setDensity(z.weather);
    carDamageDeps.fxScale = z.fx;
    traffic.setCastShadows(!isPhoneTier);
    characterBodies.setCastShadows(!isPhoneTier);
    smallShadows();
    for (const m of civicFleetMeshes) m.castShadow = !isPhoneTier;
    // A police model's own shadow casters are its model's (`syncPoliceUnitVisualModel`); the phone tier turns them off.
    if (isPhoneTier) {
      for (const pol of policeUnits) {
        pol.glbRoot?.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.castShadow = false;
        });
      }
    }
  }

  /**
   * 6.10.1: a tier change shows the "Applying graphics settings…" notice first and only then does the main-thread work
   * (the effects layer, ragdoll caps, the load-sized pools, the shadow map), one step per painted frame, before the
   * pipeline's background apply. Done in one go on the click it froze the page for 3.2–3.7 s with no notice (Quadro
   * P1000 re-test of 6.10.0). `tierStepMs` keeps each step's time for the bench / tests.
   */
  const tierStepMs: Record<string, number> = {};
  let tierNoticeEl: HTMLDivElement | null = null;
  function showTierNotice(on: boolean): void {
    if (on && !tierNoticeEl) {
      tierNoticeEl = document.createElement('div');
      tierNoticeEl.dataset.curbsideApplying = '1';
      tierNoticeEl.textContent = 'Applying graphics settings…';
      Object.assign(tierNoticeEl.style, {
        position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)', padding: '8px 16px',
        borderRadius: '999px', background: 'rgba(10, 14, 22, 0.86)', color: '#e6f0ff',
        font: '600 13px/1.2 system-ui, -apple-system, sans-serif', letterSpacing: '0.02em',
        boxShadow: '0 4px 18px rgba(0, 0, 0, 0.4)', border: '1px solid rgba(140, 190, 255, 0.3)', zIndex: '9999',
        pointerEvents: 'none',
      });
      document.body.appendChild(tierNoticeEl);
    }
    if (tierNoticeEl) tierNoticeEl.style.display = on ? 'block' : 'none';
  }
  /** Resolves after the browser has painted a frame (two animation frames). */
  const afterPaint = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  let tierHoldCanvas: HTMLCanvasElement | null = null;
  function captureTierHold(): void {
    if (tierHoldCanvas) return;
    const src = pipeline.renderer.domElement as HTMLCanvasElement;
    const rect = src.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width)), h = Math.max(1, Math.round(rect.height));
    // Draw one clean frame synchronously right before `drawImage` so WebGPU's swapchain image isn't cleared yet.
    try { pipeline.render(0); } catch { /* fall back to calm card below */ }
    const hold = document.createElement('canvas');
    hold.dataset.curbsideHold = '1';
    hold.width = w;
    hold.height = h;
    Object.assign(hold.style, {
      position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      pointerEvents: 'none', zIndex: '2',
    });
    const ctx = hold.getContext('2d');
    if (ctx) {
      let ok = false;
      try {
        ctx.drawImage(src, 0, 0, w, h);
        ok = ctx.getImageData(Math.floor(w / 2), Math.floor(h / 2), 1, 1).data[3] >= 10;
      } catch { ok = false; }
      if (!ok) {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#182434');
        g.addColorStop(1, '#101824');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }
    document.body.appendChild(hold);
    tierHoldCanvas = hold;
  }
  function releaseTierHold(): void {
    tierHoldCanvas?.remove();
    tierHoldCanvas = null;
  }
  async function applyTier(t: QualityTier): Promise<void> {
    tierBtns.forEach((b, i) => b.classList.toggle('on', tiers[i] === t));
    if (t === levelChange.level) {
      if (!levelChange.busy) pipeline.setQuality(t, tierLook(t));
      return;
    }
    // The next place was being got ready for the old tier.
    host.road.forget();
    const from = pipeline.tier, began = performance.now();
    const turn = levelChange.begin(t);
    captureTierHold();
    sound.sync();
    showTierNotice(true);
    try {
      await afterPaint();
      const steps: [string, () => void | Promise<void>][] = [
        ['fx', () => swapFxTier(t)],
        ['people nearby', () => { nearPeople.setTier(t); carExits.setOpen(OPEN_DOORS[t]); }],
        ['ragdolls', () => { pedRagdolls.setTier(t); playerRagdollClaimed = false; }],
        ['pools', () => applyLoadSizes(t)],
        ['foliage', () => foliage?.setTier(t)],
        ['ground tracks', () => { trackEmitter.reset(); reactGround.setResolution(reactingGroundResolutionForTier(t)); }],
        ['shadows', () => {
          const { size, ahead } = sunShadowOf(t);
          sky.setShadowMapSize(size);
          sky.shadowAhead = ahead;
        }],
        ['streets', () => { for (const pack of [tilePack, parkPack]) void pack.then((p) => p?.setTier(t)); }],
        ['broken pieces', async () => {
          if (!ownPieces || halted) return;
          // (Not `host.rest`: it is over once the town is on screen.)
          const own = await makeOwnPieces(t, nowAndThen(afterPaint));
          // (Another level was picked meanwhile, and makes its own; or the town was left.)
          if (!own || !levelChange.current(turn) || halted) return dropOwnPieces(own);
          dropOwnPieces(ownPieces);
          ownPieces = own;
        }],
      ];
      for (const [name, run] of steps) {
        if (!levelChange.current(turn)) return; // a newer choice took over
        const t0 = performance.now();
        await run();
        tierStepMs[name] = performance.now() - t0;
        await afterPaint();
      }
      if (!levelChange.current(turn)) return;
      curbsidePrewarmed = null;
      // A phone's picture has a pacing of its own (`phonePacing.ts`).
      if (host.picture.adapts) pipeline.governor.enabled = !j86NoGov && t !== 'phone';
      headlights.setTier(t);
      // (Not `setQualityAsync`: it went through the whole town for the new level's shaders, and the warm-up below, which
      // finds everything it does and more, went through it again: 3 s of a picture that is held. No frame in between: it
      // would start that by itself.)
      if (!halted) loop.stop();
      pipeline.setQuality(t, tierLook(t));
      levelChange.reached();
      if (halted) {
        // A town being left, as another was picked on the map meanwhile, only hands the level on to that one.
        // What was compiled for it by then was behind the way there, not in play.
        if (pipeline.canFork) pipeline.perf.markWarm();
      } else {
        // The time the picture is held is no frame of play: it is told in the report by its own name.
        pipeline.perf.markWarm();
        showTierNotice(false); // The loader's own words take over.
        const t0 = performance.now();
        await prewarmCurbside();
        tierStepMs.shaders = performance.now() - t0;
      }
      tierStepMs.total = performance.now() - began;
      debugDiag.session?.event('quality', `${from} to ${t}: picture held ${Math.round(tierStepMs.total)} ms (${Object.entries(tierStepMs).filter(([n, ms]) => n !== 'total' && ms >= 20).map(([n, ms]) => `${n} ${Math.round(ms)}`).join(', ')})`);
    } finally {
      if (levelChange.end(turn)) {
        showTierNotice(false);
        sound.sync();
        // Wait until the first real frame of the new tier has rendered before uncovering the canvas.
        void afterPaint().then(() => { if (levelChange.current(turn)) releaseTierHold(); });
      }
    }
  }
  const tierBtns = tiers.map((t) => mkBtn(t[0].toUpperCase() + t.slice(1), () => void applyTier(t)));
  tierBtns[tiers.indexOf(pipeline.tier)]?.classList.add('on');

  // The game controls (move, fire, weapon switch, detonate, enter/exit, pause, menus) are `controls`
  // (Original Curbside's bindings); these are the demo's own extra keys, on keys the original leaves free.
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.repeat || e.metaKey || e.ctrlKey) return;
    const c = e.code;
    if (c === 'KeyR') cycleRadio(); // Original Curbside: R tunes the radio directly.
    if (c === 'KeyL') switchBeams();
    if (c === 'KeyH') setMenuOpen(!menuOpen);
    if (c === 'KeyT') openNearestCitizenTalk();
    if (c === 'KeyM') toggleTownMap();
    // The demo's jump and ragdoll (Space and F in the original belong to fire and enter/exit).
    if (c === 'KeyC') jumpQueued = true;
    if (c === 'KeyX') lastSnap.ragdollPressed = true;
    // Direct weapon slot hotkeys: 1-9, 0, -, = (all 12 Curbside weapons!)
    const slotKeys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
    const slotIdx = slotKeys.indexOf(c);
    if (slotIdx >= 0 && slotIdx < WEAPON_SPECS.length && !paused) selectWeaponSlot(slotIdx);
  });

  // Mouse ground-plane aim cursor (Top-Down) + click/hold-to-fire + Ground Aim Laser Sight & Target Lock Ring!
  const canvasEl = pipeline.renderer.domElement;

  await rest('title, pause');
  const aimLaserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -10)]);
  const aimLaserMat = new THREE.LineBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.72, depthWrite: false });
  const aimLaserLine = new THREE.LineSegments(aimLaserGeo, aimLaserMat);
  aimLaserLine.frustumCulled = false;
  aimLaserLine.visible = false;
  scene.add(aimLaserLine);

  const aimLockGeo = new THREE.RingGeometry(0.95, 1.25, 24);
  aimLockGeo.rotateX(-Math.PI * 0.5);
  const aimLockMat = new THREE.MeshBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: 0.82, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
  const aimLockRing = new THREE.InstancedMesh(aimLockGeo, aimLockMat, 1);
  aimLockRing.setMatrixAt(0, new THREE.Matrix4());
  aimLockRing.instanceMatrix.needsUpdate = true;
  aimLockRing.visible = false;
  scene.add(aimLockRing);

  /** Where the mouse cursor meets the aim plane this step (Original Curbside ui/mouseAim.ts): the aim, and where a throw lands. */
  const mouseGround = { x: 0, z: 0, valid: false };
  const aimRaycaster = new THREE.Raycaster();
  const mouseAimDir = { x: 0, y: 0 };
  syncControlsUi();

  let lastSnap = input.poll();
  let routePoints: { x: number; z: number }[] = [];
  let radarTimer = 0;
  let sprayRouteTimer = 0;
  let cachedSprayRoute: { x: number; z: number }[] = [];
  const carShadowDummy = new THREE.Object3D();
  let hudTimer = 0;
  if (autoDemo) setAutoDemo(true);

  function leaveNight(){
    if(!nightRun)return;
    nightRun.phase='off';
    raceRing.visible=false;
    raceRing.scale.setScalar(1);
    raceRing.material.color.setHex(0x38e8ff);
    if ('emissive' in raceRing.material) raceRing.material.emissive.setHex(0x38e8ff);
    beaconGroup.visible=true;
    routeBack();
    controls.resetAll();
  }
  function nightGate(run:NightCircuit){
    const [x,z]=run.target;
    const y=citySurfaceHeight(x,z);
    objectivePos.set(x,y,z);
    routeTimer=0;
    raceRing.visible=true;
    raceRing.position.set(x,y+.16,z);
    raceRing.scale.setScalar(1.86);
    raceRing.material.color.setHex(run.stopGate ? 0xffb334 : run.speedGate ? 0xff317c : 0x53f6ff);
    if ('emissive' in raceRing.material) raceRing.material.emissive.copy(raceRing.material.color);
    raceRing.rotation.y=Math.atan2(x-car.position.x,z-car.position.z);
    beaconGroup.visible=false;
  }
  function launchNight(index:number){
    if(!nightRun||ended)return;
    if(autoDemo)setAutoDemo(false);
    if(onFoot)toggleOnFoot();
    if(onFoot){leaveNight();return;}
    controls.resetAll();
    mendOwnCar();
    if(!nightRun.start(index,1,currentCarArch))return;
    const [x, z] = nightRun.origin;
    const [nx,nz]=nightRun.target;
    const heading=Math.atan2(nx-x,nz-z);
    const sx=x+3*Math.cos(heading), sz=z-3*Math.sin(heading);
    resetCarMotion(playerPhys);stunts.cancel();
    playerPhys.x=sx;playerPhys.z=sz;playerPhys.heading=heading;
    car.position.set(sx,citySurfaceHeight(sx,sz),sz);
    car.yaw=heading;car.speed=car.velY=0;car.grounded=true;car.resetInterpolation();
    curbsideCam.snapTo(sx,sz);
    camRig.yaw=heading+Math.PI;
    camRig.snap();
    nightGate(nightRun);
    audio.playChime(1);
  }
  const ghost=nightRun?nightGhost(scene,citySurfaceHeight):null;
  const broadcast=nightRun ? nightBrief(nightRun,launchNight,leaveNight) : null;
  function stepNight(dt:number){
    if(!nightRun||nightRun.phase!=='drive')return;
    if (autoDemo) { leaveNight();return; }
    if(streetRace.active||missionEngine.getSnapshot()||sideJobs.taxiActive||sideJobs.serviceRole!=='none'||chaosRun.active||frenzyEngine.active){
      nightRun.phase='off';
      raceRing.scale.setScalar(1);
      raceRing.visible=streetRace.active;
      beaconGroup.visible=true;
      routeBack();
      return;
    }
    const [gx,gz]=nightRun.target;
    const result=nightRun.step(dt,car.position.x,car.position.z,car.speed,ownCar.health/ownCar.maxHealth,currentCarArch,!onFoot,autoDemo,car.yaw);
    if(!result)return;
    if(result!=='failed'){
      audio.playChime(nightRun.gate+1);
      particles.burst({x:gx,y:1.6,z:gz,count:40,speedMax:12,colorStart:0x38e8ff,colorEnd:0xff4fd8,additive:true});
      if(result==='gate'){nightGate(nightRun);return;}
      radioAudio.playSting('pass');
      earnCash(nightRun.reward);
      flushStorySave();
      for(let i=-1;i<=1;i++)curbsideFx.firework(gx+i*12,15+i*3,gz,1,.3+i*.2,.55);
    }
    raceRing.visible=false;
    controls.resetAll();
    broadcast?.show();
  }
  let renderedFrames = 0;
  const NO_MOVE = { x: 0, y: 0, sprint: false };
  pipeline.setPhoneResolution(1);
  function warpTo(x: number, z: number, foot = false) {
    ashore();
    if (foot && !onFoot) toggleOnFoot();
    else if (!foot && onFoot) toggleOnFoot();
    resetCarMotion(playerPhys);
    playerPhys.x = x;
    playerPhys.z = z;
    car.position.set(x, citySurfaceHeight(x, z), z);
    car.resetInterpolation();
    player.position.set(x, citySurfaceHeight(x, z), z);
    player.resetInterpolation();
    curbsideCam.snapTo(x, z);
  }
  let scoreActive = false;
  const director = custom && urlParams.get('director') === '1'
    ? (await import('../studio/director/game')).startDirector(scene, camera, citySurfaceHeight, earnCash, settings, warpTo, (active) => {
        if (scoreActive === active && (!active || radioAudio.musicVolume === 0)) return;
        scoreActive = active;
        radioAudio.setVolumes(active ? 0 : settings.musicVol, settings.sfxVol);
      })
    : undefined;
  // models on trial, only with the switch and never in the installed game (visitors.ts)
  const visitors = place.life.visitors && !CURBSIDE_STANDALONE && urlParams.get('visit') === '1' ? import('./visitors').then((m) => m.inviteVisitors(scene, streetHeight, urlParams.get('me'))) : undefined;
  let guests: Awaited<typeof visitors>;
  const visitorsIn = visitors?.then((v) => { guests = v; playerFigure = v.figure; if (playerFigure && playerModel) applyPlayerAvatar(playerAvatarIdx); collision.addBoxCenter('visitor-cannon', v.cannon.x, v.cannon.z, v.cannon.wide, v.cannon.deep, 'prop', v.cannon.tall); }, (error) => console.warn('The visitors stayed away', error));
  await rest('the aim');
  /** The road repeats itself from the next frame on (`Crossing`): by how much. */
  let moveAhead: { dx: number; dz: number; x: number; z: number } | null = null;
  /** The next frame is the first on screen. */
  let firstFrame = true;
  const loop = new EngineLoop({
    frameCap: pacing.frameCap,
    // Frame instrumentation: hitch reports split each long frame into JS time and waiting (`pipeline.perf`).
    probe: pipeline.perf,
    onFixedUpdate(rawDt) {
      // Render interpolation: start-of-step poses (idempotent if the actors' own update() captures again)
      car.capturePrevious();
      player.capturePrevious();
      for (let i = 0; i < walkers.length; i++) walkers[i].step(crowd.pedestrians[i].x, crowd.pedestrians[i].z);
      for (let i = 0; i < crew.officers.length; i++) crew.officers[i].step(policeForce.officers[i].x, policeForce.officers[i].z);
      if (ended && nightRun?.active)leaveNight();
      // Busted, the rest of the game stands still behind the end screen: only the arrest goes on.
      if (ended && life.inCustody && !paused && !levelChange.busy && !pipeline.isApplying) holdInCustody(rawDt, { life, player, knockdown, collision, time: simTime });
      if (director?.blocked || ended || paused || broadcast?.open || levelChange.busy || pipeline.isApplying) return;
      if (observeMode && observeSandbox.simScale === 0) return;
      const dt = observeMode ? rawDt * observeSandbox.simScale : rawDt;
      simTime += dt;
      if (localStorm) {
        const pos = onFoot ? player.position : car.position;
        localStorm.step(dt, pos.x, pos.z);
        if (!onFoot) windForce(playerPhys, localStorm.sample, dt);
      } else if (storm && !onFoot && !nightRun) windForce(playerPhys, storm.here, dt);
      lifeSeconds += dt;
      // v6.6.0: the knockables' and poles' clock (each car is checked where it steps, before its walls).
      streetDamage.advance(dt);
      // v6.2.1 player health (1:1 original `Player.step`): the slow regen.
      playerHealth.step(dt);
      // v6.3.0 / Task 35: apply CRED perk effects every sim step (1:1 original CredKeeper.step).
      const activePerkFx = perkEffects(storySave.cred);
      ownCar.taken = activePerkFx.carDamage;
      if (ownCar.burning && !ownBurnWarned && !onFoot) {
        ownBurnWarned = true;
        showToast('Your car is on fire. Get out!');
      } else if (!ownCar.burning) ownBurnWarned = false;
      if (stepDamage(ownCar, dt)) explodeOwnCar();
      else if (ownCar.wrecked) ownWreckAge += dt;
      hitCooldown = Math.max(0, hitCooldown - dt);
      const custody = life.inCustody;

      // ---- Original Curbside's controls: presses are drained once per sim step (fire, switch, door, detonate).
      const ctlPressed = controls.consumePunch() && !autoDemo && !custody;
      const ctlCycle = controls.consumeCycle();
      const ctlActed = controls.consumeAction() && !autoDemo && !custody;
      // DETONATE (G, D-pad down, BOOM): drained every step, acted on only in play (we are: not paused, not ended).
      if (controls.consumeDetonate() && !autoDemo && !player.ragdoll && !custody) detonateCharges();
      if (ctlCycle !== 0 && !autoDemo && !custody) cycleWeapon(ctlCycle);
      if (ctlActed) doorAction();
      if (earlyDoor.waiting) {
        if (custody || !onFoot || player.ragdoll || autoDemo) earlyDoor.drop();
        else if (earlyDoor.update(dt, doorTarget() === 'car')) toggleOnFoot(true);
      }
      if (lastSnap.interactPressed) {
        lastSnap.interactPressed = false;
        if (!custody) toggleOnFoot(true);
      }
      if (lastSnap.ragdollPressed) {
        lastSnap.ragdollPressed = false;
        ashore();
        if (!onFoot) toggleOnFoot();
        if (player.ragdoll) player.standUp();
        else {
          player.triggerRagdoll(new THREE.Vector3(-Math.sin(camRig.yaw), 0.4, -Math.cos(camRig.yaw)), 10);
          shakeCamera(0.45);
          audio.playSound('hurt', 0.8);
          audio.playSound('punch');
        }
      }

      // Dynamic obstacle list for smart AutopilotDriver (Auto Demo only: nothing else reads it)
      const dynObs: DynamicObstacle[] = [];
      if (autoDemo) {
        for (let i = 0; i < traffic.agents.length; i++) {
          const a = traffic.agents[i];
          dynObs.push({ x: a.x, z: a.z, radius: 1.9 });
        }
      }

      // Smart Context-Steering + Reverse-Recovery Autopilot for Auto Demo!
      if (autoDemo) {
        autoClock += dt;
        if (onFoot) toggleOnFoot();
        // If damaged or Heat >= 4, route to nearest Pay 'n' Spray bay!
        const needSpray = ownCar.health < ownCar.maxHealth * 0.4 || (ownCar.flat ?? 0) > 0 || heat >= 4;
        let goal = routePoints.length > 1 ? routePoints[1] : objectivePos;
        if (needSpray) {
          sprayRouteTimer -= dt;
          if (sprayRouteTimer <= 0) {
            sprayRouteTimer = 0.45;
            let sb = SPRAY_BAYS[0];
            let bestD = Infinity;
            for (const s of SPRAY_BAYS) {
              const d = Math.hypot(car.position.x - s.x, car.position.z - s.z);
              if (d < bestD) { bestD = d; sb = s; }
            }
            cachedSprayRoute = graph.findRoutePoints(car.position.x, car.position.z, sb.x, sb.z);
          }
          goal = cachedSprayRoute.length > 1 ? cachedSprayRoute[1] : SPRAY_BAYS[0];
        }
        const ctrl = cityPilot.update({
          dt,
          x: car.position.x,
          z: car.position.z,
          yaw: car.yaw,
          speed: car.speed,
          targetX: goal.x,
          targetZ: goal.z,
          collision,
          obstacles: dynObs,
        });
        lastSnap.moveX = ctrl.steer;
        lastSnap.moveY = ctrl.throttle;
        lastSnap.boost = ctrl.boost;
        lastSnap.handbrake = ctrl.handbrake;
        camRig.yaw += Math.sin(autoClock * 0.35) * dt * 0.14;
      }

      const classicOverhead = settings.cameraStyle === 'overhead' && !firstPerson && !observeMode;
      // Original Curbside driving: keys / pad / pedals merged, the touch stick as point-to-steer (Settings → Touch
      // Steering). Point-to-steer reads the stick against the screen, so it applies in the overhead view (screen-up
      // is world −Z); the demo's chase / 1P cameras read the stick classic (left/right).
      controls.steering = classicOverhead && !settings.horizontalStick ? settings.touchSteering : 'classic';
      if (pad.layer.dataset.steer !== controls.steering) pad.setSteering(controls.steering);
      pad.controller.setDriveStick(stickStyle(driver.mode, !!settings.horizontalStick));
      if (escapeStart && lastSnap.moveY && !onFoot && !frontDoor.inTitle && !autoDemo) {
        wantedDirector.setHeatDirect(escapeStart, car.position.x, car.position.z);
        escapeStart = 0;
        syncScoreHud();
      }
      let driveThrottle = lastSnap.moveY;
      let driveSteer = lastSnap.moveX;
      let driveBoost = lastSnap.boost;
      if (!onFoot && !autoDemo) {
        const vc = controls.readVehicle(playerPhys, dt);
        driveThrottle = vc.throttle;
        driveSteer = vc.steer;
        driveBoost = !!vc.boost;
        lastSnap.handbrake = vc.handbrake;
      } else if (!autoDemo) lastSnap.handbrake = false;
      lastDriveThrottle = onFoot ? 0 : driveThrottle;
      lastDriveSteer = onFoot ? 0 : driveSteer;

      // Nitro (1:1 original): burns only while held, lit and in the tank; the NITRO JUNKIE perk scales the refills.
      // Not in the auto demo (the original's attract mode drives without it).
      nitro.fill = 1 + PER_RANK.nitro * (save.peek().perks?.nitro ?? 0);
      const usingNitro = nitro.step(dt, !onFoot && driveBoost && !autoDemo, onFoot ? null : playerPhys);

      let hitWall = false;
      /** The hardest hit the player's bike took this step (walls, traffic, police): over 8 m/s throws them off. */
      let playerBikeCrash = 0;
      playerLanded = 0;
      let playerJumped = false;
      const carLeft = onFoot;
      playerPedals = !onFoot && (Math.abs(driveThrottle) > 0.1 || lastSnap.handbrake);
      // Step the player's car with the 1:1 unified `stepVehicle` (`VEHICLE_SPECS`) + swept multi-circle walls.
      if (playerPhys.archetype !== currentCarArch) setCarArchetype(playerPhys, currentCarArch);
      if (!onFoot) {
        playerPhys.x = car.position.x;
        playerPhys.z = car.position.z;
        playerPhys.heading = car.yaw;
        const fromX = playerPhys.x, fromZ = playerPhys.z;
        if (lift) hillPull(playerPhys, lift, dt, lastSnap.handbrake);
        // In the air `stepVehicle` is ballistic: no engine, steering, handbrake or nitro (the original's `stepAir`).
        playerLanded = driver.step(
          playerPhys,
          { throttle: driveThrottle, steer: driveSteer, handbrake: lastSnap.handbrake, boost: usingNitro },
          dt,
          // v6.3.0: burst tyres (a stinger) are the car's damage state's (`FLAT_*`).
          ownCar,
          // v6.2.0: on the loose ground under it (1:1 `rideGrip`: tyres, quad or sled; wetness, snow cover).
          groundUnder(playerPhys, currentCarArch),
          playerHandling,
        );
        if (!autoDemo && driver.mode !== 'classic' && !playerPhys.airborne && haptics.enabled) {
          const road = stingerRoads?.nearest(playerPhys.x, playerPhys.z, 24, roadHit, playerPhys.floor);
          const paved = road && stingerRoads ? road.dist <= stingerRoads.edges[road.edge].width / 2 : false;
          const pulse = feedback.step(dt, forwardSpeed(playerPhys), lateralSpeed(playerPhys), paved);
          if (pulse) haptics.pulse(pulse, 24);
        }
        // Ramps (1:1 `rideRamps`): up the slope from the front, then over the lip: a launch (or a drop at a crawl).
        playerJumped = curbsideRamps.length > 0 && rideRamps(playerPhys, curbsideRamps) === 'launch';
        // v6.6.0 (1:1 original): before the walls, street furniture flies and a lamp post snaps (a bike bounces off).
        playerKnock.canSnap = !isBike(currentCarArch);
        streetDamage.car(playerPhys, playerKnock);
        // A bridge's barrier holds, until it is driven at flat out.
        const railImpact = causeways.crash(playerPhys, dt, crashAt);
        if (railImpact > 0) {
          particles.burst({ x: crashAt.x, y: 0.7, z: crashAt.z, count: 14, speedMin: 2.5, speedMax: 9, upBias: 0.6, gravity: -9.8, lifeMin: 0.45, lifeMax: 0.9, sizeStart: 0.45, sizeEnd: 1.0, colorStart: 0xd1d5db, colorEnd: 0x6b7280 });
          if (!autoDemo) {
            audio.playImpact(1, crashAt.x, crashAt.z);
            if (!settings.reduceMotion) curbsideCam.addTrauma(0.55);
          }
        }
        let wallImpact = Math.max(railImpact > 0 ? 12 : 0, collideCurbsideStatic(playerPhys, collision, fromX, fromZ, railImpact > 0 ? undefined : crashAt));
        if (!autoDemo && !playerPhys.airborne) {
          const thumps = causeways.thumps(playerPhys, fromX, fromZ), pace = Math.min(1, Math.abs(forwardSpeed(playerPhys)) / 30);
          if (thumps > 0 && pace > 0.15) audio.playSound('crash_light', 0, { gain: 0.05 + 0.07 * pace, rate: 0.62 });
        }
        if (wallImpact > 7) makeNoise('crash', crashAt.x, crashAt.z, !autoDemo);
        if (!autoDemo && wallImpact > 7) sportWheels?.dent(playerPhys, crashAt, wallImpact);
        if (wallImpact > CRASH_EVENT_MIN) carFx.crash(crashAt.x, crashAt.z, wallImpact);
        else if (wallImpact > 0.15) carFx.scrape(crashAt.x, crashAt.z, playerPhys.vx, playerPhys.vz);
        // A ramp's sides and back are solid to a car not riding up it.
        if (curbsideRamps.length > 0 && !playerPhys.airborne && playerPhys.y <= 0 && !enteringRamp(playerPhys, curbsideRamps)) {
          wallImpact = Math.max(wallImpact, collideCurbsideStatic(playerPhys, rampWorld, fromX, fromZ));
        }
        hitWall = wallImpact > 3.5;
        playerBikeCrash = Math.max(playerBikeCrash, wallImpact);
        // v6.3.0, 1:1 original: a wall costs `impactDamage` (the player's car PLAYER_CRASH_SHARE of it).
        if (!autoDemo) applyCarDamage(ownCar, impactDamage(wallImpact) * PLAYER_CRASH_SHARE);
        if (wallImpact > 3.0) {
          // Original Curbside haptics: a crash scaled by the impact.
          haptics.pulse(Math.max(0, Math.min(1, (wallImpact - 3) / 18)), 40 + Math.min(160, wallImpact * 6));
          const imp = wallImpact;
          if (!settings.reduceMotion) curbsideCam.addTrauma(Math.min(0.55, imp * 0.035));
          if (!settings.reduceMotion) curbsideCam.kick(-Math.sin(playerPhys.heading), -Math.cos(playerPhys.heading), Math.min(0.9, imp * 0.045));
          // The view carries on into the wall for a moment, then springs back.
          camRig.kick(Math.sin(playerPhys.heading), -0.25, Math.cos(playerPhys.heading), Math.min(0.8, imp * 0.045));
          if (imp > 10) curbsideCam.punchFov(3.5);
        }

        // Height from the physics: up a ramp's slope (`rideRamps`) and in flight (`stepVehicle`'s ballistic `stepAir`).
        const sinkDrop = sinkOwnCar(dt);
        const fwdSpd = forwardSpeed(playerPhys);
        car.position.y = playerPhys.y - sinkDrop;
        car.velY = playerPhys.vy;
        car.grounded = !playerPhys.airborne;
        if (playerJumped) {
          // Off the lip (original 'jump' event): dust off the lip, the camera punches in.
          particles.burst({ x: playerPhys.x, y: 0.25, z: playerPhys.z, count: 10, speedMin: 0.8, speedMax: 2.5, upBias: 0.8, gravity: -1.5, lifeMin: 0.5, lifeMax: 1.0, sizeStart: 0.7, sizeEnd: 1.6, colorStart: 0xcbbfa8, colorEnd: 0x8a8273 });
          curbsideCam.punchFov(3);
          if (jumpAirtime(playerPhys) >= 0.9) haptics.pulse(0.25, 60);
        }

        // Sync visual car rig & emit tactile drift smoke + skidmarks!
        car.position.x = playerPhys.x;
        car.position.z = playerPhys.z;
        car.yaw = playerPhys.heading;
        car.speed = fwdSpd;
        car.group.position.copy(car.position);
        car.group.rotation.order = 'YXZ';
        // A bike, quad or snowmobile leans into its turns (1:1 original `streetLife.ts`: `leanOf` × `leanShare`, followed
        // at 10/s, capped at 0.62 rad; a wreck sits up). A car's body pitch and roll are its springs (v6.4.0, `carFx`:
        // the original `fxCarBody`), put on in the render frame.
        let roll = 0;
        if (isBike(currentCarArch)) {
          playerLean = followLean(playerLean, playerPhys, leanShare(currentCarArch), dt, ownCar.wrecked);
          roll = drawnLean(playerLean);
        }
        // Up a ramp the nose lifts; in the air it follows the arc (original `fxDriving`).
        const pitch = rampBodyPitch(playerPhys);
        car.group.rotation.set(pitch, car.yaw, roll);
        // The player rides it: their own character on its `<arch>_seat`, the Ride clip (1:1 original `streetLife.ts` `sit`).
        if (playerCarRoot && playerSeat) player.mount(playerCarRoot, playerSeat.x, playerSeat.y - RIDE_HIP, playerSeat.z, !firstPerson);
        else player.dismount();
      } else if (playerTipped) {
        // The bike the player was thrown off lies on its side and scrapes to a stop (1:1 `slideOnSide` + `stepVehicle`).
        const fromX = playerPhys.x, fromZ = playerPhys.z;
        stepTipped(playerPhys, VEHICLE_SPECS[currentCarArch], dt, undefined, groundUnder(playerPhys, currentCarArch));
        collideCurbsideStatic(playerPhys, collision, fromX, fromZ);
        car.position.set(playerPhys.x, playerPhys.y, playerPhys.z);
        car.yaw = playerPhys.heading;
        car.speed = forwardSpeed(playerPhys);
        car.velY = playerPhys.vy;
        car.grounded = !playerPhys.airborne;
        car.position.set(playerPhys.x, playerPhys.y + TIPPED_LIFT, playerPhys.z);
        car.group.position.copy(car.position);
        car.group.rotation.set(0, car.yaw, TIPPED_ROLL);
      } else if (playerPhys.airborne || playerPhys.y > 0) {
        // Got out in the air or up a ramp: the empty car flies on and comes down (the original steps every car).
        stepCurbsideCar(playerPhys, NO_PEDALS, dt);
        if (curbsideRamps.length > 0) rideRamps(playerPhys, curbsideRamps);
        car.position.set(playerPhys.x, playerPhys.y, playerPhys.z);
        car.yaw = playerPhys.heading;
        car.speed = forwardSpeed(playerPhys);
        car.velY = playerPhys.vy;
        car.grounded = !playerPhys.airborne;
        car.position.set(playerPhys.x, playerPhys.y, playerPhys.z);
        car.grounded = !playerPhys.airborne;
        car.group.position.copy(car.position);
        car.group.rotation.set(rampBodyPitch(playerPhys), car.yaw, 0);
      } else {
        // Idle parked car gently decays velocity. 6.6.1: on its own sim (a shove from traffic or the police slides and
        // turns it, its walls stop it), drawn where that leaves it.
        stepLeftCar(dt);
      }
      // Whoever was in it got out: it goes on sinking without them.
      const drowned = carLeft ? sinkOwnCar(dt) : 0;
      if (drowned > 0) {
        car.position.y = playerPhys.y - drowned;
        car.group.position.y = car.position.y;
      }

      if (boats) {
        const at = boats.aboard?.hull;
        let helm: HelmInput | undefined;
        if (at) {
          boatSim.x = at.position.x;
          boatSim.z = at.position.z;
          boatSim.heading = at.yaw;
          boatSim.vx = at.velocity.x;
          boatSim.vz = at.velocity.z;
          const c = custody || frontDoor.inTitle || boarding?.outside ? NO_PEDALS : controls.readVehicle(boatSim, dt);
          const stop = 'handbrake' in c && !!c.handbrake;
          // A thumb that points the stick asks for power with it: only the GAS pedal means it while STOP is down.
          helm = { throttle: stop && controls.steering === 'point' && controls.touch.held.handbrake && controls.touch.throttle <= 0 ? 0 : c.throttle, steer: c.steer, boost: 'boost' in c && !!c.boost, stop };
        }
        lakeClock += dt;
        boats.step(dt, helm);
        // By sea the police come in a launch, and go home once nobody is there to be had. The coastguard likewise.
        const { x, z } = boats.aboard?.hull.position ?? (onFoot ? player : car).position, speed = boats.aboard ? Math.hypot(boatSim.vx, boatSim.vz) : 0;
        if (boats.pursue(dt, custody ? null : { x, z, speed }, wantedDirector.stars > 0 && (!!boats.aboard || playerSwimming)) && !autoDemo) startArrest();
        const swims = playerSwimming && !boarding?.busy && !autoDemo && !ended && playerHealth.alive && wantedDirector.stars === 0, on = controls.readMove();
        if (boats.lookOut(dt, custody ? null : { x, z, speed: swims ? Math.hypot(on.x, on.y) : speed }, swims)) {
          const to = boats.ashore({ x, z }, dryAt);
          if (to) {
            player.position.set(to.x, footHeight(to.x, to.z), to.z);
            player.resetPose();
            player.resetInterpolation();
            camRig.snap();
            cutFromBlack();
            showToast('The coastguard brought you ashore');
          }
        }
      }
      const atHelm = boats?.aboard ?? null;

      // Screen-relative snappy on-foot movement in Classic Overhead (`cameraYaw = 0`) + decoupled mouse/stick aim strafing!
      const footYawRef = classicOverhead ? 0 : camRig.yaw;
      // Original Curbside on foot: WASD / left stick / the touch stick (which walks, then ramps to a run), Shift or A sprints.
      const walks = autoDemo || custody || frontDoor.inTitle || (boarding?.busy && !boarding.ashore) ? null : controls.readMove();
      if (walks && boarding?.ashore && Math.hypot(walks.x, walks.y) > 0.2) boarding.stop();
      const mv = !walks || boarding?.busy ? NO_MOVE : walks;
      const jumpNow = jumpQueued && !custody && !boarding?.busy;
      jumpQueued = false;
      // In top-down view, compute independent aim yaw (mouse cursor or twin-stick) BEFORE player.update so WASD
      // moves screen-relative while the body faces the cursor/aim (1:1 original src/core/input.ts). 1P & chase unchanged.
      let topDownAimYaw: number | undefined;
      // readAim drains a touch release. Share it between movement and throwing in the same tick.
      let preAim: ReturnType<typeof controls.readAim> | undefined;
      if (onFoot && classicOverhead && !autoDemo && !custody && !player.ragdoll) {
        if (controls.mouseAimLive()) {
          const r = canvasEl.getBoundingClientRect();
          const mp = controls.mousePosition;
          const tmpG = { x: 0, z: 0 };
          if (groundUnderCursor(camera, mp.x - r.left, mp.y - r.top, r.width, r.height, tmpG, player.position.y)) {
            const tmpD = { x: 0, y: 0 };
            aimToward(player.position.x, player.position.z, tmpG.x, tmpG.z, tmpD);
            if (tmpD.x !== 0 || tmpD.y !== 0) topDownAimYaw = Math.atan2(tmpD.x, -tmpD.y);
          }
        } else {
          preAim = controls.readAim();
          if (preAim.active && controls.lastDevice !== 'keyboard') {
            topDownAimYaw = Math.atan2(preAim.x, -preAim.y);
          }
        }
      }
      playerAims = topDownAimYaw !== undefined;
      // Task 37: swimming & wading in the sea (1:1 original `src/systems/water.ts`).
      playerSwimming = Boolean(onFoot && !atHelm && waterQuery && swimsAt(waterQuery, player.position.x, player.position.z, 0));
      playerWading = Boolean(onFoot && !atHelm && waterQuery && wadesAt(waterQuery, player.position.x, player.position.z, 0));
      if (playerSwimming && !wasPlayerSwimming && !boarding?.busy) {
        audio.playSound('splash', 0.45, { gain: 0.5, rate: 1.25 });
      }
      wasPlayerSwimming = playerSwimming;
      const waterScale = playerSwimming ? SWIM.runSpeed / 6.8 : playerWading ? WADE.runSpeed / 6.8 : 1;
      player.update(
        dt,
        simTime,
        onFoot && !atHelm ? { moveX: mv.x * waterScale, moveY: mv.y * waterScale, cameraYaw: footYawRef, sprint: mv.sprint && !playerSwimming, jump: jumpNow && !playerSwimming, aimYaw: playerSwimming ? undefined : topDownAimYaw } : null,
        collision,
      );
      if (onFoot && waterQuery && (playerSwimming || playerWading)) {
        player.position.y = inSea(player.position.x, player.position.z);
        player.group.position.y = player.position.y;
      } else {
        // CharacterActor already positions the body on ramps and in jumps. Only water offsets its parent.
        player.group.position.y = 0;
      }
      if (atHelm && boats) {
        // They are where the boat is, whatever the ground there says.
        const { position: p, yaw } = atHelm.hull;
        player.position.set(p.x, Math.max(0, p.y), p.z);
        player.yaw = yaw;
        player.mount(boats.seat, boats.seatAt.x, boats.seatAt.y - RIDE_HIP, boats.seatAt.z, !firstPerson);
      }

      // Resolve On-Foot Player against ALL dynamic vehicles (own car, 96 AI traffic cars & Police Cruisers!)
      // 6.6.1 (1:1 original `collidePedVehicle`): against every vehicle's real body (its collision circles: a bus's
      // five, a parked car, a wreck, a burnt-out cruiser, the player's own car), not a car-sized box round its middle.
      // A car moving into them pushes them out of its way (the original); Fresnel's knock-down from a fast one stays.
      if (onFoot && !atHelm && !player.ragdoll) {
        for (const dc of gatherDamageCars()) {
          const v = dc.sim;
          if (v.y > 0.8) continue;
          footPed.x = player.position.x;
          footPed.z = player.position.z;
          if (collidePedVehicle(footPed, v, PLAYER_FOOT_RADIUS, footNormal) <= 0) continue;
          player.position.x = footPed.x;
          player.position.z = footPed.z;
          // How fast the car came at them (its velocity along the push), for the knock-down.
          const closing = v.vx * footNormal.x + v.vz * footNormal.z;
          if (closing > 0.6) playerBody?.push(footNormal.x, footNormal.z, closing);
          if (closing > 8.5 && hitCooldown <= 0 && dc !== damageCars[0]) {
            hitCooldown = 0.8;
            player.triggerRagdoll(new THREE.Vector3(footNormal.x, 0.42, footNormal.z), Math.min(12, closing));
            shakeCamera(0.4);
            audio.playSound('punch', 0.8);
            audio.playSound('hurt');
          }
        }
        // Re-clamp against static walls so a car never squeezes the player inside a building!
        const wallClamp = collision.resolveCircle(player.position.x, player.position.z, 0.45);
        if (wallClamp.hit) {
          player.position.x = wallClamp.x;
          player.position.z = wallClamp.z;
        }
      }

      // ---- Authentic Curbside Weapons, Twin-Stick / Ground-Cursor Aiming, Smart Auto-Lock & Laser Sight!
      const activeWeaponForAim = onFoot ? weapons.current : weapons.getDriveByWeapon();
      const showRangedAim = !autoDemo && !player.ragdoll && !!activeWeaponForAim && activeWeaponForAim.mode !== 'melee';
      const aimOrigin = new THREE.Vector3();
      const liveAimDir = new THREE.Vector3();
      let lockedTargetX = Number.NaN;
      let lockedTargetZ = Number.NaN;

      const baseActorPos = onFoot ? player.position : car.position;
      const baseActorYaw = onFoot ? player.yaw : car.yaw;

      // Aim (Original Curbside): the touch aim stick, the pad's right stick, or the mouse cursor on the ground
      // (ui/mouseAim.ts: written into the mouse source before readAim, and where a throw lands).
      mouseGround.valid = false;
      controls.mouse.aimX = controls.mouse.aimY = 0;
      if (classicOverhead && !autoDemo && controls.mouseAimLive()) {
        const r = canvasEl.getBoundingClientRect();
        const mp = controls.mousePosition;
        if (groundUnderCursor(camera, mp.x - r.left, mp.y - r.top, r.width, r.height, mouseGround, baseActorPos.y)) {
          mouseGround.valid = true;
          aimToward(baseActorPos.x, baseActorPos.z, mouseGround.x, mouseGround.z, mouseAimDir);
          controls.mouse.aimX = mouseAimDir.x;
          controls.mouse.aimY = mouseAimDir.y;
        }
      }
      const aim = preAim ?? controls.readAim();
      const stickAim = aim.active && controls.lastDevice !== 'keyboard';
      const mouseAim = aim.active && controls.lastDevice === 'keyboard' && mouseGround.valid;
      // A borrowed service vehicle's tool takes the car's fire slot (HOSE, CHIME, WINCH, TIP).
      const tool = !onFoot && !autoDemo ? serviceToolFor(currentCarArch) : null;
      // Punch / fire (Original Curbside): a press fires once, held automatics keep firing; the aim stick fires
      // twin-stick style past half-way, and a throwable goes when the aim stick is let go (once).
      const throwingW = onFoot && weapons.current.mode === 'throw';
      // v6.6.1: in first person the aim pad / right stick look round instead (fire with the FIRE button, RT / X, the mouse).
      // 6.7.2: the chase view too: aim where the camera looks; only the top-down / tilt views keep the twin-stick aim.
      const stickShot = onFoot && classicOverhead && (throwingW ? aim.release : aim.fire);
      const isTriggerDown = !autoDemo && !tool && (controls.fireHeld || (onFoot && classicOverhead && !throwingW && aim.fire));
      const justPressedFire = !autoDemo && !tool && (ctlPressed || fireQueued || stickShot);
      fireQueued = false;
      if (tool === 'chime' && ctlPressed) radioAudio.playIceCreamChime();
      // Throw distance: to the cursor, or by how far the stick is pushed (full push = full range).
      const throwRange = weapons.current.range;
      const throwDist = !throwingW
        ? undefined
        : mouseAim
          ? Math.min(throwRange, Math.hypot(mouseGround.x - baseActorPos.x, mouseGround.z - baseActorPos.z))
          : stickAim && classicOverhead
            ? 4 + (throwRange - 4) * Math.min(1, Math.hypot(aim.x, aim.y))
            : undefined;

      if (firstPerson) {
        camera.getWorldDirection(liveAimDir);
        aimOrigin.copy(camera.position).addScaledVector(liveAimDir, 0.35);
        aimOrigin.y -= 0.1;
        // On foot the body turns with the look (standing, or firing where they look).
        if (onFoot && !player.ragdoll && !custody && (player.speed < 0.5 || isTriggerDown || justPressedFire)) player.yaw = Math.atan2(liveAimDir.x, liveAimDir.z);
      } else if (stickAim && classicOverhead) {
        // 1. Twin-stick aim (the touch aim stick, the pad's right stick), screen-relative to the view.
        const sy = Math.sin(footYawRef);
        const cy = Math.cos(footYawRef);
        liveAimDir.set(aim.x * cy - aim.y * sy, 0.01, -aim.x * sy - aim.y * cy).normalize();
        if (onFoot && !player.ragdoll) player.yaw = Math.atan2(liveAimDir.x, liveAimDir.z);
        aimOrigin.set(baseActorPos.x + liveAimDir.x * (onFoot ? 0.45 : 0.9), baseActorPos.y + (onFoot ? 1.28 : 1.15), baseActorPos.z + liveAimDir.z * (onFoot ? 0.45 : 0.9));
      } else if (mouseAim) {
        // 2. Desktop Top-Down mouse aim: toward the ground point under the cursor (a throw lands there).
        liveAimDir.set(mouseAimDir.x, 0.01, -mouseAimDir.y).normalize();
        if (onFoot && !player.ragdoll && (isTriggerDown || justPressedFire || showRangedAim)) {
          player.yaw = Math.atan2(liveAimDir.x, liveAimDir.z);
        }
        aimOrigin.set(baseActorPos.x + liveAimDir.x * (onFoot ? 0.45 : 0.9), baseActorPos.y + (onFoot ? 1.28 : 1.15), baseActorPos.z + liveAimDir.z * (onFoot ? 0.45 : 0.9));
      } else if (classicOverhead) {
        // 3. Smart Curbside Auto-Aim Cone (`26m`, `±62°` ahead of facing direction; locks onto cops, officers & nearby vehicles!)
        const fdx = Math.sin(baseActorYaw);
        const fdz = Math.cos(baseActorYaw);
        let bestScore = Infinity;
        const checkCandidate = (cx: number, cz: number, priorityWeight: number) => {
          const dx = cx - baseActorPos.x;
          const dz = cz - baseActorPos.z;
          const d = Math.hypot(dx, dz);
          if (d < 1.2 || d > 26) return;
          const dot = (dx / d) * fdx + (dz / d) * fdz;
          if (dot < 0.46) return; // outside ±62° cone
          const score = (d / priorityWeight) * (1.35 - dot * 0.5);
          if (score < bestScore) {
            bestScore = score;
            lockedTargetX = cx;
            lockedTargetZ = cz;
          }
        };
        for (const pol of policeUnits) {
          if (!pol.active) continue;
          checkCandidate(pol.pos.x, pol.pos.z, 2.2);
        }
        for (const off of policeForce.officers) {
          if (!off.active || off.mode === 'down') continue;
          checkCandidate(off.x, off.z, 2.6);
        }
        for (const hp of crowd.pedestrians) {
          if (hp.mode === 'down') continue;
          if (hp.mode === 'fight' || hp.mode === 'shoot' || hp.suspect) {
            checkCandidate(hp.x, hp.z, 2.4);
          }
        }
        if (Number.isNaN(lockedTargetX)) {
          for (const ag of traffic.agents) {
            if (Math.abs(ag.x - baseActorPos.x) < 26 && Math.abs(ag.z - baseActorPos.z) < 26) {
              checkCandidate(ag.x, ag.z, ag.isPolice ? 1.9 : 1.0);
            }
          }
        }
        if (!Number.isNaN(lockedTargetX)) {
          liveAimDir.set(lockedTargetX - baseActorPos.x, 0.01, lockedTargetZ - baseActorPos.z).normalize();
          if (onFoot && !player.ragdoll && (isTriggerDown || justPressedFire)) {
            player.yaw = Math.atan2(liveAimDir.x, liveAimDir.z);
          }
        } else {
          liveAimDir.set(fdx, 0.01, fdz).normalize();
        }
        aimOrigin.set(baseActorPos.x + liveAimDir.x * (onFoot ? 0.45 : 0.9), baseActorPos.y + (onFoot ? 1.28 : 1.15), baseActorPos.z + liveAimDir.z * (onFoot ? 0.45 : 0.9));
      } else {
        // 4. Chase 3P camera crosshair aim (6.7.2: as 1P, the body turns with the view standing, or firing where it looks)
        liveAimDir.set(-Math.sin(camRig.yaw), THREE.MathUtils.clamp(-camRig.pitch * 0.35, -0.35, 0.45), -Math.cos(camRig.yaw)).normalize();
        // Gentle GTA-style soft aim-assist cone (±18°, 24 m) on touch in third-person combat
        if (onFoot && controls.lastDevice === 'touch' && (isTriggerDown || justPressedFire || aim.active)) {
          let bestDot = 0.95; // cos(~18°)
          let tx = Number.NaN, tz = Number.NaN;
          const tryLock = (cx: number, cz: number) => {
            const dx = cx - baseActorPos.x, dz = cz - baseActorPos.z;
            const d = Math.hypot(dx, dz);
            if (d < 1.2 || d > 24) return;
            const dtc = (dx / d) * liveAimDir.x + (dz / d) * liveAimDir.z;
            if (dtc > bestDot) { bestDot = dtc; tx = cx; tz = cz; }
          };
          for (const pol of policeUnits) if (pol.active) tryLock(pol.pos.x, pol.pos.z);
          for (const off of policeForce.officers) if (off.active && off.mode !== 'down') tryLock(off.x, off.z);
          for (const hp of crowd.pedestrians) if (hp.mode === 'fight' || hp.mode === 'shoot' || hp.suspect) tryLock(hp.x, hp.z);
          if (!Number.isNaN(tx)) {
            lockedTargetX = tx;
            lockedTargetZ = tz;
            liveAimDir.set(tx - baseActorPos.x, 0.02, tz - baseActorPos.z).normalize();
          }
        }
        if (onFoot && !player.ragdoll && !custody && (player.speed < 0.5 || isTriggerDown || justPressedFire)) {
          player.yaw = Math.atan2(liveAimDir.x, liveAimDir.z);
        }
        aimOrigin.set(baseActorPos.x + liveAimDir.x * (onFoot ? 0.45 : 0.9), baseActorPos.y + (onFoot ? 1.32 : 1.15), baseActorPos.z + liveAimDir.z * (onFoot ? 0.45 : 0.9));
      }

      // Update live Ground Aim Laser Sight & Target Lock Ring (only while aiming, firing, or locked so idle views stay clean)!
      if (showRangedAim && !firstPerson && (isTriggerDown || aim.active || !Number.isNaN(lockedTargetX))) {
        const aimLen = !Number.isNaN(lockedTargetX)
          ? Math.hypot(lockedTargetX - aimOrigin.x, lockedTargetZ - aimOrigin.z)
          : Math.min(22, activeWeaponForAim?.range ?? 18);
        const posAttr = aimLaserGeo.attributes.position as THREE.BufferAttribute;
        posAttr.setXYZ(0, aimOrigin.x, aimOrigin.y - 0.15, aimOrigin.z);
        posAttr.setXYZ(1, aimOrigin.x + liveAimDir.x * aimLen, aimOrigin.y - 0.15, aimOrigin.z + liveAimDir.z * aimLen);
        posAttr.needsUpdate = true;
        aimLaserMat.color.setHex(!Number.isNaN(lockedTargetX) || isTriggerDown ? 0xff4d6d : 0x38e8ff);
        aimLaserLine.visible = true;
        if (!Number.isNaN(lockedTargetX)) {
          aimLockRing.position.set(lockedTargetX, 0.105, lockedTargetZ);
          aimLockRing.scale.setScalar(1 + Math.sin(simTime * 12) * 0.08);
          aimLockRing.visible = true;
        } else {
          aimLockRing.visible = false;
        }
      } else {
        aimLaserLine.visible = false;
        aimLockRing.visible = false;
      }

      if (!player.ragdoll && !custody && (isTriggerDown || justPressedFire)) {
        if (!onFoot && !weapons.getDriveByWeapon()) {
          if (justPressedFire) honkCarHorn();
        } else {
          const res = weapons.tryFire({
            origin: aimOrigin,
            aimDir: liveAimDir,
            driving: !onFoot,
            carYaw: car.yaw,
            carPos: car.position,
            carReach: (playerPhys.body ?? VEHICLE_BODIES.sedan).reach,
            isTriggerDown,
            justPressed: justPressedFire,
            throwDist,
          });
          if (res.fired) {
            // Original Curbside haptics: a light tick per shot (the shotgun kicks).
            haptics.pulse(res.weapon?.id === 'shotgun' ? 0.45 : 0.15, res.weapon?.id === 'shotgun' ? 70 : 30);
            if (onFoot && res.animClip) playerBody?.act(res.animClip);
            if (res.weapon?.id === 'charge') {
              pedAi?.emit('explosion', baseActorPos.x, baseActorPos.z, { isPlayerSource: true });
            } else if (res.weapon?.id === 'pistol' || res.weapon?.id === 'smg' || res.weapon?.id === 'shotgun') {
              pedAi?.emit('gunshot', baseActorPos.x, baseActorPos.z, { isPlayerSource: true });
              // Eject spinning brass shell casing (1 instanced draw ring buffer)
              flourishes.ejectCasing(aimOrigin.x, aimOrigin.y - 0.08, aimOrigin.z, liveAimDir.x, liveAimDir.z, res.weapon.id);
            } else {
              pedAi?.emit('ragdoll', baseActorPos.x, baseActorPos.z, { isPlayerSource: true });
            }
            syncControlsUi();
          }
        }
      }
      weapons.update(dt, simTime);
      // ---- v6.3.0 vehicle damage (1:1 original `Combat.step` / `fxDriving`): stingers burst the tyres of every car
      // that crosses one, molotov fires burn the cars (and the player on foot) in them, and the damaged cars smoke,
      // burn and smoulder; blown-up cars' parts fly.
      {
        const cars = gatherDamageCars();
        carDamage.stingCars(weapons.stingers, cars, onStingerBurst);
        const fires = weapons.getFires();
        carDamage.burnCars(fires, cars, dt, simTime);
        let inFire = false;
        if (onFoot && !ended && !autoDemo) {
          for (const f of fires) if (Math.hypot(player.position.x - f.x, player.position.z - f.z) < f.reach) inFire = true;
        }
        if (inFire) {
          firePlayerTimer -= dt;
          if (firePlayerTimer <= 0) {
            firePlayerTimer = FIRE_PLAYER_TICK;
            hurtPlayer(FIRE_PLAYER_DPS * FIRE_PLAYER_TICK);
          }
        } else firePlayerTimer = 0;
        const fxAt = onFoot ? player.position : car.position;
        carDamage.stepFx(dt, cars, fxAt.x, fxAt.z);
        carDebris.update(dt);
      }
      debris.update(dt, collision);
      volFireLight.step();
      flashes.update(camera, dt, simTime);

      const activePos = onFoot ? player.position : car.position;
      const activeSpd = onFoot ? player.speed : car.speed;

      // District Welcome Banner detection
      const distInfo = city.getDistrictAt(activePos.x, activePos.z);
      // (Not in the mist between two places: nobody is in a district till they can see one.)
      if (distInfo.id !== lastDistrictId && crossing.mist < 0.3) {
        // Leave the initial sightline down the avenue clear on the storm route.
        const announce = !localStorm || !!lastDistrictId;
        lastDistrictId = distInfo.id;
        districtLbl.textContent = distInfo.name;
        if (announce) showAreaCard(distInfo.name);
      }

      // Damage to the player's car (its health only: 1:1 original, the player's armour and health aren't touched).
      // BODYWORK: the car takes 10% less per rank (original `perkEffects.carDamage`, `DamageState.taken`, set above).
      // v6.3.0: the original's `applyDamage` (at 20% it catches fire for good and burns down to the blast).
      const applyDamage = (raw: number) => {
        if (autoDemo || onFoot) return; // keep Auto Demo running smoothly forever
        applyCarDamage(ownCar, raw);
      };

      // Traffic (15 City / 18 Country vehicles, live parked cars, driver traits, siren pull-over & road rage!)
      sirens.clear();
      if (wantedDirector.stars > 0) {
        for (let pi = 0; pi < policeUnits.length; pi++) {
          const pu = policeUnits[pi];
          if (!pu.active || policeForce.slots[pu.slotIndex]?.dismissed) continue;
          const siren = sirens.next();
          siren.x = pu.pos.x;
          siren.z = pu.pos.z;
          siren.vx = pu.phys.vx;
          siren.vz = pu.phys.vz;
        }
      }
      traffic.sirenSources = sirens.list;
      // 6.6.1: lane traffic stops short of the player's car (driven or left) and the police instead of driving into them.
      trafficBodies.length = 0;
      trafficBodies.push(playerPhys);
      for (let u = 0; u < policeUnits.length; u++) if (policeUnits[u].active || policeUnits[u].husk) trafficBodies.push(policeForce.slots[u].phys);
      traffic.externalBodies = trafficBodies;
      traffic.signalLivePredicate = hasPower;
      traffic.update(dt, simTime, activePos, sky.night, collision);
      for (const tev of traffic.consumeEvents()) {
        const d = Math.hypot(tev.agent.x - activePos.x, tev.agent.z - activePos.z);
        if (tev.kind === 'honk') {
          if (d < 75) {
            if (!(isDiesel(tev.agent.archetype) && audio.kit.play('horn_truck', tev.agent))) audio.playWeaponSfx('carHorn', tev.agent.x, tev.agent.z);
          }
        } else if (tev.kind === 'alarm') {
          if (d < 46) {
            if (!citySounds.recorded) audio.playWeaponSfx('carHorn');
            showToast('Car alarm');
          }
        } else if (tev.kind === 'rageStart') {
          if (d < 48) {
            audio.playWeaponSfx('carHorn', tev.agent.x, tev.agent.z);
            showToast('Road rage: a driver is chasing you');
          }
        } else if (tev.kind === 'bailOut') {
          // They want a word with the player (`streetRows.ts`), or, with police about already, they run.
          if (!livingCity.rows.adopt(tev.agent, wantedDirector.stars)) ejectTrafficDriver(tev.agent, false, false);
        } else if (tev.kind === 'fireBail') {
          // v6.3.0: out of a burning car (1:1 original `ejectDriver`), running from it.
          ejectTrafficDriver(tev.agent, false, false);
        } else if (tev.kind === 'wrecked') {
          // v6.3.0: it burnt down and blew up (1:1 original `explode`): the blast, the chain, the wreck.
          const ag = tev.agent;
          if (ag === blastCar) blastAt = simTime;
          const c = gatherDamageCars().find((dc) => dc.kind === 'traffic' && dc.index === traffic.agents.indexOf(ag));
          if (c) {
            const blamed = blamesPlayer(ag.damage, simTime);
            carExploded(c, ag, null);
            if (ag.isPolice && blamed) addHeat(1.0, true, 'Police Vehicle Destroyed', 'copCarWrecked');
          }
        }
      }
      stepRoadRagers(dt);
      // Periodic car-alarm horn chirps on nearby vehicles (their smoke and fire: `carDamage.stepFx`).
      for (let ti = 0; ti < traffic.agents.length; ti++) {
        const ta = traffic.agents[ti];
        if (Math.abs(ta.x - activePos.x) > 55 || Math.abs(ta.z - activePos.z) > 55) continue;
        if (!citySounds.recorded && ta.alarmTimer > 0 && Math.floor((ta.alarmTimer + dt) * 1.6) !== Math.floor(ta.alarmTimer * 1.6)) {
          audio.playWeaponSfx('carHorn');
        }
      }
      const smokeForCrowd = weapons.getSmokeView();
      crowd.applySmokeCheck((sx, sz) => smokeForCrowd.inCloud(sx, sz));

      crowdCars.clear();
      {
        const v = crowdCars.next();
        v.x = car.position.x;
        v.z = car.position.z;
        v.vx = Math.sin(car.yaw) * car.speed;
        v.vz = Math.cos(car.yaw) * car.speed;
        v.halfWidth = 1.04;
        v.halfLength = 2.25;
        // 6.6.1: their real footprints (people are struck by and pushed out of a car's circles: a bus's whole length).
        v.heading = playerPhys.heading;
        v.body = playerPhys.body;
      }
      for (let ti = 0; ti < traffic.agents.length; ti++) {
        const ta = traffic.agents[ti];
        if (Math.abs(ta.x - activePos.x) > 75 || Math.abs(ta.z - activePos.z) > 75) continue;
        const v = crowdCars.next();
        v.x = ta.x;
        v.z = ta.z;
        v.vx = Math.sin(ta.yaw) * ta.speed;
        v.vz = Math.cos(ta.yaw) * ta.speed;
        v.halfWidth = 1.0;
        v.halfLength = 2.2;
        v.heading = ta.yaw;
        v.body = ta.sim.body;
      }
      for (let pi = 0; pi < policeUnits.length; pi++) {
        const pu = policeUnits[pi];
        if (!pu.active && !pu.husk) continue;
        const v = crowdCars.next();
        v.x = pu.pos.x;
        v.z = pu.pos.z;
        v.vx = pu.phys.vx;
        v.vz = pu.phys.vz;
        v.halfWidth = 1.05;
        v.halfLength = 2.25;
        v.heading = pu.phys.heading;
        v.body = pu.phys.body;
      }

      const crowdEvents = crowd.update(
        dt,
        simTime,
        sky.hour,
        weather.rainIntensity,
        { x: activePos.x, z: activePos.z, inCar: !onFoot, alive: !ended },
        crowdCars.list,
        { minX: activePos.x - 36, maxX: activePos.x + 36, minZ: activePos.z - 32, maxZ: activePos.z + 32 },
        collision,
        refreshPedModelAppearance,
      );
      pedAi?.tick(dt, activePos.x, activePos.z, Math.abs(activeSpd), onFoot, weapons.current.id);

      for (const ev of crowdEvents) {
        const pm = pedModels[ev.ped.id];
        if (ev.kind === 'punch') {
          pm?.punch(ev.step);
          audio.playWeaponSfx('punch', ev.ped.x, ev.ped.z);
          // A hostile ped's punch (1:1 original `npcPunch`: on foot only, NPC_PUNCH_DAMAGE 9).
          if (onFoot && !autoDemo && !ended) {
            shakeCamera(0.16);
            hurtPlayer(NPC_PUNCH_DAMAGE);
          }
        } else if (ev.kind === 'shoot') {
          pm?.shoot();
          let fx = ev.fromX, fy = 1.28, fz = ev.fromZ;
          if (pm) {
            const muz = new THREE.Vector3();
            if (characterBodies.heldWeapons.muzzleOf(pm, muz)) {
              fx = muz.x;
              fy = muz.y;
              fz = muz.z;
            }
          }
          const range = 20;
          const tx = activePos.x + (Math.random() - 0.5) * 1.1;
          const tz = activePos.z + (Math.random() - 0.5) * 1.1;
          const d = Math.min(range, Math.hypot(tx - fx, tz - fz));
          weapons.fireEnemyTracer(fx, fy, fz, fx + ev.dirX * d, 1.15, fz + ev.dirZ * d, 0xffe49a, false);
          pedAi?.emit('gunshot', fx, fz, { isPlayerSource: false, sourceId: ev.ped.id });
          audio.playWeaponSfx('pistol', fx, fz);
          // 1:1 original `npcShoot`: a round into the player 8 (6 from beyond 14 m); into their car 8 × 0.45.
          if (!autoDemo && !ended && Math.random() < 0.45) {
            if (!onFoot) applyDamage(NPC_SHOT_DAMAGE * NPC_VEHICLE_SHARE);
            else {
              shakeCamera(0.12);
              hurtPlayer(npcShotDamage(Math.hypot(activePos.x - ev.fromX, activePos.z - ev.fromZ)));
            }
          }
        } else if (ev.kind === 'struckByCar') {
          pm?.flash();
          particles.burst({ x: ev.ped.x, y: 0.95, z: ev.ped.z, count: 10, speedMax: 6, colorStart: 0xffd26a, colorEnd: 0xff5c5c, additive: true });
          audio.playSound('punch', 0.55, ev.ped);
          audio.playSound('hurt', 0, ev.ped);
          if (ev.carIndex === 0 && !onFoot) {
            activities.event('hitAndRun');
            if (ev.ko) activities.event('knockdown', 1, missionCast.tag(ev.ped));
            if (wantedDirector.cancelWitnessIfPed(ev.ped.id, ev.ped.x, ev.ped.z)) {
              showToast('The call never went through. You are clean');
            } else if (!ev.ped.suspect) {
              addHeat(ev.ko ? 0.35 : 0.2, false, 'Hit & Run', 'assault');
              if (ev.ko) townNews.note('hitAndRun', ev.ped.x, ev.ped.z);
            } else {
              ev.ped.suspect = false;
              awardScore('CITIZEN ARREST', 400);
              cash += 120;
              lifeCash += 120;
              showToast('Suspect rammed · +$120');
            }
          }
        } else if (ev.kind === 'weaponDrop') {
          spawnDroppedLoot(ev.x, ev.z, ev.weapon as 'pistol' | 'smg', ev.cash);
        }
      }

      // Collect dropped weapon & cash loot from knocked-out armed NPCs!
      for (let li = droppedLootPickups.length - 1; li >= 0; li--) {
        const dl = droppedLootPickups[li];
        dl.life -= dt;
        dl.mesh.rotation.y += dt * 3.0;
        dl.mesh.position.y = citySurfaceHeight(dl.x, dl.z) + 0.3 + Math.sin(simTime * 5 + dl.x) * 0.1;
        if (Math.hypot(activePos.x - dl.x, activePos.z - dl.z) < 2.2) {
          weapons.addAmmo(dl.weapon, dl.weapon === 'smg' ? 60 : 24);
          cash += dl.cash;
          lifeCash += dl.cash;
          audio.playChime(3);
          showToast(`+$${dl.cash} and ${dl.weapon} ammo`);
          syncControlsUi();
          syncScoreHud();
          dl.mesh.removeFromParent();
          (dl.mesh.material as THREE.Material).dispose();
          droppedLootPickups.splice(li, 1);
        } else if (dl.life <= 0) {
          dl.mesh.removeFromParent();
          (dl.mesh.material as THREE.Material).dispose();
          droppedLootPickups.splice(li, 1);
        }
      }

      const visualFocus = garden && shopSeconds < 8 ? garden : activePos;
      visualParity.update(dt, simTime, visualFocus.x, visualFocus.z, {
        sunDir: sky.sunDir,
        lightDir: sky.lightDir,
        night: sky.night,
        skyZenith: sky.skyZenith,
        still: !!settings.reduceMotion,
        rain: weather.rainIntensity,
        wetness: weather.wetness,
        snow: weather.snowCover,
      });

      // Sync Player Multi-Circle Physics State (playerPhys is already stepped directly by stepCurbsidePlayerVehicle!)
      if (onFoot && !playerPhys.airborne && playerPhys.y <= 0) {
        playerPhys.x = car.position.x;
        playerPhys.z = car.position.z;
        playerPhys.heading = car.yaw;
      }

      // Player car vs AI traffic (1:1 `collideVehicles` on each car's persistent sim; a touched car wakes onto physics).
      // 6.6.1: the car the player left standing (on foot) too: traffic shoves it (nobody's doing) instead of passing through.
      if (playerPhys.y <= 0.8 || !onFoot) {
        for (let i = 0; i < traffic.agents.length; i++) {
          const a = traffic.agents[i];
          if (a.away) continue;
          if (a.sceneLocked) {
            const hit = hitSceneCar(playerPhys, a);
            if (hit < 0) continue;
            car.position.x = playerPhys.x;
            car.position.z = playerPhys.z;
            if (!onFoot) {
              car.speed = forwardSpeed(playerPhys);
              applyDamage(impactDamage(hit) * PLAYER_CRASH_SHARE);
              playerBikeCrash = Math.max(playerBikeCrash, hit);
              if (hitCooldown <= 0 && hit > 3) {
                hitCooldown = 0.42;
                shakeCamera(0.4);
                audio.playImpact(Math.min(1, hit / 16));
              }
            }
            continue;
          }
          const sx = a.sim.x, sz = a.sim.z;
          const victimSpeed = forwardSpeed(a.sim);
          const impact = collideCurbsideCars(playerPhys, a.sim, pitContact, a.archetype as VehicleArchetype);
          if (!autoDemo && !onFoot && impact > 7) sportWheels?.dent(playerPhys, pitContact, impact);
          if (impact <= 0 && sx === a.sim.x && sz === a.sim.z) continue;
          if (impact > CRASH_EVENT_MIN) carFx.crash(pitContact.x, pitContact.z, impact);
          traffic.wake(a);
          car.position.x = playerPhys.x;
          car.position.z = playerPhys.z;
          if (onFoot) {
            car.yaw = playerPhys.heading;
            if (impact > 0) {
              const mp = VEHICLE_SPECS[playerPhys.archetype].mass;
              const mt = VEHICLE_SPECS[(a.archetype in VEHICLE_SPECS ? a.archetype : 'sedan') as VehicleArchetype].mass;
              applyCarDamage(ownCar, crashDamage(impact, pitContact.closingA, pitContact.closingB, mp, mt));
              traffic.damageAgent(a, crashDamage(impact, pitContact.closingB, pitContact.closingA, mt, mp), impact, false);
            }
            continue;
          }
          car.speed = forwardSpeed(playerPhys);
          if (impact > 0) {
            // v6.3.0, 1:1 original: the rammer takes less than the car it hits, the heavier car less than the lighter
            // (the player's own car PLAYER_CRASH_SHARE of it); both are on the player.
            const mp = VEHICLE_SPECS[playerPhys.archetype].mass;
            const mt = VEHICLE_SPECS[(a.archetype in VEHICLE_SPECS ? a.archetype : 'sedan') as VehicleArchetype].mass;
            const hitOwn = crashDamage(impact, pitContact.closingA, pitContact.closingB, mp, mt) * PLAYER_CRASH_SHARE;
            const hitCar = crashDamage(impact, pitContact.closingB, pitContact.closingA, mt, mp);
            applyDamage(hitOwn);
            traffic.damageAgent(a, hitCar, impact, playerRammed(pitContact));
            if (hitOwn + hitCar > 0) markPlayerHit(ownCar, simTime);
            pitSims.set(a, a.sim);
            pitCredit.hit(a, a.sim, pitContact.spinB ?? 0, victimSpeed, vehicleSpeed(playerPhys), simTime);
            playerBikeCrash = Math.max(playerBikeCrash, impact);
            // A hard hit throws a bike's rider off (1:1 original: whichever of the two is a bike; rammed by the player).
            if (isBike(a.archetype as VehicleArchetype) && bikeThrows(impact)) throwTrafficRider(a, impact, true);
          }
          if (hitCooldown <= 0 && impact > 3.0) {
            hitCooldown = 0.42;
            const impactSpd = impact;
            shakeCamera(0.5);
            audio.playImpact(Math.min(1, impactSpd / 16), a.x, a.z);
            particles.burst({ x: (car.position.x + a.x) * 0.5, y: 0.7, z: (car.position.z + a.z) * 0.5, count: 18, colorStart: 0xffd26a, colorEnd: 0xff4518, additive: true });
            // Ramming police is on the player only when they drove into it (not a cop ramming or PIT-ing them).
            if (a.isPolice) {
              if (playerRammed(pitContact)) addHeat(0.6, true, 'Ramming Patrol Car', 'ramCop');
            }
            else if (impactSpd > 10 && playerRammed(pitContact)) addHeat(0.05, false, 'Hit & Run', 'nuisance');
          }
        }
      }

      // PIT MANOEUVRE: a car the player knocked loose has now really slewed round (1:1 `PitCredit`, +250 more for police).
      for (const v of pitCredit.step((k) => pitSims.get(k) ?? { heading: 0, spin: 0 }, simTime, pitSpun)) {
        const cop = policeUnits.some((u) => u.phys === pitSims.get(v)) || (v as TrafficAgent).isPolice === true;
        awardScore('PIT MANOEUVRE', 250 + (cop ? PIT_COP_BONUS : 0));
        showToast(cop ? `Spun a cruiser · +${250 + PIT_COP_BONUS}` : 'Spun them out · +250');
        audio.playChime(4);
      }
      if (pitCredit.watchedCount === 0) pitSims.clear();

      if (hitWall && hitCooldown <= 0 && Math.abs(car.speed) > 5) {
        hitCooldown = 0.35;
        shakeCamera(0.38);
        audio.playImpact(Math.min(1, Math.abs(car.speed) / 22));
        particles.burst({ x: car.position.x, y: 0.6, z: car.position.z, count: 14, colorStart: 0xffd26a, colorEnd: 0xff6210, additive: true });
      }

      // Nitro exhaust flames (tyre smoke and skid ribbons: `carFx`, v6.4.0).
      if (usingNitro) {
        const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
        particles.emitNitroFlame(car.position.x - sy * 2.15 + cy * 0.42, 0.38, car.position.z - cy * 2.15 - sy * 0.42, -sy, -cy);
        particles.emitNitroFlame(car.position.x - sy * 2.15 - cy * 0.42, 0.38, car.position.z - cy * 2.15 + sy * 0.42, -sy, -cy);
      }

      // Pay 'n' Spray Bay check (pull in slow to repair, repaint & clear Heat!)
      let inSpray = false;
      if (!onFoot) {
        for (const sb of SPRAY_BAYS) {
          if (Math.hypot(car.position.x - sb.x, car.position.z - sb.z) < 4.5 && (Math.abs(car.speed) < 6.5 || autoDemo)) {
            inSpray = true;
            sprayTimer += dt;
            if (sprayTimer >= 1.2) {
              sprayTimer = 0;
              paintIdx = (paintIdx + 1) % RESPRAY_PAINTS.length;
              const [pName, pHex, pMet] = RESPRAY_PAINTS[paintIdx];
              car.setPaintColor(pHex, pMet);
              // A respray is a fresh car (original: a fresh DamageState: no dents, no fire, whole tyres).
              if (!ownCar.wrecked) {
                resetDamage(ownCar);
                ownLeftBurning = false;
              }
              heat = 0;
              bustProgress = 0;
              audio.playChime(5);
              particles.burst({ x: car.position.x, y: 1.0, z: car.position.z, count: 40, speedMax: 9, colorStart: 0x3ef0a0, colorEnd: pHex, additive: true });
              bus.emit('spray', { paintName: pName });
            }
            break;
          }
        }
      }
      if (!inSpray) sprayTimer = Math.max(0, sprayTimer - dt * 2);

      // Floating Pickups & Curbside Weapon Crates ($ Cash, ⚡ Nitro, 🛡️ Repair/Armor, 🔫 Weapons & Ammo!)
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (pk.respawn > 0) {
          pk.respawn -= dt;
          pk.group.visible = pk.respawn <= 0;
          continue;
        }
        // On phone only the crates within 60 m are drawn (a low view saw them all).
        pk.group.visible = pipeline.tier !== 'phone' || Math.hypot(camera.position.x - pk.x, camera.position.z - pk.z) < PHONE_PICKUP_DISTANCE;
        pk.group.rotation.y += dt * 2.2;
        pk.group.position.y = 0.85 + Math.sin(simTime * 3.5 + pk.x) * 0.18;
        if (Math.hypot(activePos.x - pk.x, activePos.z - pk.z) < 2.8) {
          pk.respawn = 22;
          pk.group.visible = false;
          if (!audio.kit.play(pk.kind === 'cash' ? 'cash' : 'pickup')) audio.playChime(pk.kind === 'cash' ? 4 : 2);
          if (pk.kind === 'cash') {
            const val = Math.round(100 * credMultiplier());
            cred += val;
            earnCash(val);
            showToast(`+$${val}`);
          } else if (pk.kind === 'nitro') {
            // Fresnel's ⚡ pickups stay: a full tank.
            nitro.charge = 1;
            showToast('Nitro full');
          } else if (pk.kind === 'repair') {
            // Fresnel's 🛡️ crate: the original's health crate (+50 health, to max) and, driving, a car repair (+35).
            // (Never puts a fire out: the original's fire is for good.)
            if (!onFoot && !ownCar.wrecked && !ownCar.burning) ownCar.health = Math.min(ownCar.maxHealth, ownCar.health + 35);
            playerHealth.heal(HEALTH_PICKUP);
            showToast(onFoot ? 'Health up' : 'Health up, car patched');
          } else if (pk.kind === 'ammo') {
            for (const w of WEAPON_SPECS) {
              if (w.id !== 'fists') weapons.addAmmo(w.id, Math.ceil(w.pickupAmmo * 0.5));
            }
            showToast('Ammo box: every weapon topped up');
          } else {
            const wId = pk.kind as WeaponId;
            const spec = WEAPON_SPECS.find((w) => w.id === wId);
            if (spec) {
              weapons.addAmmo(wId, spec.pickupAmmo);
              showToast(`${spec.label} · +${spec.pickupAmmo}`);
            }
          }
          syncScoreHud();
          syncControlsUi();
        }
      }

      // ========================================================================
      // Authentic 1:1 Curbside Police Force, Per-Car Building LOS (`u.direct`),
      // Lane-Following `route`, Rigged `cop.glb` Officers, `3★+` Roadblocks & `5★` Helicopter!
      // ========================================================================
      const smokeView = weapons.getSmokeView();
      const inSmokeNow = smokeView.inCloud(activePos.x, activePos.z);

      // Compute camera's ground-plane rectangle so spawns, roadblocks & dismissals stay strictly off-screen!
      const viewRect: GroundViewRect = policeView, sees = groundInView(camera, activePos.x, activePos.z, 160, policeView);
      if (!sees) boxRound(activePos.x, activePos.z, 42, 42, policeView);
      // The cars' lights cull to the visible ground (a camera near the horizon: the effects' 110 m range).
      if (sees) Object.assign(carFxView, policeView);
      else boxRound(activePos.x, activePos.z, 110, 110, carFxView);

      swerveCars.clear();
      for (let u = 0; u < policeForce.slots.length; u++) {
        const s = policeForce.slots[u];
        if (!s.inDuty || s.carLost) continue;
        const o = swerveCars.next();
        o.x = s.phys.x;
        o.z = s.phys.z;
      }
      for (let i = 0; i < traffic.agents.length; i++) {
        const a = traffic.agents[i];
        if (Math.abs(a.x - activePos.x) < 75 && Math.abs(a.z - activePos.z) < 75) {
          const o = swerveCars.next();
          o.x = a.x;
          o.z = a.z;
        }
      }

      const suspectVx = onFoot ? Math.sin(player.yaw) * player.speed : playerPhys.vx;
      const suspectVz = onFoot ? Math.cos(player.yaw) * player.speed : playerPhys.vz;
      const suspectArmed = weapons.current.id !== 'fists';

      const policeRes = policeForce.step({
        dt,
        simTime,
        stars: wantedDirector.stars,
        tracked: wantedDirector.tracked,
        lead: wantedDirector.searchCircle,
        suspectX: activePos.x,
        suspectZ: activePos.z,
        suspectVx,
        suspectVz,
        suspectHeading: onFoot ? player.yaw : car.yaw,
        suspectInCar: !onFoot,
        suspectArmed,
        suspectStunned: player.ragdoll,
        viewRect,
        stationBays: cityData.places.police?.bays,
        stationPos: cityData.places.police ? { x: cityData.places.police.x, z: cityData.places.police.z } : undefined,
        graph,
        collision,
        smoke: smokeView,
        otherCars: swerveCars.list,
      });
      // 6.6.1 (1:1 original `collidePedVehicle`): officers on foot don't stand inside a car's body either.
      if (policeForce.officers.length > 0) {
        const cars = gatherDamageCars();
        for (const o of policeForce.officers) {
          if (!o.active) continue;
          for (let c = 0; c < cars.length; c++) if (cars[c].sim.y <= 0.8) collidePedVehicle(o, cars[c].sim);
        }
      }

      if (policeRes.scannerLine) {
        hud.scanner(policeRes.scannerLine);
        wantedDirector.lastScannerLine = policeRes.scannerLine;
        wantedDirector.scannerTimer = 4.5;
        radioAudio.playScannerPip();
        citySounds.dispatch(policeRes.scannerLine);
      }

      let copCarTouching = false;
      let nearestOfficerDist = Infinity;
      let nearestCopDist = 999;

      // 1. Step all 10 Duty Vehicle Slots (Pursuit, Parked-when-deployed, Roadblocks & `backToPatrol`!)
      for (let u = 0; u < policeUnits.length; u++) {
        const pol = policeUnits[u];
        const slot = policeForce.slots[u];
        let visible = slot.inDuty && !slot.carLost;
        // v6.3.0, 1:1 original `checkUnits`: a police car on fire: everyone out, and the car is left to burn.
        if (visible && slot.phys.damage.burning && policeForce.abandonBurning(u, collision)) {
          visible = false;
          pol.husk = true;
          pol.wreckAge = 0;
          for (const sb of pol.sirenBlues) sb.emissiveIntensity = 0;
          for (const sr of pol.sirenReds) sr.emissiveIntensity = 0;
          if (pol.bikeRiderModel) pol.bikeRiderModel.root.visible = false;
        }
        pol.active = visible;
        pol.group.visible = visible || pol.husk;
        if (pol.husk) {
          stepPoliceHusk(u, dt);
          continue;
        }
        if (!visible) continue;

        syncPoliceUnitVisualModel(pol, slot.archetype, slot.paintHex);
        if (pol.bikeRiderModel) {
          pol.bikeRiderModel.root.visible = slot.aboard > 0;
          if (pol.bikeRiderModel.root.visible) {
            pol.bikeRiderModel.riding = true;
            pol.bikeRiderModel.update(dt, 0, false, Infinity, true);
          }
        }

        const copFromX = slot.phys.x, copFromZ = slot.phys.z;
        let copLanded: number;
        // v6.2.0: police on the loose ground too; a police bike down lies on its side and scrapes to a stop.
        const copGround = groundUnder(slot.phys, slot.archetype);
        let copBikeCrash = 0;
        if (slot.tipped) {
          copLanded = stepTipped(slot.phys, VEHICLE_SPECS[slot.archetype], dt, undefined, copGround);
        } else if (pol.stunTimer > 0) {
          pol.stunTimer -= dt;
          slot.phys.spin = Math.max(slot.phys.spin, 0.78);
          copLanded = stepCurbsideCar(slot.phys, { throttle: 0, steer: 0, handbrake: true }, dt, slot.phys.damage, copGround);
        } else {
          const ctrl = policeForce.driveSlot(slot, wantedDirector.stars, dt, graph, swerveCars.list, onFoot ? undefined : playerPhys.body);
          copLanded = stepCurbsideCar(slot.phys, ctrl, dt, slot.phys.damage, copGround);
          pol.steerAngle += (ctrl.steer - pol.steerAngle) * Math.min(1, dt * 8);
        }
        // Ramps for police too (the original runs every car through them): hard landings cost health.
        if (copLanded > 0) applyCarDamage(slot.phys.damage, landingDamage(copLanded));
        if (copLanded > 3) carFx.land(slot.phys, copLanded);
        if (curbsideRamps.length > 0) rideRamps(slot.phys, curbsideRamps);

        policeKnock.damage = slot.phys.damage;
        policeKnock.canSnap = !isBike(slot.archetype);
        streetDamage.car(slot.phys, policeKnock);
        copBikeCrash = collideCurbsideStatic(slot.phys, collision, copFromX, copFromZ, crashAt);
        if (copBikeCrash > CRASH_EVENT_MIN) carFx.crash(crashAt.x, crashAt.z, copBikeCrash);
        if (curbsideRamps.length > 0 && !slot.phys.airborne && slot.phys.y <= 0 && !enteringRamp(slot.phys, curbsideRamps)) {
          copBikeCrash = Math.max(copBikeCrash, collideCurbsideStatic(slot.phys, rampWorld, copFromX, copFromZ));
        }
        // v6.3.0, 1:1 original: a wall costs `impactDamage`.
        applyCarDamage(slot.phys.damage, impactDamage(copBikeCrash));

        // 1:1 car-vs-car against the player's car (+ PIT credit both ways) & roadblock smash.
        if (!onFoot) {
          if (!slot.dismissed && !slot.tipped && slot.aboard > 0 && carsTouching(playerPhys, slot.phys)
            && hasPoliceLineOfSight(collision, smokeView, slot.phys.x, slot.phys.z, activePos.x, activePos.z)) copCarTouching = true;

          const copSpeed = forwardSpeed(slot.phys);
          const playerSpinBefore = playerPhys.spin;
          const impact = collideCurbsideCars(playerPhys, slot.phys, pitContact);
          if (!autoDemo && !onFoot && impact > 7) sportWheels?.dent(playerPhys, pitContact, impact);
          if (impact > CRASH_EVENT_MIN) carFx.crash(pitContact.x, pitContact.z, impact);
          playerBikeCrash = Math.max(playerBikeCrash, impact);
          copBikeCrash = Math.max(copBikeCrash, impact);
          const col = { collided: impact > 0, impact };
          if (col.collided) {
            pitSims.set(slot, slot.phys);
            pitCredit.hit(slot, slot.phys, pitContact.spinB ?? 0, copSpeed, vehicleSpeed(playerPhys), simTime);
            car.position.x = playerPhys.x;
            car.position.z = playerPhys.z;
            const pfx = Math.sin(car.yaw), pfz = Math.cos(car.yaw);
            car.speed = playerPhys.vx * pfx + playerPhys.vz * pfz;
            car.group.position.copy(car.position);
            if (slot.role === 'roadblock' && col.impact > 5.5) {
              slot.role = 'pursuit';
              awardScore('ROADBLOCK BUSTED', 800);
              awardStamp('roadblock-buster');
              showToast('Roadblock smashed · +800');
            }
            // v6.3.0, 1:1 original: the rammer takes less than the car it hits, the heavier car less than the lighter
            // (the player's own car PLAYER_CRASH_SHARE of it), and both are on the player.
            const mp = VEHICLE_SPECS[playerPhys.archetype].mass;
            const mc = VEHICLE_SPECS[slot.phys.archetype].mass;
            const hitOwn = crashDamage(impact, pitContact.closingA, pitContact.closingB, mp, mc) * PLAYER_CRASH_SHARE;
            const hitCop = crashDamage(impact, pitContact.closingB, pitContact.closingA, mc, mp);
            applyDamage(hitOwn);
            applyCarDamage(slot.phys.damage, hitCop);
            if (hitOwn + hitCop > 0) {
              markPlayerHit(ownCar, simTime);
              if (playerRammed(pitContact)) markPlayerHit(slot.phys.damage, simTime);
            }
            if (col.impact > 3.5 && hitCooldown <= 0) {
              hitCooldown = 0.35;
              shakeCamera(Math.min(0.65, col.impact * 0.04));
              audio.playImpact(Math.min(1, col.impact / 18), slot.phys.x, slot.phys.z);
              particles.burst({ x: (playerPhys.x + slot.phys.x) * 0.5, y: 0.9, z: (playerPhys.z + slot.phys.z) * 0.5, count: 16, speedMax: 10, colorStart: 0xffd26a, colorEnd: 0xff6b35, additive: true });
              if (playerRammed(pitContact)) addHeat(0.6, true, 'Ramming Police Cruiser', 'ramCop');
            }
            // A police PIT that spun the player (original: the 'pitted' street event).
            if ((pitContact.spinA ?? 0) >= PIT_MIN_SPIN && playerSpinBefore < PIT_MIN_SPIN && slot.ai.mode === 'pit') {
              showToast('They spun you. Steer into it');
            }
          }
        }

        // Multi-circle police-vs-police collisions
        for (let v = 0; v < u; v++) {
          const other = policeUnits[v];
          if (!other.active && !other.husk) continue;
          const hit = collideCurbsideCars(slot.phys, other.phys, carContact);
          if (hit > CRASH_EVENT_MIN) carFx.crash(carContact.x, carContact.z, hit);
          copBikeCrash = Math.max(copBikeCrash, hit);
          if (hit > 0) crashDamageBoth(slot.phys, other.phys.archetype, hit, other.phys.damage);
          if (policeForce.slots[v].kind === 'bike' && bikeThrows(hit)) policeForce.tipBike(v, collision);
        }
        // Police shove traffic about too (the original collides every pair); a touched car wakes onto physics.
        for (let t = 0; t < traffic.agents.length; t++) {
          const ta = traffic.agents[t];
          if (ta.away) continue;
          if (ta.sceneLocked) {
            copBikeCrash = Math.max(copBikeCrash, hitSceneCar(slot.phys, ta));
            continue;
          }
          const tx = ta.sim.x, tz = ta.sim.z;
          const hit = collideCurbsideCars(slot.phys, ta.sim, carContact, ta.archetype as VehicleArchetype);
          if (hit > CRASH_EVENT_MIN) carFx.crash(carContact.x, carContact.z, hit);
          if (hit > 0 || tx !== ta.sim.x || tz !== ta.sim.z) traffic.wake(ta);
          if (hit > 0) crashDamageBoth(slot.phys, ta.archetype as VehicleArchetype, hit, null, ta);
          copBikeCrash = Math.max(copBikeCrash, hit);
          if (isBike(ta.archetype as VehicleArchetype) && bikeThrows(hit)) throwTrafficRider(ta, hit, false);
        }
        // A hard crash throws a police bike's officer off (1:1 original `throwRider`: the police see `tipped`).
        if (slot.kind === 'bike' && bikeThrows(copBikeCrash)) policeForce.tipBike(u, collision);

        pol.hp = slot.phys.damage.health;
        pol.pos.set(slot.phys.x, slot.phys.y, slot.phys.z);
        pol.yaw = slot.phys.heading;
        const cfx = Math.sin(pol.yaw), cfz = Math.cos(pol.yaw);
        pol.speed = slot.phys.vx * cfx + slot.phys.vz * cfz;
        if (slot.tipped) pol.roll = TIPPED_ROLL;
        else if (slot.kind === 'bike') {
          // A police bike leans into its turns, its officer with it (1:1 original `streetLife.ts`).
          pol.lean = followLean(pol.lean, slot.phys, leanShare(slot.archetype), dt, slot.phys.damage.wrecked);
          pol.roll = drawnLean(pol.lean);
        } else {
          // A car's body roll and pitch are its springs (v6.4.0 `carFx`, the original `fxCarBody`).
          pol.roll = 0;
        }
        pol.group.position.copy(pol.pos);
        if (slot.tipped) pol.group.position.y += TIPPED_LIFT;
        pol.group.rotation.order = 'YXZ';
        pol.group.rotation.set(slot.tipped ? 0 : rampBodyPitch(slot.phys), pol.yaw, pol.roll);
        for (const fw of pol.frontWheels) {
          fw.rotation.y = -pol.steerAngle * 0.45;
          const radius = fw.userData.wheelRadius;
          if (radius && !slot.tipped) fw.rotation.x = (fw.rotation.x + pol.speed * dt / radius) % (Math.PI * 2);
        }
        const sirensOn = !slot.dismissed && wantedDirector.stars > 0;
        pol.sirenOn = sirensOn;
        // The light bar's lenses (1:1 original car shader: blue on the second half of each 0.4 s cycle, red the first).
        const blueLens = !sirenBlue(simTime);
        for (const sb of pol.sirenBlues) sb.emissiveIntensity = sirensOn ? (blueLens ? 9 : 1.0) : 0.35;
        for (const sr of pol.sirenReds) sr.emissiveIntensity = sirensOn ? (blueLens ? 1.0 : 9) : 0.35;

        const dCop = Math.hypot(activePos.x - pol.pos.x, activePos.z - pol.pos.z);
        if (!slot.dismissed && dCop < nearestCopDist) nearestCopDist = dCop;
      }

      collideLeftoverPairs();

      // v6.2.0: a crash over 8 m/s throws the player off their bike (1:1 original `throwRider`).
      if (!onFoot && isBike(currentCarArch) && bikeThrows(playerBikeCrash)) throwPlayerOffBike(playerBikeCrash);
      // v6.6.1: up again once the stun is over, and always within the watchdog's time (`knockdown.ts`).
      if (knockdown.step(dt, onFoot && player.ragdoll)) player.standUp();

      // ---- Hard landings, stunts and style-only nitro refills (v6.1.0, the original main loop's order: after every
      // car has moved and collided) ----
      if (!onFoot) {
        // A hard landing hurts the car (1:1 `landingDamage`: over 10 m/s down, 3 per m/s); the 'land' fx from 3 m/s.
        if (playerLanded > 0) {
          applyDamage(landingDamage(playerLanded));
          if (playerLanded > 3) {
            const imp = playerLanded;
            carFx.land(playerPhys, imp);
            particles.burst({ x: playerPhys.x, y: 0.2, z: playerPhys.z, count: Math.round(5 + imp * 0.6), speedMin: 1, speedMax: 2 + imp * 0.25, upBias: 0.9, gravity: -1.5, lifeMin: 0.5, lifeMax: 1.1, sizeStart: 0.8, sizeEnd: 1.8, colorStart: 0xcbbfa8, colorEnd: 0x8a8273 });
            if (imp > 10) particles.burst({ x: playerPhys.x, y: 0.3, z: playerPhys.z, count: 8, speedMin: 3, speedMax: 9, upBias: 2, colorStart: 0xffd26a, colorEnd: 0xff6b1a, additive: true });
            if (!settings.reduceMotion) curbsideCam.addTrauma(Math.min(0.6, 0.1 + imp / 30));
            if (!settings.reduceMotion) curbsideCam.kick(0, -1, Math.min(0.8, imp * 0.05));
            camRig.kick(0, -1, 0, Math.min(0.55, imp * 0.045));
            audio.playImpact(Math.min(1, 0.25 + imp / 24));
            haptics.pulse(Math.min(1, imp / 20), 50 + Math.min(120, imp * 6));
          }
        }
        // Stunt scoring (1:1 `StuntTracker`): airtime, distance and spin from take-off to landing.
        const stunt = stunts.step(playerPhys, dt);
        if (stunt && !ownCar.wrecked) {
          nitro.add(NITRO_STUNT);
          const big = stunt.points >= 3500;
          audio.playChime(big ? 6 : 3);
          particles.burst({ x: playerPhys.x, y: 0.9, z: playerPhys.z, count: big ? 28 : 16, speedMax: big ? 11 : 8, colorStart: 0xffd166, colorEnd: 0x2ee6ff, additive: true });
          bus.emit('stunt', { x: playerPhys.x, z: playerPhys.z, airtime: stunt.airtime, distance: stunt.distance, spin: stunt.spin, points: stunt.points, label: stunt.label });
        }
        if (!ownCar.wrecked && !playerPhys.airborne) {
          // Drifting fills the tank (spun out by a hit isn't a drift).
          const slip = playerPhys.spin > 0 ? 0 : Math.abs(lateralSpeed(playerPhys));
          const fill = nitroDriftFill(slip, vehicleSpeed(playerPhys), dt);
          nitro.add(fill);
          // Score sustained controlled slides in quarter-second intervals.
          driftSeconds = fill > 0 ? driftSeconds + dt : 0;
          if (driftSeconds >= 0.25) {
            driftSeconds -= 0.25;
            activities.event('drift', 50);
          }
          // Near misses: shaving past traffic or police at speed.
          if (nearMisses.fast(playerPhys)) {
            let missed = 0;
            for (const a of traffic.agents) {
              if (!a.wrecked && nearMisses.check(playerPhys, a, a.sim, simTime)) missed++;
            }
            for (let u = 0; u < policeUnits.length; u++) {
              const slot = policeForce.slots[u];
              if (policeUnits[u].active && !slot.phys.damage.wrecked && nearMisses.check(playerPhys, slot, slot.phys, simTime)) missed++;
            }
            for (let m = 0; m < missed; m++) {
              activities.event('nearMiss');
              nitro.add(NITRO_NEAR_MISS);
              const pts = awardScore('NEAR MISS', 100);
              if (m === 0) radioAudio.playSting('nearmiss');
              showToast(`Near miss · +${pts}`);
            }
          }
        }
      } else stunts.cancel(); // out of the car mid-air: that jump is void

      // 2. Sync all 14 GPU-batched `cop.glb` On-Foot Officers (`COP_OUTFIT` / `SWAT_OUTFIT`, HeldWeapons & car-vs-officer hits!)
      for (let i = 0; i < policeForce.officers.length; i++) {
        const off = policeForce.officers[i];
        const ov = officerVisuals[i];
        if (!off.active) {
          ov.ragdollProxy.dormant = true;
          ov.wasDown = false;
          continue;
        }

        if (ov.boundSwat !== off.isSwat || ov.boundSkin !== off.skinHex) {
          const outfit = off.isSwat ? SWAT_OUTFIT_HEX : COP_OUTFIT_HEX;
          ov.model.setOutfit({
            shirt: outfit.shirt,
            pants: outfit.pants,
            shoes: outfit.shoes,
            hair: outfit.hair,
            skin: off.skinHex,
          });
          ov.boundSwat = off.isSwat;
          ov.boundSkin = off.skinHex;
        }

        // Car running over an on-foot officer!
        if (!onFoot && off.mode !== 'down') {
          // 6.6.1: by the car's real body (a bus's whole length), not a saloon-sized box round its middle.
          if (collidePedVehicle(off, playerPhys, 0.44) > 0) {
            if (Math.abs(car.speed) > 6.5) {
              off.hp = 0;
              off.mode = 'down';
              off.vx = Math.sin(car.yaw) * car.speed * 0.7;
              off.vz = Math.cos(car.yaw) * car.speed * 0.7;
              ov.knockHint = { fromX: car.position.x, fromZ: car.position.z, cause: 'car', hitY: 0.9, at: simTime };
              ov.model.flash();
              particles.burst({ x: off.x, y: 1.0, z: off.z, count: 14, speedMax: 7, colorStart: 0xffd26a, colorEnd: 0xff4d4d, additive: true });
              audio.playSound('punch', 0.75, { x: off.x, z: off.z });
              audio.playSound('hurt', 0, { x: off.x, z: off.z, take: 0 });
              addHeat(1.0, true, 'Officer Struck', 'copDown');
              activities.event('hitAndRun');
              activities.event('knockdown');
              awardScore('OFFICER DOWN', 350);
            }
          }
        }

        const isDown = off.mode === 'down' || off.knocked > 0;
        const ragMode = pedRagdolls.modeOf(ov.ragdollProxy);
        if (isDown && !ov.wasDown) {
          ov.wasDown = true;
          syncOfficerToRagdollProxy(off, ov.ragdollProxy, false);
          const hint = ov.knockHint;
          const fresh = hint !== null && simTime - hint.at < 0.6;
          const push = Math.hypot(off.vx, off.vz);
          pedRagdolls.knock(
            ov.ragdollProxy,
            ov.model,
            fresh ? hint.fromX : off.x - off.vx,
            fresh ? hint.fromZ : off.z - off.vz,
            push,
            fresh ? hint.cause : 'car',
            fresh ? hint.hitY : 1.2,
          );
          ov.knockHint = null;
        } else {
          if (!isDown) ov.wasDown = false;
          if (ragMode === null && isDown && ov.wasDown) {
            // Handed back from active ragdoll: keep final resting pose on the officer state.
            off.x = ov.ragdollProxy.x;
            off.z = ov.ragdollProxy.z;
            off.yaw = ov.ragdollProxy.yaw;
          }
          syncOfficerToRagdollProxy(off, ov.ragdollProxy, ragMode !== null);
        }
        if (off.mode !== 'down') {
          const od = Math.hypot(activePos.x - off.x, activePos.z - off.z);
          if (od < nearestOfficerDist && od <= 1.6 && off.stunTimer <= 0 && off.knocked <= 0 &&
              (off.unitSlot < 0 || !policeForce.slots[off.unitSlot].dismissed) &&
              hasPoliceLineOfSight(collision, smokeView, off.x, off.z, activePos.x, activePos.z)) nearestOfficerDist = od;
          if (od < nearestCopDist) nearestCopDist = od;
        }
      }

      // 3. Apply incoming Officer, 4★+ Passenger Drive-By, and 5★ Door Gunner Fire!
      // 1:1 original `npcShoot` / `heliShoot`: on foot the player takes `foot` (armour first); in a car the car takes
      // `inCar` (its health, not the player's).
      const applyIncomingGunDamage = (foot: number, inCar: number) => {
        if (autoDemo || ended) return;
        if (!onFoot) {
          applyDamage(inCar);
        } else {
          shakeCamera(0.14);
          hurtPlayer(foot);
        }
      };
      for (const sh of policeRes.shots) {
        let fx = sh.fromX, fy = sh.fromY, fz = sh.fromZ;
        for (let oi = 0; oi < policeForce.officers.length; oi++) {
          const off = policeForce.officers[oi];
          if (!off.active || off.mode === 'down') continue;
          if ((off.x - sh.fromX) * (off.x - sh.fromX) + (off.z - sh.fromZ) * (off.z - sh.fromZ) < 1.5) {
            officerVisuals[oi].model.shoot();
            const muz = new THREE.Vector3();
            if (characterBodies.heldWeapons.muzzleOf(officerVisuals[oi].model, muz)) {
              fx = muz.x;
              fy = muz.y;
              fz = muz.z;
            }
            break;
          }
        }
        weapons.fireEnemyTracer(fx, fy, fz, sh.toX, sh.toY, sh.toZ, sh.isSwat ? 0xffd166 : 0xffe49a, sh.isSwat);
        audio.playWeaponSfx(sh.isSwat ? 'smg' : 'pistol', fx, fz);
        const hd = Math.hypot(activePos.x - sh.toX, activePos.z - sh.toZ);
        if (hd < (onFoot ? 1.15 : 2.2)) {
          applyIncomingGunDamage(npcShotDamage(Math.hypot(activePos.x - sh.fromX, activePos.z - sh.fromZ)), NPC_SHOT_DAMAGE * NPC_VEHICLE_SHARE);
        }
      }

      // 4. 5★ Police Helicopter (`HELI_FROM = 5` ONLY!): BOTH Main & Tail Rotors Spin, Pitch/Bank, Spotlight & Gunner Laser!
      const hSim = policeForce.heli;
      const gSim = policeForce.gunner;
      heliGroup.visible = hSim.active;
      if (hSim.active) {
        // Spin BOTH `heli_rotor_main` (Y axis @ 26 rad/s) AND `heli_rotor_tail` (X axis @ 60 rad/s)!
        heliRotor.rotation.y = (heliRotor.rotation.y + 26 * dt) % (Math.PI * 2);
        heliTailRotorFallback.rotation.x = (heliTailRotorFallback.rotation.x + 60 * dt) % (Math.PI * 2);
        if (heliGlbMainRotor) heliGlbMainRotor.rotation.y = (heliGlbMainRotor.rotation.y + 26 * dt) % (Math.PI * 2);
        if (heliGlbTailRotor) heliGlbTailRotor.rotation.x = (heliGlbTailRotor.rotation.x + 60 * dt) % (Math.PI * 2);

        // Flash red/blue belly strobes
        const strobeRed = (simTime * 1.3) % 1 > 0.82;
        const strobeBlue = (simTime * 1.3 + 0.5) % 1 > 0.82;
        heliLamps?.set(3.2, strobeBlue ? 8.5 : 0.6, strobeRed ? 8.5 : 0.6);

        // Smooth altitude, nose-down speed pitch (`MAX_PITCH = 0.28`), and turn bank (`MAX_BANK = 0.35`)
        const camY = camera.position.y;
        const wantAlt = classicOverhead ? Math.max(9, Math.min(24, camY * 0.35)) : 24;
        heliVisualAltitude += (wantAlt - heliVisualAltitude) * Math.min(1, dt * 1.8);
        const hSpd = Math.hypot(hSim.vx, hSim.vz);
        const turnDelta = wrapAngle(hSim.heading - heliLastHeading);
        heliLastHeading = hSim.heading;
        const yawRate = dt > 0 ? turnDelta / dt : 0;
        const tiltK = Math.min(1, dt * 3.2);
        heliVisualPitch += (Math.min(0.28, hSpd * 0.012) - heliVisualPitch) * tiltK;
        heliVisualBank += (THREE.MathUtils.clamp(-yawRate * 0.5, -0.35, 0.35) - heliVisualBank) * tiltK;

        // Place along camera-to-ground ray in Top-Down view (`heliModel.ts` `overGround`) so chopper sits right over its spotlight!
        const rayT = classicOverhead && camY > heliVisualAltitude + 1 ? heliVisualAltitude / camY : 0;
        heliGroup.position.set(
          hSim.x + (camera.position.x - hSim.x) * rayT,
          heliVisualAltitude,
          hSim.z + (camera.position.z - hSim.z) * rayT,
        );
        heliGroup.rotation.set(heliVisualPitch, hSim.heading, heliVisualBank);
        heliGroup.scale.setScalar(classicOverhead ? 0.55 : 0.95);

        // Ground Spotlight Pool (`SPOT_RADIUS = 7.5m`)
        heliSpotGroup.visible = !hSim.leaving;
        if (heliSpotGroup.visible) {
          heliSpotGroup.position.set(hSim.spotX, 0.11, hSim.spotZ);
          heliSpotRing.rotation.z = simTime * 0.7;
          const nightBoost = 0.22 + 0.36 * sky.night;
          (heliSpotDisc.material as THREE.MeshBasicMaterial).opacity = nightBoost;
          (heliSpotRing.material as THREE.MeshBasicMaterial).opacity = nightBoost * 1.25;
        }

        // 5★ Door Gunner Closing Laser Warning Ring + Burst Fire!
        if (gSim.phase === 'aim' || gSim.phase === 'burst') {
          gunnerAimGroup.visible = true;
          gunnerAimGroup.position.set(gSim.aimX, 0.115, gSim.aimZ);
          if (gSim.phase === 'aim') {
            const blink = Math.sin(simTime * (6 + 18 * gSim.warn)) > -0.2 ? 1.0 : 0.3;
            const ringScale = 5.0 - 3.0 * gSim.warn;
            gunnerRingMesh.visible = true;
            gunnerRingMesh.scale.setScalar(ringScale);
            gunnerRingMat.opacity = (0.5 + 0.45 * gSim.warn) * blink;
            gunnerDotMesh.scale.setScalar(0.85);
            gunnerDotMat.opacity = 0.75 * blink;
          } else {
            gunnerRingMesh.visible = false;
            gunnerDotMesh.scale.setScalar(2.1);
            gunnerDotMat.opacity = 0.92;
          }
        } else {
          gunnerAimGroup.visible = false;
        }
      } else {
        heliSpotGroup.visible = false;
        gunnerAimGroup.visible = false;
      }

      for (const hb of policeRes.heliBursts) {
        weapons.fireEnemyTracer(heliGroup.position.x, heliGroup.position.y - 0.6, heliGroup.position.z, hb.x, 0.15, hb.z, 0xff5c33, true);
        audio.playWeaponSfx('smg', heliGroup.position.x, heliGroup.position.z);
        particles.burst({ x: hb.x, y: 0.25, z: hb.z, count: 7, speedMax: 7, colorStart: 0xfde047, colorEnd: 0xef4444, additive: true });
        if (Math.hypot(activePos.x - hb.x, activePos.z - hb.z) < (onFoot ? 1.8 : 2.8)) {
          applyIncomingGunDamage(HELI_FOOT_DAMAGE, HELI_CAR_DAMAGE);
        }
      }

      // 5. Exact Curbside BustMeter (`1.3m/1.0s` on foot, `<1.0 m/s` + multi-circle touch `slop=0.35` or officer at door `2.0s` in car!)
      if (!autoDemo) {
        const bustedNow = curbsideBustMeter.step({
          dt,
          stars: wantedDirector.stars,
          inCar: !onFoot,
          playerSpeed: Math.abs(activeSpd),
          stunned: player.ragdoll,
          copCarTouching,
          nearestOfficerDist,
          slipperyRank: save.peek().perks?.slippery ?? 0,
        });
        bustProgress = curbsideBustMeter.progress;
        if (bustedNow) startArrest();
      } else {
        curbsideBustMeter.reset();
        bustProgress = 0;
      }

      // 40 Hidden Packages collection & spin animation!
      for (let i = 0; i < packageDefs.length; i++) {
        const pk = packageDefs[i];
        if (foundPkgSet.has(i)) {
          pkgDummy.position.set(0, -50, 0);
          pkgDummy.scale.setScalar(0.001);
        } else {
          pkgDummy.position.set(pk.x, 1.1 + Math.sin(simTime * 3.2 + i) * 0.22, pk.z);
          pkgDummy.rotation.set(simTime * 1.4, simTime * 2.1 + i, 0);
          pkgDummy.scale.setScalar(1);
          if (Math.hypot(activePos.x - pk.x, activePos.z - pk.z) < 3.4) {
            foundPkgSet.add(i);
            const bonus = Math.round(250 * credMultiplier());
            cred += bonus;
            save.save({ bestCred: Math.max(save.data.bestCred, cred), foundPackages: [...foundPkgSet] });
            flushStorySave();
            audio.playChime(6);
            particles.burst({ x: pk.x, y: 1.4, z: pk.z, count: 32, speedMax: 10, colorStart: 0xffd166, colorEnd: 0xffffff, additive: true });
            syncScoreHud();
            showToast(`Hidden package ${foundPkgSet.size} of ${packageDefs.length} · ${pk.where ?? currentMapMeta.name} · +${bonus} cred`);
          }
        }
        pkgDummy.updateMatrix();
        pkgMesh.setMatrixAt(i, pkgDummy.matrix);
      }
      pkgMesh.instanceMatrix.needsUpdate = true;

      // 4 Ringing Payphones -> 1:1 story job briefing (`CurbsideDialogueCard`)!
      phoneCooldown = Math.max(0, phoneCooldown - dt);
      if (selectedCall && !ended && !elsewhereOnDuty() && openPayphoneBriefing(selectedCall)) selectedCall = undefined;
      if (!nightRun?.active && !lightsOut?.active && phoneCooldown <= 0 && !streetRace.active && !missionEngine.getSnapshot() && !dialogueCard.isOpen && coldOpen.phase !== 'waiting' && coldOpen.phase !== 'chasing') {
        for (let i = 0; i < payphoneDefs.length; i++) {
          const ph = payphoneDefs[i];
          if (Math.hypot(activePos.x - ph.x, activePos.z - ph.z) < 4.5) {
            phoneCooldown = 25;
            audio.playChime(4);
            if (!openPayphoneBriefing(undefined, ph.id)) {
              pickNextObjective();
              routeTimer = 0;
              showToast('Payphone job: the drop is on your route');
            }
            break;
          }
        }
      }

      stepNight(dt);
      // Delivery Drop-Off Beacon OR Active Street Race Gate completion!
      if (!nightRun?.active && !eventRoute && Math.hypot(activePos.x - objectivePos.x, activePos.z - objectivePos.z) < 6.4) {
        if (streetRace.active) {
          const r = streetRace.race!;
          const gate = streetRace.next!;
          const elapsed = streetRace.seconds(simTime);
          audio.playChime(streetRace.gate);
          particles.burst({ x: gate.x, y: 1.8, z: gate.z, count: 30, speedMax: 10, colorStart: 0x38e8ff, colorEnd: 0xff4fd8, additive: true });
          if (streetRace.pass()) {
            const prize = Math.round(750 * credMultiplier());
            cred += prize;
            // Best time per race (ms): what PROGRESS counts as won.
            storySave.raceTimes[r.id] = Math.min(storySave.raceTimes[r.id] ?? Infinity, Math.round(elapsed * 1000));
            save.save({ bestCred: Math.max(save.data.bestCred, cred) });
            flushStorySave();
            syncScoreHud();
            showToast(`${r.name} finished in ${elapsed.toFixed(1)} s · +${prize} cred${missionEngine.activeJob ? ' · Back to the job' : ''}`);
            endRace();
          } else {
            raceGate(gate);
            showToast(`Gate ${streetRace.gate} of ${r.points.length} · ${elapsed.toFixed(1)} s`);
          }
        } else if (missionEngine.activeJob) {
          // There, at a place they had picked on the map: on with the job.
          const to = missionEngine.getSnapshot()?.targetPos;
          if (to && Math.hypot(to.x - objectivePos.x, to.z - objectivePos.z) > 1) routeBack();
        } else if (!lightsOut?.active) {
          deliveries++;
          const earned = Math.round(((phoneCooldown > 0 ? 400 : 150) + Math.floor(heat) * 60) * credMultiplier());
          cred += earned;
          audio.playChime(deliveries);
          particles.burst({ x: objectivePos.x, y: 1.5, z: objectivePos.z, count: 36, speedMax: 11, colorStart: 0x38e8ff, colorEnd: 0xff4fd8, additive: true });
          bus.emit('delivery', { earned, totalCred: cred, streak: deliveries });
          pickNextObjective();
          routeTimer = 0;
        }
      }

      // ---- Full Curbside Parity Directors (Economy, Wanted, Missions, Frenzies, Chaos, Taxi, Service, Exports, Living City, Townsfolk)
      const pPos = onFoot ? player.position : car.position;

      // 1. Score Combo Banking
      const banked = scoreKeeper.step(dt, wantedDirector.stars, save.peek().perks?.banker ?? 0);
      if (banked.bankedCash > 0) {
        earnCash(banked.bankedCash, `chain banked for ${banked.bankedPts.toLocaleString('en-US')} points`);
        if (scoreKeeper.peakMult >= 8) awardStamp('chain-reaction');
      }

      // 2. Wanted Director (Witness 911 Call, `RESPONSE_GRACE`, `1.5s` Search Blink & Star-by-Star Search Circle Evasion!)
      const distName = city.areaMap.lookup(pPos.x, pPos.z).name || currentMapMeta.name;
      const carLabel = boats?.aboard ? BOAT_NAMES[boats.aboard.kind] : `${colourNameFromHex(currentCarHex)} ${VEHICLE_ARCHETYPE_SPECS[currentCarArch].label}`;
      const prevWantedState = wantedDirector.state;
      const wStep = wantedDirector.step(dt, pPos.x, pPos.z, policeForce.seen || !!boats?.sees(pPos.x, pPos.z), inSmokeNow, save.peek().perks?.ghost ?? 0, distName, carLabel);
      if (wStep.scannerLine) {
        hud.scanner(wStep.scannerLine);
        radioAudio.playScannerPip();
      }
      if (wStep.witnessTriggered) {
        syncScoreHud();
        if (wStep.scannerLine) showToast('The call went through. Police on the way');
        else if (!wantedDirector.stars) showToast('Warning · Stay out of trouble');
      }
      if (wStep.starDropped) {
        heat = wantedDirector.heat;
        syncScoreHud();
        if (wStep.allEvaded) {
          const bonus = Math.round(300 * credMultiplier());
          cred += bonus;
          awardScore('CLEAN GETAWAY', 600);
          audio.playChime(6);
          showToast(`You lost them · +${bonus} cred`);
        } else {
          audio.playChime(3);
          showToast(wantedDirector.stars <= 2
            ? `Down to ${wantedDirector.stars}★. Stay hidden, or leave the circle`
            : `Down to ${wantedDirector.stars}★. Keep clear of the search circle`);
        }
      } else if (wantedDirector.state !== prevWantedState || wantedDirector.state === 'searching' || wantedDirector.witness) {
        syncScoreHud();
      }
      if (wantedDirector.scannerTimer <= 0) {
        hud.scanner(null);
      }

      // 3. Story Missions (All 25+ Jobs across City, Low Key, Northridge + 1:1 Cold Open!)
      if (coldOpen.phase !== 'idle' && coldOpen.phase !== 'done' && coldOpenPlan) {
        coldOpenBusT += dt;
        if (coldOpen.phase === 'chasing') {
          coldOpenChaseT += dt;
          const frac = Math.min(1, coldOpenChaseT / 3.2);
          const gx = THREE.MathUtils.lerp(coldOpenPlan.getaway.x, coldOpenPlan.crash.x, frac);
          const gz = THREE.MathUtils.lerp(coldOpenPlan.getaway.z, coldOpenPlan.crash.z, frac);
          const gh = frac > 0.75 ? coldOpenPlan.crash.heading : coldOpenPlan.getaway.heading;
          playerPhys.x = gx;
          playerPhys.z = gz;
          playerPhys.heading = gh;
          car.position.set(gx, citySurfaceHeight(gx, gz), gz);
          car.yaw = gh;
          if (frac >= 1 && !coldOpenCrashed) {
            coldOpenCrashed = true;
            audio.playImpact(0.7);
            shakeCamera(0.25);
          }
        }
        const enteredNow = coldOpenEntered || (coldOpen.phase === 'crashed' && !onFoot);
        const co = coldOpen.step(dt, coldOpenCrashed, enteredNow);
        if (co.spawnFallbackCrash) {
          const cr = coldOpenPlan.crash;
          playerPhys.x = cr.x;
          playerPhys.z = cr.z;
          playerPhys.heading = cr.heading;
          car.position.set(cr.x, citySurfaceHeight(cr.x, cr.z), cr.z);
          car.yaw = cr.heading;
          car.resetInterpolation();
        }
        if (co.launchOpeningJob) {
          startStoryJobById(CURBSIDE_OPENING_JOB_ID);
          showToast('Take the crashed getaway car and lose the police');
        }
        if (co.grantHeatStars > 0) {
          wantedDirector.setHeatDirect(co.grantHeatStars, pPos.x, pPos.z);
          heat = wantedDirector.heat;
          syncScoreHud();
        }
        if (co.markOpeningDone) {
          storySave.opening = true;
          flushStorySave();
        }
      }

      if (!customJobs) missionCast.sync(missionEngine, pPos.x, pPos.z, dt);
      const mRes = missionEngine.update(dt, pPos.x, pPos.z, !onFoot, currentCarArch, Math.floor(heat));
      if (mRes.failed) {
        townMessage(mRes.failed.reason);
        radioAudio.playSting('fail');
        selectedCall = mRes.failed.id;
        phoneCooldown = 25;
        if (!streetRace.active && !sideJobs.taxiActive && sideJobs.serviceRole === 'none') {
          pickNextObjective();
          routeTimer = 0;
        }
      }
      if (mRes.completed) {
        if (!nightRun?.active && !streetRace.active && !sideJobs.taxiActive && sideJobs.serviceRole === 'none') {
          pickNextObjective();
          routeTimer = 0;
        }
        const doneJob = mRes.completed.job;
        if (!storySave.missions.includes(doneJob.id)) storySave.missions.push(doneJob.id);
        else storySave.stats.jobsReplayed += 1;
        if (doneJob.id === CITY_SIDE_MODES_AFTER && !storySave.unlocks.includes(CURBSIDE_SIDE_MODES_UNLOCK)) {
          storySave.unlocks.push(CURBSIDE_SIDE_MODES_UNLOCK);
        }
        save.save({ passedJobs: [...missionEngine.passedIds] });
        earnCash(mRes.completed.reward, `job done: ${sentence(doneJob.title)}`);
        flushStorySave();
        radioAudio.playSting('pass');
        const outroLines = doneJob.outro && doneJob.outro.length > 0
          ? doneJob.outro
          : [{ who: 'VEX', text: 'Clean work. Wire just hit your account.' }];
        if (!dialogueCard.isOpen) {
          frontDoor.openPanel(dialogueCard);
          dialogueCard.show(
            'MISSION PASSED',
            doneJob.title,
            customJobs ? [...customJobs.closing, ...outroLines] : outroLines,
            `+$${mRes.completed.reward.toLocaleString()}`,
            'CONTINUE',
            controls.lastDevice !== 'touch',
            () => frontDoor.closePanel(dialogueCard),
          );
        }
      } else if (mRes.stepAdvanced || mRes.objectiveAdvanced) {
        const snap = missionEngine.getSnapshot();
        routeJob();
        if (mRes.objectiveAdvanced) audio.playChime(snap?.progress ?? 1);
        if (mRes.stepAdvanced && snap?.dialogue?.[0]) showDialogue(snap.dialogue[0].who, snap.dialogue[0].text, 5.0);
      } else if (customJobs) followJob();

      // 4. Frenzies, Chaos Run, Taxi Fares, Borrowed Blues & Hot-Car Exports Docks Bay
      const fzStep = frenzyEngine.step(dt);
      if (fzStep.failed) {
        radioAudio.playSting('fail');
        showToast(`Out of time. Frenzy: ${frenzyGoal(fzStep.failed.goal, fzStep.failed.target)}`);
      }
      const chStep = chaosRun.step(dt);
      // The last three seconds of anything against the clock are counted out.
      const clock = frenzyEngine.active ? frenzyEngine.timeLeft : chaosRun.active ? chaosRun.timeLeft : sideJobs.taxiActive ? sideJobs.taxiTimer : Infinity;
      const secondsLeft = clock > 0 && clock <= 3 ? Math.ceil(clock) : 0;
      if (secondsLeft && secondsLeft !== countedDown) radioAudio.playSting('countdown');
      countedDown = secondsLeft;
      if (chStep.finished) {
        if (chStep.finished.medal !== 'NONE') save.save({ chaosMedal: true });
        earnCash(chStep.finished.bonusCash, `${chStep.finished.score.toLocaleString('en-US')} points in the chaos run`);
        radioAudio.playSting(chStep.finished.medal === 'NONE' ? 'fail' : 'pass');
        const medalVal: Medal | null =
          chStep.finished.medal === 'GOLD' ? 'gold'
            : chStep.finished.medal === 'SILVER' ? 'silver'
              : chStep.finished.medal === 'BRONZE' ? 'bronze'
                : null;
        const bestChaos = Math.max(save.data.bestCred ?? 0, chStep.finished.score);
        const isNewBest = chStep.finished.score > (save.data.bestCred ?? 0);
        if (isNewBest) save.save({ bestCred: chStep.finished.score });
        frontDoor.openPanel(resultsCard);
        resultsCard.show(
          {
            title: 'Chaos Run',
            score: chStep.finished.score,
            best: bestChaos,
            newBest: isNewBest,
            medal: medalVal,
            why: '',
            note: chStep.finished.bonusCash > 0 ? `+$${chStep.finished.bonusCash.toLocaleString('en-US')} banked` : 'No cash bonus',
            rows: [
              { label: 'Total score', count: 1, points: chStep.finished.score },
              { label: 'Cash bonus', count: chStep.finished.bonusCash > 0 ? 1 : 0, points: chStep.finished.bonusCash },
            ],
          },
          {
            retry: () => {
              frontDoor.closePanel(resultsCard);
              chaosRun.start();
              radioAudio.playSting('go');
              progressHud?.banner('Go', 'go');
            },
            freeRoam: () => {
              frontDoor.closePanel(resultsCard);
            },
            title: () => {
              frontDoor.closePanel(resultsCard);
              frontDoor.showTitle(save.data.bestCred);
            },
          },
          controls.lastDevice !== 'touch',
        );
      }
      const txStep = sideJobs.stepTaxi(dt, pPos.x, pPos.z, Math.floor(heat));
      if (txStep.arrived) {
        save.save({ taxiCompleted: (save.data.taxiCompleted ?? 0) + 1 });
        earnCash(txStep.arrived.pay, `taxi fare ${txStep.arrived.streak}`);
        radioAudio.playSting('pass');
        const n = realRoadNodes[Math.floor(Math.random() * realRoadNodes.length)];
        sideJobs.startTaxiFare(n.x, n.z, Math.hypot(n.x - pPos.x, n.z - pPos.z));
        routeMission(n);
      } else if (txStep.bailed) {
        showToast(txStep.bailed);
      }
      // Duty lasts while driving that vehicle.
      if (sideJobs.serviceRole !== 'none' && (onFoot || currentCarArch !== SERVICE_VEHICLES[sideJobs.serviceRole])) {
        showToast(`${SERVICE_NAMES[sideJobs.serviceRole]} over`);
        sideJobs.endService();
        if (!missionEngine.activeJob && !streetRace.active) pickNextObjective();
        routeTimer = 0;
      }
      if (sideJobs.serviceRole !== 'none' && sideJobs.serviceTarget) {
        if (Math.hypot(pPos.x - sideJobs.serviceTarget.x, pPos.z - sideJobs.serviceTarget.z) < 10) {
          sideJobs.serviceCount++;
          earnCash(180 + (sideJobs.serviceCount % 3 === 0 ? 120 : 0), SERVICE_NAMES[sideJobs.serviceRole].toLowerCase());
          radioAudio.playSting('pass');
          const n = realRoadNodes[Math.floor(Math.random() * realRoadNodes.length)];
          sideJobs.serviceTarget = { x: n.x, z: n.z };
          routeMission(n);
        }
      }
      // Hot-Car Exports Bay
      if (!onFoot && place.exportBay && Math.hypot(car.position.x - place.exportBay.x, car.position.z - place.exportBay.z) < 8.5 && ownCar.health >= ownCar.maxHealth * 0.5 && !ownCar.burning) {
        const colName = colourNameFromHex(currentCarHex);
        const match = exportList.find(
          (o) => !exportsDoneSet.has(o.id) && o.archetype === currentCarArch && (!o.colour || o.colour === colName),
        );
        if (match) {
          exportsDoneSet.add(match.id);
          const pay = Math.round(match.basePrice * Math.min(1, ownCar.health / ownCar.maxHealth));
          if (exportsDoneSet.size >= exportList.length) {
            earnCash(pay + EXPORT_LIST_BONUS, `the whole export list, with a $${EXPORT_LIST_BONUS.toLocaleString('en-US')} bonus`);
            exportsDoneSet.clear();
            const nextSeed = (save.data.exportSeed ?? 1) + 1;
            exportList = generateExportList(nextSeed);
            save.save({ exportsDone: [], exportSeed: nextSeed });
          } else {
            earnCash(pay, `${sentence(match.label)} exported, ${exportsDoneSet.size} of 8`);
            save.save({ exportsDone: [...exportsDoneSet] });
          }
          radioAudio.playSting('pass');
        }
      }

      // 5. Autonomous Physical NPC "City Life" Street Scenes, Dogs, Seagulls, Shark & Northridge Wildlife!
      const lcStep = livingCity.stepCityLife({
        dt,
        simTime,
        hour: sky.hour,
        night: sky.night,
        playerX: pPos.x,
        playerZ: pPos.z,
        playerInCar: !onFoot,
        playerSpeed: Math.abs(onFoot ? player.speed : car.speed),
        playerCarArch: currentCarArch,
        sunDir: sky.sunDir,
        graph,
        traffic,
        crowd,
        pedModels,
        particles,
        flashes,
        surfaceY: citySurfaceHeight,
        clearWalk,
        collide: (x, z) => collision.resolveCircle(x, z, 0.3),
        wanted: wantedDirector.stars,
        eventful: events.eventful,
        mountain: place.life.wild,
        mapId: currentMapId,
        places: lifePlaces,
        shore: lifeShore,
        woods: lifeWoods,
        inView: lifeInView,
        snow: Math.max(weather.snowIntensity, weather.snowCover),
        wet: weather.rainIntensity > 0.3,
        onFarShot: (x, z) => {
          audio.playWeaponSfx('shotgun', x, z);
          wildlife.scareFromGunshot(x, z);
        },
        restorePedLook: refreshPedModelAppearance,
        say: (p, cue) => { if (p.citizenId >= 0) barkSystem.say(p.id, p.citizenId, cue, sky.hour, nextCrowdRand, true); },
        onBump: (a, b, impact) => {
          carFx.crash((a.x + b.x) / 2, (a.z + b.z) / 2, impact);
          audio.playImpact(Math.min(1, impact / 14), b.x, b.z);
          pedAi?.emit('crash', a.x, a.z, { isPlayerSource: false });
        },
        onHorn: (a) => audio.playWeaponSfx('carHorn', a.x, a.z),
        onPunch: (p) => audio.playWeaponSfx('punch', p.x, p.z),
        onSpotted: () => {
          policeForce.radioTarget.x = pPos.x;
          policeForce.radioTarget.z = pPos.z;
          wantedDirector.updateSearchCircle(pPos.x, pPos.z);
        },
        lift: () => {
          if (autoDemo || ended || cash < 40) return 0;
          const taken = Math.min(80, Math.max(10, Math.round(cash * 0.08)));
          earnCash(-taken);
          showToast(`Pickpocket: −$${taken}. Catch them to get it back`);
          return taken;
        },
        onPlayChime: (n) => { if (settings.sfxVol > 0.05) audio.playChime(n); },
        swimmer: playerSwimming && playerHealth.alive ? { x: pPos.x, z: pPos.z } : null,
        offshore: playerSwimming && waterQuery ? boats?.sharkSees(pPos.x, pPos.z, -waterQuery.shore(pPos.x, pPos.z)) ?? -waterQuery.shore(pPos.x, pPos.z) : 0,
        seaField,
        onSharkBite: (sx, sz) => {
          townNews.note('shark', sx, sz);
          particles.burst({ x: sx, y: 0.2, z: sz, count: 28, speedMax: 7, colorStart: 0xef4444, colorEnd: 0x38bdf8, additive: true });
          shakeCamera(0.6);
          showToast('Shark attack offshore');
          // 1:1 original: the bite is `player.hurt(1e6)`.
          if (!autoDemo) hurtPlayer(LETHAL);
        },
      });
      if (lcStep.started && (lcStep.started.reward > 0 || Math.hypot(lcStep.started.x - pPos.x, lcStep.started.z - pPos.z) < 52)) {
        // Something to act on, and not a busker.
        if (lcStep.started.reward > 0) radioAudio.playSting('event');
        showToast(`${lcStep.started.title}${lcStep.started.reward > 0 ? ` (+$${lcStep.started.reward})` : ''}`);
      } else if (lcStep.resolved) {
        earnCash(lcStep.resolved.reward, lcStep.resolved.title);
        awardScore(lcStep.resolved.title, 500);
        radioAudio.playSting('pass');
        if (lcStep.resolved.fondnessPedId !== undefined) {
          const vp = crowd.pedestrians[lcStep.resolved.fondnessPedId];
          if (vp && vp.citizenId >= 0) {
            citizenMemory.note(vp.citizenId, 25, F_TIPPED, sky.hour, true);
            barkSystem.say(vp.id, vp.citizenId, 'fond', sky.hour, nextCrowdRand, true);
          }
        }
      }
      if (lcStep.photographerFlashed) {
        for (const p of crowd.pedestrians) {
          if (p.mode !== 'down' && p.citizenId >= 0 && Math.hypot(p.x - pPos.x, p.z - pPos.z) < 14) {
            barkSystem.say(p.id, p.citizenId, 'admire', sky.hour, nextCrowdRand, true);
            break;
          }
        }
      }

      // The town's own trouble has the helicopter while the police have no use for it (`events`).
      if (eventHeli && !hSim.active) {
        const h = eventHeli;
        heliGroup.visible = true;
        heliSpotGroup.visible = false;
        heliGroup.position.set(h.x, h.y, h.z);
        heliGroup.rotation.set(h.pitch, h.yaw, h.bank);
        heliGroup.scale.setScalar(0.95);
        for (const r of [heliRotor, heliGlbMainRotor]) if (r) r.rotation.y = (r.rotation.y + h.rotor * dt) % (Math.PI * 2);
        for (const r of [heliTailRotorFallback, heliGlbTailRotor]) if (r) r.rotation.x = (r.rotation.x + h.rotor * 0.4 * dt) % (Math.PI * 2);
      }

      // Step Stray Dogs & Leashed Dog Walkers, Coastal Seagulls & Northridge 8-Species Wildlife Herds
      dogRunners.clear();
      if (onFoot) {
        const r = dogRunners.next();
        r.x = player.position.x;
        r.z = player.position.z;
        r.vx = Math.sin(player.yaw) * player.speed;
        r.vz = Math.cos(player.yaw) * player.speed;
      }
      for (let pi = 0; pi < crowd.pedestrians.length; pi++) {
        const cp = crowd.pedestrians[pi];
        if (cp.speed > 3.2 && Math.abs(cp.x - pPos.x) < 60 && Math.abs(cp.z - pPos.z) < 60) {
          const r = dogRunners.next();
          r.x = cp.x;
          r.z = cp.z;
          r.vx = Math.sin(cp.yaw) * cp.speed;
          r.vz = Math.cos(cp.yaw) * cp.speed;
        }
      }
      dogPack.update(dt, pPos.x, pPos.z, dogRunners.list, crowdCars.list, crowd.pedestrians, citySurfaceHeight);
      guests?.update(dt, pPos, onFoot && !boats?.aboard && !playerSwimming && !playerWading, playerHealth.health / playerHealth.maxHealth, aimLaserLine.visible);
      seagullFlock.update(simTime, pPos.x, pPos.z, events.startled);
      wildlife.update(
        dt,
        sky.hour,
        sky.night,
        { x: car.position.x, z: car.position.z, yaw: car.yaw, speed: car.speed, inCar: !onFoot },
        citySurfaceHeight,
        (animal, impact) => {
          // Heavy wildlife knockdown (moose mass = 0.45 dents the bonnet; zero police heat!)
          car.speed *= Math.max(0.35, 1 - animal.mass * 1.1);
          playerPhys.vx *= Math.max(0.35, 1 - animal.mass * 1.1);
          playerPhys.vz *= Math.max(0.35, 1 - animal.mass * 1.1);
          shakeCamera(0.25 + animal.mass * 0.6);
          audio.playImpact(0.55);
          if (impact > 8 && animal.mass >= 0.25) applyDamage(impact * animal.mass * 1.8);
        },
      );
      {
        countDay();
        eventMoment.weekday = citizenRoster.weekday;
        eventMoment.raining = weather.rainIntensity;
        eventMoment.lightning = storm?.flash ?? 0;
        eventMoment.radio = !onFoot && radioAudio.dial !== 'off';
        eventMoment.held = autoDemo || ended || observeMode || nightRun !== null || onWayOut(waysOut, pPos.x, pPos.z, FOG_FROM + 110);
        const life = livingCity.deps!;
        // Watching from the air, it is where the camera is that counts.
        events.step(observeMode ? { ...life, playerX: camera.position.x, playerZ: camera.position.z, playerInCar: false } : life, eventMoment);
      }
      townNews.step(dt);
      barkSystem.step(dt, crowd.pedestrians, pPos.x, pPos.z, 36);
      if (gunfireBarkTimer > 0) gunfireBarkTimer = Math.max(0, gunfireBarkTimer - dt);

      // Step Neon Mile VIPERS Street Gangs & Reactive Hangout Boombox!
      const gangStep = gangDirector.step(
        dt,
        simTime,
        pPos.x,
        pPos.z,
        gunfireBarkTimer > 0,
        crowd,
        applyGangMemberLook,
        refreshPedModelAppearance,
        (boomDist) => {
          if (boomDist < 22 && settings.sfxVol > 0.05) audio.playChime(1);
        },
      );
      if (gangStep.cutHangout) {
        showToast(`You cut ${gangStep.cutHangout.gang.name}’s music. They noticed`);
      }

      // Contextual Overhead Speech Bubble Barks & Townsfolk Relationship Acts (`MAX_BUBBLES = 3`)!
      streetBarkTick -= dt;
      if (streetBarkTick <= 0 && !autoDemo) {
        streetBarkTick = 0.48;
        for (let bi = 0; bi < crowd.pedestrians.length; bi++) {
          const bp = crowd.pedestrians[(bi + Math.floor(simTime * 3)) % crowd.pedestrians.length];
          if (bp.mode === 'down' || bp.citizenId < 0) continue;
          const d = Math.hypot(bp.x - pPos.x, bp.z - pPos.z);
          if (d > 17.5) continue;
          const mood = citizenMemory.moodOf(bp.citizenId, sky.hour);
          let cue: BarkCue = 'smalltalk';
          let urgent = false;
          if (bp.dodge > 0) {
            cue = 'nearMiss';
            urgent = true;
          } else if (bp.mode === 'flee') {
            cue = 'fleeing';
          } else if (!onFoot && Math.abs(car.speed) > 15 && d < 12) {
            cue = 'speeding';
            urgent = true;
          } else if (!onFoot && Math.abs(car.speed) < 5 && (currentCarArch === 'sports' || currentCarArch === 'muscle' || currentCarArch === 'limo') && nextCrowdRand() < 0.35) {
            cue = 'admire';
          } else if (wantedDirector.stars > 0) {
            if ((mood === 'warm' || mood === 'fan') && wantedDirector.state === 'searching') {
              cue = 'wrongWay';
            } else if ((mood === 'warm' || mood === 'fan') && nearestCopDist < 65) {
              cue = 'warnCops';
            } else if ((mood === 'cold' || mood === 'hostile') && wantedDirector.state === 'searching') {
              cue = 'pointOut';
              urgent = true;
            } else {
              cue = 'wanted';
            }
          } else if (onFoot && d < 2.2) {
            cue = 'bumped';
          } else if (mood === 'fan' && onFoot && d < 5.5 && nextCrowdRand() < 0.14) {
            cue = 'gift';
          } else if (mood === 'warm' || mood === 'fan') {
            cue = nextCrowdRand() < 0.5 ? 'fond' : 'wave';
          } else if (mood === 'cold' || mood === 'hostile') {
            cue = citizenMemory.hasFlag(bp.citizenId, F_ROBBED)
              ? 'robbedBy'
              : citizenMemory.hasFlag(bp.citizenId, F_HOSPITAL)
                ? 'hospitalBy'
                : 'grudge';
          } else if (weather.rainIntensity > 0.25 && nextCrowdRand() < 0.38) {
            cue = 'rain';
          } else {
            cue = d < 7.5 && nextCrowdRand() < 0.45 ? 'hello' : 'smalltalk';
          }
          const tip = cue === 'wrongWay' || cue === 'pointOut';
          if (tip && (simTime - searchTipAt < 24 || !hasPoliceLineOfSight(collision, smokeView, bp.x, bp.z, pPos.x, pPos.z))) continue;
          if (!barkSystem.say(bp.id, bp.citizenId, cue, sky.hour, nextCrowdRand, urgent)) continue;
          if (cue === 'gift') earnCash(20, `Fan gift from ${citizenRoster.people[bp.citizenId].first}!`);
          // Apply one spoken tip, never a stream of silent position updates from behind a wall.
          if (tip) {
            searchTipAt = simTime;
            const misdirect = cue === 'wrongWay';
            const x = pPos.x + (misdirect ? 95 : 0), z = pPos.z - (misdirect ? 85 : 0);
            policeForce.radioTarget.x = x;
            policeForce.radioTarget.z = z;
            wantedDirector.updateSearchCircle(x, z);
            if (!misdirect && wantedDirector.stars >= 3) wantedDirector.graceTimer = 3.5;
          }
          break;
        }
      }
      if (currentDialogue) {
        currentDialogue.timer -= dt;
        if (currentDialogue.timer <= 0) {
          currentDialogue = null;
          hud.dialogue(null);
        }
      }
      radioAudio.synthSirens = !citySounds.recorded;
      radioAudio.update(dt, Math.max(wantedDirector.stars, Math.floor(heat)), nearestCopDist, heliGroup.visible, sceneForMusic());
      // The player car's transform is written by Curbside's own physics after car.update(): record the final pose
      car.commitVisualPose();
    },
    onRender(dt, alpha, emaMs) {
      // While applying a tier/settings change, hold the last clean frame on canvas behind the notice
      // (matches original Curbside pausing sim + audio + rendering while in Settings).
      if (levelChange.busy || pipeline.isApplying) return;
      // Before anything of this frame is put where it is drawn: moved half-way through, the car would be missing from it.
      if (moveAhead && !stillOut(moveAhead, onFoot ? player.position : playerPhys)) moveAhead = null;
      if (moveAhead) movePlay(moveAhead);
      const cut = moveAhead !== null || firstFrame;
      moveAhead = null;
      firstFrame = false;
      if (director && !paused && !worldMap.open && !parityModal.isOpen) {
        const pos = onFoot ? player.position : car.position;
        director.step(dt, { x: pos.x, z: pos.z, driving: !onFoot, speed: car.speed, stars: Math.floor(heat),
          wrecked: ownCar.wrecked, dead: ended || !playerHealth.alive });
      }
      car.interpolate(alpha);
      syncCarWear();
      player.interpolate(alpha);
      // Original Curbside: poll the pad every frame (also while paused, for Start and menu navigation).
      controls.pollGamepad();
      // Front-door menus (Title, Pause, Settings, Character, How to Play) take P / Esc / Start and nav first.
      frontDoor.update();
      radioAudio.setMenu(frontDoor.inTitle ? 'title' : paused ? 'pause' : null, audio.context);
      // The pad's Select / View tunes the radio anywhere, like R or tapping the radio card.
      if (controls.consumeStation()) cycleRadio();
      // Menus: arrows / D-pad / left stick move, Enter / A confirm, Backspace / B back (B resumes).
      if (parityModal.isOpen) {
        if (controls.consumePause() % 2 === 1 && !ended) parityModal.close();
        for (let nav = controls.consumeNav(); nav; nav = controls.consumeNav()) navigateMenu(nav);
      }
      const polled = input.poll(dt);
      const mvNow = controls.readMove();
      const userMoved = Math.abs(mvNow.x) > 0.08 || Math.abs(mvNow.y) > 0.08 || controls.touch.throttle !== 0;
      if (autoDemo && userMoved) setAutoDemo(false);

      if (!autoDemo) {
        // The observe camera flies on the move vector (keys / stick / touch).
        lastSnap.moveX = mvNow.x;
        lastSnap.moveY = mvNow.y;
      }
      // Mouse-drag / pointer-lock look for the demo's Chase / 1P cameras (the wheel switches weapon, as in the original).
      lastSnap.lookX += polled.lookX;
      lastSnap.lookY += polled.lookY;
      syncTouchHud();

      if (boats && curbsideSea) {
        // As Storm Rescue has it: 3 m/s on a calm day, 15 in a storm, the way the waves run.
        const blow = 3 + curbsideSea.state * 12;
        boats.wind.x = curbsideSea.windX * blow;
        boats.wind.z = curbsideSea.windZ * blow;
      }
      boats?.draw(paused || ended ? 0 : dt, camera.position, sky.night, particles, boatFrustum.setFromProjectionMatrix(boatViewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)));
      if (player.ragdoll) boarding?.stop();
      const { renderPosition: feet } = player, climber = boarding?.update(paused || ended ? 0 : dt, onFoot && !boats?.aboard && !player.ragdoll && playerBones
        ? { x: feet.x, z: feet.z, yaw: player.renderYaw, speed: Math.abs(player.speed), swims: playerSwimming && playerHealth.alive, model: playerBones } : null);
      weapons.stow(!!climber || !!playerBody?.entering || (!!playerBody?.leaving && !playerAims && !controls.fireHeld));
      const helmHull = boats?.aboard?.hull ?? null;
      if (boats && !paused && !ended) boats.sound(boats.aboard?.hull.position ?? player.position, hearBoat);
      // (Under a bridge they are on the water, not on the deck over them.)
      const inWater = onFoot && !helmHull && (playerSwimming || playerWading);
      const active: CameraTargetState = helmHull
        ? { position: helmHull.renderPosition, yaw: helmHull.renderYaw, speed: helmHull.speed, eyeHeight: 1.9, chaseScale: 0.75 + helmHull.spec.length * 0.07, lookHeight: 1.7, lookAhead: 2.5, eye: firstPerson ? helmEye(boats!) : undefined }
        : onFoot
        ? { position: inWater && raisedAt ? swimmerAt.copy(player.renderPosition).setY(player.renderPosition.y + raisedAt(player.renderPosition.x, player.renderPosition.z)) : player.renderPosition, yaw: player.renderYaw, speed: player.speed, eyeHeight: 1.62 }
        : { position: car.renderPosition, yaw: car.renderYaw, speed: car.speed, eyeHeight: 1.38, cockpitForward: 0.48 };
      // v6.6.1: first-person mouse / touch / pad look, the hood (or bars) view in a vehicle, chase framing by size.
      // 6.7.2: the chase view looks (orbits) on the same input as first person; the top-down / tilt views don't.
      const lookView = firstPerson || settings.cameraStyle !== 'overhead';
      pad.setCameraLookMode(lookView);
      fpLook.active = lookView && !observeMode && !paused && !ended && !parityModal.isOpen;
      if (!fpLook.active && fpLook.locked) fpLook.releaseLock();
      hoodView = firstPerson && !onFoot && !observeMode;
      car.group.visible = !hoodView;
      if (!onFoot) {
        const dims = carFx.dimsOf(currentCarArch);
        if (hoodView) {
          hoodEye(dims, playerSeat, hoodEyeOff);
          const cy = Math.cos(car.renderYaw);
          const sy = Math.sin(car.renderYaw);
          const p = car.renderPosition;
          active.eye = hoodEyeAt.set(p.x + hoodEyeOff.x * cy + hoodEyeOff.z * sy, p.y + hoodEyeOff.y, p.z - hoodEyeOff.x * sy + hoodEyeOff.z * cy);
        } else {
          const fr = chaseFraming(dims);
          active.chaseScale = fr.scale;
          active.lookHeight = fr.lookHeight;
          active.lookAhead = fr.lookAhead;
          if (!settings.reduceMotion && !playerPhys.airborne && playerPhys.spin === 0) {
            active.chaseYawLead = cornerLead(driver.mode, car.speed, playerPhys.yawRate, lateralSpeed(playerPhys), playerPhys.slide);
          }
        }
      }

      lift?.release(camera);
      const titleView = inTitleView() && titleCamera.update(camera, dt);
      if (titleView) {
        player.group.visible = onFoot;
        weapons.fpRoot.visible = false;
      } else if (observeMode) {
        camRig.mode = 'orbit';
        observeSandbox.update(camera, dt, lastSnap.moveX, lastSnap.moveY);
      } else if (firstPerson) {
        camRig.mode = 'firstPerson';
        // Look: the mouse (pointer lock), a drag on the look half, the right stick; within limits round the nose in a
        // vehicle, easing back ahead when left alone (it used to snap back every frame the mouse didn't move).
        const lk = fpLook.consume(dt, controls.gamepad.aimX, controls.gamepad.aimY, fpLookDelta);
        fpLookState.yaw = camRig.yaw;
        fpLookState.pitch = camRig.pitch;
        stepLook(fpLookState, lk.x, lk.y, dt, helmHull ? helmHull.renderYaw : onFoot ? null : car.renderYaw);
        camRig.yaw = fpLookState.yaw;
        camRig.pitch = fpLookState.pitch;
        lastSnap.lookX = 0;
        lastSnap.lookY = 0;
        player.group.visible = false;
        weapons.fpRoot.visible = onFoot && !helmHull && !player.ragdoll && weapons.current.glbName !== null;
        // v6.6.2: no sun-shadow draws for the view model on phone (as for the on-foot rig below).
        const fpShadows = pipeline.tier !== 'phone';
        weapons.fpRoot.traverse((o) => { o.castShadow = fpShadows; });
      } else {
        player.group.visible = onFoot;
        weapons.fpRoot.visible = false;
        camRig.mode = onFoot && !helmHull ? 'thirdPerson' : 'chase';
        if (lookView) {
          // 6.7.2: chase / third-person orbit (as 1P's look): eases back behind after ORBIT_EASE_AFTER s left alone
          // while moving (in a vehicle the rig's own swing-round does it); standing still it stays put.
          const lk = fpLook.consume(dt, controls.gamepad.aimX, controls.gamepad.aimY, fpLookDelta);
          if (helmHull) boatView.turn(lk.x, lk.y);
          fpLookState.yaw = camRig.yaw;
          fpLookState.pitch = camRig.pitch;
          const moving = Math.abs(helmHull ? helmHull.speed : onFoot ? player.speed : car.speed) > 1.2;
          const holdRecenter = onFoot && (weapons.current.mode !== 'melee' || controls.fireHeld);
          stepChaseOrbit(fpLookState, lk.x, lk.y, dt, onFoot && !helmHull ? player.renderYaw + Math.PI : null, moving, holdRecenter);
          camRig.yaw = fpLookState.yaw;
          camRig.pitch = fpLookState.pitch;
          camRig.holdFollow = orbitHoldsFollow(fpLookState);
          lastSnap.lookX = 0;
          lastSnap.lookY = 0;
        }
      }

      drawPlayer(paused || (ended && !life.inCustody) ? 0 : Math.min(dt, 0.1), climber ?? null, helmHull !== null, inWater, firstPerson && !titleView && !observeMode);

      if (!observeMode && !titleView) {
        if (settings.cameraStyle === 'overhead' && !firstPerson) {
          // Exact Original Curbside Near-Overhead Velocity-Lead Camera (`CurbsideCameraRig`)!
          curbsideCam.setDrivingMode(!onFoot || !!helmHull);
          const avx = helmHull ? helmHull.velocity.x : onFoot ? Math.sin(player.yaw) * player.speed : playerPhys.vx;
          const avz = helmHull ? helmHull.velocity.z : onFoot ? Math.cos(player.yaw) * player.speed : playerPhys.vz;
          curbsideCam.update(dt, active.position.x, active.position.z, avx, avz);
        } else {
          camera.up.set(0, 1, 0);
          camRig.feel = settings.reduceMotion ? null : chaseFeel;
          const { fov } = camera, behind = !!helmHull && camRig.mode === 'chase';
          camRig.update(dt, active, lastSnap.lookX, lastSnap.lookY, lastSnap.zoomDelta);
          if (helmHull && behind) {
            // The rig follows along, so it can take over again when they leave the boat.
            camera.fov = fov;
            if (!boatViewOn) boatView.board(helmHull.renderYaw);
            const { x, z } = helmHull.renderPosition;
            const waits = boats?.rescue?.running ? [...boats.rescue.waiting].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] : undefined;
            boatView.update(paused ? 0 : dt, helmHull, waits ?? null, !settings.reduceMotion);
          }
          boatViewOn = behind;
        }
      }

      if (blastPreview && shopSeconds < 7) {
        // Frame a real parked car from the street. Its normal fuse, damage, debris and lighting run in play.
        if (firstPerson || observeMode || onFoot || lastSnap.lookX || lastSnap.lookY || lastSnap.moveX || lastSnap.moveY || lastDriveThrottle) {
          shopSeconds = 7;
        } else if (glbModelsLoaded && simTime > 0) {
          // Traffic moves into its initial street slots on the first fixed update.
          if (!paused && !blastCar) {
            const range = (a: TrafficAgent) => Math.hypot(car.position.x - a.x, car.position.z - a.z);
            blastCar = traffic.agents.filter(a => !a.away && a.parked && !a.occupied && !a.wrecked && !a.isPolice && !a.sceneLocked && range(a) > 16)
              .sort((a, b) => range(a) - range(b))[0];
            if (blastCar) ignite(blastCar.damage, 2.2);
            else shopSeconds = 7;
          }
          if (blastCar) {
            const { x, z, yaw } = blastCar;
            const dx = Math.cos(yaw), dz = -Math.sin(yaw);
            const slide = -4.2 + shopSeconds * 0.85;
            const y = citySurfaceHeight(x, z);
            camera.position.set(x + 10 * dx - dz * slide, y + 1.9, z + 10 * dz + dx * slide);
            camera.lookAt(x, y + 2.1, z);
            camera.updateMatrixWorld();
            if (!paused) shopSeconds += dt;
          }
        }
      } else if (harborShot && shopSeconds < 8) {
        if (firstPerson || observeMode || onFoot || settings.cameraStyle === 'overhead' ||
            lastSnap.lookX || lastSnap.lookY || lastSnap.moveX || lastSnap.moveY || lastDriveThrottle) {
          shopSeconds = 8;
        } else {
          const t = shopSeconds / 8;
          camera.position.set(-209 + 11*t, 2.6 + 5.8*t, -80 - 1.2*t);
          camera.lookAt(-192 + 11*t, 3.7, -68 + 4*t);
          camera.updateMatrixWorld();
          if (!paused) shopSeconds += dt;
        }
      } else if (garden && shopSeconds < 8) {
        if (firstPerson || observeMode || onFoot || lastSnap.lookX || lastSnap.lookY || lastSnap.moveX || lastSnap.moveY || lastDriveThrottle) {
          shopSeconds = 8;
        } else {
          const angle = shopSeconds * 0.13;
          const dx = Math.sin(angle), dz = Math.cos(angle);
          camera.position.set(garden.x + dx * 7.6, 1.15 + shopSeconds * 0.24, garden.z + dz * 7.6);
          camera.lookAt(garden.x + dx * 3, 0.55, garden.z + dz * 3);
          camera.updateMatrixWorld();
          if (!paused) shopSeconds += dt;
        }
      } else if ((collapse || shopStyle >= 0) && fronts && shopSeconds < 6) {
        if (firstPerson || observeMode || onFoot || settings.cameraStyle === 'overhead' ||
            lastSnap.lookX || lastSnap.lookY || lastSnap.moveX || lastSnap.moveY || lastDriveThrottle) {
          shopSeconds = 6;
        } else {
          const bay = shopShot ??= fronts.findShop(car.position, collapse ? -1 : shopStyle);
          if (bay) {
            const nx = Math.sin(bay.yaw), nz = Math.cos(bay.yaw);
            const slide = -2.6 + 0.73 * shopSeconds;
            const setback = collapse ? 9.5 : 3.3;
            camera.position.set(bay.x + setback * nx + nz * slide, collapse ? 2.1 : 1.7, bay.z + setback * nz - nx * slide);
            camera.lookAt(bay.x - 0.55 * nz, collapse ? 3.1 : 1.6, bay.z + 0.55 * nx);
            if (collapse && !shotBlasted && shopSeconds >= 2 && !paused) {
              streetDamage.blast('rocket', bay.x + nx * 0.06, bay.z + nz * 0.06);
              shotBlasted = true;
            }
            camera.updateMatrixWorld();
          }
          if (!paused) shopSeconds += dt;
        }
      }

      // On hills: the land under the player at the height the game plays at, and the camera over the land it is above.
      if (lift) {
        lift.focus(active.position.x, active.position.z, !!helmHull || inWater);
        lift.carry(camera, firstPerson ? 14 : 9);
      }
      const stopLift = lift && cullOn(lift);
      const restoreShot = director?.frame(paused || worldMap.open || parityModal.isOpen || document.hidden ? 0 : dt);
      // Low views see more distant props. Adjust only rendering work using real frame intervals.
      const isOverheadNow = settings.cameraStyle === 'overhead' && !firstPerson && !observeMode && !titleView;
      const fraction = pacing.update(
        pipeline.tier === 'phone' && !pipeline.governor.enabled,
        paused || ended || pipeline.isWaiting || Boolean(host.road.building?.()) || pipeline.perf.lastPaused || document.hidden || frontDoor.inTitle,
        pipeline.perf.lastIntervalMs,
      );
      if (!pipeline.isWaiting) pipeline.setPhoneResolution(fraction);
      const { governor, settings: drawn } = pipeline;
      // (A place got ready behind the one being played steps too: those are no frames of play.)
      if (!pipeline.isWaiting) host.picture.frame(
        pipeline.perf.lastIntervalMs, pipeline.tier, governor.enabled ? governor.budget.renderScale / Number(drawn.renderScale || 1) : 1,
        !(paused || ended || pacing.frameCap || firstFrame || levelChange.busy || pipeline.isApplying || pipeline.perf.lastPaused || document.hidden || frontDoor.inTitle),
      );
      if (!pipeline.isWaiting && !paused && !ended && !frontDoor.inTitle) {
        const news = host.picture.takeNews();
        if (news) showToast(news);
      }
      const previousBudget = phoneWeather?.current;
      const budget = phoneWeather?.update(
        pipeline.tier === 'phone' && !isOverheadNow,
        paused || ended || pipeline.perf.lastPaused ? 0 : pipeline.perf.lastIntervalMs / 1000,
        emaMs,
      );
      if (budget !== previousBudget) weather.setDensity(budget?.density ?? loadSizesOf(pipeline.tier).weather);
      // 6.10.1: a low view sees to just past the fog's end, as the original's (`island/sky.ts` lowViewFar).
      const wantFar = isOverheadNow ? (pipeline.tier === 'phone' ? 240 : 400) : lowViewFar((scene.fog as THREE.Fog).far, place.look.view);
      if (camera.far !== wantFar) {
        camera.far = wantFar;
        camera.updateProjectionMatrix();
      }
      // v6.6.2: traffic past the view distance takes no instance (an archetype with none nearer costs no draw); on
      // phone 100 m (a car is a few pixels there on a phone's screen).
      const trafficRange = pipeline.tier === 'phone' ? Math.min(budget?.traffic ?? PHONE_DRAW_DISTANCE, pacing.range) : wantFar + 12;
      traffic.setDrawRange(camera.position.x, camera.position.z, trafficRange);
      packNear(camera.position.x, camera.position.z, trafficRange);
      const propRadius =
        pipeline.tier === 'phone' ? Math.min(isOverheadNow ? PHONE_PROP_REACH : budget?.props ?? PHONE_PROP_DISTANCE, pacing.props)
          : pipeline.tier === 'low' ? 135
            : pipeline.tier === 'medium' ? 175
              : 250;
      const propShadows = pipeline.tier !== 'phone' && pipeline.tier !== 'low';
      // Phone's 240 m far plane never reaches the skyline / bay rings (~0.6–1.6 km out): don't draw them there either.
      city.updatePerformance(garden && shopSeconds < 8 ? garden.x : active.position.x, garden && shopSeconds < 8 ? garden.z : active.position.z, propRadius, propShadows, isOverheadNow || pipeline.tier === 'phone');
      lastSnap.lookX = 0;
      lastSnap.lookY = 0;
      lastSnap.zoomDelta = 0;

      // 6.7.2: the original's siren edge (per star, half while searching), low-health heartbeat and combo flashes.
      const edge = wantedEdgeState(wantedDirector.stars, wantedDirector.state, !ended && !life.inCustody);
      wantedEdge.update(edge.level, edge.searching);
      hurtVignette.setHealth(playerHealth.health);
      const combo = comboFlash(shownChainMult, scoreKeeper.chainMult);
      shownChainMult = scoreKeeper.chainMult;
      if (combo && !ended) fxOverlay.edgeFlash(combo.colour, combo.strength);
      // Combo Chip & Active Mission/Frenzy/Chaos Card
      hud.chain(scoreKeeper.chainPoints, scoreKeeper.chainMult, scoreKeeper.chainTimer);
      // Phase 5: WantedHudWidget, ProgressHud, TalkPanel nav/range, ThreatIndicators
      if (wantedDirector.stars !== lastWantedStars) {
        const prevStars = lastWantedStars;
        lastWantedStars = wantedDirector.stars;
        wantedHud.model.onEvent({
          type: 'wanted',
          level: lastWantedStars,
          prev: prevStars,
          reason: lastWantedStars === 0 ? 'evaded' : 'other',
        });
      }
      wantedHud.update(dt, {
        level: wantedDirector.stars,
        searching: wantedDirector.state === 'searching',
        arrest: bustProgress,
        spray: 0,
      });
      const losingPolice = wantedDirector.state === 'searching' && wantedDirector.evading && bustProgress <= 0;
      if (escapeMeter.hidden === losingPolice) escapeMeter.hidden = !losingPolice;
      if (losingPolice) escapeMeter.style.setProperty('--escape', Math.round(wantedDirector.evadeProgress * 100) + '%');
      progressHud?.update(dt);
      hud.showScore(`${cash}|${Math.floor(scoreKeeper.score)}`);
      hud.update(dt, {
        onFoot,
        speedKmh: Math.abs(active.speed) * 3.6,
        nitro: nitro.charge,
        nitroReady: nitro.ready,
        health: playerHealth.share,
        armour: playerHealth.armour,
        carHealth: ownCar.health / ownCar.maxHealth,
        stars: wantedDirector.stars,
        busy: document.body.dataset.activity === '1',
      });
      if (talkPanel.shown) {
        const navCmd = !paused && !ended && !frontDoor.inTitle ? controls.consumeNav() : null;
        if (navCmd) talkPanel.nav(navCmd);
        const talkPos = onFoot ? player.position : car.position;
        if (
          paused ||
          ended ||
          !onFoot ||
          (talkTargetPed && Math.hypot(talkTargetPed.x - talkPos.x, talkTargetPed.z - talkPos.z) > 14)
        ) {
          talkPanel.hide();
          activeTalkCitizenId = -1;
        }
      }
      {
        const mSnap = missionEngine.getSnapshot();
        if (streetRace.active) {
          const { name, points } = streetRace.race!;
          progressHud?.activity(name);
          progressHud?.timer(streetRace.seconds(simTime));
          progressHud?.goal(`Gate ${streetRace.gate} of ${points.length}`);
        } else if (mSnap) {
          progressHud?.activity(mSnap.job.arc === 'night' ? 'Night Shift' : sentence(mSnap.job.title));
          progressHud?.timer(null);
          progressHud?.goal(mSnap.goalText);
        } else if (lightsOut?.active) {
          const now = lightsOut.snapshot();
          progressHud?.activity('Lights Out');
          progressHud?.timer(now.timeLeft, now.timeLeft !== null && now.timeLeft <= 10);
          progressHud?.goal(now.goal);
        } else if (frenzyEngine.active) {
          progressHud?.activity('Frenzy');
          progressHud?.timer(frenzyEngine.timeLeft, frenzyEngine.timeLeft <= 10);
          progressHud?.goal(frenzyProgress(frenzyEngine.active.goal, Math.floor(frenzyEngine.progress), frenzyEngine.active.target));
        } else if (chaosRun.active) {
          progressHud?.activity('Chaos Run');
          progressHud?.timer(chaosRun.timeLeft, chaosRun.timeLeft <= 10);
          progressHud?.goal(`Score ${chaosRun.score.toLocaleString('en-US')}`);
        } else if (sideJobs.taxiActive) {
          progressHud?.activity(sideJobs.taxiStreak > 1 ? `Taxi · ${sideJobs.taxiStreak} in a row` : 'Taxi');
          progressHud?.timer(sideJobs.taxiTimer, sideJobs.taxiTimer <= 10);
          progressHud?.goal('Take your passenger to the marker');
        } else if (sideJobs.serviceRole !== 'none') {
          progressHud?.activity(SERVICE_NAMES[sideJobs.serviceRole]);
          progressHud?.timer(null);
          progressHud?.goal(`Call ${sideJobs.serviceCount + 1}: get to the marker`);
        } else {
          progressHud?.activity(null);
        }
      }
      // Task 35 (UI port phase 3): real-time WASTED / BUSTED countdown & LEVEL UP perk card offer.
      if (ended) {
        if (perkPickIn >= 0) {
          perkPickIn -= dt;
          if (perkPickIn < 0) openPerkOffer();
        } else if (!perkCard.isOpen && endRespawnLeft >= 0) {
          endRespawnLeft -= dt;
          if (endRespawnLeft <= 0) respawnRun(endKind);
        }
      }
      if(ghost&&nightRun)ghost(nightRun,car.position.x,car.position.z);
      broadcast?.update(car.position.x,car.position.z,car.yaw,paused||ended||worldMap.open||parityModal.isOpen);
      beaconRing.scale.setScalar(1 + Math.sin(simTime * 5) * 0.12);
      // In the dark it needs less to be seen by, and the van is not behind it once they are close.
      const beacon = 0.3 + 0.7 * (1 - blackout.dark);
      if ('emissiveIntensity' in beaconRingMat) beaconRingMat.emissiveIntensity = 3.2 * beacon;
      else beaconRingMat.color.setHex(0xff4fd8).multiplyScalar(beacon);
      beaconBeamMat.color.set(0xff4fd8).multiplyScalar(beacon);
      const job = lightsOut?.phase;
      beaconRing.visible = job !== 'finale';
      beaconBeam.visible = job !== 'finale' && !(job === 'chase' && Math.hypot(beaconGroup.position.x - car.position.x, beaconGroup.position.z - car.position.z) < 45);
      // v6.5.0: the clock runs on the render frame (a glide runs even behind a menu).
      clock.speed = settings.dayCycle && !lightsOut?.active ? 24 / CYCLE_SECONDS : 0;
      clock.update(paused || ended ? (clock.slewing ? dt : 0) : dt);
      sky.hour = clock.hour;
      const stormDt = paused || ended ? 0 : dt;
      if (localStorm) {
        const local = localStorm.sample;
        curbsideWeather.drive(weather, local);
        rainBeforeSky(sky, local.rain);
        sky.update(camera.position, stormDt);
        rainAfterSky(sky, local.rain);
        localStorm.audio(audio, stormDt, active.position.x, active.position.z);
      } else if (bayWeather) {
        const nextBay = stormFront ? stormFront.advance(paused || ended ? 0 : dt) : bayWeather;
        activeBayWeather = nextBay;
        curbsideWeather.mode = nextBay.mode;
        curbsideWeather.cycle.restore({
          raining: nextBay.rain > 0,
          rain: nextBay.rain,
          wetness: nextBay.wetness,
          target: nextBay.rain,
          timer: 1e9,
          snowing: false,
          snow: 0,
          cover: 0,
        });
        curbsideWeather.drive(weather);
        applyBayWeatherBeforeSky(sky, nextBay);
        sky.update(camera.position);
        applyBayWeatherAfterSky(sky, nextBay);
      } else if (roadmapWeather) {
        const snap = roadmapWeather.advance(paused || ended ? 0 : dt);
        lastRoadmapSnap = snap;
        curbsideWeather.cycle.restore({
          raining: snap.rain > 0.01,
          rain: snap.rain,
          wetness: snap.wetness,
          target: snap.rain,
          timer: 1e9,
          snowing: false,
          snow: 0,
          cover: 0,
        });
        curbsideWeather.drive(weather);
        applyRoadConditionsBeforeSky(sky, snap);
        sky.update(camera.position);
        applyRoadConditionsAfterSky(sky, snap);
        roadmapWeatherHud?.update(snap);
      } else {
        curbsideWeather.step(dt);
        const here = storm?.here;
        const eye = observeMode ? camera.position : active.position;
        storm?.step(dt, curbsideWeather.cycle, curbsideWeather.mode, eye.x, eye.z);
        curbsideWeather.drive(weather, here);
        // Its cloud dims the light before the rain gets here.
        const dim = Math.max(weather.rainIntensity, (here?.cloud ?? 0) * 0.55);
        rainBeforeSky(sky, dim);
        sky.update(camera.position);
        rainAfterSky(sky, dim);
        const clap = storm?.clap() ?? null;
        if (clap !== null && !paused && !ended) citySounds.thunder(clap);
      }
      worldLight.time.value = simTime;
      worldLight.night.value = sky.night;
      worldLight.lampColor.value.copy(streetLamp);
      worldLight.late.value = sky.late;
      worldLight.mist.value = Math.min(1, sky.mist + eventFog * 0.6);
      worldLight.skyTint.value.copy(sky.skyTint);
      islandSky.lightGround(sky.hemi.color);
      blastFlashes.step(paused || ended ? 0 : dt);
      // Phase 6: in the top-down views the rain falls over the visible ground (the original's `Rain`, its wind).
      const windX = localStorm?.sample.windX ?? (windMode === 'gust' && canopyWind
        ? 8 + 5 * Math.sin(simTime * 0.68) : isOverheadNow ? 3.5 : 2.2) + (storm?.here.windX ?? 0);
      const windZ = (localStorm?.sample.windZ ?? (isOverheadNow ? 2 : 0.8)) + (storm?.here.windZ ?? 0);
      const still = settings.reduceMotion || windMode === 'off';
      canopyWind?.update(simTime, still ? 0 : windX, still ? 0 : windZ);
      clouds.update(still ? 0 : stormDt, sky.hour, Math.max(weather.rainIntensity, storm?.here.cloud ?? 0), windX, windZ);
      islandEnv.cloudShape.value.copy(clouds.shape);
      islandEnv.cloudPlane.value.copy(clouds.plane);
      const dropDt = localStorm ? stormDt : dt;
      if (isOverheadNow) weather.update(dropDt, camera.position, windX, windZ, { ground: carFxView, night: sky.night, heightPx: pipeline.renderer.domElement.height, fovDeg: camera.fov });
      else weather.update(dropDt, camera.position, windX, windZ, { night: sky.night });
      // A polished street surface in After Hours. Never affect tyre grip or weather simulation.
      const streetSheen = nightRun ? Math.max(weather.wetness, sky.night * 0.82) : weather.wetness;
      if (roadShimmerSwitch) {
        const heatNow = computeRoadHeat({
          sunY: sky.sunDir.y,
          rain: weather.rainIntensity,
          snow: weather.snowCover,
          wetness: streetSheen,
          enabled: islandEnv.roadShimmerOn.value > 0.5,
        });
        islandEnv.roadHeat.value = heatNow;
        if (heatNow > 0.01 && !isOverheadNow) {
          camera.getWorldDirection(mirageCamFwd);
          let found = 0;
          let bestD0 = 1e9, bestD1 = 1e9;
          let a0: (typeof traffic.agents)[number] | null = null;
          let a1: (typeof traffic.agents)[number] | null = null;
          for (const a of traffic.agents) {
            if (a.away || a.parked) continue;
            const dx = a.x - camera.position.x, dz = a.z - camera.position.z;
            const fwd = dx * mirageCamFwd.x + dz * mirageCamFwd.z;
            if (fwd < 28 || fwd > 155) continue;
            const lat = Math.abs(dx * -mirageCamFwd.z + dz * mirageCamFwd.x);
            if (lat > 14) continue;
            if (fwd < bestD0) { bestD1 = bestD0; a1 = a0; bestD0 = fwd; a0 = a; }
            else if (fwd < bestD1) { bestD1 = fwd; a1 = a; }
          }
          const picks = [a0, a1];
          for (let i = 0; i < 2; i++) {
            const ag = picks[i];
            if (ag) {
              islandEnv.miragePos[i].value.set(ag.x, ag.z, 2.2, 1);
              const hex = ag.paintHex || 0xc83a32;
              islandEnv.mirageCol[i].value.set(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, 0.92);
              found++;
            } else {
              islandEnv.miragePos[i].value.set(0, 0, 1, 0);
              islandEnv.mirageCol[i].value.set(0, 0, 0, 0);
            }
          }
          if (found === 0 && !onFoot) {
            const px = car.renderPosition.x, pz = car.renderPosition.z;
            if (Math.hypot(px - camera.position.x, pz - camera.position.z) > 22) {
              islandEnv.miragePos[0].value.set(px, pz, 2.1, 1);
              islandEnv.mirageCol[0].value.set(0.88, 0.24, 0.20, 0.85);
            }
          }
        } else {
          islandEnv.miragePos[0].value.set(0, 0, 1, 0);
          islandEnv.mirageCol[0].value.set(0, 0, 0, 0);
          islandEnv.miragePos[1].value.set(0, 0, 1, 0);
          islandEnv.mirageCol[1].value.set(0, 0, 0, 0);
        }
      }
      city.update(simTime, streetSheen, sky.night);
      // v6.6.0: the flying furniture, the toppled poles (in the props' own batches, after their culling), the rubble.
      streetDamage.frame(paused || ended ? 0 : dt, paused || ended ? 0 : dt, carFxView);
      rampMesh.update(simTime, sky.night, active.position.x, active.position.z);
      // v6.4.0 Curbside Phase 3: every car's body, marks, smoke, lights and the player's engine this frame.
      stepPhase6(paused || ended ? 0 : dt);
      offerLampFlares(isOverheadNow ? 0 : firstPerson || hoodView ? 1.15 : 1);
      updateCarFx(paused || ended ? 0 : dt);
      particles.update(dt, 1.2, 0.5);
      if (parkSpray && sprayParticles) {
        parkSpray.update({ dt: paused || ended ? 0 : dt, view: carFxView, time: simTime, night: sky.night, rain: weather.rainIntensity, scale: loadSizesOf(pipeline.tier).fx });
        sprayParticles.update(dt, 1.2, 0.5);
      }
      decals.update(dt);
      // The wind bed only: the engine is the car's own (`carAudio`, 1:1 original `carSound`).
      audio.update(localStorm ? 0 : citySounds.recorded ? 0.15 : 0.6 + weather.rainIntensity, 0, false);
      stepCitySounds(dt, !paused && !ended);
      // (Where the camera was a frame ago says nothing about speed after a jump along the road, or from another place.)
      pipeline.setMotionBlur(!onFoot && !cut ? THREE.MathUtils.clamp((Math.abs(car.speed) - 14) / 28, 0, 0.7) : 0);

      // Sync 100% GPU-Skinned GLB Pedestrians, Officers, HeldWeapons, ContactShadows & Car Shadows BEFORE pipeline.render()!
      characterBodies.setCastShadows(pipeline.tier !== 'phone');
      // Distance LOD: one draw per body on draw-bound tiers, near and far people each their own mesh on high / ultra.
      characterBodies.setLod(curbsideCharacterLod(pipeline.tier));
      if (isOverheadNow) {
        if (!groundInView(camera, active.position.x, active.position.z, 120, pedCullView)) boxRound(active.position.x, active.position.z, 32, 28, pedCullView);
      } else {
        const cullSpan = pipeline.tier === 'phone' || pipeline.tier === 'low' ? 52 : 76;
        boxRound(active.position.x, active.position.z, cullSpan, cullSpan, pedCullView);
      }
      // 6.9.0: the ragdolls this frame (the player's claim on the budget first), then each new knockdown's.
      if (player.ragdoll !== playerRagdollClaimed) {
        if (player.ragdoll) pedRagdolls.budget.acquire(player, player.activeRagdoll, PLAYER_RAGDOLL_PRIORITY);
        else pedRagdolls.budget.release(player);
        playerRagdollClaimed = player.ragdoll;
      }
      pedRagdolls.step(paused || ended ? 0 : dt, simTime, collision);
      const peopleDt = paused ? 0 : dt;
      inSight = viewFrustum(camera);
      nearPeople.stock(everybody);
      nearPeople.begin(!isOverheadNow);
      nearPeople.siren = null;
      let sirenFar = SIREN_NEAR;
      for (const pol of policeUnits) {
        const far = pol.active && pol.sirenOn ? Math.hypot(pol.pos.x - camera.position.x, pol.pos.z - camera.position.z) : Infinity;
        if (far >= sirenFar) continue;
        sirenFar = far;
        nearPeople.siren = sirenAt.set(pol.pos.x, 1.2, pol.pos.z);
      }
      for (let i = 0; i < walkers.length; i++) {
        const p = crowd.pedestrians[i], who = walkers[i], pm = who.model;
        if (p.mode === 'down') {
          if (!pedSeenDown.has(p)) {
            pedSeenDown.add(p);
            const hint = pedKnockHints.get(p);
            const fresh = hint && simTime - hint.at < 0.6;
            const push = Math.hypot(p.vx, p.vz);
            if (!p.dormant) {
              // They fall out of the pose they have now, also outside the picture.
              if (!who.inView) pm.update(0, who.pace, false, Infinity, true);
              pedRagdolls.knock(p, pm, fresh ? hint.fromX : p.x - p.vx, fresh ? hint.fromZ : p.z - p.vz, push, fresh ? hint.cause : 'car', fresh ? hint.hitY : 1.2);
            }
            pedKnockHints.delete(p);
          }
        } else if (pedSeenDown.has(p)) pedSeenDown.delete(p);
        // v6.6.2: a walker the tier's crowd size put away (`setDensity`) is not drawn.
        pm.root.visible = !p.dormant;
        if (p.dormant) {
          carExits.drop(who);
          who.hide();
          continue;
        }
        if (p.mode === 'down') {
          carExits.drop(who);
          who.lies(p.x, p.z, p.yaw);
        } else {
          who.between(p.x, p.z, alpha, drawnAt);
          if (who.way || who.behind) carExits.draw(who, drawnAt.x, drawnAt.z, p.yaw, peopleDt);
          else who.at(drawnAt.x, drawnAt.z, p.yaw, peopleDt);
        }
        pm.cowering = p.cower > 0;
        pm.followStagger(p.stagger);
        who.near?.staggered(p.stagger > 0, p.vx, p.vz);
        if (p.mode === 'shoot') {
          pm.hold(p.gangId ? 'smg' : 'pistol', true);
        } else if (pm.weapon !== null) {
          pm.hold(null, false);
        }
        seePerson(who, peopleDt);
      }
      drawOfficers(peopleDt, alpha);
      nearPeople.end(peopleDt);
      for (let i = 0; i < walkers.length; i++) {
        const p = crowd.pedestrians[i], who = walkers[i];
        if (p.dormant) continue;
        standOn(who, dt);
        // A phone draws nobody outside the picture, so nobody needs a pose there but whoever shoots or falls.
        const inView =
          (who.inView || p.mode === 'down' || who.model.weapon !== null) &&
          p.x >= pedCullView.minX - 10 &&
          p.x <= pedCullView.maxX + 10 &&
          p.z >= pedCullView.minZ - 10 &&
          p.z <= pedCullView.maxZ + 10;
        // As fast as they are seen to go: behind the end screen nobody walks on the spot.
        who.model.update(peopleDt, Math.min(p.speed + 0.3, who.pace), p.mode === 'down', p.mode === 'down' ? p.timer : Infinity, inView);
      }
      poseOfficers(peopleDt);
      // Sync visible scooter / ATV riders & distracted-driver windshield phone glows
      let riderSlot = 0;
      let phoneSlot = 0;
      for (let ti = 0; ti < traffic.agents.length; ti++) {
        const ta = traffic.agents[ti];
        if (!ta.occupied || ta.wrecked || ta.parked) continue;
        const inTrafficView =
          ta.x >= pedCullView.minX - 12 &&
          ta.x <= pedCullView.maxX + 12 &&
          ta.z >= pedCullView.minZ - 12 &&
          ta.z <= pedCullView.maxZ + 12;
        if (!inTrafficView) continue;
        const riderSeat = isBike(ta.archetype as VehicleArchetype) ? vehLib?.seatOf(ta.archetype) : null;
        if (riderSeat && riderSlot < scooterRiders.length) {
          // On its `<arch>_seat`, the hips there (1:1 original `streetLife.ts` `sit`): the bike's pose, its lean included.
          const rm = scooterRiders[riderSlot++];
          rm.root.visible = true;
          rm.root.rotation.order = 'YXZ';
          rm.root.rotation.set(ta.pitch, ta.yaw, ta.roll);
          rm.root.position.set(riderSeat.x, riderSeat.y - RIDE_HIP, riderSeat.z).applyEuler(rm.root.rotation);
          rm.root.position.x += ta.x;
          rm.root.position.y += citySurfaceHeight(ta.x, ta.z);
          rm.root.position.z += ta.z;
          rm.update(dt, 0, false, Infinity, true);
        } else if (ta.trait === 'distracted' && phoneSlot < distractedPhoneCap) {
          const sy = Math.sin(ta.yaw), cy = Math.cos(ta.yaw);
          phoneDummy.position.set(
            ta.x + sy * 0.42 - cy * 0.34,
            citySurfaceHeight(ta.x, ta.z) + 1.04,
            ta.z + cy * 0.42 + sy * 0.34,
          );
          phoneDummy.rotation.set(-0.35, ta.yaw, 0);
          phoneDummy.scale.setScalar(0.85 + sky.night * 0.45);
          phoneDummy.updateMatrix();
          distractedPhoneMesh.setMatrixAt(phoneSlot++, phoneDummy.matrix);
        }
      }
      for (let rs = riderSlot; rs < scooterRiders.length; rs++) {
        scooterRiders[rs].root.visible = false;
      }
      distractedPhoneMesh.count = phoneSlot;
      distractedPhoneMesh.visible = phoneSlot > 0;
      if (phoneSlot > 0) distractedPhoneMesh.instanceMatrix.needsUpdate = true;

      characterBodies.setLighting(sky.night, undefined, streetLamp);
      // On phones nobody casts a sun shadow, so nobody the camera can't see is drawn (or posed on the GPU) either.
      characterBodies.flushAll(pedCullView, undefined, camera.position, pipeline.tier === 'phone' ? viewFrustum(camera) : undefined);

      let si = 0;
      const placeCarShadow = (x: number, y: number, z: number, yaw: number, model: string) => {
        if (Math.hypot(camera.position.x - x, camera.position.z - z) > trafficRange) return;
        const d = carFx.dimsOf(model);
        const groundY = citySurfaceHeight(x, z);
        const lift = Math.max(0, y - groundY);
        if (lift >= 5) return;
        const fadeScale = 1 - lift * 0.2;
        const mid = (d.front - d.rear) * 0.5;
        carShadowDummy.position.set(x + Math.sin(yaw) * mid, groundY + Y_STREET_SHADOW, z + Math.cos(yaw) * mid);
        carShadowDummy.rotation.set(0, yaw, 0);
        carShadowDummy.scale.set(fadeScale * d.halfWidth / 0.95, 1, fadeScale * (d.front + d.rear) / 4.4);
        carShadowDummy.updateMatrix();
        carShadowMesh.setMatrixAt(si++, carShadowDummy.matrix);
      };
      if (car.group.visible || hoodView) placeCarShadow(car.position.x, car.position.y, car.position.z, car.yaw, currentCarArch);
      for (const pol of policeUnits) {
        if (pol.group.visible) placeCarShadow(pol.pos.x, pol.pos.y, pol.pos.z, pol.yaw, pol.archetype);
      }
      for (const ag of traffic.agents) {
        if (!ag.away) placeCarShadow(ag.x, ag.loose ? ag.sim.y : 0, ag.z, ag.yaw, ag.archetype);
      }
      carShadowMesh.count = si;
      contactShadowMat.opacity = 0.72 - 0.17 * sky.night;
      carShadowMesh.instanceMatrix.needsUpdate = true;

      // v6.5.0: the light-space shadow box over the visible ground (1:1 original `fitShadowBox`); the chase camera
      // keeps the camera-centred box.
      if (isOverheadNow) sky.fitShadowView(pedCullView);

      // 6.8.0: the grade's exposure (the keys' 1.0 day → 1.14 golden → 1.38 dusk / night, the rain's and snow's dimming,
      // a blast's flash), the bloom's day → night ramp and the keys' linear fog: uniforms only (curbsideLook.ts).
      exposureFlash *= Math.exp(-dt / 0.065);
      const phoneNightScale = pipeline.tier === 'phone' ? 1 - 0.18 * sky.night : 1;
      const blackoutDark = blackout.apply(sky.night);
      const expNoFlash = curbsideGradeExposure(clock.hour, { flash: 0, rain: weather.rainIntensity, snow: weather.snowIntensity }, skyKeys) * phoneNightScale * (1 - 0.68 * blackoutDark)
        * (1 - 0.3 * stormSky.cloud * (1 - sky.night));
      curbsideGrade.setExposure(curbsideGradeExposure(clock.hour, { flash: exposureFlash, rain: weather.rainIntensity, snow: weather.snowIntensity }, skyKeys) * phoneNightScale * (1 - 0.68 * blackoutDark)
        // A storm's cloud takes the daylight (the lamps have the night to themselves), and lightning gives some back.
        * (1 - 0.3 * stormSky.cloud * (1 - sky.night)) * (1 + 0.3 * stormSky.flash));
      const hdrStrengthNow = hdrParam === 'full' || hdrParam === '1' || hdrParam === 'force'
        ? 1
        : hdrParam === 'soft'
          ? 0.5
          : settings.hdr === 'full'
            ? 1
            : settings.hdr === 'soft'
              ? 0.5
              : 0;
      pipeline.setHdr(hdrStrengthNow, { night: sky.night, reducedMotion: !!settings.reduceMotion || lessMotion.matches, exposureNoFlash: expNoFlash });
      const bloomNow = curbsideBloomForNight(sky.night);
      pipeline.setBloomStrength(bloomNow.strength * (1 - 0.18 * blackoutDark));
      pipeline.setBloomThreshold(bloomNow.threshold + 0.45 * blackoutDark);
      // The city's neon near the camera (packed per 32 m cell), and its reflections in the road.
      cityNeon?.update(camera.position.x, camera.position.z, pipeline.tier === 'phone' ? 110 : 280);
      if (impactPreview && !paused && !ended && (nextImpact -= dt) <= 0) {
        streetDamage.previewWall(camera, car.position.x, car.position.z);
        nextImpact = 6;
      }
      fronts?.update(camera.position, sky.night, isPhoneTier || pipeline.tier === 'low', streetDamage.breaches.slots, paused ? 0 : dt);
      neonReflect.update(cityNeon?.sources ?? ownNeon?.sources ?? NO_NEON, camera.position, sky.night, streetSheen, ownNeon?.bright ?? 1, { isOnRoad: ownNeon?.wet ?? onGridRoad, wetAt: ownNeon?.wetAt, isLit: hasPower, maxDist: budget?.reflections ?? 140, ...(ownNeon ? null : CITY_STREAKS) });
      // The real reflections follow the wet; at 0 (dry, snowed over, seen from above) they trace nothing. Below 3 % of
      // it (rain on lying snow stays there for long) nobody would see what they cost.
      const wetStreet = weather.wetness * (1 - weather.snowCover);
      const wetSsrStrength = wetSsrForTier(pipeline.tier) && !isOverheadNow && wetStreet > 0.03 ? Math.min(1, wetStreet * 1.15) : 0;
      pipeline.setSsr(wetSsrStrength);
      {
        const fog = scene.fog as THREE.Fog;
        const ks = sky.skyState;
        fog.color.setRGB(ks.fogColor[0], ks.fogColor[1], ks.fogColor[2], THREE.SRGBColorSpace);
        // The haze is the city's glow: without it the headlights have the air to themselves.
        fog.color.multiplyScalar(1 - 0.74 * blackoutDark);
        fog.near = ks.fogNear;
        fog.far = ks.fogFar;
        if (eventFog > 0) {
          fog.near *= 1 - 0.85 * eventFog;
          fog.far += (Math.min(fog.far, 78) - fog.far) * eventFog;
        }
        if (localStorm) {
          // Curbside uses its own linear street fog, with a separate sky horizon.
          const { rain, snow } = localStorm.sample;
          fog.near *= 1 - 0.52 * rain - 0.72 * snow;
          fog.far *= 1 - 0.25 * rain - 0.42 * snow;
          fog.color.multiplyScalar(1 - 0.2 * rain);
        } else if (storm && !nightRun) {
          const { rain, snow, cloud } = storm.here;
          fog.near *= 1 - 0.4 * rain - 0.55 * snow;
          fog.far *= 1 - 0.15 * rain - 0.3 * snow;
          fog.color.multiplyScalar(1 - 0.22 * Math.max(rain, cloud * 0.8));
          stormSky.cloud = cloud;
          stormSky.flash = lightningFlashForTier(storm.flash, pipeline.tier, !!settings.reduceMotion);
        }
        place.look.air?.(fog, sky);
        hazeUnder(fog.color, stormSky.cloud, sky.night, stormSky.flash);
        // Out between two places the air is neither's.
        const air = crossing.air;
        const stormDrive = Math.max(
          curbsideWeather.mode === 'storm' ? 1 : 0,
          storm?.here.rain ?? 0,
          (storm?.here.cloud ?? 0) * 0.7,
          localStorm ? Math.max(localStorm.sample.rain, 0.55) : 0,
        );
        if (air) {
          fog.color.lerp(stretchColour.setRGB(air.colour[0] / 255, air.colour[1] / 255, air.colour[2] / 255, THREE.SRGBColorSpace), air.level);
        }
        if (!isOverheadNow && (air || crossing.toEnd < Infinity)) stretchAir(fog, air?.level ?? 0, crossing.toEnd);
        skySun.hidden = Math.max(stormSky.cloud, weather.rainIntensity, weather.snowIntensity);
        // (The road's thick air between two towns hides the bow, so none vanishes where the next town takes over.)
        const rainbowVal = rainbowMode === '0'
          ? 0
          : rainbowMode === '1'
            ? Math.max(0.18, rainbowSunFactor(sky.sunDir.y, sky.night)) * 0.9
            : rainbowChance.step(paused || ended ? 0 : dt, { rain: weather.rainIntensity, wetness: weather.wetness, sunDirY: sky.sunDir.y, night: sky.night });
        islandSky.update(camera, fog, ks.lightDir, pipeline.tier, stormSky, skySun, rainbowVal * (1 - (air?.level ?? 0)));
        sky3d.update({
          renderer: pipeline.renderer, camera, sky, islandSky, fog, stormSky, mapId: currentMapId,
          hour: clock.hour, rain: weather.rainIntensity, snow: weather.snowIntensity, mode: curbsideWeather.mode,
          cityGlow: worldLight.cityGlow.value as number, light: ks.lightDir, dt: paused || ended ? 0 : dt, paused: paused || ended,
        });
        curbsideSea?.setSkyCloudWeight(sky3d.isActive ? 1 : 0);
        curbsideFx.flares.sun(ks.lightDir, sky.sunColor, sky.night, Math.max(skySun.hidden, eventFog));
        const live = !paused && !ended;
        Object.assign(causewaysFrame, {
          dt: live ? dt : 0, time: simTime, night: sky.night, storm: stormDrive, eye: camera.position, far: isOverheadNow ? Infinity : fog.far,
          x: onFoot ? player.position.x : car.position.x, z: onFoot ? player.position.z : car.position.z, speed: onFoot ? 0 : Math.abs(car.speed), spray: live ? particles : null,
        });
        causeways.update(causewaysFrame, anglerBody);
        if (curbsideSea) {
          curbsideSea.syncFoam(phase6.wakes?.field ?? null);
          const highBeamsOn = headlights.high;
          const seaSpot = !onFoot && !ownCar.wrecked && sky.night > 0.1 && lampsWorking(ownCar.health, ownCar.wrecked, 0) !== 0
            ? (() => {
                seaSpotFwd.set(0, 0, 1).applyQuaternion(car.group.quaternion);
                const nose = carFx.dimsOf(currentCarArch).front - 0.15;
                seaSpotOrigin.set(
                  car.renderPosition.x + seaSpotFwd.x * nose,
                  car.renderPosition.y + 0.72 + seaSpotFwd.y * nose,
                  car.renderPosition.z + seaSpotFwd.z * nose,
                );
                return {
                  position: seaSpotOrigin,
                  direction: seaSpotDir.copy(seaSpotFwd).setY(seaSpotFwd.y - 0.08).normalize(),
                  color: seaSpotColor,
                  intensity: sky.night * (highBeamsOn ? 2.6 : 1.6) * (1 + 0.45 * (1 - worldLight.cityGlow.value)),
                  angle: highBeamsOn ? 38 : 30,
                  range: highBeamsOn ? 92 : 62,
                };
              })()
            : null;
          curbsideSea.update({
            dt: paused || ended ? 0 : dt,
            camera: camera.position,
            sunDir: sky.sunDir,
            sunColor: sky.sunColor,
            skyZenith: sky.skyZenith,
            night: sky.night,
            rain: weather.rainIntensity,
            storm: stormDrive,
            lightIntensity: ks.lightIntensity,
            fog,
            seaEdge: islandSky.seaEdge,
            lightning: stormSky.flash,
            spray: paused || ended ? null : particles,
            hasPower,
            extraLamps: boats?.lamps ?? [],
            spot: seaSpot,
          });
        }
        nightCity?.update(camera, pipeline.tier, isOverheadNow);
        distantLights?.update(paused || ended ? 0 : dt, camera, fog, sky.night, !isOverheadNow, pipeline.renderer.domElement.height);
      }
      // Tracks in sand, snow, grass & dirt (read-only, zero-alloc pools, contact <= 0.3 m above bare land).
      if (!paused && !ended) {
        const focus = onFoot ? player.position : car.position;
        const fx = focus.x, fz = focus.z;
        const vehDist2 = 30 * 30;
        const footDist2 = 26 * 26;
        const bareOk = (x: number, z: number, y: number): boolean => {
          if (y > 0.3) return false;
          if (citySurfaceHeight(x, z) > 0.3) return false;
          if (lift && lift.height(x, z) - lift.ground(x, z) > 0.3) return false;
          return true;
        };
        // (Officers and people walk on what is there: only the player has a height of their own.)
        const footBareOk = (x: number, z: number, y = 0): boolean => {
          if (y > 0.3) return false;
          if (citySurfaceHeight(x, z) > 0.3) return false;
          if (pierHeight(piers, x, z) > 0.3) return false;
          if (lift && lift.height(x, z) - lift.ground(x, z) > 0.3) return false;
          return true;
        };
        reactGround.setUniformKind(groundKindFor(placeFor(currentMapId).ground.tracks, weather.snowCover));

        let polN = 0;
        for (let i = 0; i < policeUnits.length; i++) {
          const pol = policeUnits[i];
          if (!pol.group.visible) continue;
          const dx = pol.pos.x - fx, dz = pol.pos.z - fz;
          if (dx * dx + dz * dz > vehDist2) continue;
          if (!bareOk(pol.pos.x, pol.pos.z, pol.pos.y)) continue;
          let rec = trackPoliceBuf[polN];
          if (!rec) trackPoliceBuf[polN] = rec = { slot: 0, x: 0, z: 0, yaw: 0 };
          rec.slot = TRACK_SLOT_POLICE_BASE + pol.slotIndex;
          rec.x = pol.pos.x; rec.z = pol.pos.z; rec.yaw = pol.yaw;
          trackWheels(rec, pol.archetype);
          polN++;
        }
        let offN = 0;
        for (let oi = 0; oi < policeForce.officers.length; oi++) {
          const off = policeForce.officers[oi];
          if (!off.active || off.mode === 'down') continue;
          const dx = off.x - fx, dz = off.z - fz;
          if (dx * dx + dz * dz > footDist2) continue;
          if (!footBareOk(off.x, off.z)) continue;
          let rec = trackOfficerBuf[offN];
          if (!rec) trackOfficerBuf[offN] = rec = { slot: 0, x: 0, z: 0 };
          rec.slot = TRACK_SLOT_OFFICER_BASE + oi;
          rec.x = off.x; rec.z = off.z;
          offN++;
        }
        let trN = 0;
        for (let ti = 0; ti < traffic.agents.length; ti++) {
          const ag = traffic.agents[ti];
          if (ag.away || ag.wrecked) continue;
          const dx = ag.x - fx, dz = ag.z - fz;
          if (dx * dx + dz * dz > vehDist2) continue;
          if (ag.loose && ag.sim.airborne) continue;
          if (!bareOk(ag.x, ag.z, ag.loose ? ag.sim.y : 0)) continue;
          let rec = trackTrafficBuf[trN];
          if (!rec) trackTrafficBuf[trN] = rec = { slot: 0, x: 0, z: 0, yaw: 0 };
          rec.slot = TRACK_SLOT_TRAFFIC_BASE + ti;
          rec.x = ag.x; rec.z = ag.z; rec.yaw = ag.yaw;
          trackWheels(rec, ag.archetype);
          trN++;
        }
        let pedN = 0;
        for (let pi = 0; pi < crowd.pedestrians.length; pi++) {
          const pd = crowd.pedestrians[pi];
          if (pd.mode === 'down') continue;
          const dx = pd.x - fx, dz = pd.z - fz;
          if (dx * dx + dz * dz > footDist2) continue;
          if (!footBareOk(pd.x, pd.z)) continue;
          let rec = trackPedBuf[pedN];
          if (!rec) trackPedBuf[pedN] = rec = { slot: 0, x: 0, z: 0 };
          rec.slot = TRACK_SLOT_PED_BASE + pi;
          rec.x = pd.x; rec.z = pd.z;
          pedN++;
        }
        let boatN = 0;
        if (boats) {
          const list = boats.fleet.boats;
          for (let bi = 0; bi < list.length; bi++) {
            const b = list[bi];
            const p = b.hull.position;
            const dx = p.x - fx, dz = p.z - fz;
            if (dx * dx + dz * dz > vehDist2) continue;
            const d = seaField ? seaField.depthAt(p.x, p.z) : 10;
            if (d > 0.55) continue;
            let rec = trackHullBuf[boatN];
            if (!rec) trackHullBuf[boatN] = rec = { slot: 0, x: 0, z: 0, yaw: 0, depth: 0, halfBeam: 1 };
            rec.slot = TRACK_SLOT_BOAT_BASE + b.id;
            rec.x = p.x; rec.z = p.z; rec.yaw = b.hull.yaw; rec.depth = d; rec.halfBeam = b.radius;
            boatN++;
          }
        }

        if (onFoot !== trackWasOnFoot || currentCarArch !== trackLastCarArch) {
          if (onFoot) trackEmitter.forgetPlayerCar();
          else trackEmitter.forgetPlayerFoot();
          if (currentCarArch !== trackLastCarArch) trackPlayerCarTag++;
          trackWasOnFoot = onFoot;
          trackLastCarArch = currentCarArch;
        }
        const playerCarOnGround = !onFoot && !boats?.aboard && !playerPhys.airborne && bareOk(car.position.x, car.position.z, Math.max(playerPhys.y, car.position.y));
        const playerFootOnGround = onFoot && !boats?.aboard && player.isGrounded && !playerSwimming && footBareOk(player.position.x, player.position.z, player.position.y);

        trackSnap.focusX = fx;
        trackSnap.focusZ = fz;
        trackSnap.wetness = Math.max(placeFor(currentMapId).ground.tracks?.damp ?? 0, weather.wetness);
        sterlingDecals?.setWetness(weather.wetness);
        trackSnap.snowRate = Math.max(weather.snowIntensity * 0.35, 0);
        if (playerCarOnGround) {
          trackPlayerCar.x = car.position.x; trackPlayerCar.z = car.position.z; trackPlayerCar.yaw = car.yaw;
          trackPlayerCar.slip = Math.min(1, Math.abs(lastDriveSteer) * 0.35);
          trackPlayerCar.tag = trackPlayerCarTag;
          trackWheels(trackPlayerCar, currentCarArch);
          trackSnap.playerCar = trackPlayerCar;
        } else {
          trackSnap.playerCar = null;
        }
        if (playerFootOnGround) {
          trackPlayerFoot.x = player.position.x; trackPlayerFoot.z = player.position.z;
          trackSnap.playerFoot = trackPlayerFoot;
        } else {
          trackSnap.playerFoot = null;
        }
        trackSnap.policeCount = polN;
        trackSnap.boatCount = boatN;
        trackSnap.trafficCount = trN;
        trackSnap.officerCount = offN;
        trackSnap.pedCount = pedN;
        trackEmitter.step(dt, reactGround, trackSnap);
      }
      crossing.update(paused ? 0 : dt);
      if (!paused && !ended) {
        powerGrid?.step(dt);
        const here = onFoot ? player.position : car.position;
        stepLightsOut(dt, here.x, here.z);
        // With the power out, somewhere a dog has something to say about it.
        if ((powerGrid?.isBlackout || lastPowerCutRadius > 0) && sky.night > 0.4 && (blackoutDogTimer -= dt) <= 0) {
          blackoutDogTimer = 11 + Math.random() * 14;
          const ang = Math.random() * Math.PI * 2;
          audio.kit.play('dog', { x: here.x + Math.sin(ang) * 32, z: here.z + Math.cos(ang) * 32, gain: 0.45 });
        }
        if (lightsOutFromUrl) {
          lightsOutFromUrl = false;
          startLightsOut();
        }
      }
      // 6.9.0: the effects layer this frame: the sky's light on its smoke, the wind the rain falls in, the rain on fires.
      curbsideFx.ease(pipeline.governor.enabled && pipeline.governor.level > 0, paused || ended ? 0 : dt);
      curbsideFx.frame(paused || ended ? 0 : dt, camera, sky.sunDir, sky.sunColor, sky.skyZenith, sky.night, ((localStorm?.sample.windX ?? 2.2) + (storm?.here.windX ?? 0)) * 0.5, ((localStorm?.sample.windZ ?? 0.8) + (storm?.here.windZ ?? 0)) * 0.5, weather.rainIntensity);
      // Update Curbside inexpensive visual flourishes (exhaust, footsteps, litter, casings, steam, motes, lens drops, ped shadows)
      if (!paused && !ended) {
        if (!onFoot) {
          flourishes.emitCarExhaust(
            curbsideFx, dt, playerPhys.x, car.position.y, playerPhys.z, playerPhys.heading,
            car.speed, lastDriveThrottle, sky.night, weather.rainIntensity, currentCarArch === 'sports',
          );
        } else {
          flourishes.emitFootstepFx(
            curbsideFx, dt, player.position.x, player.position.y, player.position.z,
            player.speed, weather.rainIntensity, weather.wetness,
          );
        }
      }
      pedShadowCount = 0;
      // Under the body that is seen: it may still be on its way into a car or out of one.
      if (playerBody && playerModel?.visible && (playerBody.cars.step !== 'none' || onFoot)) {
        const { x, z } = playerBody.character;
        shadeUnder(x, playerBody.cars.step !== 'none' ? citySurfaceHeight(x, z) : player.position.y, z, 1.08);
      } else if (onFoot && !firstPerson) shadeUnder(player.position.x, player.position.y, player.position.z, 1.08);
      const pedRange = pipeline.tier === 'phone' ? 52 : 85;
      for (let i = 0; i < walkers.length; i++) {
        const { x, z } = walkers[i], cp = crowd.pedestrians[i], dx = x - camera.position.x, dz = z - camera.position.z;
        if (!cp.dormant && dx * dx + dz * dz < pedRange * pedRange) shadeUnder(x, citySurfaceHeight(x, z), z, cp.mode === 'down' ? 1.35 : 0.96);
      }
      pedShadowScratch.length = pedShadowCount;
      flourishes.update({
        dt: paused || ended ? 0 : dt,
        time: simTime,
        camera,
        focusX: active.position.x,
        focusZ: active.position.z,
        carX: playerPhys.x,
        carZ: playerPhys.z,
        carSpeed: car.speed,
        windX: ((localStorm?.sample.windX ?? 2.2) + (storm?.here.windX ?? 0)) * 0.5,
        windZ: ((localStorm?.sample.windZ ?? 0.8) + (storm?.here.windZ ?? 0)) * 0.5,
        night: sky.night,
        rain: weather.rainIntensity,
        snow: weather.snowIntensity,
        firstPerson: firstPerson || hoodView,
        reduceMotion: settings.reduceMotion === true,
        sunDir: sky.sunDir,
        pedShadows: pedShadowScratch,
      });
      foliage?.update({
        dt: paused || ended ? 0 : dt, time: simTime, camera, pixels: pipeline.renderer.domElement.height, sunDir: sky.sunDir, sunColor: sky.sun.color,
        sunIntensity: sky.sun.intensity,
        night: sky.night,
        snow: weather.snowCover, wetness: weather.wetness, still: settings.reduceMotion === true,
        windX: (localStorm?.sample.windX ?? 2.2) + (storm?.here.windX ?? 0), windZ: (localStorm?.sample.windZ ?? 0.8) + (storm?.here.windZ ?? 0),
      });
      pipeline.render(dt, sky.sunDir);
      stopLift?.();
      restoreShot?.();
      renderedFrames++;
      speechOverlay.update(camera, barkSystem, crowd.pedestrians, drawnSurface, !inPreview() && !menuOpen && !parityModal.isOpen && !worldMap.open && !ended);
      threatScratch.length = 0;
      for (let i = 0; i < crowd.pedestrians.length; i++) {
        const cp = crowd.pedestrians[i];
        if (cp.mode === 'fight' || cp.mode === 'shoot') {
          threatScratch.push({ x: cp.x, z: cp.z, shooter: cp.mode === 'shoot' });
        }
      }
      for (let i = 0; i < policeForce.officers.length; i++) {
        const off = policeForce.officers[i];
        if (off.active && off.mode !== 'down' && wantedDirector.stars > 0) {
          threatScratch.push({ x: off.x, z: off.z, shooter: wantedDirector.stars >= 3 });
        }
      }
      threatIndicators.update(
        camera,
        threatScratch,
        active.position.x,
        active.position.z,
        window.innerWidth,
        window.innerHeight,
        !paused && !parityModal.isOpen && !worldMap.open && !ended && !frontDoor.inTitle,
        landAt,
      );
      profiler.recordFrame(emaMs);
      debugDiag.recordFrame(dt, emaMs);

      // Refresh A* GPS route & MinimapRadar (throttled to 20 Hz + offscreen cached roads!)
      routeTimer -= dt;
      if (routeTimer <= 0) {
        routeTimer = 0.35;
        routePoints = graph.findRoutePoints(active.position.x, active.position.z, objectivePos.x, objectivePos.z);
      }
      radarTimer -= dt;
      if (radarTimer <= 0) {
        radarTimer = 0.05;
        const blips: RadarBlip[] = [];
        for (let i = 0; i < traffic.agents.length; i++) {
          const a = traffic.agents[i];
          blips.push({
            x: a.x,
            z: a.z,
            color: a.isPolice ? '#60a5fa' : '#94a3b8',
            radius: a.isPolice ? 3.6 : 2.6,
          });
        }
        for (const b of boats?.fleet.boats ?? []) if (b !== boats!.aboard && b.alive) blips.push({ x: b.hull.position.x, z: b.hull.position.z, color: b.kind === 'police' ? '#60a5fa' : '#5eead4', radius: 2.8 });
        if (boats && (boats.aboard || playerSwimming)) for (const g of boats.goals()) blips.push({ x: g.at.x, z: g.at.z, color: g.color, radius: g.person ? 4 : 5.5, clamp: true });
        for (const m of placeMarkers()) {
          const away = Math.hypot(m.x - active.position.x, m.z - active.position.z);
          if (away > (m.kind === 'package' ? 110 : 210)) continue;
          const style = MARKERS[m.kind];
          blips.push({ x: m.x, z: m.z, color: markerColour(style.token), radius: m.kind === 'package' ? 7 : 8.5, glyph: style.glyph, shape: style.shape, pulse: m.kind === 'trouble' });
        }
        for (const pol of policeUnits) {
          if (!pol.group.visible) continue;
          const dismissed = policeForce.slots[pol.slotIndex]?.dismissed;
          blips.push({
            x: pol.pos.x,
            z: pol.pos.z,
            color: dismissed ? '#60a5fa' : (Math.sin(simTime * 18) > 0 ? '#60a5fa' : '#f87171'),
            radius: dismissed ? 3.6 : 5,
            clamp: !dismissed,
          });
        }
        for (const off of policeForce.officers) {
          if (!off.active || off.mode === 'down') continue;
          blips.push({
            x: off.x,
            z: off.z,
            color: Math.sin(simTime * 18) > 0 ? '#93c5fd' : '#fca5a5',
            radius: 2.5,
          });
        }
        if (policeForce.heli.active) {
          blips.push({
            x: policeForce.heli.x,
            z: policeForce.heli.z,
            color: Math.sin(simTime * 22) > 0 ? '#ffffff' : '#ef4444',
            radius: 4.4,
          });
        }
        radar.render({
          playerX: active.position.x,
          playerZ: active.position.z,
          playerYaw: active.yaw,
          route: routePoints,
          blips,
          objective: objectivePos,
          searchCircle: wantedDirector.searchCircle,
          simTime,
        });
      }

      if (worldMap.open) {
        worldMap.render({
          playerX: active.position.x,
          playerZ: active.position.z,
          playerYaw: active.yaw,
          route: routePoints,
          objective: objectivePos,
        });
      }

      // Animate circling city birds (lamp pools & shadows already synced before pipeline.render()!)
      let bi = 0;
      for (const b of ambientBirds) {
        const ang = simTime * b.speed + b.phase;
        const bx = b.cx + Math.cos(ang) * b.radius;
        const bz = b.cz + Math.sin(ang) * b.radius;
        const by = b.alt + Math.sin(simTime * 2.1 + b.phase) * 1.4 + events.startled(b.cx, b.cz) * 16;
        b.mesh.position.set(bx, by, bz);
        b.mesh.rotation.set(0, -ang + (b.speed > 0 ? 0 : Math.PI), Math.sin(simTime * 6.5 + b.phase) * 0.18);
        const bs = ambientBirdSlots[bi++];
        if (bs) {
          b.mesh.updateMatrix();
          bs.flock.setMatrixAt(bs.slot, b.mesh.matrix);
          bs.flock.instanceMatrix.needsUpdate = true;
        }
      }
      for (const fl of ambientFlocks) fl.computeBoundingSphere();

      hudTimer += dt;
      if (hudTimer > 0.14) {
        hudTimer = 0;
        if (engineTools) {
          const st = pipeline.stats;
          const fpsStr = `${(1000 / Math.max(1, emaMs)).toFixed(0)} fps`;
          miniFpsEl.textContent = `${fpsStr} · ${cred} cr`;
          statsEl.textContent = urlParams.has('fresneldev')
            ? `${fpsStr} · ${emaMs.toFixed(1)} ms · ${st.draws} draws · ${(st.triangles / 1000).toFixed(0)}k tris · ${city.buildingCount} bldgs · ${traffic.agents.length} cars${glbModelsLoaded ? ' · GLB' : ''}`
            : `${place.meta.name} · ${fpsStr}`;
        }
      }
    },
  });
  // The loop starts once the load-time prewarm is done (`prewarmCurbside`): no frame, no input, before that.
  // Automation / smoke hook: backend, tier, rendered frames, draws and triangles of the last frame.
  // (merged: the benchmark adds `__fresnel.bench`)
  Object.assign(((globalThis as { __fresnel?: Record<string, unknown> }).__fresnel ??= {}), {
    stats: () => ({ backend: pipeline.backendName, tier: pipeline.tier, frames: renderedFrames, ...pipeline.stats }),
    // For the sound check: voices playing and allowed, lines tested against walls so far, the loudest the road has been, the 3D switch.
    sound: () => ({ playing: audio.kit.space?.count ?? 0, voices: soundOptions.voices, loops: soundOptions.loops, lines: soundLines, road: loudestRoad, plain: audio.kit.space?.plain }),
    uniformUploadMerge,
  });

  // Support Curbside-compatible inspection URL params (`?look=X,Z&view=overhead&hour=15&rain=0|1`)
  {
    const lookParam = urlParams.get('look');
    if (lookParam) {
      const [lx, lz] = lookParam.split(',').map(Number);
      if (Number.isFinite(lx) && Number.isFinite(lz)) {
        car.position.set(lx, 0, lz);
        player.position.set(lx, 0, lz);
        playerPhys.x = lx;
        playerPhys.z = lz;
        curbsideCam.snapTo(lx, lz, 30);
      }
    }
    if (stormMode) {
      localStorm = new CurbsideStorm(urlParams, ['phone','low'].includes(pipeline.tier), stormMode === 'tornado', car.position);
      sky.setStormFront(localStorm.front);
      weatherBtn.hidden = true;
      camRig.yaw = car.yaw + Math.PI;
      camRig.snap();
    }
    if (urlParams.get('view') === 'overhead') {
      settings.cameraStyle = 'overhead';
      curbsideCam.angled = null;
      curbsideCam.snapTo(car.position.x, car.position.z, 32);
    } else if (urlParams.get('view') === 'tilt') {
      settings.cameraStyle = 'overhead';
      curbsideCam.angled = { pitch: 0.78, fov: 44 };
      curbsideCam.snapTo(car.position.x, car.position.z, 36);
    } else if (urlParams.get('view') === 'chase' || detail || stormMode || urlParams.get('afterhours')==='1') {
      setCameraMode('chase');
      if (localStorm) camRig.pitch = 0.12;
      else if (!inPreview() && !lookParam) {
        camRig.yaw = car.yaw + Math.PI;
        camRig.snap();
      }
      if (detail) {
        camRig.yaw = car.yaw + Math.PI - 0.21;
        camRig.pitch = 0.165;
        camRig.distance = 7.6;
      }
    }
    syncViewButton();
    if (urlParams.get('tier') === 'phone') {
      pipeline.setQuality('phone', tierLook('phone'));
    }
    // The load-sized pools at the starting tier (the same sizes a later switch to it gives).
    applyLoadSizes(pipeline.tier);
    if (bayWeather) {
      clock.set(bayWeather.hour);
      sky.hour = clock.hour;
      settings.dayCycle = false;
      curbsideWeather.mode = bayWeather.mode;
      curbsideWeather.cycle.restore({
        raining: bayWeather.rain > 0,
        rain: bayWeather.rain,
        wetness: bayWeather.wetness,
        target: bayWeather.rain,
        timer: 1e9,
        snowing: false,
        snow: 0,
        cover: 0,
      });
      curbsideWeather.drive(weather);
      weatherBtn.textContent = bayWeather.mode[0].toUpperCase() + bayWeather.mode.slice(1);
    } else {
      const hourParam = urlParams.get('hour') ?? (nightRun ? place.afterHours.hour : stormMode ? '15' : detail ? '16.5' : null);
      if (hourParam !== null && Number.isFinite(Number(hourParam))) {
        clock.set(Number(hourParam));
        sky.hour = clock.hour;
        settings.dayCycle = false;
      }
      const rainParam = urlParams.get('rain');
      const rainMode: CurbsideWeatherMode | null = rainParam === '0' || rainParam === 'off' ? 'clear' : rainParam === '1' || rainParam === 'on' ? 'rain' : rainParam === 'snow' || rainParam === 'storm' ? rainParam : null;
      if (rainParam === 'front' && storm) curbsideWeather.passFront();
      if (rainMode && !localStorm) {
        curbsideWeather.force(rainMode, true);
        weatherBtn.textContent = rainMode[0].toUpperCase() + rainMode.slice(1);
      }
    }
  }

  const crowdSurgeModels: ReturnType<typeof characterBodies.create>[] = [];
  Object.assign(window, {
    curbsideDemo: {
      get foliage() { return foliage; },
      get flares() { return curbsideFx.flares; },
      decals: () => sterlingDecals?.stats() ?? null,
      lift, waterQuery,
      scene, camera, pipeline, sky, city, cityNeon, graph, collision, traffic, crowd, particles, weather, car, player, radar, debugDiag,
      setRoadShimmer: (on: boolean) => { islandEnv.roadShimmerOn.value = on ? 1 : 0; },
      setBeamRain: (on: boolean) => { beamRainLiveOn = on; },
      controls,
      // 6.10.1: per-step times of the last tier change, and the change itself (await it).
      tierStepMs, applyTier,
      get detail() { return { enabled: detail, canopy: canopyWind?.stats ?? null, finishes, materialSize: finishes ? materialSize : 0, coachwork, fracture: fracture?.ready, fragments: fracture?.count, damage: fronts?.damage, fronts: fronts?.counts }; },
      get blastAge() { return blastAt < 0 ? -1 : simTime - blastAt; },
      previewImpact: () => streetDamage.previewWall(camera, car.position.x, car.position.z),
      // Phase 6: the weather cycle and the world effects (steam, water bodies).
      curbsideWeather, storm, phase6, curbsideSea, causeways, boats, seaField,
      /** The player is on the way into a boat or out of one. */
      get climbing() { return boarding?.busy ?? false; },
      sky3d: () => sky3d.stats(),
      skyMeshVisible: () => islandSky.mesh.visible,
      ...(localStorm ? { localWeather: {
        sample: localStorm.sample,
        seek: (seconds: number) => {
          const pos = onFoot ? player.position : car.position;
          localStorm!.seek(seconds);
          localStorm!.step(0, pos.x, pos.z);
        },
        get grip() { return groundUnder(playerPhys, currentCarArch)?.grip ?? 1; },
      } } : {}),
      get weathering() { return surfaceFilm?.state; },
      get driving() { return { mode: driver.mode, steering: driver.steer, stick: pad.layer.dataset.driveStick }; },
      get sportDrive() { return sportDrive ? { snapshot: sportDrive.snapshot, animatedWheels: !!sportWheels, dent: sportWheels?.snapshot ?? null, vehicle: currentCarArch } : null; },
      get pacing() { return pacing.stats; },
      get mobileBudget() { return phoneWeather?.stats ?? null; },
      get phoneWeatherBudget() { return phoneWeather?.current ?? null; },
      ...(roadmapWeather ? { roadmapWeather: { get snapshot() { return lastRoadmapSnap; }, controller: roadmapWeather } } : {}),
      ...(bayWeather ? {
        bayWeather: {
          enabled: bayWeather.enabled,
          front: Boolean(stormFront),
          requested: { hour: bayWeather.hour, rain: bayWeather.rain, wetness: bayWeather.wetness, mode: bayWeather.mode, wetGrip: bayWeather.wetGrip, ground: bayWeather.ground },
          get elapsed() { return stormFront ? stormFront.elapsed : 0; },
          get phase() { return stormFront ? stormFront.current.phase : 0; },
          get mode() { return activeBayWeather?.mode ?? bayWeather.mode; },
          get hour() { return sky.hour; },
          get rain() { return curbsideWeather.rain; },
          get wetness() { return curbsideWeather.wetness; },
          get sunIntensity() { return sky.sunIntensity; },
          get hemiIntensity() { return sky.hemiIntensity; },
          get shadowIntensity() { return sky.sun.shadow.intensity; },
          get grip() { return groundUnder(playerPhys, currentCarArch)?.grip ?? 1; },
        },
      } : {}),
      // Downtown's searchlights and the midnight fireworks (`worldFx.ts`).
      searchlights, fireworks, parkSpray, flyovers,
      // v6.4.0: the cars' bodies, ribbons and lights, and the player's engine audio.
      carFx,
      // v6.6.0: knocked furniture, snapped poles, wall breaches.
      streetDamage,
      // v6.5.0: the clock and the world's analytic night light (lamp table, light bars, blasts, windows, mist).
      clock,
      worldLight,
      blastFlashes,
      carAudio,
      audio,
      radio: radioAudio,
      citySounds,
      // v6.1.0: the player's car's sim, the ramps, the nitro tank and the stunt tracker.
      playerPhys,
      ramps: curbsideRamps,
      rampMesh,
      nitro,
      stunts,
      pad,
      touchTune,
      policeForce,
      policeUnits,
      officerVisuals,
      crew,
      carExits,
      nearPeople,
      walkers,
      /** Officers are posed when they are drawn, with everybody else. */
      peopleInFrame: true,
      characterBodies,
      pedModels,
      citizenRoster,
      citizenMemory,
      townNews,
      barkSystem,
      speechOverlay,
      gangDirector,
      livingCity,
      dogPack,
      seagullFlock,
      wildlife,
      events,
      parityModal,
      openNearestCitizenTalk,
      heliGroup,
      wantedDirector,
      curbsideBustMeter,
      curbsideAssetsReady,
      applyPlayerCarModel,
      applyPlayerAvatar,
      // v6.2.0: put the player in any archetype (a scooter, a quad, a snowmobile); the loose ground; the bike's state.
      applyArchetypeVehicle,
      curbsideGround,
      groundUnder,
      get playerTipped() { return playerTipped; },
      get playerLean() { return playerLean; },
      setMenuOpen,
      setAutoDemo,
      setCameraStyle: (style: 'chase' | 'overhead') => { setCameraMode(style); },
      /** v6.6.2 test hooks (benchmark, probes): any view, and a first-person look direction (rad; yaw as `GameCameraRig`). */
      setCameraMode,
      camRig,
      setLook: (yaw: number, pitch: number) => {
        camRig.yaw = yaw;
        camRig.pitch = pitch;
        fpLookState.idle = 0;
      },
      /** v6.6.2 (benchmark): rockets on the `n` nearest cars (they burn, blow up and set off their neighbours). */
      volumeStats: () => curbsideFx.volumeStats(),
      blastNearestCars: (n: number) => {
        const at = onFoot ? player.position : car.position;
        const near = traffic.agents
          .filter((a) => !a.away && !a.wrecked && Math.hypot(a.x - at.x, a.z - at.z) > 7)
          .sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))
          .slice(0, n);
        for (const a of near) vehicleBlast('rocket', a.x, a.z, true, null);
        return near.length;
      },
      /** v6.6.2 (benchmark): the outer road node nearest the spawn's closest map edge, looking out over it. */
      mapEdge: (() => {
        const b = city.bounds;
        const sp = cityData.places.spawn ?? { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
        const sides = [
          { d: sp.x - b.minX, dx: -1, dz: 0 },
          { d: b.maxX - sp.x, dx: 1, dz: 0 },
          { d: sp.z - b.minZ, dx: 0, dz: -1 },
          { d: b.maxZ - sp.z, dx: 0, dz: 1 },
        ].sort((p, q) => p.d - q.d)[0];
        let best = graph.nodes[0];
        let bestScore = -Infinity;
        for (const nd of graph.nodes) {
          const score = nd.x * sides.dx + nd.z * sides.dz - 0.25 * Math.hypot(nd.x - sp.x, nd.z - sp.z);
          if (score > bestScore) {
            bestScore = score;
            best = nd;
          }
        }
        // GameCameraRig looks along (−sin yaw, −cos yaw).
        return { x: best.x, z: best.z, yaw: Math.atan2(-sides.dx, -sides.dz) };
      })(),
      teleport: (x: number, z: number, heading?: number) => {
        ashore();
        car.position.set(x, 0, z);
        car.speed = 0;
        car.velY = 0;
        car.grounded = true;
        if (heading !== undefined) car.yaw = heading;
        player.position.set(x, 0, z);
        car.resetInterpolation();
        player.resetInterpolation();
        // Settled on the ground: no flight, ramp or jump in progress.
        resetCarMotion(playerPhys);
        stunts.cancel();
        playerPhys.x = x;
        playerPhys.z = z;
        if (heading !== undefined) playerPhys.heading = heading;
        curbsideCam.snapTo(x, z);
      },
      setTime: (h: number) => {
        clock.set(h);
        sky.hour = clock.hour;
        timeBtn.textContent = h >= 20 || h < 6 ? 'Night Neon' : h >= 16 ? 'Sunset' : 'Day';
      },
      setWeather: (m: CurbsideWeatherMode) => {
        curbsideWeather.force(m, true);
        weatherBtn.textContent = m[0].toUpperCase() + m.slice(1);
      },
      setHeat: (h: number) => {
        const pos = onFoot ? player.position : car.position;
        wantedDirector.setHeatDirect(h, pos.x, pos.z);
        heat = wantedDirector.heat;
        syncScoreHud();
      },
      toggleOnFoot,
      triggerEndRun,
      /** 6.7.2 test hooks: BUSTED as the bust meter does it, a respawn (the perk pick), the life cycle, the car. */
      startArrest,
      respawnRun,
      life,
      get carPosition() { return { x: car.position.x, z: car.position.z }; },
      /** v6.2.1: the player's health and armour (`PlayerHealth`). */
      playerHealth,
      nightRun,
      get carHealth() { return ownCar.health; },
      /** v6.3.0: the player's car's damage state (fire, wreck, burst tyres). */
      get carDamage() { return ownCar; },
      /** v6.3.0: the damage pipeline (blasts, fires, stingers, effects) and its debris. */
      carDamagePipeline: carDamage,
      carDebris,
      gatherDamageCars,
      vehicleBlast,
      startRace,
      streetRace,
      get marker() { return { x: objectivePos.x, z: objectivePos.z }; },
      worldMap,
      frontDoor,
      titleCamera,
      frontDoorSettingsSheet,
      progressHud,
      shopSheet,
      statsSheet,
      resultsCard,
      talkPanel,
      wantedHud,
      scoreHud,
      applyCurbsideSettingsPatch,
      weapons,
      cycleWeapon,
      selectWeaponSlot,
      triggerDetonateOrHorn,
      honkCarHorn,
      fireOnce: () => { fireQueued = true; },
      jumpOnce: () => { jumpQueued = true; },
      /**
       * v6.6.1 test hook: run the fixed-step sim for `seconds` without drawing (headless probes: SwiftShader draws a
       * frame in seconds, so play itself crawls there). `loop.stop()` / `loop.start()` hold the drawn frames meanwhile.
       */
      loop,
      knockdown,
      // 6.9.0: the pedestrians' ragdolls (budget, use, CPU time) and the effects layer.
      pedRagdolls,
      lightsOut,
      powerGrid,
      headlights,
      waterAt: (x: number, z: number) => visualParity.waterAt?.(x, z, 0) ?? false,
      groundAt: (x: number, z: number) => citySurfaceHeight(x, z),
      crewVan,
      get curbsideFx() { return curbsideFx; },
      rageDoor,
      get ended() { return ended; },
      get storySave() { return storySave; },
      flushStorySave: () => flushStorySave(),
      /** What this place holds of what every place shares of the save (`travel-probe.mjs`: the next must hold the same). */
      get progress() {
        return {
          cash, day: citizenRoster.day, stamps: [...stampsSet].sort(), exportList: exportList.map((e) => e.id),
          upgrades: [...ownedUpgrades].sort(), taxi: save.data.taxiCompleted, chaosMedal: save.data.chaosMedal, bestCred: save.data.bestCred,
          perks: save.data.perks, settings: { ...settings }, maxHealth: playerHealth.maxHealth,
        };
      },
      /** A bit of everything the save holds, as play earns it. */
      earnSome: () => {
        earnCash(1234);
        const stamp = STAMPS.find((x) => !stampsSet.has(x.id));
        if (stamp) awardStamp(stamp.id);
        const d = save.data;
        save.save({ day: ++citizenRoster.day, taxiCompleted: d.taxiCompleted + 1, chaosMedal: true, exportSeed: d.exportSeed + 1, bestCred: d.bestCred + 77 });
        exportList = generateExportList(d.exportSeed + 1);
        ownedUpgrades.add('armour');
        playerHealth.maxHealth = playerMaxHealth();
        applyCurbsideSettingsPatch({ musicVol: settings.musicVol > 0.3 ? 0.21 : 0.33, lookSensitivity: (settings.lookSensitivity ?? 1) === 1 ? 1.3 : 1 });
      },
      triggerWasted: () => playerHealth.hurt(playerHealth.maxHealth + 1000),
      triggerBusted: () => startArrest(),
      grantCred: (amount: number) => {
        storySave.cred.total += Math.max(0, Math.floor(amount));
        flushStorySave();
        return levelFor(storySave.cred.total);
      },
      openPerkOffer: () => openPerkOffer(),
      startColdOpen: () => { startColdOpenSequence(); return { phase: coldOpen.phase, plan: coldOpenPlan }; },
      getColdOpenState: () => ({ phase: coldOpen.phase, elapsed: coldOpen.elapsed, crashed: coldOpenCrashed, opening: storySave.opening, activeJob: missionEngine.getSnapshot()?.job.id ?? null }),
      enterColdOpenGetaway: () => {
        if (onFoot) toggleOnFoot();
        coldOpenEntered = true;
        const co = coldOpen.step(0.05, true, true);
        if (co.grantHeatStars > 0) {
          wantedDirector.setHeatDirect(co.grantHeatStars, car.position.x, car.position.z);
          heat = wantedDirector.heat;
          syncScoreHud();
        }
        if (co.markOpeningDone) {
          storySave.opening = true;
          flushStorySave();
        }
        return { phase: coldOpen.phase, heat: wantedDirector.stars, opening: storySave.opening };
      },
      triggerPayphoneJob: (jobId?: string) => openPayphoneBriefing(jobId),
      getActiveJob: () => missionEngine.getSnapshot(),
      waterState: () => ({
        swimming: playerSwimming,
        wading: playerWading,
        carSinking: Boolean(playerSinking?.sinking(playerSinkBody)),
        carSinkDepth: playerSinking?.depth(playerSinkBody) ?? 0,
        playerY: player.position.y,
        carY: car.position.y,
        barriers: visualParity.barrierSolids.length,
      }),
      warpTo,
      simulateCrossingWanted,
      completeActiveJob: () => {
        const snap = missionEngine.getSnapshot();
        if (!snap) return false;
        const doneJob = snap.job;
        missionEngine.activeJob = null;
        missionEngine.passedIds.add(doneJob.id);
        if (!storySave.missions.includes(doneJob.id)) storySave.missions.push(doneJob.id);
        if (doneJob.id === CITY_SIDE_MODES_AFTER && !storySave.unlocks.includes(CURBSIDE_SIDE_MODES_UNLOCK)) {
          storySave.unlocks.push(CURBSIDE_SIDE_MODES_UNLOCK);
        }
        earnCash(doneJob.reward, `job done: ${sentence(doneJob.title)}`);
        flushStorySave();
        const outroLines = doneJob.outro && doneJob.outro.length > 0
          ? doneJob.outro
          : [{ who: 'VEX', text: 'Clean work. Wire just hit your account.' }];
        frontDoor.openPanel(dialogueCard);
        dialogueCard.show(
          'MISSION PASSED',
          doneJob.title,
          outroLines,
          `+$${doneJob.reward.toLocaleString()}`,
          'CONTINUE',
          controls.lastDevice !== 'touch',
          () => frontDoor.closePanel(dialogueCard),
        );
        return true;
      },
      fastForward: (seconds: number) => {
        const fixed = (loop as unknown as { onFixedUpdate: (dt: number) => void }).onFixedUpdate;
        for (let i = 0, n = Math.round(seconds * 60); i < n; i++) fixed(1 / 60);
      },
      triggerRagdoll: () => { lastSnap.ragdollPressed = true; },
      get glbModelsLoaded() { return glbModelsLoaded; },
      get onFoot() { return onFoot; },
      get playerBody() { return playerBody; },
      /** Test hook: where the player and their car are, and the player's state. */
      get pose() {
        return {
          onFoot, ended, ragdoll: player.ragdoll, visible: player.group.visible,
          player: { x: player.position.x, z: player.position.z }, car: { x: car.position.x, z: car.position.z }, phys: { x: playerPhys.x, z: playerPhys.z },
        };
      },
      spawn: { x: cityData.places.spawn?.x ?? 0, z: cityData.places.spawn?.z ?? 0 },
      /**
       * v6.5.1 test hook (benchmark): `n` extra people of the first crowd body around the player, so that body's batch
       * grows past its start capacity mid-play (the 6.4.0 high-tier crash path, with motion blur latched).
       * Returns how many surge people there are; `clearCrowdSurge()` removes them.
       */
      crowdSurge: (n = 48) => {
        const kind = CURBSIDE_CHARACTER_BODIES.bodies[0];
        const at = onFoot ? player.position : car.position;
        for (let i = 0; i < n; i++) {
          const m = characterBodies.create(kind, randomCrowdOutfit(kind, Math.random));
          const a = (i / n) * Math.PI * 2;
          const rad = 2.5 + (i % 4) * 1.2;
          m.root.position.set(at.x + Math.cos(a) * rad, 0, at.z + Math.sin(a) * rad);
          scene.add(m.root);
          crowdSurgeModels.push(m);
        }
        return crowdSurgeModels.length;
      },
      clearCrowdSurge: () => {
        for (const m of crowdSurgeModels.splice(0)) m.dispose();
      },
    },
  });

  /**
   * 6.10.1: the original's crossing between maps (`crossingRuntime.ts`): to a bridge's (or the pass road's) end, the
   * sea mist thickens, LEAVING <here> / <there>, and the page reloads into the other map, arriving on its own bridge.
   */
  const crossingStores = handoffStores();
  await rest('the loop');
  const stretchColour = new THREE.Color();
  const placeTitle = new PlaceTitle(hudSlot('nav'));
  /** Police cars where the sim has them, seen. */
  function showPursuit(): void {
    for (let u = 0; u < policeUnits.length; u++) {
      const sl = policeForce.slots[u];
      if (!sl.inDuty) continue;
      policeUnits[u].active = true;
      policeUnits[u].group.visible = true;
      policeUnits[u].group.position.set(sl.phys.x, sl.phys.y, sl.phys.z);
      policeUnits[u].group.rotation.y = sl.phys.heading;
      syncPoliceUnitVisualModel(policeUnits[u], sl.archetype, sl.paintHex);
    }
  }
  /** The car and the walker where the sim has them, with no easing from where they were. */
  function settlePlayer(): void {
    if (!onFoot) {
      car.position.set(playerPhys.x, playerPhys.y, playerPhys.z);
      car.yaw = playerPhys.heading;
      car.speed = forwardSpeed(playerPhys);
      player.position.set(playerPhys.x, 0, playerPhys.z);
    }
    car.resetInterpolation();
    player.resetInterpolation();
  }
  /** Play goes on (dx, dz) further along a road that repeats itself: the player, the cars round them, the camera. */
  function movePlay({ dx, dz }: { dx: number; dz: number }): void {
    const p = onFoot ? player.position : playerPhys;
    const { x, z } = p;
    moveTraffic(traffic, x, z, dx, dz);
    for (const sl of policeForce.slots) {
      if (!sl.inDuty) continue;
      sl.phys.x += dx;
      sl.phys.z += dz;
    }
    playerPhys.x += dx;
    playerPhys.z += dz;
    if (onFoot) {
      player.position.x += dx;
      player.position.z += dz;
      car.position.x += dx;
      car.position.z += dz;
    }
    settlePlayer();
    showPursuit();
    curbsideCam.carryOn(curbsideCam.carry(), dx, dz);
    camRig.carryOn(camRig, dx, dz);
    stunts.cancel();
  }
  /** The player at (x, z), on foot or in the car, going `speed` m/s that way, and the map's view with them. */
  function placePlayer(x: number, z: number, heading: number, speed: number): void {
    if (onFoot) {
      player.position.set(x, 0, z);
      player.yaw = heading;
      player.speed = speed;
      player.resetInterpolation();
    } else {
      resetCarMotion(playerPhys);
      playerPhys.x = x;
      playerPhys.z = z;
      playerPhys.heading = heading;
      playerPhys.vx = Math.sin(heading) * speed;
      playerPhys.vz = Math.cos(heading) * speed;
      car.position.set(x, 0, z);
      car.yaw = heading;
      car.speed = speed;
      car.resetInterpolation();
      player.position.set(x, 0, z);
      player.resetInterpolation();
      stunts.cancel();
    }
    curbsideCam.snapTo(x, z);
  }
  const leaving = (): Arrival => ({ from: currentMapId, hour: clock.hour, weather: curbsideWeather.save() });
  function setHourAndWeather(hour: number, weather: Arrival['weather']): void {
    clock.set(hour);
    sky.hour = clock.hour;
    // (Midnight wasn't passed.)
    midnight.set(clock.hour);
    if (!stormMode) curbsideWeather.restore(weather);
  }
  function standAt(arrival: Arrival | null): (keepEnvironment?: boolean) => void {
    const scale = loop.timeScale;
    loop.timeScale = 0;
    const at = arrival && gateOf(crossing.roads, arrival.from as CurbsideMapId, COME_IN_AT);
    const was = leaving();
    const { x, z, heading } = onFoot ? { x: player.position.x, z: player.position.z, heading: player.yaw } : playerPhys;
    const stand = (px: number, pz: number, h: number): void => {
      placePlayer(px, pz, h, 0);
      camRig.yaw = h + Math.PI;
      camRig.snap();
    };
    if (at) {
      stand(at.x, at.z, Math.atan2(at.dx, at.dz));
      crossing.goOn(arrival!.from as CurbsideMapId);
      setHourAndWeather(arrival!.hour, arrival!.weather);
    }
    return (keepEnvironment = false) => {
      if (at) {
        stand(x, z, heading);
        if (!keepEnvironment) setHourAndWeather(was.hour, was.weather);
      }
      loop.timeScale = scale;
    };
  }
  function store(): void {
    // (The clock may have passed midnight since the last step.)
    countDay();
    if (lightsOut?.active) {
      lightsOut.cleanup('mapChange');
      // (Some materials come along to the next place.)
      blackout.apply(sky.night);
    }
    flushStorySave();
    events.remember();
  }
  function carryTo(to: string, dx: number, dz: number): TravelCarry {
    store();
    const p = onFoot ? player.position : playerPhys;
    const cars = traffic.agents.filter((a) => !a.away && !a.parked && !a.wrecked)
      .map((a) => ({ archetype: a.archetype, paint: a.paintHex, x: a.x, z: a.z, yaw: a.yaw, speed: a.speed, emergency: a.emergency }));
    return {
      dx, dz,
      handoff: { ...crossing.snapshot()!, to },
      x: p.x + dx,
      z: p.z + dz,
      heading: onFoot ? player.yaw : playerPhys.heading,
      motion: onFoot ? null : plain(playerPhys, ['x', 'z', 'maxSpeed']),
      damage: onFoot ? null : plain(ownCar),
      wear: ownWear,
      film: surfaceFilm ? plain(surfaceFilm.state) : null,
      wanted: { numbers: plain(wantedDirector), state: wantedDirector.state },
      weather: curbsideWeather.save(),
      overhead: curbsideCam.carry(),
      chase: camRig,
      view: firstPerson ? 'firstPerson' : settings.cameraStyle === 'overhead' ? 'overhead' : 'chase',
      arms: weapons.carry(),
      settings: { ...settings },
      traffic: moved(cars, p.x, p.z, dx, dz, CARRIED_CARS),
      police: moved(policeForce.pursuing(), p.x, p.z, dx, dz),
      pacing: pacing.carry(),
    };
  }
  function takeUpSave(carried?: CurbsideSettings): void {
    waiting = false;
    // Both stores from storage again, then everything made of them when this place was.
    save.load();
    Object.assign(storySave, loadCurbsideSave(profile, currentMapId));
    const perks = Object.fromEntries(STORY_PERKS.map((p) => [p.id, rankOf(storySave.cred, p.id)])) as Record<ParityPerkId, number>;
    const now = save.save({ ...progressFor(storySave, save.data), perks });
    cash = now.cash;
    const holds = <T>(set: Set<T>, list: readonly T[]): void => {
      set.clear();
      for (const x of list) set.add(x);
    };
    holds(missionEngine.passedIds, now.passedJobs);
    holds(frenzyEngine.passedIds, now.passedFrenzies);
    holds(ownedUpgrades, now.ownedUpgrades);
    holds(exportsDoneSet, now.exportsDone);
    holds(stampsSet, now.stamps);
    holds(foundPkgSet, now.foundPackages);
    exportList = generateExportList(now.exportSeed);
    citizenRoster.day = Math.max(0, Math.floor(now.day));
    citizenMemory.restore(storySave.town);
    gangDirector.restoreRespect(now.gangRespect);
    haptics.enabled = frontDoorSettingsStore.reread().haptics;
    applyCurbsideSettingsPatch(carried ?? savedSettings());
    startPlayerLife();
    events.recall();
    boarding?.stop();
    boats?.resume(storySave.boats);
    progressHud?.setCash(cash, 0);
    syncScoreHud();
  }
  function carryOn(c: TravelCarry): void {
    const h = c.handoff;
    if (h.car) {
      if (onFoot) toggleOnFoot();
      applyArchetypeVehicle(h.car.archetype as VehicleArchetype, h.car.paint);
      ownCar.maxHealth = h.car.maxHealth;
      resetCarMotion(playerPhys);
      if (c.motion) restorePlain(playerPhys, c.motion);
      if (c.damage) restorePlain(ownCar, c.damage);
      ownWear = c.wear;
      if (c.film && surfaceFilm) restorePlain(surfaceFilm.state, c.film);
      playerPhys.x = c.x;
      playerPhys.z = c.z;
      playerPhys.heading = c.heading;
    } else {
      if (!onFoot) toggleOnFoot();
      player.position.set(c.x, 0, c.z);
      player.yaw = c.heading;
      player.speed = h.footSpeed;
      // The car stays behind, on the far side: this place's own waits where it always does.
    }
    settlePlayer();
    playerHealth.health = Math.min(playerHealth.maxHealth, h.health);
    playerHealth.armour = h.armour;
    nitro.charge = h.nitro;
    setHourAndWeather(h.hour, c.weather);
    if (c.pacing) {
      pacing.carryOn(c.pacing);
      pipeline.syncPhoneResolution(pacing.resolution);
    }
    weapons.carryOn(c.arms);
    restorePlain(wantedDirector, c.wanted.numbers);
    wantedDirector.state = c.wanted.state as typeof wantedDirector.state;
    wantedDirector.updateSearchCircle(c.x, c.z);
    heat = wantedDirector.heat;
    policeForce.bringPursuit(c.police, { x: c.x, z: c.z, heading: c.heading });
    showPursuit();
    traffic.arrive(c.traffic, c.x, c.z, CARRY_WITHIN);
    setCameraMode(c.view);
    curbsideCam.setDrivingMode(!onFoot);
    curbsideCam.carryOn(c.overhead, c.dx, c.dz);
    camRig.carryOn(c.chase, c.dx, c.dz);
    firstFrame = true;
    controls.setDriving(!onFoot);
    syncControlsUi();
    syncScoreHud();
    crossing.goOn(h.from);
    // The place's name is news enough: not its first district's as well.
    const district = city.getDistrictAt(c.x, c.z);
    lastDistrictId = district.id;
    districtLbl.textContent = district.name;
    const here = custom ? undefined : atlasPlace(currentMapId);
    placeTitle.show(here?.name ?? custom?.name ?? currentMapMeta.name, sky.hour, here?.colour);
  }
  await rest('the place title');
  const crossing = createCrossing(cityData, currentMapId, {
    name: (w) => CURBSIDE_MAPS[w as CurbsideMapId]?.name ?? w.toUpperCase(),
    player: (out) => {
      out.driving = !onFoot;
      out.x = onFoot ? player.position.x : playerPhys.x;
      out.z = onFoot ? player.position.z : playerPhys.z;
      out.heading = onFoot ? player.yaw : playerPhys.heading;
      out.speed = onFoot ? player.speed : forwardSpeed(playerPhys);
      return out;
    },
    carry: () => ({
      car: { archetype: currentCarArch, paint: currentCarHex, health: ownCar.health, maxHealth: ownCar.maxHealth, burning: ownCar.burning, speed: forwardSpeed(playerPhys) },
      health: playerHealth.health,
      armour: playerHealth.armour,
      stars: wantedDirector.stars,
      nitro: nitro.charge,
      hour: clock.hour,
      weather: weather.mode,
    }),
    night: () => sky.night,
    playing: () => !paused && !ended && !observeMode && !parityModal.isOpen && !worldMap.open && playerHealth.alive && !life.inCustody,
    busy: () => lightsOut?.active === true || !!missionEngine.getSnapshot() || !!frenzyEngine.active || chaosRun.active || sideJobs.taxiActive || sideJobs.serviceRole !== 'none' || streetRace.active,
    place: placePlayer,
    takeCar: (c) => {
      if (!c) {
        if (!onFoot) toggleOnFoot();
        return;
      }
      applyArchetypeVehicle(c.archetype as VehicleArchetype, c.paint);
      ownCar.maxHealth = c.maxHealth;
      ownCar.health = c.health;
      ownCar.burning = c.burning;
    },
    restore: (h, stars) => {
      playerHealth.health = Math.min(playerHealth.health, h.health);
      playerHealth.armour = h.armour;
      nitro.charge = h.nitro;
      clock.set(h.hour);
      sky.hour = clock.hour;
      weather.setMode(h.weather, true);
      if (stars > 0) {
        const at = onFoot ? player.position : car.position;
        const hd = onFoot ? player.yaw : playerPhys.heading;
        wantedDirector.setHeatDirect(stars, at.x, at.z);
        heat = wantedDirector.heat;
        policeForce.spawnCrossingPursuit(at.x, at.z, hd, stars);
        for (let u = 0; u < policeUnits.length; u++) {
          const sl = policeForce.slots[u];
          if (!sl.inDuty) continue;
          policeUnits[u].active = true;
          policeUnits[u].group.visible = true;
          policeUnits[u].group.position.set(sl.phys.x, sl.phys.y, sl.phys.z);
          policeUnits[u].group.rotation.y = sl.phys.heading;
        }
        syncScoreHud();
      }
    },
    move: (dx, dz) => { const { x, z } = onFoot ? player.position : playerPhys; moveAhead = { dx, dz, x, z }; },
    chase: () => firstPerson || settings.cameraStyle !== 'overhead',
    road: host.road,
    leave: (to) => {
      // The next map reads `curbside.player` / `curbside.save*`: the wallet, unlocks and packages must be there first
      // (no reload since 6.18.0, so `pagehide` doesn't write them).
      flushStorySave();
      // 6.18.0: the next map boots in this page behind the mist's card (no reload, so no title screen; the renderer,
      // its GPU device and what's compiled carry over).
      host.switchMap(to, 'crossing');
    },
    notice: (text) => showToast(text),
    stores: crossingStores,
  });
  (window as unknown as { curbsideDemo: Record<string, unknown> }).curbsideDemo.crossing = crossing;
  // Arriving over the bridge: on the far road once the car models are in (before the warm-up, which compiles the car).
  const known = (a: string): boolean => a in VEHICLE_SPECS;
  const crossed = waitingHandoff(currentMapId, crossingStores, known);
  const arrival = crossed ?? playToTakeUp(currentMapId, crossingStores, known);
  if (crossed) forgetPlay(crossingStores);
  let arrivalDone = !arrival;
  /** The title is still to come, so there is no play to keep yet. Whoever arrives goes straight on playing instead. */
  let titleAhead = !skipFrontDoor;
  if (arrival) void curbsideAssetsReady.then(() => {
    arrivalDone = true;
    if (crossing.arrive(arrival)) titleAhead = false;
    if (crossed) return;
    showToast('Your device closed the game to free memory. You are back where you were');
    debugDiag.session?.event('page', 'closed by the device; play taken up again');
  });
  // 6.14.1: the GPU lost (or a frame threw): stop, and reload once into this map with play kept (`gpuRecovery.ts`).
  const kept = {
    stores: crossingStores,
    // Lost at the title, or on the way to it: that is where to go back to.
    snapshot: () => (!arrivalDone ? arrival : titleAhead || frontDoor.inTitle ? null : crossing.snapshot()),
    save: () => flushStorySave(),
  };
  onGpuLost = (why) => (moments.lost(why), host.picture.lost(), recoverFromGpuLoss(why, {
    loop, pipeline, ...kept,
    cover: () => (document.querySelectorAll('.curbside-fatal').forEach((e) => e.remove()), loader.show('renderer')),
    reload: () => location.reload(),
    giveUp: (w) => {
      document.querySelectorAll('.curbside-fatal').forEach((e) => e.remove());
      flushStorySave();
      showGpuLost(document, w, () => {
        keepPlay(kept, Date.now());
        location.reload();
      }, () => {
        keepPlay(kept, Date.now());
        const url = new URL(location.href);
        url.searchParams.set('tier', 'phone');
        url.searchParams.set('backend', 'webgl');
        location.replace(url);
      });
    },
  }));
  if (pipeline.failed) onGpuLost(pipeline.failed);
  // To the background in play (a call, another app, the lock screen): play waits at the pause menu, where coming back
  // used to drop the player straight into moving traffic. So does a countdown back into play (`openPause` stops it). A
  // card already open waits by itself.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || autoDemo || ended || parityModal.isOpen) return;
    if (urlParams.has('smoke') || urlParams.has('bench') || dialogueCard.isOpen || crossing.busy) return;
    frontDoor.openPause();
  });
  // A page restored from the back/forward cache after it let its GPU go (a crossing, then Back) starts afresh.
  window.addEventListener('pageshow', (e) => e.persisted && !pipeline.renderer.domElement.isConnected && location.reload());

  /**
   * Compile every pipeline play can need before play needs it (a pipeline compiled mid-game is a multi-second freeze
   * on iPhone WebGPU): once the GLB assets are in, render the whole scene once through the real post chain with every
   * pooled / hidden object visible (police cruisers, helicopter, FX pools, rain / snow, weapons, riders …) and the
   * runtime effects this tier allows (speed motion blur) latched in. Again after a tier change.
   */
  let curbsidePrewarmed: Promise<void> | null = null;
  /** The first boot's timings are logged here; a map switch's by the host, with what it took up from the last map. */
  const bootDone = (t: BootTimer): void => void (host.timer ? undefined : t.finish());
  let weaponsPrewarm: THREE.Group | null = null;
  let firstPrewarm = true;
  /** This place is being left ({@link CurbsideSession.halt}). */
  let halted = false;
  // The page itself ended by the phone, without a word to it: play goes on from the last few seconds (`playKept.ts`).
  if (endsPages(detectDevice()) && !autoDemo && !urlParams.has('smoke') && !urlParams.has('bench')) host.whenLive(() => keepPlayWhileOpen({ stores: crossingStores, snapshot: kept.snapshot, quiet: () => halted || crossing.left }));
  /** How much of a warm-up is over once its shaders are built, and only their compiles are waited for. */
  const BUILT = 0.8;
  /** The prewarm in flight: a re-warm (tier change mid-load) waits for it instead of interleaving with it. */
  let prewarmInFlight: Promise<void> = Promise.resolve();
  function prewarmCurbside(): Promise<void> {
    curbsidePrewarmed ??= prewarmInFlight = prewarmInFlight.catch(() => {}).then(async () => {
      // Behind the loading overlay, with the game paused: a game frame meanwhile would compile synchronously what
      // the prewarm compiles in parallel (and the player would see a frozen game). A re-warm (tier change) shows it again.
      loop.stop();
      if (!firstPrewarm) loader.show('shaders');
      try {
        if (firstPrewarm) {
          timer.lap('world: systems, HUD, wiring');
          loadProgress.begin('assets');
          await host.wait(curbsideAssetsReady);
          if (visitorsIn) await host.wait(visitorsIn); // their shaders are made, and lit by the lamps, with all the others
          const pack = await host.wait(tilePack);
          const nPack = await host.wait(normalsPack);
          // A clear coat and glass that mirror the street, on every tier (`src/assets/carFinish.ts`).
          if (useCoachwork) finishCars(scene, { night: worldLight.night, skyTint: worldLight.skyTint, cloudSample: sky3d.mirroredClouds, coatNormal: nPack?.maps.carCoat ?? null });
          await rest('finish cars');
          if (pack || nPack) finishes = applyStreetMaterials(scene, pack?.tiles ?? {}, { tier: pipeline.tier, normals: nPack?.maps ?? null });
          untrackDownloads();
          timer.lap('wait for assets');
        }
        // The phone's props cast no shadows, so its street furniture can be one draw for all the kinds in view.
        city.props?.setMerged(pipeline.tier === 'phone', PHONE_PROP_REACH);
        // Combat FX and weapon models are created on first use: register one of each (never shown).
        if (!weaponsPrewarm) pipeline.registerPrewarm((weaponsPrewarm = weapons.prewarmGroup()));
        // v6.5.0: the street lamps light the cars, people and props too (1:1 original: every lit material takes
        // `ubStreetLight`); added once, before the warm-up compiles them.
        boats?.showAll();
        causeways.showAll();
        // The district landmarks are downloaded: in a town reached by road they were there for the sirens' light above
        // (`curbside-visual-parity`), at the first start they weren't, and the two compiled as two shaders.
        const landmarks = scene.getObjectByName('district-landmarks');
        if (landmarks) await inSteps(addWorldLightSteps(landmarks, { sirens: true, blasts: true }), rest);
        await inSteps(addWorldLightSteps(scene), rest);
        await rest('world light on scene');
        addWorldLightTo(weaponsPrewarm);
        await withoutShaders(async () => {
          for (const step of foliage?.prepareSteps(pipeline.renderer) ?? []) {
            const ready = step();
            if (ready) await host.wait(ready);
            await rest('tree pictures');
            await host.wait(pipeline.graphicsCaughtUp());
          }
          for (const step of reactGround.prepareSteps(pipeline.renderer)) {
            const ready = step();
            if (ready) await host.wait(ready);
            await rest('ground tracks');
            await host.wait(pipeline.graphicsCaughtUp());
          }
        });
        // Phase 6: the see-through cut in the City's buildings and Northridge's crowns, before they compile.
        await inSteps(applySeeThroughSteps(currentMapId, [city.group, ...(cityNeon ? [cityNeon.group] : []), ...(searchlightHousings ? [searchlightHousings] : []), ...scene.children.filter((c) => c.name === 'curbside-visual-parity' || c.name === 'curbside-city-look' || c.name === 'curbside-foliage')]), rest);
        // Job 247: freeze static world mesh/group matrices (skipping props, doors & InstancedMeshes) to cut per-frame updateMatrixWorld CPU time.
        for (const root of [city.group, ...scene.children.filter((c) => c.name === 'curbside-visual-parity' || c.name === 'curbside-city-look' || c.name === 'curbside-foliage')]) {
          freezeStaticTransforms(root, {
            skipInstanced: true,
            shouldFreeze: (o) => o !== city.props?.group && !o.userData?.nearPropKind && !o.name.includes('door') && !o.name.includes('steam') && !o.name.includes('beacon'),
          });
          await rest('still parts');
        }
        await rest('see-through cuts');
        lightWorldFromSky();
        if (pipeline.tier === 'phone') {
          // Avoid splitting extra world-lit pipelines on hidden fallback car boxes, tiny debris shards, and rooftop AC units.
          const fallbackBody = scene.getObjectByName('traffic-fallback-body');
          if (fallbackBody) fallbackBody.receiveShadow = false;
          const debrisMesh = scene.getObjectByName('fresnel-debris');
          if (debrisMesh) debrisMesh.receiveShadow = false;
          const rubbleMesh = scene.getObjectByName('rubble');
          if (rubbleMesh) rubbleMesh.receiveShadow = false;
          const parity = scene.getObjectByName('curbside-visual-parity');
          parity?.traverse((o) => {
            if ((o as THREE.InstancedMesh).isInstancedMesh && !o.name.startsWith('island-model-') && (o as THREE.InstancedMesh).count <= 2 && o.receiveShadow) o.receiveShadow = false;
          });
        }
        const wear = wearFiles && !sterlingDecals ? await host.wait(wearFiles) : null;
        if (wear) {
          sterlingDecals = await wear.marks.layHarborWear(scene, cityData, wear.pictures, host.rest ? rest : nowAndThen(() => host.breathe()));
          sterlingDecals.setWetness(weather.wetness);
        }
        // 6.9.0: the effects layer's flipbook atlases, so the prewarm draws (and uploads) them.
        if (pipeline.tier === 'phone') cpuTextureTrackerOf(pipeline.renderer);
        await host.wait(withoutShaders(async () => {
          await loadFxAtlases();
          // Behind another place the volumetric fire comes with the rest. Where somebody looks at a picture that is held,
          // it comes later (`lightFireInPlay`): 10 to 15 s of compiling the first time.
          if (allowVolFire && (fireWaits || (!!host.rest && firstPrewarm))) await curbsideFx.loadFireVolume(pipeline.renderer, volFireLight, camera);
          await pipeline.graphicsCaughtUp();
        }));
        if (firstPrewarm) timer.lap('fx atlases, see-through, lights');
        sky.hour = clock.hour;
        await skyLight();
        await withoutShaders(async () => {
          sky.update(camera.position, 0);
          const skyFog = scene.fog as THREE.Fog;
          skyFog.color.setRGB(sky.skyState.fogColor[0], sky.skyState.fogColor[1], sky.skyState.fogColor[2], THREE.SRGBColorSpace);
          await sky3d.prepare(pipeline.tier, camera, sky, islandSky, skyFog, stormSky, currentMapId, clock.hour, weather.rainIntensity, weather.snowIntensity, curbsideWeather.mode, worldLight.cityGlow.value as number, sky.skyState.lightDir, () => host.breathe());
          curbsideSea?.setSkyCloudWeight(sky3d.isActive ? 1 : 0);
          await pipeline.graphicsCaughtUp();
        });
        if (firstPrewarm && sky3d.isActive) timer.lap('sky3d prepare');
        loadProgress.begin('shaders');
        await host.breathe();
        // v6.6.0: the rubble casts sun shadows while a desktop-style pile lies (`Destruction`): its shadow pass too.
        const rubble = streetDamage.destruction.batch;
        const rubbleShadows = rubble.shadows;
        rubble.shadows = true;
        let quarters = 0;
        host.warmShaders?.(true);
        const r = await host.wait(pipeline.prewarm({
          pace: host.pace,
          // (Behind another place its first frames are drawn afterwards, a little at a time: `travel/nextPlace.ts`.)
          frames: host.pace ? 0 : 1,
          includeHidden: true,
          runtimeEffects: curbsideRuntimeEffects(wetSsrForTier(pipeline.tier)),
          batches: 1,
          sliceMs: firstPrewarm ? LOADING_SLICE_MS : RECORD_SLICE_MS,
          onProgress: (done, total, phase) => {
            if (phase === 'build') loadProgress.set('shaders', done / total, `${done} / ${total}`);
            else if (total > 0) loadProgress.set('compile', done / total, `${done} / ${total}`);
            timer.warmed = total > 0 ? (phase === 'build' ? 0 : BUILT) + (done / total) * (phase === 'build' ? BUILT : 1 - BUILT) : BUILT;
            if (phase === 'compile' && done >= total) loadProgress.begin('warm');
            // What the graphics have by now, a phone needn't hold twice until the whole town stands: that is when it holds most.
            const q = phase === 'compile' ? 4 : total > 0 ? Math.floor((done / total) * 4) : 0;
            if (q > quarters) {
              quarters = q;
              dropUploaded();
            }
          },
        }));
        host.warmShaders?.(false);
        rubble.shadows = rubbleShadows;
        console.info(`[Curbside] prewarm (${pipeline.tier}): ${r.pipelines} pipelines in ${r.ms.toFixed(0)} ms (main thread ${r.buildMs.toFixed(0)} ms building, ${r.compileWaitMs.toFixed(0)} ms parallel compile wait)`);
        if (firstPrewarm) {
          timer.lap('prewarm');
          timer.add('  prewarm: main-thread build', r.buildMs);
          timer.add('  prewarm: compile wait', r.compileWaitMs);
          timer.add('  prewarm: first frames', r.drawMs);
          timer.add('  prewarm: GPU finishing them', r.gpuWaitMs);
          timer.note('pipelines', r.pipelines);
          timer.note('shared', r.shared);
          timer.note('builds reused', r.reusedBuilds);
          timer.note('compiled while building', r.compiledDuringBuild);
          timer.note('tier', pipeline.tier);
          timer.note('backend', pipeline.isWebGPU ? 'webgpu' : 'webgl');
          timer.note('backendWhy', pipeline.info.backendWhy);
          timer.note('parallel compile', pipeline.parallelCompile ? 'yes' : 'no');
          if (host.finishShaders) {
            await host.wait(host.finishShaders());
            timer.lap('shaders for the road');
          }
        }
      } finally {
        const wasFirst = firstPrewarm;
        firstPrewarm = false;
        loader.hide();
        if (wasFirst) {
          bootDone(timer);
          if (titleAhead) {
            titleAhead = false;
            document.body.dataset.scene = 'title';
            frontDoor.showTitle(save.data.bestCred);
          } else {
            document.body.dataset.scene = 'play';
          }
          // Opened (or reloaded, or back from a lost GPU) with the phone upright: no change event follows to say so.
          frontDoor.rotate.check();
        }
        if (nightRun?.phase==='brief'&&!broadcast?.open)broadcast?.show();
        host.whenLive(() => {
          for (const fn of atStart.splice(0)) fn();
          if (pendingPiecesPrepare) {
            const run = pendingPiecesPrepare;
            pendingPiecesPrepare = null;
            setTimeout(run, 150);
          }
          if (!halted) {
            if (pipeline.tier === 'phone') {
              const sweep = () => {
                if (halted) return;
                endMapAssets(pipeline);
                dropUploaded();
              };
              sweep();
              setTimeout(sweep, 400);
              setTimeout(sweep, 1200);
            }
            loop.start();
            lightFireInPlay();
          }
        });
      }
    });
    return curbsidePrewarmed;
  }
  void prewarmCurbside();

  const calm = new CalmMoment();
  /** A moment in which the picture may stand still for a second, for a shader (`calmMoment.ts`). */
  function resting(): boolean {
    const { x, z } = (onFoot ? player : car).position;
    return calm.now(performance.now(), {
      x, z, menu: frontDoor.inTitle || paused || worldMap.open,
      down: ended || perkCard.isOpen || (onFoot && player.ragdoll), chased: wantedDirector.stars > 0,
    });
  }

  // Benchmark mode (`?bench`, `?bench=drive,combat`, `&benchTiers=phone,medium,high`, `&benchQuick`): see ./bench.ts.
  const curbsideBench = createCurbsideBench(pipeline, (window as unknown as { curbsideDemo: Parameters<typeof createCurbsideBench>[1] }).curbsideDemo, {
    ready: () => curbsideAssetsReady,
    applyTier,
    // Warm-up = what a player gets: the game's own load-time prewarm (idempotent; redone after a tier change).
    prewarm: () => prewarmCurbside(),
    version: ENGINE_VERSION,
  });
  // The page's first session only: a place got ready behind it has the same address, and its own run (never on screen,
  // so 0 draws) would write over this one's report.
  if (!host.skipTitle) void curbsideBench.runFromUrl();

  throughBoot();
  return { loop, scene, halt: () => { halted = true; loop.stop(); }, levelSet: () => levelChange.atPipeline(), ready: prewarmCurbside(), gate: (from, d) => gateOf(crossing.roads, from, d), standAt, get settling() { return sky.bakingEnvironment; }, get resting() { return resting(); }, get onTitle() { return frontDoor.inTitle; }, get inMenu() { return frontDoor.inTitle || paused || worldMap.open; }, leaving, store, takeUpSave, carry: carryTo, carryOn, hush: () => audio.fadeOut(0.35), note: (kind, detail) => { const { x, z } = (onFoot ? player : car).position; debugDiag.session?.event(kind, `${detail} at (${Math.round(x)}, ${Math.round(z)})`); }, disposeDetail: (rest) => letGoOf([
    // The page's and the player's first, together; then what holds the GPU's memory, one by one.
    () => { releaseTierHold(); debugDiag.dispose(); resetSportCar(); worldLight.lampColor.value.copy(initialLampColor); trackEmitter.reset(); reactGround.dispose(); },
    () => curbsideFx.dispose(), () => sky3d.dispose(sky), () => sky.dispose(), () => localStorm?.dispose(), () => headlights.dispose(), () => playerBody?.dispose(), () => boats?.dispose(), () => causeways.dispose(),
    () => curbsideSea?.dispose(), () => events.dispose(), () => phase6.dispose(), () => foliage?.dispose(), () => roadSigns.dispose(),
    () => audio.dispose(), () => carAudio.dispose(), () => observeSandbox.dispose(), () => flourishes.dispose(), () => director?.dispose(), () => spentFilm?.dispose(), () => fracture?.dispose(),
    () => sterlingDecals?.dispose(), () => ownPieces?.dispose(), () => fronts?.dispose(), () => void tilePack.then((pack) => pack?.dispose()), () => void normalsPack.then((pack) => pack?.dispose()), () => void parkPack.then((pack) => pack?.dispose()),
  ], rest) };
}
