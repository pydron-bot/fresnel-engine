# Fresnel Engine 7.0 — Core, Genre Kits & Games Split Design

**Status:** Groundwork & dependency rules (`6.7.0` → `7.0.0`, no code moves yet)  
**Scope:** All **185 TypeScript modules** (`72,094` LOC) in `src/`

---

## 1. Motivation & Target Architecture

Fresnel Engine `6.x` ships a strong WebGPU/WebGL 2 rendering stack alongside reusable runtime primitives (`EngineLoop`, `GameWorld`, `CollisionWorld`, `InputManager`, `AudioBus`, `ProceduralMusicEngine`, `AssetLibrary`), but it also mixes genre-specific systems (sidewalks, crosswalks, traffic, city maps, arcade vehicles, combat, stylized broadcast shaders) and Render Lab showcase exhibits directly into the root `src/` barrel (`src/index.ts`, 1,077 lines).

In **7.0**, the engine splits cleanly into three strict dependency layers:

```
┌──────────────────────────────────────────────────────────────────────┐
│  Games (`examples/<game>/`)                                          │
│    curbside-city · tether-arena · exogenesis · signoff ·             │
│    alpine-sandbox · render-lab · collision-arena · gpu-starter       │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ imports
┌───────────────────────────────▼──────────────────────────────────────┐
│  Genre Kits (`fresnel-engine/<kit>`)                                 │
│    /urban  ──►  /vehicles, /characters                               │
│    /vehicles · /characters · /combat · /stylized                     │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ imports
┌───────────────────────────────▼──────────────────────────────────────┐
│  Engine Core (`fresnel-engine`, `fresnel-engine/webgpu`)             │
│    rendering · physics · audio · input · loop · ecs · assets ·       │
│    terrain/water/foliage/vfx · generic AI (steering/flowField) · ui  │
└──────────────────────────────────────────────────────────────────────┘
```

### Hard Dependency Rules (Enforced by `tests/dependencyRules.test.ts`)
1. **`core` never imports `kit` or `game-specific`.**
2. **`kit` never imports `examples/` or `game-specific`.**
3. **Kits form a DAG** (`urban → vehicles`, `urban → characters`; no reverse `vehicles → urban` edge).
4. **Root barrels (`src/index.ts`, `src/webgpu/index.ts`)** are transitional compatibility facades in `6.x` and shrink to `core`-only exports in `7.0`.

---

## 2. Full Module Classification (`src/**/*.ts` — 185 files, 72,094 LOC)

| Layer / Target Subpath | Files | LOC | % LOC | Purpose |
|---|---:|---:|---:|---|
| **`core`** (`fresnel-engine`, `fresnel-engine/webgpu`) | 113 | 36,397 | 50.5% | Genre-agnostic runtime, WebGPU/TSL renderer, collision/debris/sim physics, audio/music, input, generic AI, generic UI & diagnostics |
| **`kit:urban`** (`fresnel-engine/urban`) | 23 | 15,861 | 22.0% | Road graphs, sidewalks, crosswalks, traffic, city maps, props, knockables, poles, wall breaches, rubble/destruction, urban radar/map, wildlife/dogs |
| **`kit:vehicles`** (`fresnel-engine/vehicles`) | 22 | 6,326 | 8.8% | Arcade & suspension vehicles, contacts, damage, wear, two-wheelers, ramps, stunts, nitro, stingers, boat, vehicle GLBs, car VFX & engine audio |
| **`kit:characters`** (`fresnel-engine/characters`) | 10 | 5,260 | 7.3% | 18-bone humanoid rig/body/pose/clips/GLB, `CharacterActor` IK/ragdoll (+ `activeRagdoll.ts` on `ext/active-ragdoll`), instanced `CharacterBatch` |
| **`kit:combat`** (`fresnel-engine/combat`) | 3 | 697 | 1.0% | Hitscan/ballistic weapons, player health/armour model, tactical shield domes |
| **`kit:stylized`** (`fresnel-engine/stylized`) | 5 | 1,585 | 2.2% | Broadcast/CRT post, banded rim & outline shaders, dynamic flash lights, printed construction, formant voice synth |
| **`game-specific`** (`examples/render-lab/`) | 9 | 5,968 | 8.3% | Render Lab plaza exhibits, lakeside pavilion/banners/boat, and Render Lab preset benchmark |

### 2.1 `core` (113 files)
- **Core runtime (`src/core/`):** `audio.ts`, `benchRunner.ts`, `camera.ts`, `ecs.ts`, `events.ts`, `frameStats.ts`, `input.ts`, `loadProgress.ts`, `loop.ts`, `quality.ts`, `qualityManager.ts`, `random.ts`, `sceneManager.ts`, `storage.ts` — foundational loop, ECS, camera, storage, quality, and perf infrastructure.
- **Generic AI (`src/ai/`):** `flowField.ts`, `spatialHash.ts`, `steering.ts` — domain-neutral spatial queries and steering behaviors.
- **Animation & Assets (`src/animation/`, `src/assets/`):** `animation/stateMachine.ts`, `assets/gltfLibrary.ts` — generic GLTF/GLB loader and clip state machine.
- **Audio & Procedural Music (`src/audio/`):** `drums.ts`, `musicDirector.ts`, `musicEngine.ts`, `musicTypes.ts`, `noise.ts`, `notes.ts` — reusable WebAudio procedural soundtrack engine.
- **Input (`src/input/`):** `actions.ts`, `aim.ts`, `gestures.ts`, `haptics.ts`, `index.ts`, `safeArea.ts`, `skin.ts`, `stick.ts`, `tuning.ts`, `tuningPanel.ts`, `virtualController.ts` — cross-device virtual controller, floating sticks, haptics, and action mapping (note: `pedalZones.ts` and `pointSteering.ts` move to `kit:vehicles` once `len2`/`wrapAngle`/`screenHeading` are extracted to `core`).
- **Generic Physics (`src/physics/`):** `collision.ts`, `debris.ts`, `interpolation.ts`, `simulations.ts` — 2D/2.5D spatial collision, debris bursts, fixed-step pose interpolation, cloth/fluid/mud CPU sims.
- **Generic UI & Tools (`src/ui/`):** `benchmark.ts`, `debugDiagnostics.ts`, `profiler.ts`, `shareText.ts`, `touchControls.ts`, `viewmodel.ts` — diagnostics, profiler, benchmark runner, touch controls, FPS viewmodel rig.
- **Generic VFX & Environment (`src/vfx/`, `src/world/`):** `vfx/{decals,glowSprites,particles,swarmField,weather}.ts`, `world/{biomeTextures,foliage,sunShadow,terrain,timeOfDay,water,wind}.ts` — general-purpose weather, particles, decals, terrain, water, wind, and time-of-day primitives.
- **WebGPU / TSL Engine (`src/webgpu/`):** `compute/bvhRt.ts`, `core/{appInfo,assets,bluenoise,features,gpuLeaks,perfProbe,renderer,shaderfx,tex,timing,world}.ts`, `foliage/{clusters,grass,impostor,trees,wind}.ts`, `game/{benchmark,gamePipeline,gameSky,index}.ts`, `grade/agxGrade.ts` (6.8.0: the AgX tone curve + colour grade, a custom output tone map), `lighting/{advancedLights,gi,virtualShadowMaps}.ts`, `materials/{surfaceFx,toNodeMaterial}.ts`, `post/{bloom,cameraOptics,history,hiz,post,probe,ssr,topdown,volumetric}.ts`, `sky/{atmosphere,clouds,froxels,skylight}.ts`, `terrain/{pbrTextures,surface,terrainLod,terrainVt}.ts`, `tools/{diagnostics,fxPanel}.ts`, `water/{fluid3d,mud,ocean,ripples,stream,water,waterMesh}.ts`, plus barrels `index.ts`, `webgpu/index.ts`, `version.ts`.

### 2.2 `kit:urban` (`fresnel-engine/urban`, 23 files)
- **AI:** `ai/roadGraph.ts` (street lanes/signals), `ai/sidewalks.ts` (sidewalks, crosswalks, kerbs, pedestrian tempers/combat), `ai/traffic.ts` (urban road traffic & crowd), `ai/wildlifeAndDogs.ts` (stray dogs, leashed walkers, gulls, coastal shark).
- **World:** `world/city.ts`, `world/cityMap.ts`, `world/cityShading.ts`, `world/urbanTextures.ts`, `world/propInstancer.ts`, `world/lampField.ts`, `world/worldLight.ts`, `world/looseGround.ts`, `world/poles.ts`, `world/knockables.ts`, `world/breaches.ts`, `world/breachScars.ts` — city block/map builders, urban PBR textures, street lighting, knockable street furniture, and building wall breaches.
- **VFX:** `vfx/destruction.ts`, `vfx/knockFx.ts`, `vfx/poleFx.ts`, `vfx/rubble.ts`, `vfx/streetEffects.ts` — street-furniture and wall-breach destruction visuals.
- **UI:** `ui/radar.ts`, `ui/worldMap.ts` — city minimap radar and district world-map overlay.
- **Look (6.8.0):** `webgpu/grade/neonReflect.ts` — neon streaks on wet city roads (one instanced draw).

### 2.3 `kit:vehicles` (`fresnel-engine/vehicles`, 22 files)
- **Physics:** `physics/arcadeVehicle.ts`, `physics/vehicle.ts`, `physics/vehicleContacts.ts`, `physics/vehicleDamage.ts`, `physics/twoWheelers.ts`, `physics/handlingTuning.ts`, `physics/ramps.ts`, `physics/stunts.ts`, `physics/nitro.ts`, `physics/stinger.ts`, `physics/boat.ts` — arcade & 4-wheel suspension driving, PIT/spin contacts, damage/wear, bikes, ramps, stunts, nitro, police stingers, boats.
- **Assets & VFX:** `assets/vehicleGlb.ts`, `assets/carShading.ts`, `assets/carWear.ts`, `vfx/carBody.ts`, `vfx/carDebris.ts`, `vfx/carLights.ts`, `vfx/drivingFx.ts`, `vfx/groundRibbons.ts` — vehicle GLB loader, wear/crumple shader, headlights/underglow/sirens, skid/drift ribbons, car part debris.
- **AI, Audio & Input:** `ai/autopilot.ts` (raycast vehicle driver), `audio/carSound.ts` (procedural engine + tyre audio), `input/pedalZones.ts`, `input/pointSteering.ts` (top-down driving touch controls).

### 2.4 `kit:characters` (`fresnel-engine/characters`, 10 files)
- `assets/humanoid/{avatar,body,clips,glb,index,pose,rig,shapes}.ts` — standard 18-bone humanoid rig, procedural low-poly body, IK poser, 24 clips, GLB exporter, LOD/merge utilities.
- `assets/characterBatch.ts` — GPU-instanced baked-clip crowd renderer.
- `physics/character.ts` (and `physics/activeRagdoll.ts` once merged from `ext/active-ragdoll`) — 17-particle Verlet/active ragdoll + 2-bone leg IK + humanoid skeleton driver.

### 2.5 `kit:combat` (`fresnel-engine/combat`, 3 files)
- `combat/weapons.ts` — hitscan & ballistic projectile resolvers, weapon/role specs.
- `combat/playerHealth.ts` — player health, armour, damage sources, death/respawn model.
- `vfx/shieldDome.ts` — tactical energy shield domes.

### 2.6 `kit:stylized` (`fresnel-engine/stylized`, 5 files)
- `webgpu/stylized/{broadcastPost,flashLights,printedConstruction,stylizedShaders}.ts` — Sign Off / Exo Genesis cel/rim/outline, CRT broadcast post, flash lights, and 3D-printed construction shader.
- `audio/formantVoice.ts` — procedural formant speech synthesizer.

### 2.7 `game-specific` (Move to `examples/render-lab/`, 9 files)
These modules contain hardcoded Render Lab plaza/lake coordinates, exhibit plinths, or Render Lab's scene-specific benchmark and should move out of `src/` into `examples/render-lab/` (after extracting the 3 small reusable primitives noted below):
- `webgpu/compute/computeGpu.ts` (Render Lab PBR chart path tracer + campfire swarm)
- `webgpu/compute/perfLab.ts` (Batch H plaza stress exhibits — **extract `SoftwareVrsNode` to `webgpu/post/` first**)
- `webgpu/lighting/interior.ts` (Render Lab east-plaza `PAVILION`)
- `webgpu/materials/advancedMaterials.ts` (Batch G plaza sphere chart, bust & cloth plinths)
- `webgpu/materials/carShowcase.ts` (South plaza gallery & coupe — **extract `metamaterialPaintColor` & `retroreflectEmissive` to `webgpu/materials/surfaceFx.ts` first**)
- `webgpu/materials/characterIk.ts` (Render Lab north-plaza explorer & colonnade ragdoll)
- `webgpu/materials/cloth.ts` (Lakeside colonnade banners at `x = -6, 0, +6, z = 10.5`)
- `webgpu/tools/benchmark.ts` (Render Lab preset/camera benchmark)
- `webgpu/water/boat.ts` (Render Lab lake rowing boat — **extract `WakeField` interface to `webgpu/water/water.ts` first**)

---

## 3. Import Graph, Current Violations & Cycles to Break

### 3.1 Current Violations (16 Total — Pinned in `tests/dependencyRules.test.ts`)
- **`core -> kit` (10 edges across 6 files):**
  1. `input/actions.ts` → `physics/arcadeVehicle.ts` (`len2`, `VehicleControls`, `VehicleState`)
  2. `input/actions.ts` → `input/pointSteering.ts`
  3. `input/aim.ts` → `physics/arcadeVehicle.ts` (`len2`, `wrapAngle`)
  4. `input/aim.ts` → `input/pointSteering.ts` (`screenHeading`)
  5. `input/index.ts` → `input/pointSteering.ts` (re-export)
  6. `input/index.ts` → `input/pedalZones.ts` (re-export)
  7. `input/stick.ts` → `physics/arcadeVehicle.ts` (`len2`)
  8. `input/virtualController.ts` → `input/pedalZones.ts`
  9. `input/virtualController.ts` → `physics/arcadeVehicle.ts` (`len2`)
  10. `vfx/decals.ts` → `world/worldLight.ts` (`worldLight`)
- **`core -> game-specific` (6 edges across 5 files):**
  11. `webgpu/lighting/gi.ts` → `webgpu/lighting/interior.ts` (`PAVILION`)
  12. `webgpu/materials/surfaceFx.ts` → `webgpu/materials/carShowcase.ts` (`metamaterialPaintColor`, `retroreflectEmissive`)
  13. `webgpu/post/post.ts` → `webgpu/compute/perfLab.ts` (`SoftwareVrsNode`, `buildBatchHDebugNode`, `BatchHSystem`)
  14. `webgpu/post/post.ts` → `webgpu/compute/computeGpu.ts` (`type ComputeGpuSystem`)
  15. `webgpu/tools/diagnostics.ts` → `webgpu/tools/benchmark.ts` (`BENCH_TARGETS`, baseline/report helpers)
  16. `webgpu/water/water.ts` → `webgpu/water/boat.ts` (`type WakeField`)
- **`kit -> examples`:** **0 violations.**
- **`kit -> game-specific`:** **0 violations.**

### 3.2 Cycles That Must Be Broken (4 Total)
1. **`webgpu/tools/diagnostics.ts` ↔ `webgpu/tools/benchmark.ts`** (`core` ↔ `game-specific`) — invert dependency so Render Lab's benchmark registers its UI/formatter into `diagnostics` via an optional callback.
2. **`webgpu/water/water.ts` ↔ `webgpu/water/boat.ts`** (`core` ↔ `game-specific`) — move `type WakeField` into `webgpu/water/water.ts`.
3. **`world/cityMap.ts` ↔ `world/propInstancer.ts`** (intra-`kit:urban`) — move `MapPropDef` type to a leaf `cityMapTypes.ts` file.
4. **`kit:urban` ↔ `kit:vehicles`** (kit-level cycle caused by **1 single reverse edge**):
   - `assets/vehicleGlb.ts` (`kit:vehicles`) imports `createCarDetailPbrMaps`, `createUrbanMetalPbrMaps`, `type PbrTextureSet` from `world/urbanTextures.ts` (`kit:urban`).
   - **Fix:** Move `PbrTextureSet` + generic metal PBR to `core` (`src/world/pbrTypes.ts` or `biomeTextures.ts`) and move `createCarDetailPbrMaps` into `kit:vehicles`. The kit graph then becomes a strict DAG: `urban → vehicles`, `urban → characters`.

---

## 4. Target Package & Subpath Layout (`7.0`)

### `package.json` `exports`
```json
{
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" },
    "./webgpu": { "types": "./dist/webgpu/index.d.ts", "import": "./dist/webgpu/index.js" },
    "./urban": { "types": "./dist/kits/urban/index.d.ts", "import": "./dist/kits/urban/index.js" },
    "./vehicles": { "types": "./dist/kits/vehicles/index.d.ts", "import": "./dist/kits/vehicles/index.js" },
    "./characters": { "types": "./dist/kits/characters/index.d.ts", "import": "./dist/kits/characters/index.js" },
    "./combat": { "types": "./dist/kits/combat/index.d.ts", "import": "./dist/kits/combat/index.js" },
    "./stylized": { "types": "./dist/kits/stylized/index.d.ts", "import": "./dist/kits/stylized/index.js" },
    "./package.json": "./package.json"
  }
}
```

### `tsconfig.json` `paths` (for in-repo examples & tests)
```json
{
  "compilerOptions": {
    "paths": {
      "fresnel-engine": ["./src/index.ts"],
      "fresnel-engine/webgpu": ["./src/webgpu/index.ts"],
      "fresnel-engine/urban": ["./src/kits/urban/index.ts"],
      "fresnel-engine/vehicles": ["./src/kits/vehicles/index.ts"],
      "fresnel-engine/characters": ["./src/kits/characters/index.ts"],
      "fresnel-engine/combat": ["./src/kits/combat/index.ts"],
      "fresnel-engine/stylized": ["./src/kits/stylized/index.ts"]
    }
  }
}
```

---

## 5. Phased Migration Order (Small, Reversible Steps)

1. **Step 1 — Break the 10 `core -> kit` edges** (no file moves):
   - Move `len2` and `wrapAngle` from `physics/arcadeVehicle.ts` into `src/core/math.ts` (re-exported from `arcadeVehicle.ts` for compat).
   - Move `screenHeading` into `src/input/aim.ts` and make `VirtualController` accept pedal/point-steering plugins via options.
   - Make `DecalSystem` accept an optional `nightLightUniform` hook instead of hard-importing `worldLight`.
   - Shrink `ALLOW_CORE_TO_KIT` in `tests/dependencyRules.test.ts` to `0`.
2. **Step 2 — Break the 6 `core -> game-specific` edges & 2 WebGPU cycles**:
   - Move `WakeField` → `water.ts`, `SoftwareVrsNode` → `post/vrs.ts`, `metamaterialPaintColor`/`retroreflectEmissive` → `surfaceFx.ts`, parameterize `PAVILION` in `gi.ts`, invert `diagnostics.ts ↔ benchmark.ts`.
   - Shrink `ALLOW_CORE_TO_GAME` in `tests/dependencyRules.test.ts` to `0`.
3. **Step 3 — Break the `vehicles -> urban` reverse edge & `cityMap ↔ propInstancer` cycle**:
   - Extract `PbrTextureSet` to `core`, move `createCarDetailPbrMaps` to `kit:vehicles`, extract `MapPropDef` to `cityMapTypes.ts`.
4. **Step 4 — Move the 9 Render Lab exhibit files** from `src/webgpu/` into `examples/render-lab/exhibits/`.
   - **Done (7 of 9):** `interior.ts`, `advancedMaterials.ts`, `carShowcase.ts`, `characterIk.ts`, `cloth.ts`, `benchmark.ts` and `boat.ts` now live in `examples/render-lab/exhibits/` and are no longer exported from `fresnel-engine/webgpu` (the barrel exports `tools/benchTypes` and `materials/opticalEffects` directly, so `BENCH_TARGETS`, the baseline helpers, `metamaterialPaintColor` and `retroreflectEmissive` stay public). `tests/dependencyRules.test.ts` fails if any of them comes back into `src/`.
   - **Waiting on Step 2:** `compute/perfLab.ts` and `compute/computeGpu.ts` move once `webgpu/post/post.ts` stops importing them.
5. **Step 5 — Create kit barrels & subpath exports** (`src/kits/{urban,vehicles,characters,combat,stylized}/index.ts` + `vite.lib.config.ts` multi-entry + `package.json` `exports`), keeping temporary deprecated re-exports in `src/index.ts` for one minor release (`6.x`) before removing them in `7.0.0`.
6. **Step 6 — Migrate `examples/*` and `tests/*`** to import from `fresnel-engine/<kit>`, then drop deprecated kit re-exports from `src/index.ts` and tag `7.0.0`.

---

## 6. User Migration Guide Outline (`6.x` → `7.0`)

1. **Install / Upgrade:** `npm install fresnel-engine@^7.0.0 three@^0.186.0` (note `three` is peer-only).
2. **Import Path Mapping Table:**
   - Core rendering/loop/ECS/input/audio/collision → stays `import { ... } from 'fresnel-engine'` (and `'fresnel-engine/webgpu'`).
   - Cities, roads, sidewalks, traffic, wildlife, destruction, radar → `import { ... } from 'fresnel-engine/urban'`.
   - Vehicles, arcade physics, ramps, stunts, nitro, car VFX & audio → `import { ... } from 'fresnel-engine/vehicles'`.
   - Humanoid rig, `CharacterActor`, `ActiveRagdollController`, `CharacterBatch` → `import { ... } from 'fresnel-engine/characters'`.
   - Weapons, `PlayerHealth`, `ShieldDomes` → `import { ... } from 'fresnel-engine/combat'`.
   - Broadcast post, cel/rim/outline, flash lights, printed construction, formant voice → `import { ... } from 'fresnel-engine/stylized'`.
   - Render Lab exhibits (`buildCarShowcase`, `buildClothSystem`, etc.) → moved to `examples/render-lab/` (copy into your project if needed; reusable TSL helpers `SoftwareVrsNode`, `metamaterialPaintColor`, `retroreflectEmissive`, `WakeField` stay in `fresnel-engine/webgpu`).
3. **Breaking API Adjustments:** `DecalSystem` optional lighting hook, `VirtualController` driving plugin registration, `GiSystem` interior-box options.
4. **Codemod / Quick Search-Replace Checklist:** automated regexes for migrating `6.x` imports to `7.0` subpaths.
