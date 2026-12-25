# Job 49 — Loading on `high` and `ultra` (Quadro P1000, WebGPU)

- **Branch:** `feat/curbside-loading` (from `feat/curbside-night-gpu` @ `9bfda683`).
- **Setup:** Persistent Chromium profile per `(map, tier)` with HTTP cache (`Cache-Control: public, max-age=3600`): visit 1 = cold (`~21.9 MB` on `high`/`ultra`, `~17.5 MB` on `phone`), reload = warm (`0 KB` transferred, `100%` cached).
- **Optimizations (zero visual change, `0` in-play compiles, phone loads no more):**
  1. `src/webgpu/game/gamePipeline.ts`: pre-initialize scene textures before `recordFrame` starts async pipeline compiles; enable `settled` `WeakSet` whenever `batches === 1`.
  2. `src/webgpu/core/shaderCache.ts`: hash each built `BuiltState` once via a `WeakSet` instead of re-hashing on every `getForRender` cache hit (`1,891 → ~228` hashes).
  3. `src/webgpu/sky/clouds.ts` & `src/webgpu/sky/nightSky.ts`: zero-allocation `evalWorley3` + closure-free `tileGrad3` for deterministic `64³`/`32³` cloud volumes, and crater lat/lon bounding-box scatter + `RAYED` latitude cull for the `512×256` moon map.
  4. `src/webgpu/foliage/hyperTextures.ts`: hoist leaf colors/reciprocals and add early-out bounds checks inside `drawLeaf`.
  5. `examples/curbside-city/game.ts`: pass `batches: 1` to initial `pipeline.prewarm()` (with `LOADING_SLICE_MS`) so `settled` avoids re-walking prepared objects across 8 batches.

## Sheet
- `j49_before_vs_after.webp` — `city`, `northpass`, and `palmera` (`high`) before vs after (matching sky, clouds, leaves, lighting, shadows; tiny pixel diffs come from traffic/peds advancing after boot).
