# Job 331 — `PMREM.cubeUv` Single Idle Copy (`feat/pmrem-single-copy`)

## Why three copies existed (`three` r188)
1. **`CheckedEnvironment.live`** (`256×256×6 rgba16float`, 6 mips, `~4 MiB` color): bound to `scene.environment`. **Must stay resident** — swapping textures rebuilds every lit material.
2. **`CheckedEnvironment.spare`** (`256×256×6 rgba16float`, 6 mips, `~4 MiB` color): staging target for stepped bakes & async `checkTexture()` NaN/Inf verification before copying into `live`. Cannot be eliminated during a bake without mid-bake tearing or NaN blackout risk.
3. **`PMREMGenerator._sourceTarget`** (`256×256×6 rgba16float`, 9 mips + depth cubemap, `~8 MiB` combined): created by `p._getSourceTarget(true)` and held alive permanently by `three`'s `PMREMGenerator` even when idle between bakes.

## Change (WebGPU-safe via `gpuIdle`)
- **`src/webgpu/game/environmentBake.ts`**: disposes `p._sourceTarget` (keeping compiled `_ggxMaterial` & `_integrationMaterial` intact) once `left.length === 0` **and** `idle(renderer)` (`onSubmittedWorkDone()` / WebGL fence) resolves, guarded by `bakeSeq` so a new bake never loses its target.
- **`src/webgpu/core/checkedEnvironment.ts`**: disposes idle `this.spare` after `publish()` **and** `gpuIdle(renderer)` resolves (kept alive during retries when `again === true` and during in-flight bakes).
- **`src/webgpu/core/gpuIdle.ts`**: null-safe `(renderer.backend ?? {})` for unit-test mocks.

## Verification (Quadro P1000, Curbside City phone WebGPU — not an iPhone)
- **Before (`j330-lag`):** `created: 2`, **`aliveCount: 2` (`8 MiB` color + `_sourceTarget` depth)**, `deadCount: 0`, `errors: []`.
- **After (`j331-pmrem`):** `created: 2`, **`aliveCount: 1` (`4 MiB` color, `6 mips` `live` only)**, `deadCount: 1` (`9 mips` `_sourceTarget` destroyed), **`errors: []`**.
- Unit tests: `environmentBake.test.ts` + `lightingGuard.test.ts` **`21 / 21` PASS** (zero unhandled rejections).
- `typecheck` (all 3 `tsc` configs): **PASS**.
- Screenshots (`before` vs `after`): visually identical lighting, reflections, and sky.
