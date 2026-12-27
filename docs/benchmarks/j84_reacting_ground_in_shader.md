# Job 84 — Tracks Directly in Curbside's Ground Shaders (`feat/reacting-ground-trial`)

- **Branch:** `feat/reacting-ground-trial` (throwaway trial branch, **not merged**)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU, fixed `1280×720`, `--disable-gpu-vsync --disable-frame-rate-limit`, `governor=0`, WebGPU `timestamp-query`, `0` errors)
- **Unit tests:** `vitest run tests/reactingGround.test.ts` — **`4/4` passed**

## Architecture (Zero Overlay Mesh, 1 Extra Texture Binding, Zero Play-Time Compile)
- `src/webgpu/terrain/reactingGround.ts`: added `attachOverlay: false`, `skipRtPasses` isolation toggle, `setEnabled(on)` uniform (`0/1`, zero recompile), and `sampleDeform(worldXZ)` exposing the single tracked toroidal `RGBA8` deformation texture (`deformNodes` swapped ping-pong without recompiling).
- `examples/curbside-city/island/reactGroundHook.ts`: shared hook injecting:
  - `applyReactGroundToTerrainColor()` into `islandGround.ts` (`colour()` masked by `1 - water`, and `mountainColour()` for sloping terrain — sand, snow, grass, dirt) using **`dFdx`/`dFdy` screen-space slope relief from 1 single texture fetch** (no extra noise texture!).
  - `applyReactGroundToRoadSnow()` into `islandPaving.ts` — dry paved asphalt stays **100% untouched**; tracks carve through snow lying on roads only when `islandEnv.snow > 0.08`.
- `examples/curbside-city/game.ts`: initialized **before** `enhanceCurbsideVisualParity()` (bound at boot — zero play-time shader compile!), stamping staggered 4-rib tire tracks when driving AND alternating left/right bootprints (`shape: 'foot'`) when on foot.

## Fixed-Res GPU Timing (`OFF → shader-only → full ON → OFF`, `governor=0`)

| Scene | Tier (Res / VRAM) | `OFF` (1) | `Shader only` | **`Full ON`** | `OFF` (2) | Delta (`Full ON - OFF2`) | Limit |
|---|---|---:|---:|---:|---:|---:|---:|
| Low Key Beach | `high` (`1024²` / 8 MiB, `scale=1.0`) | 10.919 ms | 7.746 ms | **6.424 ms** | 6.071 ms | **+0.353 ms** | ≤ 1.0 ms (**PASS**) |
| Low Key Beach | `phone` (`512²` / 2 MiB, `scale=0.78`) | 2.775 ms | 2.556 ms | **2.276 ms** | 2.189 ms | **+0.087 ms** | ≤ 0.4 ms (**PASS**) |
| Northpass Off-Road | `high` (`1024²` / 8 MiB, `scale=1.0`) | 11.369 ms | 11.788 ms | **11.931 ms** | 11.928 ms | **+0.003 ms** | ≤ 1.0 ms (**PASS**) |
| Northpass Off-Road | `phone` (`512²` / 2 MiB, `scale=0.78`) | 4.030 ms | 3.620 ms | **3.441 ms** | 3.368 ms | **+0.073 ms** | ≤ 0.4 ms (**PASS**) |

> **Why did Northpass on `high` lose 7 fps (`30 → 23 fps`) in Job 81?**
> Removing the duplicate `96²` overlay mesh draw + overdraw dropped the RT pass cost to **`+0.143 ms`** (`11.788 → 11.931 ms`, and `+0.003 ms` vs `OFF2`). Job 81's overlay mesh rendered an extra `18,432` triangles across the screen over `islandGround` while moving at `77 km/h`.

## Visual Proof Sheets
- [j84_lowkey_beach.webp](./j84_proof/j84_lowkey_beach.webp):
  - Dry Sunset Beach tire tracks (`OFF` vs `ON` directly inside sand shader, zero overlay, zero clipping).
  - Close-up alternating left/right lugged bootprints pressed into dry sand beside the tire ruts.
  - Low Key dry paved street negative test (stays untouched).
- [j84_northpass_snow.webp](./j84_proof/j84_northpass_snow.webp):
  - Sloping Northpass off-road snow meadow (`OFF` vs `ON` — crisp shadowed lugged ruts hugging exact terrain slope!).
  - Close-up alternating left/right bootprints in snow between grass tufts.
  - Honest note on `np_snowroad_on`: Northpass's existing road shader already carves bare dark wheel lanes down the asphalt at `snow = 0.95`, and our stamped trail ran onto the left grass verge behind the parked car near the guardrail rather than down the middle of the lane.
