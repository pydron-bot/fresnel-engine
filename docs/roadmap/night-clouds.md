# Night cloud blocks & `clustered-lighting` camera (`feat/night-clouds`)

## Summary

- **Both `wip/release-113` (`three 0.186.1`) and `feat/three-188` (`three 0.188`) have the exact same fault.**
- It is **not** an r188 regression, a HalfFloat precision fault, or a `depthTex` bug. It is caused by **`prewarm()` record frames poisoning `VolumetricCloudsNode`'s temporal history** (`uValid = 1` over zero-initialized `(0, 0, 0, 0)` render targets), compounded by `resolveMat`'s component-wise `clamp(histRaw, mn, mx)` at cloud edges.

## Root Cause

1. During `pipeline.prewarm()` (`src/webgpu/game/gamePipeline.ts`), record frames set `warming.on = true` and shadow `renderer._renderObjectDirect = record`, which builds/compiles pipelines without issuing draw calls.
2. `cloudsNode.render(renderer)` still executes during those frames. `marchRT` and `histRTs[0..1]` remain unwritten (WebGPU zero-initializes them to `(0, 0, 0, 0)`, i.e. **100% opaque pure black** because `a` is transmittance). Yet `VolumetricCloudsNode.render()` sets `uValid.value = 1` and advances `frameIdx`.
3. `src/webgpu/post/post.ts` already invalidated `volShadow` when `warming.on` was true, but **never reset `cloudsNode`**.
4. When the warm-up and initial live frames run, `resolveMat` sees `uValid === 1` and samples `(0, 0, 0, 0)` from `histRTs[prev]`. Because `rgb` and transmittance `a` are anti-correlated on every cloud edge, the component-wise 3×3 neighborhood AABB contains `mn.rgb ≈ 0` (from clear sky/cirrus) and `mn.a ≈ 0` (from opaque cloud), so **`clamp((0, 0, 0, 0), mn, mx)` passes `(0, 0, 0, 0)` straight through as a valid opaque black pixel**.
5. At `block = 4` (`BAYER4`, 16 phases per cycle), 15/16 pixels remain trapped per frame and only decay by `uFresh = 0.5` every 16 frames, leaving dark `4×4` blocks for ~40–60 frames (which is why `compare`'s `photo` runs at `frame = 6` on `clustered-lighting` and `frame = 24` on `fire-volume` caught it plainly).

## Evidence (P1000 WebGPU, `960×540`)

- **Before fix (`clustered-lighting` `high`, `marched = 26..31`, `restarts = 1`):** `darkMCount = 0` in `marchRT` (zero dark-opaque marched rays, zero NaNs/negatives), yet `histRTs[cur]` had **`dark = 8,057–9,044`** (`darkCloud = 2,184`). Calling `cloudsNode.reset()` immediately dropped both to **`dark = 0, darkCloud = 0`** across `reset+1..reset+20`, `settled+40`, and `reset2+1..reset2+10`.
- **Same fault on r186:** `wip/release-113` (`three 0.186.1`) shows identical `4×4` black blocks at `frame = 6` (`docs/proof/j288/j288_before_after_clouds.jpg`), and `git show origin/wip/release-113:src/webgpu/post/post.ts` lacks `cloudsNode?.reset()` as well.
- **After fix (`if (warming.on) cloudsNode?.reset();` in `post.ts` `finally`):**
  - `clustered-lighting` `medium` (`f=1, 6`): `restarts = 11`, `dark = 25 / 18`, **`darkCloud = 0`**, `nans = 0`.
  - `clustered-lighting` `high` (`f=1, 6, 24`): `restarts = 18`, `dark = 22 / 25 / 24`, **`darkCloud = 0`**, `nans = 0`.
  - `clustered-lighting` `ultra` (`f=1, 6`): `restarts = 17`, `dark = 14 / 18`, **`darkCloud = 0`**, `nans = 0`.
  - `clustered-lighting` WebGL 2 `high` (`f=6`): smooth clouds, zero errors.
  - `fire-volume` `medium` / `high` / `ultra` (`f=1, 6, 24`): smooth moonlit clouds from frame 1.

## Five-App Night Cloud Audit

- **Curbside (r188, night):** smooth sky/clouds after loading completes (`j288_five_apps_night.jpg`).
- **Storm Rescue v1.5.0 (evening/night):** smooth sky; `external/storm-rescue/src/world.ts:118` explicitly forces `quality.block = 2` (`"with 4×4 the clouds low over the horizon break into squares"`).
- **Fresnel Bay (r188, night):** smooth clouds.
- **Night Drive I-44 (r188):** clear starfield sky without volumetric clouds.
- **`sky-day-night` (r188, `23:00`):** smooth clouds.

## Fix & Changes

- `src/webgpu/post/post.ts`: call `if (warming.on) cloudsNode?.reset();` in the `render()` `finally` block (covers both `depthZero` and `updateBefore` paths).
- `examples/features/clustered-lighting/main.ts`: moved camera inside the colonnade ring (`radius = 10.4`, `y = 3.5 ± 0.45`, `lookAt(0, 2.2, 0)`, initial `(0, 3.6, 10.6)`, `fov = 60`) so the `z = ±16` walkways no longer cut across the lower half and hide the lights.
- `tests/cloudHistory.test.ts`: regression test exercising `buildPost()` with `setPostPrewarming(true)` -> `post.render()` -> verifying `uValid === 0` and `frameIdx === 0` (verified failing without the fix: `expected 1 to be +0`).

## Incidental Observations (Not Changed)

- On `clustered-lighting` `medium`/`high`/`ultra` at the closer camera, sharp dark rectangular patches appear on the floor near `sphereR` and foreground left (cluster bin boundary / `max/cell` cap at `12–16` lights/cell). Left untouched here.
- `VolumetricCloudsNode.resolveMat`'s component-wise `clamp(histRaw, mn, mx)` remains anti-correlated between `rgb` and transmittance `a` along thin cloud silhouettes; it no longer triggers from `(0, 0, 0, 0)` prewarm poisoning, and Storm Rescue's `block = 2` override was left untouched.

## Proof Sheets

- `docs/proof/j288/j288_before_after_clouds.jpg` (`131 KB`)
- `docs/proof/j288/j288_camera_and_tiers.jpg` (`137 KB`)
- `docs/proof/j288/j288_five_apps_night.jpg` (`174 KB`)
