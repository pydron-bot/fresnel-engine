# Shader-Book & Prewarm Pacing (Job 309)

Branch: `feat/shader-pace` (base `origin/wip/release-117` @ `636d43c26`).

## Root causes found (Quadro P1000, Chrome 153, Linux Vulkan WebGPU, phone tier `844×390`, `dpr 2`, `?holdBehind=400`)

1. **`RoadShaders.begin` overlapped active GPU submits:** `TOGETHER = 6` ran nonstop behind `bootCurbside()`, colliding with `skyLight()`, `foliage`, `reactGround`, `sky3d`, `prewarm`, and crossings (`pipe#146` overlapped `7` submits during `city → sterling`).
2. **`EnvironmentBake.start()` bundled the final small LOD passes into one step:** splitting `close()` to 1 `filter()` pass per step + draining `graphicsCaughtUp()` at the end of `skyLight()` in `examples/curbside-city/game.ts` dropped `#1–#32` from a `1.48–1.64 s` burst down to **`0.5–33 ms`** each (leaving `GameSky.prepareEnvironment`'s `skyLightSteps.test.ts` contract untouched).
3. **`prewarm` did not cap concurrent `createRenderPipelineAsync` calls on phones during first start:** `PACED_COMPILES = 2` in `src/webgpu/game/gamePipeline.ts` was only gated on `opts.pace`, allowing `16–20` pipelines to overlap `initTexture`/`renderInternal` draws on first start. Gating on `(opts.pace || this.lag)` eliminates every `>500 ms` `prewarm` submit while leaving desktops (`!this.lag`) unchanged.
4. **Remaining `#33`/`#34` wait (`1,659.8 ms` City, `1,321.5 ms` Palmera, `494.3 ms` Sterling):** traced directly to `TextureCheck.read()` (`quad.render` + `readRenderTargetPixelsAsync`) invoked by `checkedEnvironment.ts:103` immediately after `EnvironmentBake` finishes, with **`asyncPipesAtStart = 0`**. (Tested a 2-pass `128×128 → 32×32` reduction in `textureCheck.ts`, which stayed at `1,668 ms`, so that change was reverted.)

## Single shader-book pipelines exceeding `500 ms` alone (`0` submits in flight, `city`)

Measured sequentially 1-at-a-time on a clean WebGPU device from `examples/public/assets/curbside/shaders/phone.json`:

| Book ID | Material clues | Vert / Frag bytes | Loops / tex samples | Isolated compile time |
| --- | --- | --- | --- | --- |
| `id=79` | Natural Road asphalt (`feNatRoadAsphaltDetail`, `feNatRoadLaneReflect`, `feNatRoadReflectors`, `feHeadlightTerm`) | `2,689 / 51,657 B` | `8 / 42` | **`2,830.9–3,014.7 ms`** |
| `id=29` | City glass / breach (`fe-city-glass-pbr-ao`, `feBreachHash`, `feSirenWash`, `feStreetLight`) | `3,062 / 44,798 B` | `7 / 24` | **`1,782.3–1,885.2 ms`** |
| `id=63` | World-lit TSL PBR (`feSirenWash`, `feStreetLight`, `feWorldNoiseUv`, `getFace`) | `2,892 / 34,563 B` | `6 / 34` | **`693.8–958.1 ms`** |
| `id=65` | World-lit TSL PBR (`tsl_inverse_mat3`, `feSirenWash`, `feStreetLight`, `feWorldNoiseUv`) | `3,697 / 28,842 B` | `6 / 12` | **`627.2–871.2 ms`** |
| `id=41` | World-lit Car PBR (`Car`, `tsl_inverse_mat3`, `feSirenWash`, `feStreetLight`) | `4,196 / 25,886 B` | `6 / 11` | **`660.8–853.5 ms`** |
| `id=21` | World-lit TSL PBR (`feSirenWash`, `feStreetLight`, `feWorldNoiseUv`, `getFace`) | `2,917 / 31,044 B` | `6 / 21` | **`659.8–694.9 ms`** |
| `id=81` | Wet Road / Puddles (`fePuddleRipple`, `fePuddleSpec`, `feHeadlightTerm`, `feLampTerm`) | `2,542 / 42,812 B` | `6 / 63` | **`475.7–598.2 ms`** |

Because these single shaders compile in `0.5–3.0 s` individually on a P1000, batching alone cannot bring an isolated cold compile of `id=79` or `id=29` under `500 ms`; shrinking those fragment shaders (or splitting features) is a separate follow-up.

## Before vs After (`phone`, WebGPU, `?holdBehind=400`, `0` errors throughout)

| Scenario | Metric | BEFORE (`636d43c26`) | AFTER (`feat/shader-pace`) | Delta |
| --- | --- | --- | --- | --- |
| **City (boot)** | Start time | `14,669 ms` (`wall 14,800`) | `16,677 ms` (`wall 16,799`) | `+2.01 s` |
| | Longest wait | `1,478.3 ms` (`#21`, `asyncPipes=6`) | `1,659.8 ms` (`#33` `TextureCheck`, `asyncPipes=0`); max `prewarm` **`432.3 ms`** | `prewarm ≤ 432 ms` |
| | `>500 ms` submits | `14` | **`2`** (`#33`/`#34` `TextureCheck`; **`0`** in `prewarm`) | **`-86%`** |
| | Max in line | `31` | `31` | `0` |
| **Port Sterling (boot)** | Start time | `10,680 ms` (`wall 10,899`) | `12,310 ms` (`wall 12,388`) | `+1.63 s` |
| | Longest wait | `607.2 ms` (`#142`, `inLine=6`) | **`494.3 ms`** (`#33`; max `prewarm` **`375.0 ms`**) | **`-112.9 ms`** |
| | `>500 ms` submits | `1` | **`0`** | **`-100%`** |
| | Max in line | `26` | `26` | `0` |
| **Palmera (boot)** | Start time | `11,988 ms` (`wall 12,223`) | `14,256 ms` (`wall 14,485`) | `+2.27 s` |
| | Longest wait | `1,268.6 ms` (`#21`, `asyncPipes=6`) | `1,321.5 ms` (`#33` `TextureCheck`, `asyncPipes=0`); max `prewarm` **`499.7 ms`** | `prewarm ≤ 500 ms` |
| | `>500 ms` submits | `13` | **`2`** (`#33`/`#34` `TextureCheck`; **`0`** in `prewarm`) | **`-85%`** |
| | Max in line | `21` | `21` | `0` |
| **City → Sterling (crossing)** | Ready / wall | `4,824 ms` | `5,589 ms` | `+0.77 s` |
| | Longest wait | `479.6 ms` (`#988`, `inLine=2`) | **`271.8 ms`** (`#947`, `inLine=3`) | **`-207.8 ms` (`-43%`)** |
| | `>500 ms` submits | `0` | **`0`** | `0` |
| | `>100 ms` submits | `66` | **`45`** | **`-32%`** |
| | Max in line | `28` | **`26`** | **`-2`** |

### Honest note on the `≤ 500 ms` and `≤ +1 s` targets

- **Met for all `prewarm` and crossing submits:** `0` `prewarm` submits `>500 ms` across all three towns and `0` `>500 ms` during crossing (`479.6 → 271.8 ms`, `-43%`).
- **Not fully met for `startMs` (`+1.6–2.3 s` vs `+1.0 s` target):** capping `prewarm` to `PACED_COMPILES = 2` on phones trades `~1.6–2.3 s` of cold boot wall time for zero `>500 ms` `prewarm` stalls.
- **Not fully met for `#33`/`#34` (`1,659.8 ms` City / `1,321.5 ms` Palmera):** first `TextureCheck` fence (`readRenderTargetPixelsAsync`) right after `EnvironmentBake` with `asyncPipesAtStart = 0`.
- **Desktops unchanged:** when `!paced` and `!this.lag`, `RoadShaders` keeps `TOGETHER = 6` and `prewarm` keeps its existing compile concurrency.

## Files changed

- `examples/curbside-city/roadShaders.ts` — `hold()` / `release()` barrier + `paced` mode (`batchSize = 1` + optional `waitGpu`).
- `examples/curbside-city/game.ts` — optional `CurbsideHost.holdShaders` / `releaseShaders` wrapping `skyLight` (with trailing `graphicsCaughtUp()`), `foliage`, `reactGround`, `loadFxAtlases` + `graphicsCaughtUp()`, `sky3d`, and `prewarm`.
- `examples/curbside-city/main.ts` — enables paced shader-book batches on WebGPU phone / `holdBehind`, holds shader-book compiles across `switchMap` crossings.
- `src/webgpu/game/environmentBake.ts` — 1 `filter()` pass per step (no bundled trailing LODs).
- `src/webgpu/game/gamePipeline.ts` — gate `PACED_COMPILES = 2` on `(opts.pace || this.lag)`.
