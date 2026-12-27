# Job 117 — One Meadow, Real Blades (`feat/better-grass-2`)

Built fresh from `origin/main` (`ef2704a5`) following the **2026-12-27 20:45 UTC** rewritten specification (`examples/features/grass/` only — zero town edits, stopped for owner review before town integration).

## Architecture

- **Real blade primitive (`examples/features/grass/realBlade.ts`):**
  - Single **opaque** tapered ribbon — **zero `alphaTest`** at any distance (preserves hardware early-Z).
  - Three LOD geometries: **LOD0 = 7 segments** (15 verts / 13 tris), **LOD1 = 3 segments** (7 verts / 5 tris), **LOD2 = 1 triangle** (3 verts / 1 tri).
  - Foot width **`0.55–1.2 cm`** (`0.0055–0.012 m`), length **`25–50 cm`**, cubic Bezier curve in the vertex shader with arc-length normalization (`chord + control-net` mean) so blades preserve exact length when bent.
  - Analytical curve tangent normals turned outward **`±38°`** at left/right edges, flipped on back face via `frontFacing`, and smoothly blended to the ground normal with distance (`9→34 m`) to eliminate far-field sparkle.
  - **Never thinner than a pixel:** view-space edge-on widening (`edgeOn = 1 - smoothstep(0, 0.45, faceAlign)`) plus minimum projected pixel width clamp (`dist * pixelAngle * 1.22`). Density-reduced mid/far zones scale blade width proportionally to maintain visual cover.
- **Full meadow (`examples/features/grass/meadowField.ts`):**
  - **Voronoi clumps (2×2 cell lookup in compute):** pulls roots gently toward shared tuft centers (`0.36` near / `0.24` mid / `0.10` far) with blended lean, height bias, yaw bias, and tint plus per-blade disorder.
  - **Exact ground color match:** terrain and every blade share `sampleMeadowGround()` reading a seamless `256×256 RGBA8` mipmapped periodic noise texture (dark thatch root near, exact ground color at root & beyond, warmer sunlit tip, backlit evening translucency strongest at tip).
  - **Wind & car tracks:** slow wide gust wave + quick flutter (both scaled by `t²` so roots stay locked), analytic oriented-box car shadow on blades, and a CPU-stamped `256×256 RGBA8` persistent tire-press/push trail (`MeadowTrail`).
  - **Few draws:**
    - **WebGPU:** 2-pass compute (`resetArgs` + `cullSort`) places, Voronoi-clumps, frustum-culls, and sorts surviving blades into **3 indirect draw buffers** (`42 → 45` total scene draws = **3 grass draws**).
    - **WebGL 2 fallback:** CPU-culled instanced arrays (1 draw per LOD = **3 grass draws**, `45` total scene draws), sharing the exact same blade shader.
- **Key fix discovered during capture:** every zone's `rMax` must remain strictly inside `(grid * spacing * 0.5) - warpMax`, and all `smoothstep` calls must use strictly ascending `edge0 < edge1` (`1 - smoothstep(lo, hi, x)`), because inverted `smoothstep(hi, lo, x)` is undefined behavior on Vulkan/WGSL.

## Measurements (Quadro P1000, `deviceScaleFactor: 1`)

- **Console/page errors:** WebGPU **`0`**, WebGL 2 **`0`**.
- **High `1920×1080` WebGPU (budget ≤ 3.0 ms, 19-frame median `grass = on − off`):**

| Camera | Off (ms) | On (ms) | Grass GPU (ms) | Draws | LOD0 (7-seg) | LOD1 (3-seg) | LOD2 (1-tri) | Total Blades | Grass Tris |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `chase` | 19.9 | 22.5 | **2.6** | 42 → 45 | 13,164 | 9,508 | 4,687 | 27,359 | 223,359 |
| `eye` | 19.3 | 20.4 | **1.1** | 41 → 44 | 14,153 | 9,309 | 4,650 | 28,112 | 235,184 |
| `backlit` | 18.8 | 20.3 | **1.5** | 42 → 45 | 13,381 | 9,533 | 4,645 | 27,559 | 226,263 |
| `high` (20 m) | 18.2 | 19.6 | **1.4** | 41 → 44 | 5,391 | 11,097 | 4,730 | 21,218 | 130,298 |

- **Phone `390×844` WebGPU (budget ≤ 0.8 ms, 41-frame interleaved steady-state median):**

| Camera | Off (ms) | On (ms) | Grass GPU (ms) | LOD0 | LOD1 | LOD2 | Total Blades |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `chase` | 2.15 | 1.85 | **−0.30** *(within ±0.3 ms jitter)* | 939 | 566 | 191 | 1,696 |
| `eye` | 1.95 | 2.00 | **+0.05** | 1,042 | 574 | 202 | 1,818 |

- **WebGL 2 (`1280×720` High, CPU-tiled fallback, 3 grass draws):** `0` errors, `163 fps`, `lod0 = 7,181`, `lod1 = 7,196`, `lod2 = 6,288` (`20,665` blades, `214k` total scene tris).
- *Honest notes:*
  - The WebGL 2 CPU-tiled fallback uses a simpler hard outer cutoff at `58 m` rather than the WebGPU path's domain-warped height feathering; it can gain the same fade when approved for towns.
  - Phone (`390×844`) is currently tuned conservatively (`~1.7k–1.8k` visible blades, `~0.0–0.1 ms` grass delta) and has headroom to raise blade count further once reviewed.
  - Distant horizon hills use simple grouped ellipsoid silhouettes (`car.ts` uses a procedural coupe) solely to stage the meadow review scene.

## Proofs

- **Milestone A (480 close-up blades vs Round 5):**
  - ![Milestone A vs Round 5](j117_proof/j117_ma_vs_r5.webp)
  - ![Milestone A 1080p closeup](j117_proof/j117_ma_closeup_1080.webp)
- **Full meadow (`1920×1080` WebGPU):**
  - Chase camera (ON): ![chase on](j117_proof/high_chase_on.webp)
  - Chase camera (OFF): ![chase off](j117_proof/high_chase_off.webp)
  - Eye level (ON): ![eye on](j117_proof/high_eye_on.webp)
  - Backlit sun (ON): ![backlit on](j117_proof/high_backlit_on.webp)
  - **20 m hide-the-grass edge test:** ON ![high on](j117_proof/high_high_on.webp) | OFF ![high off](j117_proof/high_high_off.webp)
  - **Moving-camera shimmer strip (6 stepped frames, `t+0.00 s` → `t+0.70 s`):** ![motion strip](j117_proof/high_motion_strip.webp)
- **Phone (`390×844` WebGPU) & WebGL 2:**
  - Phone chase: ![phone chase](j117_proof/phone_chase_on.webp)
  - WebGL 2 chase: ![webgl2 chase](j117_proof/webgl2_chase_on.webp)
