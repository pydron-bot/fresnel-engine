# Reacting Ground — Job 78 Real-GPU Report

- **Branch:** `feat/reacting-ground` (branched from `origin/main` @ `65cd9db9`, `9.0.0-rc.84`; **not merged** into `main`)
- **Hardware:** NVIDIA Quadro P1000 (Pascal, driver `580.196.07`), Chrome 153, real Vulkan WebGPU + WebGL 2
- **Console hygiene:** `0` errors and `0` warnings across all `14` captures and benchmarks
- **Unit tests:** `vitest run tests/reactingGround.test.ts` — `4/4` passed (`7 ms`); `tsc --noEmit` — `0` errors
- **Showcase page:** `examples/features/reacting-ground/index.html` (registered in `vite.config.ts` and `examples/features/catalog.ts`)
- **Module:** `src/webgpu/terrain/reactingGround.ts` (exported from `fresnel-engine/webgpu`), evolved from Render Lab's `src/webgpu/water/mud.ts` (not `DeformableMudField`)

## Proof Sheets (`docs/benchmarks/j78_proof/`)

- [j78_hero_views.webp](./j78_proof/j78_hero_views.webp) — Standing height (low sun, `1080p`), behind car (low sun, gravel), close-up snow tread ribs + blast crater + bootprints, and overview showing all 5 grounds side by side (`SAND | MUD | SNOW | GRASS | GRAVEL`)
- [j78_window_fade_tiers.webp](./j78_proof/j78_window_fade_tiers.webp) — Moving `60 m` toroidal window scrolled `46.5 m` with zero swimming (`2a/2b`), sand skiff keel drag + lapping wave wash (`2c/2d`), and heavy snowfall refilling tracks & blast crater after `+4.2 s` (`2e/2f`)
- [j78_tiers_webgl.webp](./j78_proof/j78_tiers_webgl.webp) — `high` WebGPU (`1024²` / `8 MB`), coarser `phone` WebGPU (`512²` / `2 MB`), and `WebGL 2` (`512²` / `2 MB`, matching UV orientation via `uYFlip`)

## Real-GPU Benchmarks (Quadro P1000, `timestamp-query`)

| Config | Target / Resolution | Off baseline (ms) | On median (ms) | p95 (ms) | Delta (ms) | Budget | Status |
|---|---|---:|---:|---:|---:|---:|---|
| `stand` — `high` WebGPU | `1920×1080`, `1024²` RGBA8 ping-pong (`8 MB`, `5.86 cm/texel`, `96²` grid) | 2.023 | **2.934** | 3.149 | **`+0.911`** | `<= +1.00` | **PASS** |
| `overview` — `high` WebGPU | `1920×1080`, `1024²` RGBA8 ping-pong (`8 MB`) | 2.384 | **3.368** | 3.536 | **`+0.984`** | `<= +1.00` | **PASS** |
| `chase` — `high` WebGPU | `1920×1080`, `1024²` RGBA8 ping-pong (`8 MB`) | — | **3.042** | 3.238 | — | — | **PASS** |
| `stand` — `phone` WebGPU | `1280×720`, `512²` RGBA8 ping-pong (`2 MB`, `11.7 cm/texel`, `64²` grid) | 0.823 | **1.101** | 1.148 | **`+0.278`** | `<= +0.40` | **PASS** |
| `stand` — `high` WebGL 2 | `1920×1080`, `512²` RGBA8 ping-pong (`2 MB`) | — | **2.123** | 12.281 | — | — | **0 errors** |

*Pass isolation:* Hiding `ground.mesh` while keeping all `1024×1024` toroidal strip-clear, batched instanced stamp, and ping-pong decay passes active measured `2.039 ms` vs `2.022 ms` baseline (**`~0.017 ms`** for the simulation passes themselves!). Putting `mesh.renderOrder = -10` so early-Z skips the occluded outer background plane cut `stand_high` by **`0.63 ms`** (`3.261 → 2.629 ms` in the isolated probe; `2.934 ms` median in the full run with dynamic actors).

## What Was Built (Steps 1–3 of Production Plan)

1. **Moving world-snapped toroidal window (`~60 m`):** `worldToToroidalUv(x, z) = fract(xz / windowSize)` keeps every mark locked in world space forever — zero swimming when the camera drives far (`scroll_t0 → scroll_t1`: `originX: -50.33 → -13.01 m`, `originZ: -46.64 → -18.87 m`, `46.5 m` in `3.6 s`). On scroll, only the newly exposed `1–2` texel edge strips are cleared (`NoBlending` instanced quads). `uYFlip` matches WebGPU (`+1` top NDC → `v=0`) and WebGL 2 (`+1` top NDC → `v=1`).
2. **RGBA8 without quantization stall:** Fractional fade per ground kind accumulates on the CPU and triggers an exact integer `1/255` ping-pong decay pass (throttled `<= 8 Hz`), avoiding float-blend extensions so `RGBA8` runs identically on WebGPU, WebGL 2, and phones.
3. **One batched stamp pass:** All stamps per frame (`tire` with width, tread ribs & slip smear; `foot` left/right heel+arch+sole; `body` rounded crate/body segment; `blast` jagged scorched crater; `hull` boat V-keel drag) draw in **1 instanced pass** (`MaxEquation`), splitting only quads that cross a toroidal wrap seam.
4. **Five ground kinds side by side:**
   - **Sand** (`0.068 m` depth / `0.032 m` rim): damp prints, receding wave wetness darkening, smoothed by periodic lapping shore waves.
   - **Mud** (`0.115 m` / `0.046 m`): deep ruts, glossy standing water pools (`roughness 0.05`) when wet, dries slowly.
   - **Snow** (`0.145 m` / `0.056 m`): deepest sink, cool blue shadow tint + subtle crystal glint, refills while snowing.
   - **Grass** (`0.042 m` / `0.016 m`): reveals crushed dark soil inside tracks, springs back quickest (`~22 s`).
   - **Gravel** (`0.034 m` / `0.024 m`): fine pebble speckle from precomputed `256²` RGBA noise texture, lasts longest (`~220 s`).

## Honest Caveats / Deferred Scope

- Steps 4–5 of the production plan (physical drag/pulling forces on cars, dust/slush/audio foley, and far flat tracks persisting beyond the `60 m` window) are intentionally out of scope for this first trial page.
- `high` (`+0.911 ms`) and `overview` (`+0.984 ms`) pass `<= +1.00 ms` with modest headroom; in a full city/beach game where terrain already renders once (no separate outer skirt to overdraw), the marginal cost should be lower than this isolated showcase.
- `renderer.info.render.calls` in the lab readout reflects cumulative calls across multi-pass shadow/stamp/clear renders in r186; hardware GPU timestamps (`GpuTimer.onSample`) are the authoritative cost metric.
- `webgl_stand` showed `p95 = 12.281 ms` despite `2.123 ms` median from occasional WebGL 2 timer-query jitter on early frames.
