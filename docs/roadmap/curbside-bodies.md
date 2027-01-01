# Job 361 — Curbside Bodies (`feat/curbside-bodies`, `?bodies=1`)

Opt-in helper joints (26 procedural bones on near-LOD rigs) and `keepHandsOut` arm/torso capsule guards for the Curbside player and nearest pedestrians (`NearPeople`). Strictly **OFF by default** behind `?bodies=1`. Zero changes to `sharedPipelines.ts`, `shaderBook.ts`, `shaderBeside.ts`, Mơ, or Night Drive.

> **Hardware note:** Measured on a desktop **Quadro P1000 (`nvidia / pascal`, Chrome 153)** in headless Vulkan Chromium (`launchGpuBrowser('vulkan')`), **not** on an iPhone.

## Changes
- `src/assets/humanoid/helpers.ts`: Added `dimsFromRig(root)` and zero-allocation `bindHumanoidHelpers(root, dims)` (reused by `attachHumanoidHelpers`). Fixed missing `HUMANOID_BONES` value import.
- `src/assets/characterBatch.ts`:
  - Added optional `afterApply?(dt, rig)` on `CharacterPoser`.
  - Added opt-in `helpers?: boolean` and `bodyCapsules?: boolean` on `CharacterBodiesOptions` / `CharacterBatch` (both default `false`).
  - Fits `capsules = fitBodyCapsules(scene)` once before rigid meshes are removed.
  - Attaches 26 helper bones on humanoid rigs using `Object3D` when the source GLB rig has no `THREE.Bone` nodes (matching GLB rig semantics so `AnimSkeleton.from()` keeps every bone including `shinL` / `footR`!).
  - Remaps **strictly near-LOD (`lod !== 1`)** limb vertices inside the existing 2-bone `aBone` attribute — **zero vertex-layout change**, zero shader change, and `farParts` (`lod === 1`) stay strictly on the original 18 bones.
  - Calls `helperUpdate()` per instance when `!this.lodFar` before `rig.updateMatrixWorld(true)`.
- `examples/curbside-city/people/skeleton.ts`: Excluded `HUMANOID_HELPER_NAMES` alongside `grip*` so `bodySkeleton()` keeps the exact same 18 bones with or without `?bodies=1`.
- `examples/curbside-city/people/playerBody.ts`: Added `attachBodies(handGuard, helpers)`, getters `bodyGuard`/`bodyHelpers`, runs `handGuard?.apply(dt)` + `helpers?.update()` after `character.write(...)`, and calls `handGuard?.reset()` in `elsewhere()`.
- `examples/curbside-city/people/near.ts`: Added optional `bodiesEnabled` constructor arg on `NearPeople`; `NearBody.afterApply(dt, rig)` lazily caches `HandGuard` per `rig` via `WeakMap` using pre-fitted `model.capsules` and resets on `guardFresh`.
- `examples/curbside-city/game.ts`: Gated strictly behind `const bodiesSwitch = urlParams.get('bodies') === '1';` (`OFF` by default). Fits `createHandGuard(sk)` and builds `playerLibrary(sk, ...)` before `attachHumanoidHelpers` + `shareWeightsToHelpers` on `mergeRigidParts(sk)`. Removed duplicate `nearPeople` key on `window.curbsideDemo`.
- `tests/curbsideBodies.test.ts`: **4/4** unit tests (identical `CharacterBatch` vertex layouts, near LOD references helper bones `>= 18`, far LOD stays strictly `< 18`, capsules fitted, `dimsFromRig`/`bindHumanoidHelpers`, `createHandGuard` push-out, and `Object3D` GLB rig `bodySkeleton` parity including `shinL`/`footR`).

## Bug Caught & Fixed During GPU Testing
- First GPU run with `?bodies=1` threw `RangeError: There is no bone called shinL` inside `NearPeople.stock` → `bodySkeleton` → `AnimSkeleton.from`. Root cause: Curbside's GLB humanoid rigs use plain `THREE.Object3D` nodes, so `AnimSkeleton.from` included all nodes when `bones === 0`; passing `THREE.Bone` to `attachHumanoidHelpers` flipped `bones > 0` and dropped plain `Object3D` limbs without bone children (`shinL`, `footL`, etc.). Fixed by matching the rig node type (`rigHasBones ? THREE.Bone : THREE.Object3D`) in `characterBatch.ts` and excluding `HUMANOID_HELPER_NAMES` in `skeleton.ts`, locked down by a regression test.

## Real-GPU Parity & Benchmarks (`nvidia / pascal`, WebGPU)
| Metric | Phone OFF | Phone `?bodies=1` | High OFF | High `?bodies=1` |
|---|---:|---:|---:|---:|
| Pipelines (`async / sync`) | `146 / 12` | **`146 / 12`** (+0) | `194 / 14` | **`194 / 14`** (+0) |
| Vertex layouts (`player`, all 6 batches near/far) | baseline | **identical** | baseline | **identical** |
| Player skeleton bones | `17` | **`43`** (+26 helpers) | `17` | **`43`** (+26 helpers) |
| Player `bodyGuard` + `bodyHelpers` CPU | — | **`40.5 µs`** | — | **`50.0 µs`** |
| `activeNear` (target `4` / `12`) | `2` | `2` | `12` | `12` |
| Frame time median / p95 (`40` rAFs) | `16.2 / 29.0 ms` | `18.1 / 24.8 ms` | `28.1 / 44.3 ms` | `34.7 / 50.9 ms` |
| Console / page errors (`pipeline creation failed` checked) | `0` | **`0`** | `0` | **`0`** |

## Visual Critique (Inspected at Full Size)
Proof sheet: [`docs/proof/j361/j361_poses_off_vs_on.jpg`](../proof/j361/j361_poses_off_vs_on.jpg) · Stats: [`docs/proof/j361/j361_stats.json`](../proof/j361/j361_stats.json).

All 6 poses (`arm_raised` 160°, `elbow_bent` 125°, `sitting`, `running`, `kneeling`, `phone_ear`) were captured with the game loop paused, `Player` child transform reset, car/held weapon hidden, and skeleton bone textures invalidated so `OFF` and `?bodies=1` show identical cameras and joint angles.

- **What works:** Zero shoulder collapse on `arm_raised`, clean forearm/elbow volume and wrist twist distribution on `elbow_bent` and `phone_ear`, smooth knees on `sitting` / `running` / `kneeling`, zero hand-torso clipping, zero new pipelines, identical vertex layouts, and `0` errors.
- **Honest limitations:**
  1. On Curbside's stylized, low-poly tubular humanoid geometry (which already uses `HUMANOID_BLEND` at joints), the visual difference between `OFF` and `?bodies=1` is **subtle** (a couple pixels of crease fullness rather than a dramatic silhouette change).
  2. High-tier median frame time rose `+6.6 ms` (`28.1 → 34.7 ms`, `p95 +6.6 ms`) with `12` active near people (`player` alone is `50 µs` CPU, so most of the extra cost is likely `HandGuard` + `helperUpdate` across `12` near pedestrians or background variance — profile before enabling by default on High).
  3. On Phone, `activeNear` only reached `2` of target `4` in the spawned test spot (only 2 peds stayed inside Phone's `12 m` sight cone), so Phone's 4-person cost wasn't maxed out.
  4. In the staged pose close-ups, `sitting` floats above the asphalt because the car was hidden, and `kneeling`'s front ankle dips below `y = 0` due to the hardcoded test hip height (`0.50 m`).
  5. Note on background pixels: live pedestrians shifted slightly between separate `OFF` and `?bodies=1` browser boots (same street camera, sun, and pose, different sim tick).

## Verification
- `npx vitest run tests/curbsideBodies.test.ts tests/helperJoints.test.ts`: **8/8 PASS** (`curbsideBodies` 4/4, `helperJoints` 4/4).
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck`: **PASS** across all 3 tsconfigs (`tsc --noEmit`, `tsconfig.examples.json`, `tools/editor`).
- Real-GPU WebGPU proof (`Phone` & `High`, `OFF` & `?bodies=1`): **0 errors**, **0 `pipeline creation failed`**, **0 new pipelines**.
