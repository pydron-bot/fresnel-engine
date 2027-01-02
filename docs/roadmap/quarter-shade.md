# Job 444 — Cheaper Contact Shadows at Quarter Size (`feat/quarter-shade`)

**Verdict: KEEP as opt-in setting (`quarterAo: false` by default) — saves `-1.650 ms` (`-59.1%`) pure AO on Curbside High (`1920×1080`, Quadro P1000 WebGPU), beating the `>= 1.0 ms` goal by `+0.65 ms` with zero visible halos at 200% zoom.**

Branched from `origin/wip/train-129` (`4c7ded799`).

## What Changed

1. **`src/webgpu/core/features.ts`:**
   - Added `quarterAo: false` to `DEFAULTS` and a matching toggle control under `GROUPS` (`Quarter-size AO`).
   - All `PRESETS` (`Phone`, `Low`, `Medium`, `High`, `Ultra`) are untouched — `quarterAo` stays **off by default**.
2. **`src/webgpu/post/post.ts` (`BilateralAoNode`):**
   - When `s.quarterAo` is enabled, `aoNode.resolutionScale = 0.25` (`480×270` at 1080p) and `BilateralAoNode` runs:
     1. **`AO quarter depth+normal` (`480×270 rgba16float`, `NearestFilter`, `1.0 MB`):** downsamples full-res `depth` + `normal` **once**, picking the nearest valid sample of a 2×2 tap pattern inside each 4×4 block so thin poles, cars, and people keep their foreground depth paired with its exact normal.
     2. **`AO denoise H` & `AO denoise V` (`480×270 rgba8unorm`):** read only the L2-resident quarter-res `rtDN` texture (zero full-res `1920×1080` texture reads during denoising). The lakebed guard reconstructs world Y directly from quarter-res `viewZ`.
     3. **One inline depth-guided 4-tap bilateral upsample:** reads full-res `depth` **once**, compares against the 4 surrounding quarter-res `rtDN.a` (`-viewZ`) texels (`sigma = max(0.04 * z0, 0.08)`), blends by `bilinear * exp(-(dz/sigma)^2)` with `NearestFilter` so hardware filtering never smears across silhouettes, and falls back to the nearest-depth tap when `wSum <= 1e-4`. Zero full-res normal fetches during upsampling.
   - When `quarterAo` is `false` (default), `rtDN` / `matDN` are never allocated and the existing half-res path runs untouched (`208` pipelines).

3. **Mended after review:** `quarterAo` is in `CHAIN_KEYS`, so switching it in play (Render Lab's toggle, `pipeline.set`) rebuilds the chain at once, and in `GAME_SETTING_OVERRIDES` (off), so `clearOverrides('quarterAo')` turns it off again.

## Quadro P1000 WebGPU Results (`1920×1080`, `map=city`, `tier=high`, `hour=13`, `rain=0`)

`0` console errors, `pipeline creation failed = false`, `newPipes = 0` during play on every run (`+1` static pipeline when `quarterAo: true` for the new `AO quarter depth+normal` pass: `208 → 209`).

| AO Pass | Half-res (`960×540`, default) | Quarter-res (`480×270`, opt-in) | **Δ** |
|---|---:|---:|---:|
| `AO quarter depth+normal` (`480×270`) | `0.000 ms` | `0.247 ms` | `+0.247 ms` |
| `GTAO / AO` | `1.916 ms` | `0.606 ms` | **`-1.308 ms`** |
| `AO denoise H` | `0.405 ms` | **`0.043 ms`** | **`-0.362 ms`** |
| `AO denoise V` | `0.470 ms` | **`0.055 ms`** | **`-0.415 ms`** |
| Inline 4-tap upsample *(delta in `late layer: scene colour`: `1.009 - 0.819`)* | `0.000 ms` | `0.190 ms` | `+0.190 ms` |
| **Pure AO Total** | **`2.791 ms`** | **`1.141 ms`** | **`-1.650 ms` (`-59.1%`)** |

- **Vs Job 438 naive quarter-res** (which read full-res depth+normal in `denoise H/V` and upsample): net AO savings jumped from **`-0.646 ms`** to **`-1.650 ms`** (**2.55×** larger win).
- **Total GPU frame:** `quarter` measured **`20.804 ms`** (vs **`22.55–22.79 ms`** clean `origin/wip/train-129` `city_high` baseline measured in Jobs 442/443 → **`-1.75` to `-1.98 ms`** net total frame win). *(Honest note: the same-session `half` runs measured `25.62–25.89 ms` because `prePass`/`scenePass` sat higher at `3.84 / 13.06 ms` vs their normal `2.59 / 10.76 ms` during host contention, while all AO, SMAA, bloom, and canvas passes remained identical to Job 438.)*

## Visual Check (200% Zoomed Crops)

Proof sheet: [quarter_shade_sheet.jpg](../proof/j444/quarter_shade_sheet.jpg) (top: full 1080p frames; below: `200%` `Image.NEAREST` crops + `6×` abs diff).

- **Lamppost pole, curb, blue mailbox, palm trunk, purple planter, storefront plinth & stools:** razor-sharp edges, **zero bright or dark halos**, soft crevice grounding virtually identical to half-res.
- **Player car & yellow taxi:** clean contact shadows, identical bumper/wing/diffuser edges.
- **Diff highlights** on the two pedestrians (`8.70/255`) and exhaust puff (`2.07/255`) come solely from live motion during the 3.5 s settle window; static surfaces are essentially flat black in the `6×` diff.

## Verification

- `npx vitest run tests/j444QuarterShade.test.ts tests/webgpuCore.test.ts tests/postPasses6210.test.ts tests/curbsideGradeWiring.test.ts` → passed.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → **0 errors** across all 3 `tsc` projects.
