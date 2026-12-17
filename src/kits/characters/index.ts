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
export * from '../../assets/humanoid/index';
