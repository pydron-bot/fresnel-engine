# One Set of Shaders for All Towns — Part 2 (Job 345)

Branch: `feat/one-shader-set-2` (from `origin/feat/one-shader-set` `2950948f2` with `origin/wip/release-119-merge` `ffb845afe` merged in).

> **Hardware note:** All pipeline captures, compile measurements, frame times, and renders were run on a **Quadro P1000** (`nvidia / pascal`, Linux Vulkan WebGPU via `FRESNEL_GPU=1 xvfb-run -a`, `--disable-gpu-shader-disk-cache`, and WebGL 2). **A Quadro P1000 is not an iPhone.** Everything is gated behind **`?sharedShaders=1`**, strictly **OFF by default** (`examples/curbside-city/sharedShaders.ts`). Default `phone.json` is untouched.

## 1. Per-pair analysis (`large_worldNoise_pbr`, `med_worldNoise`, sky, ground, road)

Measured directly from `examples/public/assets/curbside/shaders/phone.json` (`313` pipelines, `14` levels, `202` union in `float32-filterable`, `81` shared across all 7 towns, `121` non-universal). Live `shaderBook=0` capture on Quadro P1000 adds 5 `auto`-layout internal pipelines (`207` union, `86` shared across all 7, `121` non-universal).

### Unified behind `?sharedShaders=1` (zero extra textures on non-port/non-sky-strip phones, except sky's 1×1 empty slots noted below)

| Family / Pair (`phone.json`) | Why the kinds differed | Fix under `?sharedShaders=1` | Kinds saved |
| --- | --- | --- | ---: |
| **Sky dome** (`85 [city], 244 [sterling], 225 [lowkey], 192 [palmera], 306 [testlake], 268 [northridge], 291 [northpass]`) | Compile-time branches for `skyline` strip (`192/306/291` lack it: `tex=1+0+1+0` vs `2+0+1+0`), `chimneys` beacon (`sky.ts:545`), `aurora` (`northpass`), `dark` Milky Way + cloud dimming (`northridge`), `ridges`/`alpine`, `night` dim, `reef-dusk`, `meteors`. | `examples/curbside-city/island/sky.ts` + `aurora.ts` (`auroraLight(..., level0=true)`): uniform flags (`uDarkOn`, `uAuroraOn`, `uNightDim`, `uRidgesOn`, `uAlpineOn`, `uSkylineOn`, `uChimneysOn`, `uReefOn`, `uMeteorsOn`), **two distinct `1×1` dummy textures** (`sky-empty-strip`, `sky-empty-aurora`) so Three.js never deduplicates missing slots into a different bind layout, and matching `uAuroraWeights`/`uAuroraDrift` declaration order. Towns without strip/aurora read `1×1` only inside uniform `If(...)` branches. | **`6`** (`7 → 1`, hash `5dbccc91`) |
| **Tree impostors** (`189 [palmera,sterling], 221 [lowkey,testlake], 266 [northridge], 289 [northpass]`; `75 [city]` differs in bind order) | `atlas.step` (`1/9`, `1/12`, `1/15`, `1/18`) and `atlas.cell` baked as literals in `foliageField.ts`. | `examples/curbside-city/foliage/index.ts` passes `uniformAtlas: sharedShadersOn()`. (`city` `75` keeps a different uniform bind slot order and stays separate.) | **`3`** (`4 → 1`, hash `a68980f4`) |
| **Island roofs** (`216 [sterling,lowkey,testlake]` vs `261 [northridge,northpass]`, both `bg=[0,38]`, `tex=5+1+0+1`, `samp=5`) | `country` flag adds gable `logs()` and `snowed()`. Same bindings, zero extra textures. | `examples/curbside-city/island/islandBuildings.ts` `roofMaterial`: `uCountry = uniform(country ? 1 : 0)`. `snowed()` evaluated cleanly for uniform derivatives. | **`1`** (`2 → 1`, hash `dfad751f`) |
| **Island walls** (`217 [lowkey,testlake]` vs `262 [northridge,northpass]`, both `bg=[0,95]`, `tex=5+1+0+1`, `samp=5`) | `country` flag switches accent palette, `logs()`, siding, stone base vs lattice, shop siding, `snowed()`. Same bindings, zero extra textures. | `examples/curbside-city/island/islandBuildings.ts` `wallMaterial`: `uCountry` when `sharedShadersOn() && !port`. | **`1`** (`2 → 1`, hash `fb135d5f`) |
| **Island ground** (`224 [lowkey]` `30,416 B` vs `305 [testlake]` `30,407 B`, both `bg=[0,99]`, `tex=8+1+0+1`, `samp=8`) | `origin`, `fsize`, `fieldCell`, `maxFieldCell` baked as literals in `islandGround.ts` (`-824.9,-560 / 1676,784` vs `-320,-320 / 640,640`). | `examples/curbside-city/island/islandGround.ts`, `coastGround.ts`, `grassTsl.ts` (`ruralGround` accepts `number | N`), plus `mountainLand.ts`/`park.ts` passing `sharedShadersOn()` to `canopy.at(xz, true)`. | **`1`** (`2 → 1`, hash `a27a5c5c`) |

Total eliminated across the 7 towns: **`207 → 195` (`-12` pipelines)**, matching `207 - (6 + 3 + 1 + 1 + 1) = 195` exactly.

### Left separate (why each pair differs)

- **`236 [sterling]` port wall (`41,905 B`, `tex=6+1+0+1, samp=6`) vs `217/262` (`tex=5+1+0+1, samp=5`):** `port = true` adds a `portMasonry` `texture_2d` + sampler. Unifying would make non-port towns pay an extra texture slot.
- **`179/180/182/190 [palmera]` resort (`21.8–26.3 KB`, `tex=5+1+0+1`):** Resort-only material variants (`resortSmooth` branches, instanced `190` vs non-instanced `180/182`, extra vertex attributes in `179`).
- **`285 vs 290 [northpass]` (`18.8 KB`, `tex=6+1+0+1`):** Differ by `objectStruct` uniform buffer field ordering only (`frag diff -1/+1`).
- **`286 [northpass]` park (`21.0 KB`):** Adds `vParkPaint` attribute and snow/park blending.
- **`234 vs 237 [sterling]` (`13.6 KB`, `tex=6+1+0+0`):** Differ by instancing/`vColor` vertex attribute and `objectStruct` field order.
- **`184/185/186/187 [palmera]` (`15.0 KB`, `tex=5+1+0+0`):** `vExtraPaint`/`vExtraTint` vs `vCrownTone` vertex attribute + blending state variants (`196`).
- **`307/308` & `309/310 [testlake]` grass (`11.9 KB`, `tex=6..7+1+0+0`):** `bladeGrass.ts` snow grass (`307` vs `308` fragment-identical; `309` vs `310` add an extra vertex attribute).
- **`292 [northpass]` (`tex=13+1+0+1`), `267 [northridge]` (`tex=11+1+0+1`), `193 [palmera]` (`tex=10+1+0+1`), `84 [city]` (`tex=10+1+0+1`), `243 [sterling]` (`tex=9+1+0+1`):** Each town's terrain/coast layer binds a different number of `texture_2d` maps (`9..13`).
- **`city` `med_worldNoise` variants (`25, 29, 30, 31, 33, 34, 39, 44, 48, 51–57, 60, 65, 67, 68, 80`):** Vary by `depth=1` (shadow receiver) vs `0`, `discard` (alpha test), `cullMode` (`back` vs `none`), `instanced` vs non-instanced, `tex2d` count (`4..9`), and `city`'s bind-group slot numbering.

## 2. Road (`road_paveGlow`, `islandPaving.ts`) — **STOPPED per rule**

Exact WebGPU bind-group layout counts straight from `phone.json`'s `layouts`:

| Pipeline | Town / Surface | `bg` | `tex2d` | `cube` | `depth` | **Total textures** | Samplers | Buffers |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `82` | `city` decks | `[0, 38]` | `5` | `1` | `1` | **`7`** | `5` | `8` |
| `241` | `sterling` | `[0, 98]` | `6` | `1` | `1` | **`8`** | `6` | `8` |
| `222` | `lowkey, testlake` | `[0, 98]` | `6` | `1` | `1` | **`8`** | `6` | `8` |
| `81` | `city` streets | `[0, 37]` | `7` | `1` | `1` | **`9`** | `5` | `8` |
| `271` | `northridge` | `[0, 107]` | `7` | `1` | `1` | **`9`** | `7` | `8` |
| `83` | `city` walks | `[0, 39]` | `8` | `1` | `1` | **`10`** | `7` | `8` |
| `195` | `palmera` | `[0, 88]` | `8` | `1` | `1` | **`10`** | `8` | `8` |
| `293` | `northpass` | `[0, 88]` | `8` | `1` | `1` | **`10`** | `8` | `8` |

Unifying the road into one shader would force a phone to declare/bind **10 textures** (and up to 8 samplers) where `city` decks read **7 textures** (and 5 samplers) today. Per Job 345 item 3, stopped here without changing `islandPaving.ts`.

## 3. Bugs caught & fixed by real WebGPU testing

1. **`sky.ts` texture deduplication:** First pass used one shared `1×1` dummy texture for both `strip` and `aurora`, so towns with neither (`palmera`, `testlake`) got `1` `texture_2d` binding while towns with one (`city/sterling/lowkey/northridge`, `northpass`) got `2`. Splitting into `dummyStripTex` + `dummyAuroraTex` and moving `auroraLight(..., level0=true)` into `aurora.ts` collapsed all **7/7** towns onto one exact hash (`5dbccc91`).
2. **`grassTsl.ts` `ruralGround` WGSL syntax error:** Passing uniform `fieldCell` into `cell * 1.6` produced `NaN` on `northridge` and `northpass` (`expected ',' for function call`). Updated `ruralGround` to accept `cell: number | N` and use `cellN.mul(1.6)`.

## 4. Arrival counts (`city → sterling → palmera`, live P1000 capture, `shaderBook=0`)

| Sequence | `sharedShaders=0` | `sharedShaders=1` | Delta |
| --- | --- | --- | --- |
| **1. `city`** | **`+127` new** (`0` reused, cum `127`) | **`+127` new** (`0` reused, cum `127`) | `0` |
| **2. `sterling`** | **`+20` new** (`95` reused, cum `147`) | **`+19` new** (`96` reused, cum `146`) | **`-1`** (`sky`) |
| **3. `palmera`** | **`+19` new** (`98` reused, cum `166`) | **`+18` new** (`99` reused, cum `164`) | **`-1`** (`sky`) |
| All 7 in order (`city → sterling → palmera → lowkey → northridge → northpass → testlake`) | `+127 → +20 → +19 → +8 → +14 → +12 → +7` (**`207`** total, `86` shared all 7) | `+127 → +19 → +18 → +6 → +10 → +10 → +5` (**`195`** total, `87` shared all 7) | **`-12`** (`-2.6 s` sequential cold P1000 estimate from Job 341 medians) |

## 5. Real Quadro P1000 measurements (`nvidia / pascal`, `84/84` runs, `0` errors)

### WebGPU `day` (`tier=phone`, `shaderBook=0`, `--disable-gpu-shader-disk-cache`)

| Town | Pipes (`s0 / s1`) | Boot `loadMs` (`s0 / s1`) | Sum parallel `compileMs` (`s0 / s1`) | `med / p95 ms` (`s0`) | `med / p95 ms` (`s1`) | Errors (`s0 / s1`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `city` | `127 / 127` | `11,253 / 11,086` | `91,829 / 76,200` | `16.7 / 33.3` | `16.7 / 33.4` | `0 / 0` |
| `sterling` | `115 / 115` | `9,934 / 10,808` | `63,322 / 61,492` | `16.7 / 33.3` | `16.7 / 16.8` | `0 / 0` |
| `palmera` | `117 / 117` | `12,464 / 12,816` | `61,672 / 62,229` | `16.7 / 16.8` | `16.7 / 16.8` | `0 / 0` |
| `lowkey` | `107 / 107` | `10,414 / 9,330` | `57,543 / 51,102` | `16.7 / 16.8` | `16.7 / 16.7` | `0 / 0` |
| `northridge` | `109 / 109` | `10,785 / 11,604` | `42,131 / 64,664` | `16.7 / 16.8` | `16.7 / 16.8` | `0 / 0` |
| `northpass` | `118 / 118` | `11,798 / 11,213` | `59,774 / 59,496` | `16.7 / 16.8` | `16.7 / 16.7` | `0 / 0` |
| `testlake` | `105 / 105` | `10,213 / 9,654` | `47,122 / 44,414` | `16.7 / 16.7` | `16.7 / 16.8` | `0 / 0` |
| **Total (7 cold boots)** | — | **`76,861 / 76,511`** | **`423,394 / 419,597`** | **`16.7`** max med | **`16.7`** max med | **`0 / 0`** |

- *(Cold single-town boots compile each town's full `105–127` pipelines in parallel; the `-12` pipeline savings applies across town transitions and shared pipeline caches. Using Job 341's 5× median sequential P1000 compile times: `6 × 112 ms` sky + `3 × 222 ms` impostor + `1 × 367 ms` roof + `1 × 466 ms` wall + `1 × 440 ms` ground ≈ **`2.6 s`** sequential saved.)*
- **WebGPU `night` & `rain` (`28/28` runs):** `0` errors, **`16.7 ms` median** on every town for both `s0` and `s1`.
- **WebGL 2 `day`, `night`, `rain` (`42/42` runs):** `0` errors, **`16.7 ms` median** on every town for both `s0` and `s1`.

## 6. Visual verification (all 7 towns × day / night / rain × both backends)

- WebGPU contact sheet: `docs/proof/j345/j345_webgpu_seven_towns.jpg`
- WebGL 2 contact sheet: `docs/proof/j345/j345_webgl_seven_towns.jpg`
- Every town/condition/backend matches visually with zero shader errors or artifacts. `day` and `night` mean pixel differences (below top HUD bar) are `0.18–1.69 / 255` across static spawns (`3.69–6.93` on `lowkey` where the yellow bus moved forward during the `~1 s` load delta, and `4.56` on `testlake_night` WebGL). `rain` mean diffs (`0.74–12.58`) come from drifting storm clouds/cloud shadows and falling rain streaks at slightly different wall-clock timestamps — confirmed by full-size side-by-side inspection of `lowkey_day`, `lowkey_rain`, `northpass_night`, `testlake_rain` (WebGPU), and `sterling_rain` (WebGL 2).
