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
