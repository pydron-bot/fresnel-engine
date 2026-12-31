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
