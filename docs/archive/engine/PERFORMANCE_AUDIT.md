# Fresnel Engine — Full Performance Improvement Analysis (`v3.7.0` Audit → `v3.8.0` Overhaul)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical document.** This audit describes the 3.x WebGL pipeline (`RenderPipeline`, GLSL passes), which was
> removed in 6.0.0. The general findings (instancing, zero-GC hot paths, bundle splitting) still apply; the renderer
> specifics do not. Current budgets and verification: README → *Quality and backends*, `npm run test:smoke`.

This audit examines CPU, GPU, memory/VRAM, draw calls, shader efficiency, and bundle size across `src/` and `examples/` (with `curbside-city` as the heaviest 1024 m urban stress scene).

---

## Executive Summary of Top Bottlenecks

| Priority | Subsystem | Root Cause Found in `v3.7.0` | Expected Gain |
|---|---|---|---|
| **P0** | **Post-Processing Chain & Mobile Fast Path** (`pipeline.ts`, `CinematicPass.ts`, `GtaoPass.ts`, `SsrPass.ts`, `EnergyBloomPass.ts`, `quality.ts`) | 21 GPU passes/frame on High/Ultra with 3 redundant full-res RGBA16F ping-pong composites (`pingA`/`pingB`), unused MSAA backbuffer (~33–132 MB), DPR=2 desktop rendering at 4K (~450 MB VRAM), `SsrPass` double-sampling `tDepth` inside its 12-step raymarch, `GtaoPass` running 22 `mat4` multiplies in RGBA16F, and `phone.enableBloom: true` defeating the zero-FBO mobile fast path (forcing 15 HalfFloat passes with zero AA). | **-35–55% GPU fragment time**, **-150–250 MB VRAM**, locked **60 fps on mobile/iPad**. |
| **P0** | **Early-Z Sky & Volumetric Clouds** (`sky.ts`, `volumetricClouds.ts`) | `dome` and `clouds` render at `renderOrder = -1000 / -999` **before** opaque geometry, shading 10-octave cloud FBM across 100% of pixels even where city buildings cover 60–80% of the screen. | **-1 to -3 ms GPU/frame** free via hardware Early-Z. |
| **P0** | **Shadow & Draw-Call Explosion** (`propInstancer.ts`, `cityMap.ts`, `curbside-city/main.ts`) | 3,066 `streetlamp` instances submit **294,336 shadow tris/frame** (76% of prop shadows) across all 1024 m; 3,020 crosswalk `BoxGeometry`s = 36k tris (6× bloat); 8 static parked civic cars = **~416 draw calls**, 18 pickups = **~130 draw calls**, 18 skinned peds = **~320 draw calls**; `fallbackGroup` leaked after GLB upgrade. | **-75% shadow tris**, **~900 → ~140 draw calls**, **-4 to -9 ms GPU/frame**. |
| **P0** | **Per-Frame CPU & GC Thrashing** (`collision.ts`, `traffic.ts`, `radar.ts`, `worldMap.ts`, `autopilot.ts`, `sky.ts`) | `CollisionWorld` allocates 10k–15k `Set`s/arrays + 40k–80k strings/sec; `MinimapRadar` redraws all 545 roads at 60 Hz (~82k allocs/sec); `TrafficSystem` runs O(N²) 96×95 headway checks & `syncMeshes()` inside fixed substeps; `SkyAtmosphere` allocates 7 `Color`s/frame; `main.ts` allocates `Object3D` & 96 obstacle objects/tick. | **-3 to -7 ms CPU/frame**, eliminates GC micro-stutters. |
| **P1** | **Startup Stalls & Bundle Size** (`urbanTextures.ts`, `vite.config.ts`, `curbside-city/main.ts`) | `city.json` (897 KB) inlined via `?raw` into `curbside-*.js` (**1,047 KB**); `three` (650 KB) coupled into `touchControls-*.js`; `urbanTextures.ts` runs ~6M `Math.sin` calls synchronously with 5× duplicate metal map builds & 4× RGBA grayscale maps; 3 eager `PMREMGenerator`s at boot. | **-85% JS bundle size**, **5–8× faster startup**, **-60% texture VRAM**. |

---

## Detailed Findings & Exact Code Fixes (`v3.8.0`)

### 1. Fused RenderPipeline & Mobile/HiDPI Memory Cap
- **Fuse GTAO + SSR + EnergyBloom directly into `CinematicGradePass`:** Removes 3 full-resolution `RGBA16F` composite passes and deletes `pingA` & `pingB` render targets completely.
- **Fix `phone` tier fast path:** Set `phone.enableBloom = false` (keeping `medium`/`high`/`ultra` bloom intact) so phones take the zero-FBO direct-forward hardware-MSAA path automatically, and respect `QUALITY_PROFILES[tier].bloomMips` (`4` on `medium`, `5` on `high`, `6` on `ultra`) while removing the 7 redundant `renderer.clear()` calls in `EnergyBloomPass`.
- **Cap desktop pixel ratio cleanly:** Cap `computeSafePixelRatio` at `1.5` for `high` and `1.75` for `ultra` (preventing runaway 4K supersampling on 2× Retina laptops while staying razor-sharp).
- **Shader micro-optimizations:**
  - `SsrPass.ts`: Reuse the depth already sampled at line 93 inside the 12-step raymarch loop (halves depth texture bandwidth!) and gate Curbside SSR on `weather.wetness > 0.05`.
  - `GtaoPass.ts`: Switch `aoRt` & `blurRt` to `THREE.RGFormat` (halves VRAM & blur bandwidth), cache `invProj` only when `projectionMatrix` changes, and use fast linear-Z reconstruction.

### 2. Early-Z Sky & Volumetric Clouds
- Render `SkyAtmosphere.dome` (`renderOrder = 500`) and `VolumetricCloudLayer.mesh` (`renderOrder = 501`) **after** opaque scene geometry with `depthTest: true, depthFunc: THREE.LessEqualDepth, depthWrite: false` (their vertex shaders already pin `z = w * 0.99999`).
- Hoist all 7 scratch `THREE.Color`s & `Vector3` in `SkyAtmosphere.update()`, lazy-bake PMREM environments on first time-of-day slot entry with a single shared `PMREMGenerator`, and dispose `this.clouds` in `SkyAtmosphere.dispose()`.

### 3. Zero-GC Simulation Hot Paths
- **`CollisionWorld` (`src/physics/collision.ts`):** Pack `(cx, cz)` into 32-bit integer keys, store `Collider[]` cell buckets, deduplicate via monotonic `queryStamp` + reusable scratch buffer (`0` `Set`s, `0` strings, `0` arrays per query), and use 2D DDA grid traversal for `raycast()`.
- **`TrafficSystem` (`src/ai/traffic.ts`):** Index agents by current road edge (`edgeBuckets`) so headway braking checks only agents on `edge` and `nextEdge` (`O(N)` instead of `O(N²)`), add zero-GC `lanePositionOut()` in `RoadGraph`, remove redundant `sirenAttr.needsUpdate`, and split `updatePhysics(dt)` vs `syncMeshes()` (or guard `syncMeshes` to once per render frame).
- **`MinimapRadar` & `WorldMapOverlay` (`src/ui/radar.ts`, `src/ui/worldMap.ts`):** Bake the static road network & district polygons once onto an offscreen canvas and blit in 1 `drawImage()` call per frame; throttle radar redraw to 20 Hz and hoist trig constants.
- **`AutopilotDriver` (`src/ai/autopilot.ts`):** Pre-allocate `raw` and `padded` `Float32Array(11)` scratch buffers.

### 4. City Geometry, Prop Shadows & Texture Cache
- **`PropInstancer` (`src/world/propInstancer.ts`):** Remove `'streetlamp'`, `'bench'`, `'hedge'`, `'dumpster'` from `SHADOW_PROP_KINDS` (`-338k` shadow tris/frame!) and properly dispose `fallbackGroup` meshes/materials when `upgradeFromGlb()` succeeds.
- **`MapCityBuilder` (`src/world/cityMap.ts`):** Replace crosswalk & road marking `BoxGeometry`s with 2-tri flat `PlaneGeometry` quads (`-44k` tris), remove dead `feRainRippleSlope` + duplicate `pNoise` in road shader, dirty-check traffic signal color uploads (~2 Hz instead of 60 Hz), and skip daytime steam updates.
- **`urbanTextures.ts`:** Add module-level memoization cache, replace `Math.sin` hash with fast `Math.imul` integer hash (`5–8×` faster boot), and store grayscale roughness/bump maps in `THREE.RedFormat` (`-60%` texture VRAM).

### 5. Vite Bundle Splitting & Async Map Loading
- Configure `rollupOptions.output.manualChunks` in `vite.config.ts` to isolate `three` into its own `three-vendor` cache chunk (`touchControls` shrinks from 654 KB → ~4 KB).
- Serve Curbside maps (`city.json`, `lowkey.json`, `northridge.json`, `testlake.json`) from `examples/public/assets/curbside/maps/` via `fetch()` instead of `?raw` JS inlining (`curbside` main chunk shrinks from 1,047 KB → ~150 KB).
- Batch Curbside's 8 static parked civic cars using `vehLib.instancedGeometries` (3 draws vs ~416!), fix `shDummy` & `dynObs` per-frame allocations, and order visual updates **before** `pipeline.render()`.
