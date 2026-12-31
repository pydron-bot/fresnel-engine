# Job 275 — Next Town on Another Core (`feat/town-core`): Verdict

Compared **`origin/feat/town-worker` (`fd13fb99a`)** vs **`origin/feat/town-beside` (`1265806f9`)** vs **main-thread small steps (`--alone`, matching `main` without a worker)** on **City → Port Sterling (`phone` tier, WebGPU Vulkan, Quadro P1000)**.

## Verdict

**Do NOT bring `feat/town-worker` or `feat/town-beside` into `main`.** Today's main-thread small steps beat the worker on both **longest frozen frame (`150 ms` vs `367 ms`, `2.45×` better)** and **time until ready (`23 s` vs `24 s`)** for City → Port Sterling on the `phone` tier, with identical `17 / 17 ms` driving/prep median frames and zero extra worker chunk (`32.6 kB`) or transfer complexity.

*(Note: `origin/feat/town-worker` (`fd13fb99a`) and `origin/feat/town-beside` (`1265806f9`) share the same `BesideWork` architecture, differing by only 7 lines in `town/ahead.ts` (singleton worker cache) and `town/coast.ts` (string bucket keys).)*

## Measured comparison (`scripts/travel-probe.mjs --route=city,sterling --tier=phone`, P1000 WebGPU)

| Metric | `feat/town-worker` (`BesideWork` ON) | Small steps on page (`--alone`, NO worker) | Delta (worker vs alone) |
| --- | ---: | ---: | --- |
| **Longest still frame (`stillMs`)** | **`367 ms`** (`45%` ready) | **`150 ms`** | **`+217 ms` worse (`2.45×`)** |
| **Hand-over `stillGoingOverMs`** | `83 ms` | `133 ms` | `-50 ms` |
| **Hand-over `taskMs`** | `44 ms` | `57 ms` | `-13 ms` |
| **Longest single step (`longestStepMs`)** | `102 ms` (`curbside-island-walls`) | `122 ms` (`distant lights`) | `-20 ms` (shader builds dominate both) |
| **Main-thread work (`workMs`)** | `6,799 ms` | `6,818 ms` | `-0.3%` (noise) |
| **Ready in (`readyInS`)** | **`24 s`** (`23,501 ms`) | **`23 s`** | **`+1 s` slower** |
| **Median frame (`drive / prep`)** | `17 / 17 ms` | `17 / 17 ms` | identical (60 fps) |
| **`ground, hills` step** | **`355 ms`** | **`36 ms`** | **`9.8×` slower** |
| **`coast` step** | **`428 ms`** | **`81 ms`** | **`5.3×` slower** |
| **Compiled in play** | `0` | `0` | identical |

## Why

1. **Worker overhead dwarfs Port Sterling's calculation:** spinning up the worker, structured-cloning the graph input, and transferring results cost `355 ms + 428 ms = 783 ms` vs `36 ms + 81 ms = 117 ms` running the exact same generator in small steps on the page.
2. **Shaders and asset decoding dominate total crossing time:** `prewarm` took `10.5–11.9 s` and `vehicles.glb`/`characters` took `3.9 s`; neither moves onto a calculation worker.
3. **Current `main` (`6360a9ea6`)** already ships Release 114's one-town-at-a-time iPhone crossing path (`2e0a013f9`) and keeps memory tighter without keeping a town worker resident.

Revisit `BesideWork` only for much larger procedural maps (e.g. Palmera's `~1 s` hills on weak phones) after shader-build spikes (`102–122 ms`) are reduced first.
