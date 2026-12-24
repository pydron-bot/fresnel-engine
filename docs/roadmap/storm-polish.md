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
