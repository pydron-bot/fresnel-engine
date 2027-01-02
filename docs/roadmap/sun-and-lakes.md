# Job 484 — Finer sun shadows & crisp mountain lakes (`feat/sun-and-lakes`)

Two independent opt-in switches (both **OFF** by default). `src/webgpu/game/gameSky.ts` is untouched (`shadowAhead.test.ts` stays green). Phone and Low `mountainWater` shaders remain character-for-character identical on both WGSL and GLSL.

![Job 484 Mirror Lake and 200% shadow crops](../proof/j484/sun_and_lakes_sheet.jpg)

## Northridge vs Northpass check

- **Northridge** does **not** use `mountainWater` (`hasTerrain: false`, `waterSurfaces: []`).
- **Northpass Mirror Lake** (`hasTerrain: true`, `waterSurfaces: ['water']`, `hasWater: false`) is the lake rendered by `mountainWater` (`examples/curbside-city/island/mountainLand.ts`).

## Switches & changes

1. **`?lakePlus=1`** (`examples/curbside-city/island/mountainLand.ts`):
   - **Phone & Low:** unchanged (0 extra TSL nodes).
   - **Medium+:** `rainRippleSlope` from `src/webgpu/water/ripples.ts` driven by `islandEnv.rain`, gated inside TSL by `If(rain > 0.05 && viewDist < 42.0)` (0 runtime compiles on first rain).
   - **High & Ultra:** adds 4-step shore bisection (`Loop(4, ...)`) on the mirror walk's first soft hit (`prevReach..reach`), cutting shore jumps by `16×`.
2. **`?sunMap=4096`** (`examples/curbside-city/tierSizes.ts`, `game.ts`):
   - Ultra only: `2048 → 4096` sun shadow map (`16.0 MiB → 64.0 MiB`, **`+48.0 MiB` VRAM**), same `144 m` texel-snapped box. Curbside bias scaled proportionally (`bias -0.0005 → -0.00025`, `normalBias 0.045 → 0.0225`, `radius` kept `2.6`).

## P1000 WebGPU timing (`1920×1080`, `0` errors)

| Test | Baseline (ms) | Trial (ms) | Δ (ms) | Runtime compiles |
| --- | ---: | ---: | ---: | ---: |
| Northpass Mirror Lake, High, dry (`?lakePlus=1`) | 22.670 | **22.737** | **+0.067** | 0 |
| Northpass Mirror Lake, High, rain (`?lakePlus=1`) | 22.425 | **22.749** | **+0.324** | **0** on rain start |
| The City Ultra low sun (`?sunMap=4096`, `qao=0`) | 20.666 | **22.303** | **+1.637** | 0 |

*(Note: `quarterAo=1` saves `~1.65 ms` at `1080p`, roughly offsetting `?sunMap=4096`. On the P1000 probe, the `qao=1` timestamp query raced on rounds 1–2 right after `pipeline.set`, so round 3 alone read `21.408` vs `22.877 ms`.)*

## Recommendation

- **`?lakePlus=1`:** strong, clean win — visible concentric rain ripples across the mirrored pines on Mirror Lake in rain at `+0.067 ms` dry / `+0.324 ms` rain and `0` rain-start compiles.
- **`?sunMap=4096`:** sharpens bollards, poles, and palm-frond shadows clearly at **200% zoom**, subtle at normal driving distance, for `+1.64 ms` and `+48.0 MiB`. Keep opt-in / off by default for owner review.

## Checks

- **Vitest:** **9/9 files, 77/77 tests passed** (`tests/j484SunAndLakes.test.ts` 6/6, `shadowAhead`, `curbsideNorthpass` 14/14, `curbsidePalmera` 23/23, `curbsideSeaHorizon` 10/10, `curbsideStormSea` 6/6, `curbsideMountainRock`, `waterOptics`, `shadowMask`).
- **Typecheck:** `npm run typecheck` exit 0 across all 3 projects.
