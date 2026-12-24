# Storm Rescue visual polish

What a player will notice, worked through in order on `feat/storm-polish` (branched from `wip/stormrescue` `8ead6e02`).
Before and after shots are captured at the same camera, boat pose, and simulation moment on both WebGPU and WebGL 2
(Quadro P1000, `1280×720`, `high` tier; phone cloud shots at `844×390`, `phone` tier).

## 1. Taking people aboard

**Before:** People on shore stood high up on the dry beach (`heightAt > 1.7`) until the hold timer ended, then jumped straight
across into a seat in a tall arc. The progress ring and `"Taking ... aboard"` label sat in the centre of the screen right on
top of the boat's cabin.

**After:**
- Survivors on shore (the Halvorsens on the Teeth and Edda on the lighthouse landing) start lower on the beach, begin walking
  down toward the boat as you close in, and wade out through the shallows to meet the side tube with small foam rings as the
  hold fills.
- People in the water (Ida and the Solveig's crew) swim in alongside the boat's tube as the hold fills instead of staying
  10 m away until boarding completes; crew on the Solveig shuffle toward the side rail facing you.
- Boarding hauls each survivor smoothly up over the inflatable tube, across onto the deck, and down into their seat instead
  of launching them in a tall jump.
- The boarding progress ring is now hollow and sits with its dark-backed pill label (`"Taking Liv aboard"`, etc.) above and
  beside the person being taken aboard rather than over the cabin or their face, staying clear of the instruments.

Parity & budget: identical on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles, unchanged draw/triangle counts
(`94` draws, `374,504` tris on `high` at the Teeth landing).

- Before: `docs/benchmarks/storm-shots/before_webgpu_p1_boarding.webp`, `before_webgl_p1_boarding.webp`
- After: `docs/benchmarks/storm-shots/after_webgpu_p1_boarding.webp`, `after_webgl_p1_boarding.webp`

## 2. Storm sea against the sky

**Before:** At peak storm (`adrift`, `light`), a sharp hard line separated dark navy water from a bright pale-lavender
afternoon sky. `world.ts` held `nightLightFloor = 0.9` and barely lowered storm exposure (`-8%` phone / `-32%` desktop), while
`StormSea` had no horizon haze and the post chain crushed night fog colour to `× 0.04` while leaving sky/cloud pixels
unfogged.

**After:**
- Added opt-in `fogNightFloor`, `horizonHaze`, and `horizonHazeColor` fields to `GamePipeline` / `GameSky` / `post.ts`
  (zero cost and unchanged defaults for Curbside and TETHER) plus `StormSea.setFog()` and automatic distance haze/spray.
- In heavy storms, `world.ts` drops `nightLightFloor` (`0.42 → 0.14`), lowers `hemiIntensity`, pushes `cloudCoverage` up to
  `0.98`, holds storm exposure darker (`-56%` phone / `-64%` desktop), and blends far water, islands, and the lowest band of
  sky/clouds into one slate-blue mist and spray veil so the horizon dissolves seamlessly instead of cutting a line.
- Distant silhouettes (the Solveig, Hammer Rock, Skarv Light) now loom out of the storm mist with warm cabin/beacon lights
  standing out cleanly against the gale.

Parity & budget: identical on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles, unchanged draws/triangles (`104` draws,
`335,229` tris on `high` in `adrift`).

- Before: `docs/benchmarks/storm-shots/before_webgpu_p2_storm_horizon.webp`, `before_webgl_p2_storm_horizon.webp`
- After: `docs/benchmarks/storm-shots/after_webgpu_p2_storm_horizon.webp`, `after_webgl_p2_storm_horizon.webp`

## 3. Rain

**Before:** Sparse, long, uniform bright-white streaks (some breaking into dashed pixels at distance), weak water ripples, and
no splashes hitting the boat.

**After:**
- Added opt-in `rainStyle: 'fine'` on `WeatherSystem` (default `'classic'` leaves Curbside and TETHER untouched): static
  per-drop brightness (`0.16–1.1`) and length (`0.36–1.04×`) variation, shorter hairlines in a denser curtain around the
  boat, soft horizontal falloff, and a minimum screen-space width so streaks never break into dashes.
- Raised Storm Rescue's instanced rain pool (`phone: 960`, `medium: 2200`, `high: 3600` — still 1 draw call; phone stays
  well under budget).
- In `StormSea`, extended rain ripple normals to `42 m` (`× 1.5` slope) and added faint expanding rain-impact splash rings on
  open water around the boat (suppressed inside thick wake foam).
- Added rain splash puffs bouncing off the boat's cabin roof, inflatable tubes, and decks in `Effects`.

Parity & budget: identical on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles, `103` draws / `380,079` tris on `high`
at `light` (`+8,830` tris, `0` extra draws).

- Before: `docs/benchmarks/storm-shots/before_webgpu_p3_rain.webp`, `before_webgl_p3_rain.webp`
- After: `docs/benchmarks/storm-shots/after_webgpu_p3_rain.webp`, `after_webgl_p3_rain.webp`

## 4. Wake and harbour water banding

**Before:** `seaFoamTexture()` built Voronoi cell borders (`d2 - d1`), carving large repeating honeycomb polygons right through
the boat's wake. `StormSea` also sampled `makeWaterNormals(256)` (which contains six coherent low-frequency sine waves)
on axis-aligned UVs, causing horizontal banding lines across calm harbour water.

**After:**
- Replaced the Voronoi cell-border texture in `StormSea` with domain-warped multi-octave FBM froth, ridged wisps, and fine
  micro-bubble breakup.
- Kept prop wash dense behind the outboards while thinning wake edges tear organically into feathery streaks and fade cleanly
  into aerated blue-green churn (`torn` breakup modulated by warped FBM at two counter-drifting scales).
- Replaced `StormSea`'s periodic sine normal map with an isotropic domain-warped FBM normal map (`rippleNormals()`) sampled
  at incommensurate rotated angles (`33°` and `116°`), removing calm harbour water banding without changing `render-lab`.
- Tightened `FoamField` wake stamp spacing (`1.3 → 0.78 m`), raised `MAX_PATCHES` (`160 → 220`), and added deterministic
  lateral/radius jitter so bow V-arms and stern wash blend without dotted circles.
- Note: the faint 1-pixel horizontal lines seen in `webgl` harbour captures cut across both water and opaque boat hull at
  fixed screen rows and were already present in baseline `webgl_p4_harbour` (WebGL 2-only post-pass/readback artifact, absent
  on WebGPU).

Parity & budget: identical wake and calm water look on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles, unchanged
draws/triangles (`104` draws / `344,047` tris on `high` in `adrift`, `128` draws / `691,466` tris in harbour).

- Before: `docs/benchmarks/storm-shots/before_webgpu_p4_harbour.webp`, `before_webgl_p4_harbour.webp`
- After: `docs/benchmarks/storm-shots/after_webgpu_p4_harbour.webp`, `after_webgl_p4_harbour.webp`

## 5. Dolphins

**Before:** Dolphins tilted up to `±49°` regardless of travel speed, reading like upright pegs sticking out of flat water
with little splash or foam where they broke the surface. `life.ts` also never checked `world.now.sea`, so they kept leaping in
full storm seas.

**After:**
- Added a storm guard (`this.world.now.sea < 0.65`): dolphins finish any leap already in progress and stay away in the worst
  of the storm (verified `0` dolphins joining at `sea = 0.92`).
- Replaced the fixed `±0.85 rad` pitch with a ballistic leap arc (`airFrac = 0.76`, short submerged swim between leaps) whose
  pitch follows the real tangent of the curve clamped to `±32°`, with subtle bank/roll into the bow wave and yaw aligned
  with the boat.
- Strengthened exit and re-entry splashes (`0.88` splash burst plus double `FoamField` foam collars at the surface break)
  and added faint submerged wake foam just after entry.

Parity & budget: identical on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles.

- Before: `docs/benchmarks/storm-shots/before_webgpu_p5_dolphins.webp`, `before_webgl_p5_dolphins.webp`
- After: `docs/benchmarks/storm-shots/after_webgpu_p5_dolphins.webp`, `after_webgl_p5_dolphins.webp`

## 6. Shore: wet sand, moving waterline, and rock foam

**Before:** The Teeth shoreline looked like a dry flat grey ramp meeting water with weak static foam and no wet-sand sheen.
`layout.ts` passed `-heightAt(x, z)` directly to `StormSea`, so offshore sea stacks were absent from the coast map and drew
no foam collars around their bases.

**After:**
- Added opt-in `TerrainSystem.setShoreSwash(time, strength)` (default `0` leaves `alpine-sandbox` and `tether-arena`
  unchanged): animated sinusoidal/noise waterline swash, richer wet-sand darkening (`0.38` vs `0.68` static), glossy wet
  roughness (`0.08`) that catches the sunset/sky reflection, and a delicate white swash lip along the lapping edge.
- Added `seaDepthAt(x, z)` in `layout.ts` (without altering `heightAt` / `depthAt` / `contactAt` / `footing`) to include
  `STACKS` perimeters in `StormSea`'s coast map, and increased `coastResolution` from `280` to `420` (`3.3 m` cells,
  baked once at load with zero per-frame cost).
- Upgraded `StormSea` shoreline surf with a clinging white foam collar around beaches, rocks, and stacks plus animated
  breaking wave-lip bands rolling shoreward.

Parity & budget: identical on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles, `95` draws / `370,419` tris on `high`
at `p6_shore`.

- Before: `docs/benchmarks/storm-shots/before_webgpu_p6_shore.webp`, `before_webgl_p6_shore.webp`
- After: `docs/benchmarks/storm-shots/after_webgpu_p6_shore.webp`, `after_webgl_p6_shore.webp`

## 7. Labels, compass, village trees, and phone clouds

**Before:** Over bright sunset skies, `"Ida / 280 m"` had only a bare faint text shadow and the compass strip was too translucent
to read `E` / `SE` / `S` cleanly. The hillside above Skarv looked sparse and speckled (`rnd() * 0.5` thinning, small `0.55–0.97`
scales, `5%` bare snags). On phone, `CloudSheet` used high-frequency ridged lumps with coarse sphere rings (`32×10`) and a tight
horizon projection (`dir.y + 0.16`), causing harsh streaky/blocky bands near the horizon. Distant `pine` impostors in
`hyperBiomes.ts` also cropped their orthographic bake box to `centerY = 9.2, radius = 6.4` (`y ∈ [2.8, 15.6]`), slicing off the
bottom `2.8 m` of every pine trunk so islet pines on `phone` appeared to hover above the ridge.

**After:**
- Wrapped `#marker-name` / `#marker-far` in a dark rounded pill container matching `#objective`, darkened the `#compass::before`
  fade backing, and brightened compass major labels and minor ticks for crisp legibility against bright peach/sunset skies.
- Increased village pine density on desktop (`medium: 420 → 640`, `high: 700 → 1080`; kept `phone: 165` to respect the
  `310,000` triangle limit), replaced speckled random thinning with smooth coherent coastal pine groves, increased scale to
  `0.78–1.22`, and trimmed snag share (`5% → 2%`).
- Tightened islet tree slope and margin checks in `world.ts` (`h >= 5.2`, `hMin >= 3.8` across `±3 m`, `slope <= 0.58`, slight
  slope embed) so pines never perch above coarse `phone` terrain triangles.
- Fixed `buildBiomeImpostor()` in `src/webgpu/foliage/hyperBiomes.ts` to compute its orthographic bake camera and billboard quad
  from `sg.lod[0]`'s real bounding box (while keeping `sg.radius` unchanged so LOD distances and budgets stay identical), keeping
  distant `pine` / `palm` / `fanPalm` trunks grounded all the way to the soil.
- Smoothed `CloudSheet` (`src/webgpu/sky/cloudSheet.ts`) with domain-warped multi-octave FBM banks, `anisotropy = 4`, finer
  dome rings (`40×18`), gentler horizon projection (`dir.y + 0.28`), and `detailFade` smoothing high-frequency lumps toward the
  horizon.

Parity & budget: identical on WebGPU and WebGL 2, `0` errors, `0` mid-play compiles. `p7_title`: `163` draws / `940,852` tris
(`high`); `p7_labels`: `129` draws / `741,207` tris (`high`); `p7_clouds_phone`: `60` draws / `105,259` tris (`phone`);
`p7_clouds_storm_phone`: `57` draws / `106,979` tris (`phone`).

- Before: `docs/benchmarks/storm-shots/before_{webgpu,webgl}_p7_{title,labels,clouds_phone,clouds_storm_phone}.webp`
- After: `docs/benchmarks/storm-shots/after_{webgpu,webgl}_p7_{title,labels,clouds_phone,clouds_storm_phone}.webp`

## Verification

- **`npm run test:external` (packed `fresnel-engine-9.0.0-rc.58.tgz`, real GPU):** passed.
  - 59 engine names imported by Storm Rescue — all public and documented.
  - WebGL 2: title after `6 s`, played to `"The light held"`, max **`79` draws** (limit `165`) and **`245,169` tris** (limit `310,000`).
  - WebGPU: title after `7 s`, played to `"Every lantern in Skarv"`, max **`91` draws** (limit `165`) and **`279,378` tris** (limit `310,000`).
  - Offline reload, `1.0.0 → 1.1.0` update, rollback, and re-release all passed.
- **High-tier real-GPU performance (Quadro P1000, `1280×720`, 5 s cruising after 1 s warmup):**
  - WebGPU harbour: `p50 = 16.70 ms`, `p95 = 16.70 ms` (`59.9 fps`), `drawsMax = 129`, `trisMax = 733,285`, `midPlayCompiles = 0`, `errors = 0`.
  - WebGPU storm: `p50 = 16.70 ms`, `p95 = 16.80 ms` (`59.9 fps`), `drawsMax = 98`, `trisMax = 345,543`, `midPlayCompiles = 0`, `errors = 0`.
  - WebGL 2 harbour: `p50 = 16.70 ms`, `p95 = 16.70 ms` (`59.9 fps`), `drawsMax = 129`, `trisMax = 733,287`, `midPlayCompiles = 0`, `errors = 0`.
  - WebGL 2 storm: `p50 = 16.70 ms`, `p95 = 16.80 ms` (`59.9 fps`), `drawsMax = 98`, `trisMax = 345,545`, `midPlayCompiles = 0`, `errors = 0`.
- **Dolphin storm guard (`life.dolphinsActive`, both WebGPU and WebGL 2, open water at `11 m/s`):**
  - `sea = 0.25`: `4` active; `sea = 0.64`: `4` active; `sea = 0.66`: `0` active; `sea = 0.92`: `0` active.
- **`tests/hyperFoliage.test.ts`:** 7/7 passed.
- **`npm run test:visual -- --backend=both` (parity proof):**
  - `foliage-mountain`, `foliage-tropical`, `curbside-city-day`, `curbside-lowkey`, `curbside-testlake`, `curbside-sterling`,
    `bay`, `studio-scene`, `studio-world`, and `studio-director` all passed on both WebGPU and WebGL 2.
  - `render-lab-plaza`, `curbside-city-night`, `curbside-northridge-{day,night}`, and `tether-match` differed from the `rc.57`
    approved baselines (captured on CI's software GPU); re-running those exact scenes on unmodified `origin/wip/stormrescue`
    (`8ead6e02`) on this same P1000 produced identical diff percentages to 2 decimal places (`3.16%`, `7.34%`, `0.71%`, `1.00%`,
    `1.22%`), proving our opt-in engine changes introduced `0.00%` visual regression. Also replaced `Math.random()` in
    `WeatherSystem`'s new `aRainVar` attribute with a deterministic integer hash so `WeatherSystem` never perturbs seeded PRNG
    streams. No approved pictures were modified.

## Round 2 (Job 24)

Merged `origin/main` (`9f7e122c`, `9.0.0-rc.60`) into `feat/storm-polish` (`c9ce6459`), then captured same-moment before/after
pairs on both WebGPU and WebGL 2 across `phone` (`844×390`) and `high` (`1280×720`) on the Quadro P1000.

1. **Phone storm (`p7_clouds_storm_phone`):**
   - Root cause: `world.ts` lifted `fogNightFloor` to `0.52` and added a bright `(0.08, 0.105, 0.145)` linear floor to `hazeColor`,
     while `post.ts` cut `skyBand` sharply at `dir.y = 0.18` (creating a bright horizontal band against the dark upper sky and
     washing near waves flat while turning distant pines paler than the sky behind them). Port/starboard nav lamp halos at
     `z = 1.06, x = ±0.98` sat partly tucked behind the cabin shoulders at the chase angle.
   - Fix: lowered `fogNightFloor` (`0.04 + 0.11 * haze`), deepened night storm `hazeColor` (`0.014, 0.021, 0.036` floor) and kept
     mid-range geometry fog darker (`× 0.56`) than the horizon mist veil, feathered `skyBand` smoothly up to `dir.y = 0.42`
     (`pow(..., 2.05)`), pushed `StormSea` and `post.ts` mist ramps back so near waves stay dark with crisp relief while the
     horizon stays hidden, softened `splashRing` (`0.36 → 0.10`, tighter Gaussian), and moved port/starboard nav halos slightly
     outboard (`±1.12, 2.42, 0.82`, `k = 0.86`, `size = 0.72 + k * 0.62`).
2. **Wake (`p2`, `p3`, `p4`, `p7_labels`):**
   - Verified `p2_storm_horizon` and `p3_rain` on current code: the earlier honeycomb was purely from shots taken before Point 4
     replaced Voronoi cells with domain-warped ridged FBM.
   - Thinned the harbour wake slab in `StormSea` (`wake.r * 0.85`, tighter `core` `1.02–1.44`, sharper `torn` cutout; keeping
     `FoamField`'s wake contract untouched so `tests/stormSea.test.ts` passes unchanged) so bright turquoise/slate water lanes
     clearly show through torn white V-wake ribbons in `p4_harbour`, `p7_labels`, `p2_storm_horizon`, and `p3_rain`.
3. **Shore fine dot/slat pattern (`p6_shore`):**
   - Root cause (isolated by controlled layer/pass bisect): `ContactShadowsNode` (`src/webgpu/post/post.ts:396-410`) uses
     interleaved gradient noise jitter whose isolines are parallel diagonal stripes; under the low `17.5 h` sun in `p6_shore`,
     `state = 0.52` waves sloped into the 8 contact-shadow rays (`dz > 0.02`), producing curved bands of diagonal dark ticks
     across the near teal water (`ao: true, contactShadows: false` is 100% smooth; `ao: false, contactShadows: true` brings the
     exact slats back).
   - Fix: disabled `contactShadows` for Storm Rescue in `external/storm-rescue/src/main.ts` (`settings: { lens: false,
     contactShadows: false }`, saving 1 half-res pass and 1 draw while keeping crisp PCF shadows), and added vertex `normal`
     attributes `(0, 1, 0)` on `ringGrid` in `stormSea.ts`.
4. **High-tier horizon clouds (`p4_harbour`, `p7_title`, `p7_labels`, `p2`, `p3`):**
   - Root cause: `VolumetricCloudsNode`'s default `block: 'auto'` marched 1 ray per `4×4` half-res block (`~0.1875×` rays),
     producing visible square chunks and speckles near the horizon.
   - Fix: set `this.sky.cloudSystem.quality.block = 2` inside `external/storm-rescue/src/world.ts`, leaving Curbside and TETHER
     untouched and eliminating all horizon cloud blocks and speckles on both renderers.
5. **Rain streaks (`p2_storm_horizon`):**
   - Confirmed `p2` was previously captured before Point 3; tightened `WeatherSystem`'s opt-in `fine` style further (`clear`
     fade `3.5–9.0 m` so near-lens drops never span the screen as bright bars, `len = 0.16 + rain * 0.14`, narrower `aRainVar`
     length range `0.45–0.90`, `opacity = 0.44 * rain`).

Parity, budget & performance (Quadro P1000, `0` errors, `0` mid-play compiles across all 16 captures):
- **`webgpu phone` (`844×390`):** `med = 16.6 ms` (`60.2 fps`), `p95 = 18.1 ms`, `maxDraws = 87`, `maxTris = 253,745`.
- **`webgl phone` (`844×390`):** `med = 16.7 ms` (`59.9 fps`), `p95 = 17.9 ms`, `maxDraws = 87`, `maxTris = 253,837`.
- **`webgpu high` (`1280×720`):** `med = 17.5 ms` (`57.1 fps`), `p95 = 22.2 ms`, `maxDraws = 163`, `maxTris = 944,269`.
- **`webgl high` (`1280×720`):** `med = 17.4 ms` (`57.5 fps`), `p95 = 27.6 ms`, `maxDraws = 163`, `maxTris = 944,269`.
  (`cloudSystem.quality.block = 2` trades ~`0.8 ms` on the P1000 for smooth horizon clouds; all phone limits remain comfortably green.)

- Before: `docs/benchmarks/storm-shots/j24_before_{webgpu,webgl}_p{2_storm_horizon,3_rain,4_harbour,6_shore,7_title,7_labels,7_clouds_phone,7_clouds_storm_phone}.webp`
- After: `docs/benchmarks/storm-shots/j24_after_{webgpu,webgl}_p{2_storm_horizon,3_rain,4_harbour,6_shore,7_title,7_labels,7_clouds_phone,7_clouds_storm_phone}.webp`

## Loading (Job 25)

Profiled cold loads and `longtask` entries on the Quadro P1000 (`phone` `844×390`, `high` `1280×720`) before changing anything:
- World build breakdown (`phone` / `high`): `GameSky` `829 ms` / `2,294 ms`, `StormSea + FoamField` `1,628 ms` / `1,633 ms`,
  `TerrainSystem` `505 ms` / `1,300 ms`, `plant()` `263 ms` / `545 ms`, `village + marks + wreck` `113 ms` / `211 ms`.
- A second blocking task (`1,669 ms` `phone` / `4,749 ms` `high`) happened because `main.ts` ran `play.render(...)` synchronously
  **before** calling `pipe.prewarm({ sliceMs: 60 })`.

Changes (separate commits, exact same output):
1. **`src/webgpu/core/tex.ts` (`40b99e34`):** cached per-octave `Float64Array` hash grids in `tileNoise` (bounded `256` entries,
   periods `<= 128`). Micro-benchmark: `seaFoamTexture` `859.9 → 82.6 ms` (**10.4×**), `buildBiomeTextureLibrary(256, 256)`
   `1,086.3 → 574.4 ms` (**1.9×**). Bit-for-bit equality verified in `tests/stormSea.test.ts` (`21/21`).
2. **`external/storm-rescue/src/layout.ts` (`af64ecf2`):** added exact mathematical bounding early-outs in `heightAt`, `rockAt`,
   and `seaDepthAt` so distant sea points skip `ISLES` / main-island `fbm` and `BREAKWATERS` / `STACKS` distance checks.
   Micro-benchmark: `seaDepthAt` `420²` `1,189.2 → 223.5 ms` (**5.3×**, sum `3645252.3` unchanged), `heightAt` `381²`
   `839.2 → 106.1 ms` (**7.9×**), `rockAt` `381²` `95.5 → 53.8 ms` (**1.8×**), `new StormSea(420)` `1,297.9 → 352.9 ms` (**3.7×**).
   Exact `===` equality across `41×41` grid points and all stacks verified in `tests/stormRescue.test.ts` (`10/10`).
3. **`external/storm-rescue/src/world.ts`, `game.ts`, `main.ts`:** added async `World.create(...)` yielding via `yieldToPaint()`
   between `GameSky`, `TerrainSystem`, `StormSea`, and village/forest assembly (updating the loading bar continuously), plus
   `game.prepareFrame(...)` so `main.ts` runs sliced `pipe.prewarm({ includeHidden: true, sliceMs: 60 })` **before** the first
   `play.render(...)`.

Cold-load before → after (Quadro P1000, `0` errors, `0` mid-play compiles, identical `p7_title`, `p4_harbour`, and
`p7_clouds_storm_phone` pictures):

| Config | Baseline `ready` | After `ready` | Δ `ready` | Baseline max task | After max task | Δ max task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `webgpu phone` | `7,076 ms` | **`3,481 ms`** | **−50.8%** | `3,646 ms` | **`835 ms`** | **−77.1%** |
| `webgl phone` | `6,184 ms` | **`3,591 ms`** | **−41.9%** | `3,579 ms` | **`841 ms`** | **−76.5%** |
| `webgpu high` | `13,678 ms` | **`8,457 ms`** | **−38.2%** | `6,472 ms` | **`2,312 ms`** | **−64.3%** |
| `webgl high` | `13,357 ms` | **`10,060 ms`** | **−24.7%** | `6,278 ms` | **`2,526 ms`** | **−59.8%** |

Remaining largest single tasks are `GameSky`'s `CloudSystem` 3D volume bake on `high` (`~2.3 s`) and `nightSky`/atmosphere setup
on `phone` (`~0.83 s`).

## Stranger play-through (Job 30)

Played Storm Rescue end-to-end on the Quadro P1000 (`webgpu`, `governor=0`) covering phone touch controls in portrait
(`393×700`, `360×640`) and landscape (`667×375` right- and left-handed, `844×390`), `choice` panel in both orientations,
sound off/on, settings/picture toggle, `Esc` / `P` / `Start` / D-pad menu navigation, hull breach (`sunk`), Nordlys
pick-up timeout, closing and reopening the tab mid-run from `localStorage`, both endings (`light` and `lanterns`), and
returning to the harbour (`#home`).

### Fixed in `8429bd50` (`external/storm-rescue/src/style.css`)
- **Landscape phone `adrift` overlaps (`<= 460px` tall):** the three `#cold` swimmer bars sat vertically over `#objective`
  and beside the chart; switched them to a compact horizontal pill strip centered beneath `#objective`, nudging `#notice`
  down (`top: calc(var(--t) + 112px)`).
- **Narrow landscape `#radio` (`<= 740px` wide):** `#radio` overlapped the `Astern` pedal and pushed near the notch;
  set `min-width: 0`, notch-safe width, and lifted it above the pedals (`bottom: calc(var(--b) + 92px)`).
- **Portrait phone overlaps (`<= 720px` tall):** `#compass` clipped near `#chart` (shifted left & narrowed), `#objective`
  and `#notice` collided with `#cold` when swimmers were listed (`--down: 52px` offset when `#cold` is visible, compact
  `#cold` and `#notice` padding).
- **Choice panel `#radio` overlap:** in `body[data-panel='choice']`, Maren's radio card sat behind "The Solveig" card;
  pinned it to `bottom: calc(var(--b) + 12px)` clear of both cards.
- Verified **`overlaps=[]`** and zero clipping across `393×700`, `360×640`, `667×375`, `667×375` left-handed, and
  `844×390`, with every screenshot inspected full-size.

### Fixed in the follow-up UX commit (`game.ts`, `ui.ts`, `input.ts`, `main.ts`)
- **`Esc` in Settings did nothing:** `ActionInput` ignores keyboard events on `<input>`, `<select>`, and `<textarea>`,
  and opening Settings immediately focuses `<input id="set-music">`. Added a capture-phase `Escape` handler in `ui.ts`
  for `panel === 'settings'` (works from both title and pause without unpausing, plays `'back'`), and routed `pause`
  (`P` / `Start`) while `panel === 'settings'` through `ui.nav('back')`.
- **Stale reload button in Settings:** changing `#set-quality` and changing it back left `#apply` visible; tracked
  `bootQuality` on the first `settings()` call so `#apply` hides when reverted to the active tier.
- **Gamepad D-pad wrap from blurred focus:** `ui.nav('up' | 'left')` with no focused element computed index `-2`, missing
  the last visible button on odd-length menus; anchored `cur = at < 0 ? (step > 0 ? -1 : 0) : at`.
- **Multi-touch camera drag:** guarded `pointerdown` with `if (this.dragging !== -1) return;` so a second thumb resting on
  the canvas does not hijack camera look.
- **Audio unlock on first drag:** added `'pointerdown'` alongside `'click'` and `'keydown'`.
- **Missing plain status notices:** added `ui.notice(...)` on `sunk()` (`"Hull breached — back to checkpoint"` /
  `"Hull breached — starting over"`) and when Nordlys rescues a swimmer (`"Nordlys picked up <name>"`).

### Checked and already working
- Sound mute/unmute ramps cleanly through WebAudio (`music`/`effects` `0 → 0.9`: `0.002 → 0.899` after `300–350 ms`).
- Closing the tab mid-run and reopening preserves the `home` checkpoint (`saved: 4`, `aboard: ['ida','liv','nils','jonas']`),
  shows `#continue`, and restores both endings (`light` → `"The light held"`, `lanterns` → `"Every lantern in Skarv"`,
  then `"Both endings seen. Skarv thanks you, Rescue Seven."`).
- `#home` cleanly returns to `mode: 'title'`, `panel: 'title'`.
- `tests/stormRescue.test.ts` (`10/10`), `npm run typecheck` (`0` errors), and the end-to-end browser verification all
  passed with `0` console or page errors. Note: only the real checkpoints in `RESUME` (`ida`, `home`, `choice`, `adrift`,
  `edda`, `return`) restore mid-way; any unrecognized stage falls back to `ida`.

- Before / after shots: `docs/benchmarks/storm-shots/j30_{before,after}_phone_{360x640,choice_393x700,667x375}.webp`,
  `j30_after_phone_667x375_lh.webp`, `j30_after_phone_844x390.webp` (`16–26 KB` each).
