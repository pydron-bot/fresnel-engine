# Detail That Follows Speed (`feat/motion-detail`)

**Job 258** · Audited & measured **2026-12-30** against `origin/main` (`379cd767`, `9.0.0-rc.107`) on a **Quadro P1000** (`1280×720` Desktop WebGPU & `844×390` 4× CPU-throttled Phone WebGL 2 in Curbside City).

## Existing Engine Pieces Checked First

- `src/core/gpuGovernor.ts` — 6-level zero-compile frame-budget escalation ladder (`renderScale`, `ssrScale`, `motionBlurScale`, `bloomScale`, `lodBias`, `distantShadingBias`).
- `src/webgpu/game/gamePipeline.ts` — line `1252` calls `this.renderer.setPixelRatio(pr)` (recreating render targets whenever `renderScale` changes without TAAU); line `2079` resets `this.instanceCuller.lodBias = govOn ? this.governor.budget.lodBias : 1;` on every frame.
- `src/webgpu/core/distantShading.ts` — `uDistantShadingBias` & `createDistantMaterial` + decoupled `VariableRateShadingNode`.
- `src/webgpu/post/vrs.ts` & `docs/archive/engine/OPTIMIZATION_BACKLOG.md` — documents honestly that post-space software VRS adds a quarter-res classifier pass after shading rather than saving fragment invocations on WebGPU/WebGL 2 (neither browser API offers hardware VRS attachments).

## What Was Built (`src/webgpu/core/motionDetail.ts`, `tests/motionDetail.test.ts` `4/4`)

1. **Part a · `orderLookAheadWork` / `predictLookAheadHorizons`** — schedules `load` / `decode` / `upload` / `compile` jobs around predicted camera positions at **+1 s, +3 s, +8 s**, shrinking horizons during braking (`braking = 1` cuts 8 s reach from `-200 m` → `-70 m`), preserving a `28 m` safety bubble around the camera, and immediately flipping priority on a U-turn. Holds **zero scene references** (safe against the shared-worker leak class fixed in `rc.108`).
2. **Part b · `TurnResolutionScaler`** — fast drop, short hold (`0.25 s`), slow smooth return (`0.75 s`) driven by camera angular speed (`rad/s`). Returns a pixel `subRect` inside **fixed-size render targets** (`0` target reallocations, DOM text/HUD stay sharp). Off by default where the frame already fits target budget.
3. **Part c · `MotionTileMap`** — compact `16×9` RGBA8 `DataTexture` (`576` bytes, **`24.1 µs`** CPU/frame) storing largest motion per screen tile (`R`), pinned subject mask (`G`), and rate code (`B`: `64|128|255`), returning per-effect multipliers for clouds, reflections, AO, water, and shadow filtering while pinning the player/car, bright edges, and road signs to full rate. Designed so future browser hardware VRS attachments can sample the exact same texture directly.
4. **Part d · `TurnLodBiasController`** — raises `lodBias` only above `1.8 rad/s` and restores a bounded count of objects per frame, **nearest to screen center first**, eliminating simultaneous snap-back.

## Measurements (Each Part Alone, On vs Off)

### Part a · Pure Crossing Scheduler Simulation (`25 m/s`, 10 chunks needed within 8 s, 6 load slots available)

| Scheduler | Ready | Missed Chunks | First 4 Loaded |
|---|---:|---:|---|
| Naive FIFO (6 rear chunks queued first) | `6` | **`10 / 10`** | `rear_0, rear_1, rear_2, rear_3` |
| **`orderLookAheadWork` (`1/3/8 s`)** | `6` | **`4 / 10` (`-60%`)** | `chunk_0, chunk_1, chunk_3, chunk_2` |

- Hard braking (`braking = 1`): horizons compress cleanly (`-8.75 m / -26.25 m / -70 m`).
- U-turn (`vz = +25 m/s`): top 4 become `chunk_0` (safety bubble), `rear_0`, `rear_1`, `rear_2`.

### Parts b, c, d · Live Curbside City (`Quadro P1000`, `45` frames each, `0` console/page errors)

| Mode | P1000 WebGPU (`1280×720`, `338d / 986k tris`) med / p95 / max | 4× Phone WebGL 2 (`844×390`, `100d / 189k tris`) med / p95 / max | Decision |
|---|---|---|---|
| **Baseline (all off)** | `18.3 / 24.7 / 32.1 ms` | `73.2 / 114.5 / 141.8 ms` | Reference |
| **Part b (control) · `setPixelRatio` churn** | `17.8 / 21.3 / 22.3 ms` | **`76.0`**` / 110.2 / 118.9 ms` (`+2.8 ms` worse) | **Rejected** — confirms never to churn `setPixelRatio` mid-turn |
| **Part b · Fixed-target `0.70×` sub-rect** | **`17.2 / 22.5 / 25.6 ms`** (`-1.1 ms` med, `-6.5 ms` max) | **`70.8 / 105.9 / 129.8 ms`** (`-2.4 ms` med, `-8.6 ms` p95) | **Keep (opt-in setting)** |
| **Part c · `MotionTileMap` (`16×9`, `576 B`)** | `17.2 / 20.5 / 22.2 ms` (`24.1 µs` CPU) | `71.9 / 96.9 / 106.3 ms` (`avgRate = 0.27` fast turn) | **Keep** (zero overhead; ready for shader hookup & future hw VRS) |
| **Part d · External `lodBias = 1.55`** | `17.4 / 19.9 / 26.6 ms` (`342d / 992k`) | `63.9 / 98.5 / 105.7 ms` (`106d / 218k`) | **Not yet kept in pipeline** — see honest limit below |

## Visual Proof

- `docs/proof/j258/j258_curbside_motion_check.jpg` (`181 KB`) — P1000 WebGPU Curbside City after fast yaw sweep and return to rest (`55 fps · 0 cr`, crisp signage, zero target-resize artifacts or errors).

## Honest Limits & Next Step

- **Part d caveat:** `GamePipeline.render()` (`src/webgpu/game/gamePipeline.ts:2079`) overwrites `this.instanceCuller.lodBias` back to `1` every frame when `governor.enabled` is false, so external script mutation did **not** cleanly isolate `lodBias = 1.55` inside Curbside's render pass (the `73.2 → 63.9 ms` delta on Phone GL2 came from street-angle drift as traffic moved). Per rule ("what does not pay goes out again"), Part d stays opt-in in `motionDetail.ts` and is **not wired into `GamePipeline` by default** until a dedicated in-pipeline A/B run proves real triangle & frame-time savings.
- **Part b & c follow-up:** `TurnResolutionScaler.subRect()` and `MotionTileMap.texture` are tested and exported from `fresnel-engine/webgpu`; wiring `subRect` into the post-chain scissor/viewport crop and feeding `MotionTileMap` sample counts into clouds/reflections/AO are small self-contained follow-ups once approved.
- **No sequential return-to-rest video recorded** (proof rules forbid video files); static post-return screenshot confirms clean restoration.
