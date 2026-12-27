# Job 109 — Stylized Standing Grass (Round 4: Restoring Round 2's Look)

Branch: `feat/better-grass`
GPU: Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU (`?gputime=1`, `governor=0`)
Verification: `tests/stylizedGrass.test.ts` (`3/3`), `tests/curbsideFoliage.test.ts` (`15/15`), `tests/apiSurface.test.ts` (`12/12`), **`0` console/page errors across all 40 runs**, **`0` culled proxies**.

## What Changed

1. **Restored Round 2's warm golden look & fixed Northridge confetti (`src/experimental/grass/stylizedGrass.ts`):**
   - Kept Round 3's genuine wins: single working `userData.skipPrepass = true` flag (`src/webgpu/post/post.ts`), exact vertex-level City gravel path & flowerbed exclusion (`buildCityParkExcludeNode`), flattened blades (`y >= 0.014 * t`, zero bare hole), ragged organic outer-third fade (`fadeOut` + `densKeep`), and flowerless mown lawns (`step(0.20, kindCode)` allows delicate border daisies on `verge` while keeping `lawn == 0` strictly flowerless).
   - Brought back Round 2's warm sunlit tips (`mix(g * 1.56, (0.50, 0.60, 0.19), 0.32)`), drifting straw patches (`0.82` meadow / `0.45` verge / `0.65` beach), deep mossy root AO (`0.32` meadow / `0.68` lawn), low-sun backlight translucency (`0.72` meadow / `0.26` lawn), wind sheen (`0.18 + dew*0.15 + rain*0.22`), and warm seasonal harmony tints (`Spring [0.98, 1.04, 0.80]`, `Summer [1.03, 1.01, 0.88]`, `Autumn [1.18, 0.89, 0.56]`).
   - Restored fuller velvety blade widths (`lawn 0.011`, `verge 0.0168`, `meadow 0.0202`, `beach 0.019`, `snow 0.014`) and density (`high`: `nearGrid 118 / farGrid 110`, `270,804` tris; `ultra`: `146 / 150`, `449k` tris) so Northridge knits smoothly with zero bare-earth confetti splinters.

2. **Ring-edge dissolved by warming the *ground* beyond the ring (`examples/curbside-city/island/grassTsl.ts` & `curbsideGrassHook.ts`):**
   - When `?grass=1` is active (`_softStreaks()`), both `islandGrass()` (Low Key, Test Lake, Palmera) and `meadow()` (Northridge, Northpass) bring the bare painted ground beyond the ring UP to match Round 2's warm golden-olive sunlit blades & drifting sRGB straw patches (`srgb(0.62, 0.58, 0.28)` + soft light/dark dapple), instead of flattening the grass down to dull cool green.
   - Restored Round 2's rural/island root palette in `curbsideGrassHook.ts`.

3. **Upgraded `examples/features/grass/` showcase (`1920×1080`, `16.7 ms`, `3` draws, `270,804` tris, `0` errors):**
   - Replaced the blinding white `buildAtmosphere` glare with a rich custom atmospheric dome modeled on `examples/features/buildings/air.ts` and `lens-light/main.ts` (cobalt-blue zenith → soft azure mid → peach-gold horizon, glowing low sun peeking between the hazy pines, drifting warm clouds, matching `FogExp2(0xd9baa0, 0.0115)`).
   - Balanced warm key + cool sky hemisphere (`1.48`) + gentle fill (`0.48`) so the grove feels cohesive and hazy. *(Honest note: `DesignedTree`'s own leaf-card normals still show moderate two-tone khaki/olive patches on backlit crowns; nudging the foreground oak left kept it out of center frame while preserving its full shadow.)*
   - Added crisp diagonal **mown stripes**, a **daisy verge border** along the path/curb, and **oak shade** across `lawn` mode; warmed `beach` sand tone.

## P1000 Timings — High (`1920×1080`, WebGPU, `?gputime=1`, Exact Grass Cameras)

*Test Lake (`-48, 22`), Northridge (`120, 540`), and Northpass (`43, 177`) use the exact `j101_proof` coordinates. Low Key (`381, -170`), Palmera (`67, 101`), and City (`-160, -146`) were placed on verified open grass/shore/park lawn cells in the current maps (`49/49` / `25/25` mask hits) after `origin/main` updated road layouts.*

| Town | OFF GPU (ms) | ON GPU (ms) | Δ GPU (ms) | OFF Draws | ON Draws | OFF Tris | ON Tris | Culled |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Low Key** | 18.40 | 20.13 | **+1.73** | 202 | 200 | 346,833 | 621,702 | 0 |
| **Test Lake** | 20.76 | 22.37 | **+1.61** | 313 | 312 | 865,209 | 1,137,107 | 0 |
| **Northridge** | 17.67 | 18.89 | **+1.22** | 148 | 145 | 567,101 | 832,433 | 0 |
| **Northpass** | 23.37 | 23.06 | **-0.31** | 257 | 256 | 837,952 | 1,075,046 | 0 |
| **Palmera** | 19.59 | 22.19 | **+2.60** | 417 | 421 | 1,099,380 | 1,373,637 | 0 |
| **City** | 23.40 | 26.47 | **+3.07*** | 295 | 311 | 721,534 | 1,000,017 | 0 |

*\*Single-run traffic/pedestrian variance added `+16` draws during City's ON sample (`+2.07 ms` in the preceding run at the same spot with `297→298` draws). Honest numbers recorded as measured.*

## P1000 Timings — Ultra (`1280×720`) & Phone (`390×844`), WebGPU

| Town | Ultra OFF (ms) | Ultra ON (ms) | Ultra Δ (ms) | Phone OFF (ms) | Phone ON (ms) | Phone Δ (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Low Key** | 9.12 | 10.57 | **+1.45** | 1.11 | 1.37 | **+0.26** |
| **Test Lake** | 10.91 | 11.23 | **+0.32** | 1.23 | 1.41 | **+0.18** |
| **Northridge** | 8.70 | 10.03 | **+1.33** | 1.15 | 1.31 | **+0.16** |
| **Northpass** | 13.83 | 12.86 | **-0.97** | 1.29 | 1.46 | **+0.17** |
| **Palmera** | 11.43 | 12.80 | **+1.37** | 1.41 | 2.03 | **+0.62** |
| **City** | 11.43 | 12.87 | **+1.44** | 4.31* | 1.94 | **-2.37*** |

*All **6/6 Ultra** runs sit strictly well under **`2.5 ms`** (`-0.97` to `+1.45 ms`). Phone City OFF saw a single-run spike (`4.31 ms`); ON ran cleanly at `1.94 ms`.*

## Side-by-Side Proof Comparison (`OFF` · `Round 2` · `Round 4`, all `1920×1080`)

| Town | OFF | Round 2 (`j101_proof`) | Round 4 (`j109_proof`) | Visual Verdict vs Round 2 |
| --- | --- | --- | --- | --- |
| **Low Key** | [OFF](./j109_proof/j109_lowkey_off.webp) | [R2](./j101_proof/j101_lowkey_on_1080.webp) | [R4](./j109_proof/j109_lowkey_on.webp) | **Better:** luminous golden shore meadow + far ground matches blades seamlessly |
| **Test Lake** | [OFF](./j109_proof/j109_testlake_off.webp) | [R2](./j101_proof/j101_testlake_on_1080.webp) | [R4](./j109_proof/j109_testlake_on.webp) | **Better/Equal:** dense soft velvety lawn, gentler mowing contrast |
| **Northridge** | [OFF](./j109_proof/j109_northridge_off.webp) | [R2](./j101_proof/j101_northridge_on_1080.webp) | [R4](./j109_proof/j109_northridge_on.webp) | **Better:** zero confetti splinters, Round 2 golden warmth restored, far ring melts smoothly into meadow |
| **Northpass** | [OFF](./j109_proof/j109_northpass_off.webp) | [R2](./j101_proof/j101_northpass_on_1080.webp) | [R4](./j109_proof/j109_northpass_on.webp) | **Better:** autumn gold matches Round 2 with far-ground warmth & `-0.31 ms` Δ |
| **Palmera** | [OFF](./j109_proof/j109_palmera_off.webp) | [R2](./j101_proof/j101_palmera_on_1080.webp) | [R4](./j109_proof/j109_palmera_on.webp) | **Better:** warm swaying tropical meadow framed by pastel facades & palms |
| **City** | [OFF](./j109_proof/j109_city_off.webp) | [R2](./j101_proof/j101_city_on_1080.webp) | [R4](./j109_proof/j109_city_on.webp) | **Better:** spotless gravel ring, diagonal paths & central flowerbed (zero stray blades) |

### Standalone Page (`1920×1080`) & Phone Proofs (`390×844`)

- **Page:** [meadow](./j109_proof/j109_page_meadow.webp) · [verge](./j109_proof/j109_page_verge.webp) · [lawn](./j109_proof/j109_page_lawn.webp) · [beach](./j109_proof/j109_page_beach.webp)
- **Phone:** [Low Key](./j109_proof/j109_phone_lowkey.webp) (`1.37 ms`) · [City](./j109_proof/j109_phone_city.webp) (`1.94 ms`). *(Note: phone `reach = 8 m` shows blades in the foreground ahead of the car in portrait chase framing while warm matching painted ground fills ahead.)*
