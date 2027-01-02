# Job 435 — Eliminating `_getTextureMemorySize` CPU Overhead (`feat/texture-sizes`)

Branched from `origin/feat/train-129-mends` (`c75bb736c`).

## Root Cause (Disproved the Initial Guess with Live Call Stacks!)

The owner's guess was that three's `Textures.updateTexture` → `Info.updateTexture` recomputed `_getTextureMemorySize` on every bone/data texture update. Reading three r188 source and profiling live on the Quadro P1000 proved something even cleaner:

1. In three r188, `Info.updateTexture()` is only called on render-target recreations and first replacement of a default texture (`Textures.updateTexture` lines `10908` / `10950`).
2. **The real caller was our own `src/webgpu/core/perfProbe.ts`:**
   ```
   _getTextureMemorySize <- bytesOf@perfProbe.ts <- (anon)@perfProbe.ts <- updateTexture
   ```
   Three r188 changed `Info._getTextureMemorySize(texture, options)` to require a second `options` argument (`{ width, height, depth, levels }`), while `perfProbe.ts` passed only `(of)` inside a silent `try { ... } catch { return 0; }`. **Every single `updateTexture` call threw and caught a `TypeError`**, returning `0` bytes and burning **`0.54–4.31 ms/frame`** in exception overhead!

## Fix (`src/webgpu/core/perfProbe.ts`)

- Replaced the private `_getTextureMemorySize` call with an exported, **`WeakMap`-memoized `estimateTextureBytes(tex, options)`** using public `THREE` format/type constants (zero Three.js edits, zero monkey-patches, zero private API, zero `try/catch`).
- Passed `args[1]` (`options`) from the `backend.updateTexture(texture, options)` hook so real `uploadBytes` are tracked accurately instead of `0`.
- Cache key stores `(width, height, depth, levels, format, type)` per texture instance; repeats when only texel data changes hit in O(1) without looping over mip levels.

## Before vs After CPU Time (Quadro P1000 WebGPU, 3 s captures)

| Target | `_getTextureMemorySize` Before | After | Top CPU Before → After |
|---|---:|---:|---|
| **Curbside Phone** | **`0.540 ms/f`** | **`0.000 ms/f`** | `update 1.08, _getTextureMemorySize 0.54` → `update 1.20, _renderObjectDirect 0.62` |
| **Curbside High** | **`1.528 ms/f`** | **`0.000 ms/f`** | `update 2.11, _getTextureMemorySize 1.53` → `update 2.13, _renderObjectDirect 1.87` |
| **TETHER Phone** | **`3.584 ms/f`** | **`0.000 ms/f`** | `_getTextureMemorySize 3.58, update 0.48` → `update 0.55, updateMatrixWorld 0.42` |
| **TETHER High** | **`4.311 ms/f`** | **`0.000 ms/f`** | `_getTextureMemorySize 4.31, _renderObjectDirect 0.75` → `update 0.89, getImageData 0.75` |

## Per-Frame Texture Upload Audit (FNV-1a Content Hash)

| Game / Tier | Texture Shape | Source | Calls / f | Unchanged / f | KB / f |
|---|---|---|---:|---:|---:|
| **Curbside Phone** | `81×1×1` (`bpr=1296`) | `characterBatch` bone rows (`filledRows.ts`) | `1.71` | **`0.00`** | `69.4` |
| **Curbside High** | `81×{5..13}×1` (`bpr=1296`) | `characterBatch` bone rows (`filledRows.ts`) | `5.24` | **`0.00`** | `212.3` |
| **TETHER Phone** | `8×8×1` (`bpr=128`) | `Skeleton.boneTexture` (`RGBA32F`, 16 bones) | `11.77` | `0.00` | `11.8` |
| **TETHER Phone** | `64×144×1` (`bpr=256`) | `ClusteredLights.clusterGridTex` | `1.02` | `0.38` | `36.8` |
| **TETHER Phone** | `3×254×1` (`bpr=48`) | `ClusteredLights.lightDataTex` | `1.02` | **`0.96`** | `12.2` |
| **TETHER High** | `8×8×1` (`bpr=128`) | `Skeleton.boneTexture` (`RGBA32F`, 16 bones) | `15.49` | `0.01` | `15.5` |
| **TETHER High** | `64×144×1` (`bpr=256`) | `ClusteredLights.clusterGridTex` | `1.03` | `0.07` | `37.1` |
| **TETHER High** | `3×254×1` (`bpr=48`) | `ClusteredLights.lightDataTex` | `1.03` | **`0.99`** | `12.3` |

- **Curbside** has **zero** redundant unchanged uploads in steady play (`filledRows.ts` only sends modified character bone rows).
- **TETHER** uploads **`ClusteredLights.lightDataTex` (`3×254×1`, `12.3 KB/f`) unchanged `96–99%` of frames**, and **`clusterGridTex`** unchanged `7–38%` of frames — good future target for a dirty check in `clusteredLights.ts`.

## Verification

- `npx vitest run tests/j435TextureSizes.test.ts tests/textureMemory6174.test.ts tests/benchmark.test.ts tests/recordFrame.test.ts` → **34/34 passed** (updated `tests/benchmark.test.ts:134` from a stale 1-arg `_getTextureMemorySize` mock to real `1000×1000` `4,000,000`-byte textures, keeping every assertion identical).
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → **0 errors** across all 3 `tsc` projects.
