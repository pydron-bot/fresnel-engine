/**
 * Fresnel Engine — Characters Kit (`fresnel-engine/characters`).
 *
 * Standard 18-bone humanoid rig, procedural body & LODs, IK-authored clips, GLB writer,
 * instanced crowd batching, CharacterActor, and active ragdolls.
 */

export { CharacterActor, RAGDOLL_REST_HEIGHT, type CharacterControlInput } from '../../physics/character';
export {
  ActiveRagdollController,
  RagdollBudgetPool,
  DEFAULT_ACTIVE_RAGDOLL_CONFIG,
  RAGDOLL_JOINTS,
  RAGDOLL_ACTIVE_LIMIT,
  type ActiveRagdollConfig,
  type RagdollMode,
  type RagdollTelemetry,
  type RagdollJointIndex,
} from '../../physics/activeRagdoll';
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
  type CharacterLodOptions,
} from '../../assets/characterBatch';
export {
  ArticulatedHumanoid,
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  DEFAULT_ARTICULATED_CONFIG,
  type ArticulatedBodyIndex,
  type ArticulatedBodyLink,
  type ArticulatedConfig,
  type ArticulatedEnvironment,
  type ArticulatedJointMotor,
  type ArticulatedJointSpec,
  type ArticulatedPin,
  type ArticulatedSensors,
  type BoxCollider3D,
  type CylinderCollider3D,
} from '../../physics/articulatedBody';
export {
  BalanceController,
  DEFAULT_BALANCE_CONFIG,
  type BalanceConfig,
  type BalanceState,
  type BalanceTelemetry,
  type ControllerPerformance,
} from '../../physics/balanceController';
export {
  DmsSupervisor,
  DMS_REGION,
  DEFAULT_DMS_CONFIG,
  type DmsBehavior,
  type DmsBehaviorName,
  type DmsContext,
  type DmsSupervisorConfig,
  type DmsTelemetry,
  type GrabMessage,
  type ShotMessage,
  type StatusMessage,
} from '../../physics/dmsSupervisor';
export {
  DmsHybridTracker,
  FeedbackErrorLearner,
  DEFAULT_HYBRID_TRACKER_CONFIG,
  DEFAULT_LOCOMOTION_MODIFIERS,
  type HybridTrackingMode,
  type HybridTrackerConfig,
  type HybridTrackingTelemetry,
  type LocomotionModifiers,
} from '../../physics/dmsHybridTracking';
export {
  TinyMlpPolicy,
  LatentMotionManifold,
  DmsLearnedTracker,
  distillMlpPolicy,
  buildDefaultResidualPolicy,
  getDefaultResidualPolicy,
  DEFAULT_LEARNED_STYLE,
  LEARNED_OBS_DIM,
  LEARNED_ACTION_DIM,
  type MlpActivation,
  type TinyMlpLayerSpec,
  type TinyMlpSpec,
  type DistillOptions,
  type AcrobaticManeuver,
  type LearnedStyleParams,
  type LearnedTrackerTelemetry,
} from '../../physics/dmsLearnedPolicy';
export {
  DMS_PRESETS,
  getDmsPreset,
  applyDmsPreset,
  type DmsPresetId,
  type DmsPresetCategory,
  type DmsPresetEngine,
  type DmsPresetDef,
  type DmsPresetContext,
  type DmsPresetResult,
} from '../../physics/dmsPresets';
export {
  EnvironmentReactionController,
  DEFAULT_ENVIRONMENT_REACTION_CONFIG,
  sampleWalkableHeight,
  type EnvironmentReactionConfig,
  type EnvironmentReactionGeometry,
  type EnvironmentReactionState,
  type EnvironmentReactionTelemetry,
} from '../../physics/environmentReaction';
export * from '../../assets/humanoid/index';
