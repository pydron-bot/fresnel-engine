/**
 * 7.0 Split Dependency Rules (`tests/dependencyRules.test.ts`):
 *
 * Parses every relative import in `src/**\/*.ts` and enforces the planned 7.0 layer boundaries
 * documented in `docs/SPLIT_7_0.md`:
 *  1. `core` never imports `kit` or `game-specific`.
 *  2. `kit` never imports `examples/` or `game-specific`.
 *  3. No source file in `src/` ever imports `examples/`.
 *
 * Enforces strict zero-debt layer isolation:
 *  - `KNOWN_CORE_VIOLATIONS` is empty (`0` remaining `core -> kit` or `core -> game-specific` edges).
 *  - Fails immediately if ANY new violation is introduced.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';

type Layer = 'core' | 'kit:urban' | 'kit:vehicles' | 'kit:characters' | 'kit:combat' | 'kit:stylized' | 'game-specific';

const SRC_DIR = resolve(process.cwd(), 'src');

/** Transitional root barrels that intentionally re-export everything in 6.x. */
const ROOT_BARRELS = new Set(['index.ts', 'webgpu/index.ts']);

const KIT_URBAN = new Set([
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
  // 6.8.0: neon on wet city roads (the 64 m street lattice's road mask by default).
  'webgpu/grade/neonReflect.ts',
]);

const KIT_VEHICLES = new Set([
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
]);

const KIT_CHARACTERS = new Set([
  'kits/characters/index.ts',
  'kits/characters/balanceTrial.ts',
  'kits/characters/routeLocomotion.ts',
  'kits/characters/reach.ts',
  'kits/characters/animatedPerson.ts',
  'kits/characters/fallRecovery.ts',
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
]);

const KIT_COMBAT = new Set([
  'kits/combat/index.ts',
  'combat/playerHealth.ts',
  'combat/weapons.ts',
  'vfx/shieldDome.ts',
]);

const KIT_STYLIZED = new Set([
  'kits/stylized/index.ts',
  'audio/formantVoice.ts',
  'webgpu/stylized/broadcastPost.ts',
  'webgpu/stylized/flashLights.ts',
  'webgpu/stylized/printedConstruction.ts',
  'webgpu/stylized/stylizedShaders.ts',
]);

/** Render Lab files still in `src/` (empty — all 9 moved to `examples/render-lab/exhibits/` in Step 4). */
const GAME_SPECIFIC = new Set<string>([]);

/** Render Lab files already moved to `examples/render-lab/exhibits/` (Step 4); they must not come back into `src/`. */
const MOVED_TO_RENDER_LAB = [
  'webgpu/compute/computeGpu.ts',
  'webgpu/compute/perfLab.ts',
  'webgpu/lighting/interior.ts',
  'webgpu/materials/advancedMaterials.ts',
  'webgpu/materials/carShowcase.ts',
  'webgpu/materials/characterIk.ts',
  'webgpu/materials/cloth.ts',
  'webgpu/tools/benchmark.ts',
  'webgpu/water/boat.ts',
];

function classify(relPath: string): Layer {
  if (KIT_URBAN.has(relPath)) return 'kit:urban';
  if (KIT_VEHICLES.has(relPath)) return 'kit:vehicles';
  if (KIT_CHARACTERS.has(relPath)) return 'kit:characters';
  if (KIT_COMBAT.has(relPath)) return 'kit:combat';
  if (KIT_STYLIZED.has(relPath)) return 'kit:stylized';
  if (GAME_SPECIFIC.has(relPath)) return 'game-specific';
  return 'core';
}

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTs(full, out);
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
      out.push(relative(SRC_DIR, full).split('\\').join('/'));
    }
  }
  return out;
}

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function extractSpecifiers(code: string): string[] {
  // Strip block and line comments so doc examples aren't misparsed as imports
  const stripped = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const specs: string[] = [];
  let m: RegExpExecArray | null;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(stripped)) !== null) {
    specs.push(m[1]);
  }
  return specs;
}

function resolveRel(fromRel: string, spec: string, allFiles: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const base = posix.normalize(posix.join(dirname(fromRel), spec));
  if (base.startsWith('../')) return base; // points outside src/ (e.g. examples/)
  const candidates = [base, `${base}.ts`, `${base}/index.ts`, base.replace(/\.js$/, '.ts')];
  for (const c of candidates) {
    if (allFiles.has(c)) return c;
  }
  return base;
}

/**
 * Known pre-7.0 `core -> kit` and `core -> game-specific` violations (see `docs/SPLIT_7_0.md §3.1`).
 * Cleared to 0 (Steps 1–3 of the 7.0 split are complete). Any new violation fails the test immediately.
 */
const KNOWN_CORE_VIOLATIONS = new Set<string>();

describe('7.0 Split Dependency Rules (core / kits / examples)', () => {
  const files = walkTs(SRC_DIR).sort();
  const fileSet = new Set(files);

  const coreViolations = new Set<string>();
  const kitToExamples: string[] = [];
  const kitToGameSpecific: string[] = [];

  for (const file of files) {
    if (ROOT_BARRELS.has(file)) continue;
    const fromLayer = classify(file);
    const code = readFileSync(resolve(SRC_DIR, file), 'utf8');
    for (const spec of extractSpecifiers(code)) {
      const target = resolveRel(file, spec, fileSet);
      if (!target) continue;
      if (target.includes('examples/')) {
        kitToExamples.push(`${file} -> ${target}`);
        continue;
      }
      if (!fileSet.has(target)) continue;
      const toLayer = classify(target);
      if (fromLayer === 'core' && toLayer !== 'core') {
        coreViolations.add(`${file} -> ${target}`);
      } else if (fromLayer.startsWith('kit:') && toLayer === 'game-specific') {
        kitToGameSpecific.push(`${file} -> ${target}`);
      }
    }
  }

  it('never allows src/ (core or kits) to import from examples/', () => {
    expect(kitToExamples).toEqual([]);
  });

  it('keeps moved Render Lab exhibits out of src/ (Step 4)', () => {
    expect(MOVED_TO_RENDER_LAB.filter((f) => fileSet.has(f))).toEqual([]);
  });

  it('never allows kits to import game-specific modules', () => {
    expect(kitToGameSpecific).toEqual([]);
  });

  it('blocks any NEW core -> kit or core -> game-specific violations (shrinking allow-list)', () => {
    const unexpected = [...coreViolations].filter((e) => !KNOWN_CORE_VIOLATIONS.has(e)).sort();
    expect(unexpected, 'New core -> kit/game-specific import violation(s) introduced!').toEqual([]);
  });

  it('keeps the known allow-list tight (remove fixed violations as they are resolved)', () => {
    const stale = [...KNOWN_CORE_VIOLATIONS].filter((e) => !coreViolations.has(e)).sort();
    expect(stale, 'Fixed violation(s) still listed in KNOWN_CORE_VIOLATIONS — remove them!').toEqual([]);
  });

  it('keeps the 3 broken 7.0 import cycles resolved (diagnostics<->benchmark, water<->boat, kit:urban<->kit:vehicles)', () => {
    const edges = new Set<string>();
    for (const file of files) {
      if (ROOT_BARRELS.has(file)) continue;
      const code = readFileSync(resolve(SRC_DIR, file), 'utf8');
      for (const spec of extractSpecifiers(code)) {
        const target = resolveRel(file, spec, fileSet);
        if (target && fileSet.has(target)) edges.add(`${file} -> ${target}`);
      }
    }
    // Cycle 1: diagnostics <-> benchmark
    expect(edges.has('webgpu/tools/diagnostics.ts -> webgpu/tools/benchmark.ts')).toBe(false);
    // Cycle 2: water <-> boat
    expect(edges.has('webgpu/water/water.ts -> webgpu/water/boat.ts')).toBe(false);
    // Cycle 3: world/cityMap.ts <-> world/propInstancer.ts
    expect(edges.has('world/propInstancer.ts -> world/cityMap.ts')).toBe(false);
    // Cycle 4: kit:vehicles never imports kit:urban
    const vehiclesToUrban = [...edges].filter((e) => {
      const [from, to] = e.split(' -> ');
      return classify(from) === 'kit:vehicles' && classify(to) === 'kit:urban';
    });
    expect(vehiclesToUrban).toEqual([]);
  });
});
