# Job 204 Pass 3 Proof — Knit Cardigan, A-Line Skirt & Wool Coat

Branch: `feat/person-wardrobe` (follows accepted denim jacket `ddfff5cc`, per `17:30 UTC` directive *"Cardigan and coat wait until after 205, then the same way of sewing"*).

## Root Causes Fixed

1. **Inverted viewer-left front panel winding across ALL 3 outfits (`outfits.ts`):** `frontR`, `bandFR`, `placketR`, and `lapelR` had `flipWinding: side < 0`, even though both `frontL` (`gap..+0.99`) and `frontR` (`-0.99..-gap`) sweep left-to-right in `+X`. That inverted `frontR` normals inward (`rAvgNz = -0.25` to `-0.12`), causing the "left front shows its inside" shading bug. Setting `flipWinding: false` fixed all three outfits symmetrically:
   - `denim-jacket`: `lAvgNz = +0.73` (`4` neg), `rAvgNz = +0.75` (`0` neg)
   - `knit-cardigan`: `lAvgNz = +0.76` (`4` neg), `rAvgNz = +0.78` (`0` neg)
   - `wool-coat`: `lAvgNz = +0.76` (`0` neg), `rAvgNz = +0.75` (`1` neg)
2. **Applied accepted denim jacket tailoring (`naturalFit: true`, `straightPlacket: true`, `noPinBelowTop: true`, `shellPad: 0.004`, `noSleeves: true` on inner tops):** eliminated costume shoulder corners, sleeve rags, and inner-sleeve wrist poke-through on both `knit-cardigan` and `wool-coat`.
3. **Knit cardigan plackets, hem & folds (`outfits.ts`, `fabricShader.ts`):** aligned `cardigan_placketL/R` flush along the inner edge of `frontL/R` (`+3.5 mm`, zero twist/overlap), softened knit-only rib contrast (`ribH * 0.16 + 0.88`), melange noise (`0.42 → 0.14`), bump strength (`0.034 → 0.018`), and crease relief (`0.35 → 0.16`) — zero sawtooth teeth, zero static noise. Gated strictly by `isKnit` so denim jacket rendering stays untouched.
4. **A-line skirt perimeter & walk skinning (`outfits.ts`, `bodyModel.ts`, `main.ts`):** `halfWaistCm` is already half-girth, so `halfW = lerp(halfWaistCm * 1.48, ...)` was stuffing nearly **3×** the 3D hem perimeter onto the skirt ellipse, causing crumpled sides, hoop bell, and rear ballooning. Matched `halfW = lerp(halfWaistCm * 0.74, halfWaistCm * 0.50, v)` 1:1 with the 3D ellipse, matched `hint === 'skirt'` thigh-tracking split (`smoothstep(-0.042, 0.042, x)`) to the coat, and halved runtime sway (`0.004` walk / `0.008` run).
5. **Wool coat lapels, cuffs & sweater neck (`outfits.ts`, `bodyModel.ts`):** rebuilt `coat_collar` using the jacket's clean fold, laid `coat_lapelL/R` flush (`+5.5 mm`) on `frontL/R`, matched `sweater_neckF` scoop curve to `sweater_front`, and tightened lower coat thigh tracking (`smoothstep(0.60, 0.92, y)`). Zero knee clipping during walk; clean wrist cuffs.

## Quadro P1000 Measurements (Vulkan WebGPU + WebGL 2)

| Shot | Backend | Draws | Tris (Whole Woman) | Frame Time | Compiled After Start | Errors / Warnings |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `knit-cardigan` High rest (`front/three/side/back`) | WebGPU | 12 | 111,103 | 18.1–19.7 ms | 0 | 0 / 0 |
| `knit-cardigan` Phone walk (`three` day / `side` evening) | WebGPU | 12 | 22,723 | 6.0–11.0 ms | 0 | 0 / 0 |
| `knit-cardigan` High rest (`front`) | WebGL 2 | 12 | 111,103 | 11.5 ms | 0 | 0 / 0 |
| `wool-coat` High rest (`front/three/side/back`) | WebGPU | 12 | 115,767 | 18.0–22.7 ms | 0 | 0 / 0 |
| `wool-coat` Phone walk (`three` evening) | WebGPU | 12 | 24,237 | 7.0 ms | 0 | 0 / 0 |
| `wool-coat` High rest (`front`) | WebGL 2 | 12 | 115,767 | 11.4 ms | 0 | 0 / 0 |
| `denim-jacket` High rest check (`front`) | WebGPU | 12 | 114,635 | 17.5 ms | 0 | 0 / 0 |

All 14 captures visually inspected in `docs/benchmarks/j204_p3_proof/`. `tsc -p tsconfig.examples.json --noEmit` exited 0. `bake.mjs` seam check: `7.37–7.50 mm` max.
