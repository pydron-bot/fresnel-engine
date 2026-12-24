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
