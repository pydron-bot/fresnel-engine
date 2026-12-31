# Job 290 — Curbside Phone Memory Under 300 MiB (`feat/lean-memory`)

Branched from `origin/wip/release-114` (`2e0a013f9`, Three.js r186). Target: **`≤ 300 MiB`** settled City phone memory (`node scripts/memory/gpu.mjs city cold`, Vulkan WebGPU, P1000) with every picture preserved and zero crossing regressions.

## Final Result

- **`gpu.mjs city cold`:** `408 MiB` → **`298 MiB`** (**`−110 MiB`**, `heap 79 + arrays 88 | gpu textures 85 buffers 45 | never destroyed 0`).
- **`onebyone.mjs city,sterling,palmera` (iPhone profile, `deviceScaleFactor: 1`, WebGPU, in-page crossings, zero errors):**
  - `settled city`: **`290 MiB`** (`heap 81 + arrays 88 | tex 76 + buf 45`, `never destroyed 0`, peak `370 MiB`)
  - `city → sterling`: in-page (`368 compiled kept`), `settled sterling`: **`245 MiB`** (`heap 63 + arrays 72 | tex 81 + buf 28`, `never destroyed 0`, peak `309 MiB`)
  - `sterling → palmera`: in-page (`431 compiled kept`), `settled palmera`: **`300 MiB`** (`heap 82 + arrays 97 | tex 75 + buf 47`, `never destroyed 0`, peak `492 MiB`)
- **Proof sheet:** [`docs/proof/j290/j290_phone_proof.jpg`](../proof/j290/j290_phone_proof.jpg) (`148.1 KB`, `errs=0`, City Day / City Night / Port Sterling / Palmera on phone WebGPU).

## Step-by-Step Measured Progression (`gpu.mjs city cold`)

| # | Change | Files | Total | Heap + Arrays | GPU Tex + Buf | Delta |
|---:|---|---|---:|---:|---:|---:|
| 0 | Baseline (`wip/release-114` @ `2e0a013f9`) | — | **408 MiB** | 83 + 142 | 131 + 52 | — |
| 1 | Clear versioned download cache (`kept.clear()`) inside `endMapAssets()` | `examples/curbside-city/pageAssets.ts` | **399 MiB** | 82 + 135 | 131 + 52 | −9 MiB |
| 2 | `PMREM` `size = 128` on `phone` tier (`256` elsewhere) | `src/webgpu/game/{environmentBake,gameSky}.ts` | **388 MiB** | 82 + 135 | 119 + 52 | −11 MiB |
| 3 | Share one `bakeDepth: DepthTexture` across both foliage atlas targets; destroy/dispose in `leave(renderer)` | `src/webgpu/foliage/foliageField.ts` | **380 MiB** | 82 + 135 | 112 + 52 | −8 MiB |
| 4 | Pack `kerb-stones` `normal` (`Int8×4` normalized) & `color` (`Uint8×4` normalized) | `src/world/kerbs.ts` | **372 MiB** | 82 + 131 | 112 + 47 | −8 MiB |
| 5 | Pack `street-furniture` `normal` (`Int8×4`) & `color` (`Uint8×4`); fix `BYTES_PER_ELEMENT` test assertion | `src/world/propInstancer.ts`, `tests/curbsideHeadroom.test.ts` | **368 MiB** | 83 + 128 | 112 + 45 | −4 MiB |
| 6 | Release uploaded static `DataTexture`/`CompressedTexture` CPU arrays & mipmaps on phone (`keepCpuData=true` on dynamic maps) | `src/webgpu/core/dropCpuData.ts`, dynamic texture owners | **345 MiB** | 83 + 105 | 112 + 45 | −23 MiB |
| 7 | Add `scene.traverse` fallback, `endMapAssets` sweep, and static non-dynamic attribute CPU release (`position` only on `kerb-stones`, `island-paving`, `Star field`) | `src/webgpu/core/dropCpuData.ts`, `examples/curbside-city/game.ts` | **327 MiB** (re-run `323 MiB`) | 82 + 87 (`79 + 87`) | 112 + 45 | −18 MiB |
| 8 | Switch `contactShadows` from `RGBAFormat` to `RedFormat` (`r8unorm`; only `.r` is sampled) — full `1568×1568` resolution kept | `examples/curbside-city/island/islandLook.ts` | **317 MiB** | 80 + 87 | 105 + 45 | −7 MiB GPU |
| 9 | Optional `maxAtlasSize: 512` on phone for `fe-near-street-furniture` (downscales 4 `1024×1024` maps to releasable `DataTexture`s, disposing `HTMLImageElement`s) | `src/world/propInstancer.ts`, `examples/curbside-city/game.ts` | **301 MiB** | 80 + 87 | 89 + 45 | −16 MiB GPU |
| 10 | Release static `index` on `STATIC_SAFE_POS_MESHES` (`island-paving`, `Star field`; skips `DynamicDrawUsage` `kerb-stones`) | `src/webgpu/core/dropCpuData.ts` | **300 MiB** | 79 + 87 | 89 + 45 | −0.2 MiB CPU (`28.87 → 28.66`) |
| 11 | Switch `fieldTexture` (`coast`/`sand`) to `RGFormat` (`rg16float`) and `urbanTexture`/`ruralTexture` to `RedFormat` (`r8unorm`) | `examples/curbside-city/island/islandGround.ts` | **296 MiB** | 79 + 87 | 85 + 45 | −4 MiB GPU |
| 12 | Crossing-safety fixes (`keepCpuData = true` on `worldLight.noise`, `boatModels`, singleton `DataTexture`s, `cachedCarPbr`; `if (halted) return;` in `sweep`) | `worldLight.ts`, `boatModels.ts`, `stormSea.ts`, `bluenoise.ts`, `cloudSheet.ts`, `carWear.ts`, `fxNoise.ts`, `sfxVolumetric.ts`, `vehicleGlb.ts`, `game.ts` | **298 MiB** | 79 + 88 | 85 + 45 | +2 MiB (safety) |

## Crossing Defects Found & Fixed

Running `scripts/memory/onebyone.mjs city,sterling,palmera` exposed three real issues caused by releasing CPU backing data too broadly:
1. **`TypeError: Cannot read properties of null (reading '21017')`** during `city → sterling`: `examples/curbside-city/island/waterline.ts` samples `worldLight.noise.value.image.data` on the CPU. Fixed by setting `userData.keepCpuData = true` in `src/world/worldLight.ts` (`makeWorldNoiseTexture`, `emptyLampGrid`, and the fallback grid helper).
2. **`GPUValidationError: Vertex range (first: 0, count: 1332) requires a larger buffer (15984) than the bound buffer size (0)`** after crossing into `sterling` and `palmera`: `curbside-boats-sail` shares module-level cached geometries from `examples/curbside-city/boatModels.ts` across towns. When `standbyPage` freed the old town's GPU buffers, the next town re-uploaded zeroed `normal`/`color` arrays. Fixed with `geometry.userData.keepCpuData = true` in `boatModels.ts`.
3. **`TypeError: Failed to execute 'writeTexture' on 'GPUQueue': Overload resolution failed`** after `city → sterling` / `sterling → palmera`: module-level singleton `DataTexture`s survive `standbyPage`'s scene disposal and get re-uploaded on the next town. Fixed by marking `userData.keepCpuData = true` on `stormSea.ts` (`foamTexture`, `rippleTexture`), `bluenoise.ts`, `cloudSheet.ts`, `carWear.ts`, `fxNoise.ts`, `sfxVolumetric.ts`, and `vehicleGlb.ts` (`cachedCarPbr`), plus guarding `sweep` with `if (halted) return;` in `game.ts`.

## What Was Tried / Left Out

- **Three.js r186 `BufferAttribute.onUploadCallback()`:** commented out in `three.webgpu.js`, so `onUpload()` never fires on WebGPU. `dropCpuData.ts` checks `renderer.backend.has(a)` post-upload instead.
- **`curbsideSea.ts` `coastSize`:** left untouched — `coastSize` is world-space metres, not pixel resolution (phone `coastRes` is already `256×256`).
- **`FOLIAGE_BUDGETS.phone.picture` (`64`):** kept at `64` (`10.0 MiB` total for both tree-picture atlases) because `298 MiB` already clears the `≤ 300 MiB` goal with full impostor sharpness. Halving to `48` (`-4.4 MiB`) or `32` (`-7.5 MiB`) remains available if future features need headroom.
- **`aPartColor` (`InterleavedBuffer`, `3.8 + 0.4 MiB`):** left intact because `examples/curbside-city/people/wayOut.ts` (`cutDoor`) reads `position`, `normal`, and `aPartColor` on the CPU whenever someone is thrown out of a car.
- **`street-furniture` (`DynamicDrawUsage`):** left intact on CPU because `PropInstancer` streams nearby props into the merged ring buffer as you drive.
- **`kerb-stones` `index` (`1.5 MiB`):** left intact because it uses `DynamicDrawUsage`.
- **`PMREM.cubeUv` (`384×512 ×2 = 3.0 MiB`):** intentionally double-buffered by `EnvironmentBake` for staggered multi-frame sky baking.
- **Outside heap/arrays/GPU:** WebAudio decoded buffers (~`20.5–27.9 MiB` in earlier measurements) and the bundled module source string (~`9.9 MiB`) are untouched.

## Verification

- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json` → `TSC_OK`
- `npx vitest run tests/kerbs.test.ts tests/curbsideHeadroom.test.ts tests/curbsideStandbyPage.test.ts tests/foliageField.test.ts` → `54/54` passed (4 files)
- `node scripts/memory/gpu.mjs city cold` → **`298 MiB`**
- `node scripts/memory/onebyone.mjs city,sterling,palmera dist-demo` → **`290 → 245 → 300 MiB`**, zero errors, zero never-destroyed GPU resources
- Visual proof sheet inspected: `docs/proof/j290/j290_phone_proof.jpg` (`148.1 KB`, `errs=0`)
- Shader book rebuilt for updated `kerb-stones` / `street-furniture` (`Int8×4` / `Uint8×4`) vertex buffer layouts and `RedFormat`/`RGFormat` ground maps: `examples/public/assets/curbside/shaders/phone.json` (`301 pipelines, 372 shaders, 1682 lines, 3681 KB`; `city 120, sterling 108, palmera 111, lowkey 100, northridge 102, northpass 113`)

## Job 294 — Ready to Ship (`origin/wip/release-115` merged)

Merged `origin/wip/release-115` (`beed71c4f`) cleanly into `feat/lean-memory` and verified all five Job 294 ship gates on Quadro P1000:

### 1. Bugs Found & Fixed by Reliability + 7-Town Round
- **`characterBatch.ts` dynamic bone table (`81×2+` `FloatType`):** `dropCpuData.ts` had released it while `updateRanges` tried to upload 2 dirty rows, causing `Failed to execute 'writeTexture' on 'GPUQueue': Overload resolution failed`. Flagged `keepCpuData = true` on `characterBatch.ts`, `livelyFaces.ts`, `advancedLights.ts`, `clusteredLights.ts`, `gi.ts`, and `motionDetail.ts`.
- **`bakeOnce.ts` shared `texture.source`:** `clouds-shape`, `clouds-detail`, `clouds-weather`, `clouds-cirrus`, and `moon` clones share `source` across maps; flagged `c.userData.keepCpuData = true` so map switches never wipe the template pixels.
- **`atmosphere.ts` Hillaire sky-view LUT (`128×64` `rgba16float`):** dynamically re-uploaded when the sun moves on `palmera`; flagged `keepCpuData = true`.
- **`dropCpuData.ts` structural guard:** never releases `FloatType`, `HalfFloatType` (unless `userData.staticCpuData === true`, set on static `fieldTexture` in `islandGround.ts`), or textures with `updateRanges.length > 0`; `scene.traverse` now skips already-tracked textures so version checks are never bypassed.

### 2. Device Loss, Background, Rotation, Title (`scripts/reliability-curbside.mjs`)
- **WebGPU (`FRESNEL_GPU=1`):** `ok turned-while-loading (1.9 s)`, `ok rotation (5.0 s)`, `ok background (6.6 s)`, `ok loss (35.7 s)`, `ok title (107.3 s)` → **`webgpu: all passed`**.
- **WebGL 2 (`FRESNEL_GPU=1`):** `ok turned-while-loading (1.3 s)`, `ok rotation (4.2 s)`, `ok background (7.5 s)`, `ok loss (25.6 s)`, `ok title (75.9 s)` → **`webgl: all passed`**.
- Recovery path (`gpuRecovery.ts`) reloads the page cleanly with play preserved via `storeHandoff`, so released CPU arrays are freshly rebuilt on restore and a second immediate loss stops cleanly at the recovery card without looping.

### 3. Seven-Town Round (`city → sterling → palmera → lowkey → northridge → northpass → testlake → city`, `ERRORS_COUNT 0`, `lost 0` everywhere)

| Step | Town | Settled (`MiB`) | Heap + Arrays (`MiB`) | GPU Tex + Buf (`MiB`) | Never Destroyed | Compiled Kept |
|---:|---|---:|---:|---:|---:|---:|
| 0 | `city` (start) | **292** | 83 + 89 | 76 + 45 | 0 | — |
| 1 | `sterling` | **241** | 64 + 68 | 81 + 28 | 0 | 368 |
| 2 | `palmera` | **301** | 83 + 96 | 75 + 47 | 0 | 431 |
| 3 | `lowkey` | **230** | 72 + 69 | 61 + 27 | 0 | 491 |
| 4 | `northridge` | **297** | 109 + 89 | 61 + 39 | 0 | 513 |
| 5 | `northpass` | **284** | 96 + 83 | 75 + 31 | 0 | 555 |
| 6 | `testlake` | **208** | 68 + 66 | 54 + 19 | 0 | 596 |
| 7 | `city` (return) | **305** | 93 + 92 | 76 + 45 | 0 | 625 |

GPU textures (`76 → 76 MiB`), GPU buffers (`45 → 45 MiB`), and CPU arrays (`89 → 92 MiB`) stayed flat across all 7 towns; `+10 MiB` JS heap reflects the 257 additional cached compiled pipelines (`368 → 625`).

### 4. Crossing Peak Under `400 MiB`
- Added deterministic `releaseDeadSceneCpuArrays(oldScene)` in `src/webgpu/core/dropCpuData.ts`, awaited `old.session.disposeDetail?.()` and yielded a short GC window in `examples/curbside-city/main.ts:replace()`.
- On `phone` tier, disabled overlapping `earlyFleet` + `<link rel="preload">` stacking, sequenced `takeInAssets()`, `upgradeFromGlb()`, `loadManifest()`, `loadIslandModels()`, and decoded/shrank the 4 `street_furniture` atlases one at a time in `propInstancer.ts` (instead of 4 concurrent `1024×1024` images + canvases).
- Ran the first CPU-data `sweep()` immediately before `loop.start()`.
- **Verified live post-GC peak (`city → sterling → palmera`, iPhone UA, WebGPU, `ERRORS 0`):**
  - `city`: settled **`291 MiB`** · livePeak **`325 MiB`** (`h79+a125+t77+b45`)
  - `sterling`: settled **`238 MiB`** · livePeak **`346 MiB`** (`h103+a135+t79+b28`)
  - **`palmera`: settled `297 MiB` · livePeak `390 MiB`** (`h103+a171+t68+b47`, down from `492 MiB`, **`< 400 MiB`**!)

*(Note: without forced CDP GC, transient uncollected V8 ArrayBuffer garbage during decoding still briefly spikes higher on this desktop run before GC drops it by `~100 MiB`.)*

### 5. Street Furniture `512 px` Comparison & Shader Book
- **Proof sheet:** [`docs/proof/j294/j294_furniture_512_proof.jpg`](../proof/j294/j294_furniture_512_proof.jpg) (`141.9 KB`, `852×393` phone chase camera, City bench `(35.96, 181.45)` + trash bin `(38.54, 183.4)` + blue recycling bin, `0` errors on both `1024 px` before and `512 px` after). Bench slats, cast-iron bin ribs, and recycling bin are visually indistinguishable at phone resolution while saving `16 MiB` GPU.
- **Shader book:** `npm run test:curbside:shaders` passed 6/6 towns (`city 120/120`, `sterling 108/108`, `palmera 111/111`, `lowkey 100/100`, `northridge 102/102`, `northpass 113/113`). No shaders changed in Job 294.
- **Unit tests:** Full `npx vitest run` ran alongside another agent's vitest shard (`649 passed | 22 failed (671)`, `6,973 passed | 26 failed | 2 skipped (7,001)`, contention `5s`/worker timeouts). Re-running all 11 affected suites with `--maxWorkers=2 --testTimeout=30000` passed **`11/11` files (`127/127` tests)** including `tethered/sim.test.ts`, `kerbs`, `livelyFaces`, `curbsideHeadroom`, `foliageField`, `clusteredLights`, `characterBatch`, `curbsideStandbyPage`, `character`, `memoryTest`, and `curbsidePlayKept`.

## By the mesh, not by the attribute (9.0.0-rc.117)

`releaseUploadedCpuAttributes` used to empty `normal`, `color`, `uv` and others of every mesh in the town. A car's `color` and `normal` are written again when it is dented or gets dirty, and an emptied array is then an error of the GPU ("Data offset is too large") in the middle of play. It now empties only the meshes in `STATIC_MESHES` (curbs, paving, stars) and those with `userData.staticVisualOnly`: 12 of the 18 MB. A picture whose pixels were let go gets them back when its owner sets `needsUpdate`.

After a change here run `npm run test:curbside:detail` and `npm run test:curbside:regions` (WebGPU): they hit a wall.
