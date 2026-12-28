# Job 120 — Evening Meadow Final Polish (`feat/better-grass-3`)

Branched from `feat/better-grass-2` (`19559c9e`), leaving `feat/better-grass-2` untouched. Stops after completing all 6 items; `0` WebGPU + `0` WebGL 2 errors across every tier and `hyper-foliage`.

## Changes (All 6 Items)

1. **Seed heads (`examples/features/grass/meadowFlora.ts`):** replaced flat tan ribbon with a crossed visible slender stalk + central rachis and **12 spirally staggered 3D spikelet grains (`<= 0.9 cm` total thickness)**. Smoothly hidden within `1.45–2.15 m` of the camera so none ever loom across the foreground lens.
2. **Wildflowers (`meadowFlora.ts`):** upgraded flat star blooms to **2 curved basal leaves at the foot**, **steeply cupped 6-petal 3D blossom heads**, **raised 3D warm yellow center domes**, and **per-flower randomized head tilts** (`0.20–0.68 rad`).
3. **Color & dead blades (`examples/features/grass/meadowField.ts`):** broadened ground & blade palette to mix cool blue-green, lush green, warm olive clumps (varying in hue and height), straw tips (`t > 0.58`), and **~`8%` scattered dead golden-brown blades** (up to `16%` inside drier drifts).
4. **Far edge (`meadowField.ts`):** extended `LOD2` fade to `42→108 m` shrinking cleanly to `0.0` height (`farSettle 1.0 → 0.88` over `46→106 m`) with aligned Lambert diffuse shading so field meets hill smoothly from eye level (`1.05 m`) and `3 m` up.
5. **Trees (`src/webgpu/foliage/hyperTrees.ts` + `examples/features/grass/main.ts`):**
   - Root cause of bright yellow tree glow: `SEASON_CFG.Summer.tint` was warm-yellow (`0xdddcc8`), `sage` biased toward yellow (`0.92, 0.96, 0.78`), `summerCol` multiplied albedo by `1.16` (above physical), and `examples/features/grass/main.ts` lit `sky.sunIntensity = 2.05` while passing `warmSun * 1.32` to the meadow.
   - Fixed in `hyperTrees.ts`: neutral `Summer.tint = 0xd2ded0`, balanced `sage = vec3(0.84, 0.96, 0.85)`, `summerCol` `mul(0.86)`, and gentle SSS cap (`0.24`, max `0.22`). Unified `sky.sunIntensity = 1.38` with `warmSun` and `treeSun` in `examples/features/grass/main.ts`.
   - Before/after of `hyper-foliage` (`?scene=arboretum&tier=high&season=Summer`): `docs/benchmarks/j120_proof/hf_before_after.webp`.
6. **Phone (`meadowField.ts`, `main.ts`):** reduced phone terrain segments (`96 → 44`) and grove count (`9×3 → 6×2` trees) while increasing phone tuft coverage to **`28,557–30,202` blades** inside **`34k–38k` grass tris (`41k–52k` ALL scene tris `< 60,000`)** at **`0.0 ms`** (`<= 0.8 ms` budget).

## Quadro P1000 Final Measurements (`0` errors)

| Config | View | `on` / `off` ms | **`grass` ms** (budget) | `totalBlades` (target) | `grassTris` / **ALL tris** | Bare ground `%` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **High `1920×1080` WebGPU** | `chase` | 21.4 / 19.1 | **2.3** (`<= 4.0`) | **193,749** (`120k–200k`) | 331k / 401k | **9.41%** |
| High `1920×1080` WebGPU | `eye` | 20.4 / 18.0 | **2.4** (`<= 4.0`) | **198,119** (`120k–200k`) | 390k / 460k | **3.53%** |
| High `1920×1080` WebGPU | `three` (3 m) | 20.3 / 17.6 | **2.6** (`<= 4.0`) | **187,684** | 282k / 348k | — |
| High `1920×1080` WebGPU | `backlit` | 21.0 / 18.5 | **2.6** (`<= 4.0`) | **197,224** | 368k / 435k | — |
| High `1920×1080` WebGPU | `high` (20 m) | 19.7 / 17.5 | **2.1** (`<= 4.0`) | **182,894** | 252k / 314k | **49.37%** |
| **Ultra `1920×1080` WebGPU** | `chase` | 29.2 / 23.7 | **4.9** (`<= 8.0`) | **346,004** (`300k+`) | 546k / 678k | **2.41%** |
| Ultra `1920×1080` WebGPU | `eye` | 27.9 / 22.4 | **5.5** (`<= 8.0`) | **350,945** (`300k+`) | 618k / 751k | — |
| **Phone `390×844` WebGPU** | `chase` | 2.0 / 2.1 | **0.0** (`<= 0.8`) | **28,557** (`25k–40k`) | 34.2k / **41.3k** (`< 60k`) | — |
| Phone `390×844` WebGPU | `eye` | 2.2 / 2.1 | **0.0** (`<= 0.8`) | **30,202** (`25k–40k`) | 38.4k / **52.2k** (`< 60k`) | — |

WebGL 2 `1280×720` High: `441 fps`, `57` draws, `296k` tris, **`0` errors**.

## Proof WebPs (`docs/benchmarks/j120_proof/`)

`high_chase_on`, `high_eye_on`, `high_three_on`, `high_backlit_on`, `high_high_on`, `high_flower_macro`, `ultra_chase_on`, `phone_chase_on`, `webgl2_chase_on`, `webgl2_three_on`, `hf_before_after`.
