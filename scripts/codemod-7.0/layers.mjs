/**
 * 7.0 split layers: which `src/` files belong to which kit, and the package subpath each kit is published at.
 *
 * Mirrors the sets in `tests/dependencyRules.test.ts` (the enforced source of truth); `tests/codemod70.test.ts`
 * fails if the two drift apart. Paths are relative to `src/`, with forward slashes.
 */

/** @type {Record<string, readonly string[]>} */
export const KIT_FILES = {
  urban: [
    'kits/urban/index.ts',
    'ai/roadGraph.ts',
    'ai/crowdNavigation.ts',
    'ai/sidewalks.ts',
    'ai/pedestrianAI.ts',
    'ai/traffic.ts',
    'ai/highway.ts',
    'ai/wildlifeAndDogs.ts',
    'ui/radar.ts',
    'ui/worldMap.ts',
    'vfx/destruction.ts',
    'vfx/knockFx.ts',
    'vfx/poleFx.ts',
    'vfx/rubble.ts',
    'vfx/streetEffects.ts',
    'world/breachScars.ts',
    'world/breaches.ts',
    'world/city.ts',
    'world/cityMap.ts',
    'world/cityShading.ts',
    'world/facadeRooms.ts',
    'world/kerbs.ts',
    'world/streetWear.ts',
    'world/knockables.ts',
    'world/lampField.ts',
    'world/lampStreaks.ts',
    'world/looseGround.ts',
    'world/mapTypes.ts',
    'world/mountainRelief.ts',
    'world/pixelFont.ts',
    'world/poles.ts',
    'world/propInstancer.ts',
    'world/steamVents.ts',
    'world/urbanTextures.ts',
    'world/worldLight.ts',
    'webgpu/grade/neonReflect.ts',
  ],
  vehicles: [
    'kits/vehicles/index.ts',
    'kits/vehicles/vehicleReplay.ts',
    'ai/autopilot.ts',
    'assets/carFinish.ts',
    'assets/carPbrMaps.ts',
    'assets/carShading.ts',
    'assets/carWear.ts',
    'assets/vehicleGlb.ts',
    'audio/carSound.ts',
    'audio/roadSound.ts',
    'audio/passingSound.ts',
    'audio/broadcast.ts',
    'physics/arcadeVehicle.ts',
    'physics/boat.ts',
    'physics/buoyantHull.ts',
    'physics/nitro.ts',
    'physics/ramps.ts',
    'physics/roadVehicle.ts',
    'physics/stinger.ts',
    'physics/stunts.ts',
    'physics/twoWheelers.ts',
    'physics/handlingTuning.ts',
    'physics/vehicle.ts',
    'physics/vehicleContacts.ts',
    'physics/vehicleDamage.ts',
    'vfx/carBody.ts',
    'vfx/carDebris.ts',
    'vfx/carLights.ts',
    'vfx/drivingFx.ts',
    'vfx/groundRibbons.ts',
  ],
  characters: [
    'kits/characters/index.ts',
    'kits/characters/balanceTrial.ts',
    'kits/characters/routeLocomotion.ts',
    'kits/characters/reach.ts',
    'kits/characters/fallRecovery.ts',
    'kits/characters/animatedPerson.ts',
    'kits/characters/crowdImpact.ts',
    'assets/characterBatch.ts',
    'assets/crowdLight.ts',
    'assets/humanoid/afloat.ts',
    'assets/humanoid/avatar.ts',
    'assets/humanoid/body.ts',
    'assets/humanoid/climb.ts',
    'assets/humanoid/clips.ts',
    'assets/humanoid/face.ts',
    'assets/humanoid/faceMotion.ts',
    'assets/humanoid/glb.ts',
    'assets/humanoid/hair.ts',
    'assets/humanoid/head.ts',
    'assets/humanoid/ik.ts',
    'assets/humanoid/index.ts',
    'assets/humanoid/moves.ts',
    'assets/humanoid/pose.ts',
    'assets/humanoid/rig.ts',
    'assets/humanoid/shapes.ts',
    'assets/humanoid/stance.ts',
    'assets/livelyFaces.ts',
    'experimental/people/bodyModel.ts',
    'experimental/people/bodyTune.ts',
    'experimental/people/bodyWeights.ts',
    'experimental/people/clothes.ts',
    'experimental/people/clothesMaterial.ts',
    'experimental/people/garments.ts',
    'experimental/people/feminine.ts',
    'experimental/people/headShape.ts',
    'experimental/people/index.ts',
    'experimental/people/measuredPerson.ts',
    'experimental/people/measuredSkin.ts',
    'physics/character.ts',
    'physics/activeRagdoll.ts',
    'physics/articulatedBody.ts',
    'physics/balanceController.ts',
    'physics/dmsSupervisor.ts',
    'physics/dmsHybridTracking.ts',
    'physics/dmsLearnedPolicy.ts',
    'physics/dmsBalancePolicy.ts',
    'physics/dmsPlantedBalance.ts',
    'physics/dmsProtectiveStep.ts',
    'physics/dmsGetUpPolicy.ts',
    'physics/dmsWalkPolicy.ts',
    'physics/dmsBvhDriver.ts',
    'physics/dmsPresets.ts',
    'physics/dmsCore.ts',
    'physics/dmsMotorBlend.ts',
    'physics/dmsTune.ts',
    'physics/dmsEvents.ts',
    'physics/dmsRecorder.ts',
    'physics/dmsBatch.ts',
    'physics/dmsRealism.ts',
    'physics/dmsRecipe.ts',
    'physics/dmsAnticipation.ts',
    'physics/dmsCondition.ts',
    'physics/dmsStatusBehavior.ts',
    'physics/bvhRetarget.ts',
    'physics/dmsExtendedBehaviors.ts',
    'physics/environmentReaction.ts',
  ],
  combat: ['kits/combat/index.ts', 'combat/playerHealth.ts', 'combat/weapons.ts', 'vfx/shieldDome.ts'],
  stylized: [
    'kits/stylized/index.ts',
    'audio/formantVoice.ts',
    'webgpu/stylized/broadcastPost.ts',
    'webgpu/stylized/flashLights.ts',
    'webgpu/stylized/printedConstruction.ts',
    'webgpu/stylized/stylizedShaders.ts',
  ],
};

/** Kits in the order the codemod writes their imports. */
export const KIT_ORDER = ['urban', 'vehicles', 'characters', 'combat', 'stylized'];

/** The 6.x entry points whose imports the codemod rewrites. */
export const SOURCE_SPECIFIERS = ['fresnel-engine', 'fresnel-engine/webgpu'];

const FILE_TO_KIT = new Map();
for (const kit of KIT_ORDER) for (const f of KIT_FILES[kit]) FILE_TO_KIT.set(f, kit);

/**
 * The kit a `src/`-relative file belongs to, or `null` for core.
 * @param {string} srcRelPath
 * @returns {string | null}
 */
export function kitOf(srcRelPath) {
  return FILE_TO_KIT.get(srcRelPath) ?? null;
}

/**
 * @param {string} kit
 * @returns {string}
 */
export function kitSubpath(kit) {
  return `fresnel-engine/${kit}`;
}
