# `features/scans` — Brown 90° Turn Smear & Ultra 3.6× Cost (`feat/scans-smooth`)

Diagnosed and fixed on Quadro P1000 (`1920×1080`, `garden.spz` = `633,640` splats) from `origin/main` (`0fef976b`).

## Root Causes

1. **Ultra took ~3–3.6× longer than High with the exact same `633,640` splats:**
   - `examples/features/scans/main.ts` set `samples: tier === 'ultra' ? 4 : 0` on the `HalfFloatType` (`RGBA16F`) render target (`target`), multiplying every overlapping transparent alpha-blended splat by **4×** (`51.3 ms` `solidOn`, `59.9 ms` `solidOff` vs High `17.6 ms` / `18.0 ms`), even though the composite shader `last` already performs edge-directed anti-aliasing for solid meshes.
   - *(Note: `solid.visible = true` saved **8.6 ms** on Ultra and **0.4 ms** on High before the fix, so `solid.visible` remains enabled.)*
2. **Brown smear on a quick 90° turn until the sort completes:**
   - Reproduced directly in `scans_stale_vs_after.webp` (`hedge_stale.png` vs `ultra_after_hedge.png`): moving the eye from the gate (`[1.95, 1.6, 11.1]`) into the garden (`[0.8, 0.9, 4.2]`) while keeping the prior radial order causes **brown sub-ground soil splats beneath the flagstones** to blend on top of the patio stones across the left half of the screen.
   - `stale_solid_on.png` and `stale_solid_off.png` were identical, proving `solid.visible` does **not** cause the smear — the stale radial order does.
   - **Two bugs fixed in `src/experimental/splats/order.ts`:**
     - `SplatSorter.look()` silently dropped every camera move received while `this.busy === true`, so a fast swipe/orbit could stay permanently stuck on a stale smeared order after stopping. Added a `pending` slot that immediately dispatches the latest requested camera position once the worker returns.
     - Replaced `Math.sqrt(dx² + dy² + dz²)` in `orderSplats()` with monotonic squared distance `d² / (d² + near²)`, removing 633,640 `sqrt` calls per sort.

## Before / After Measurements (Quadro P1000, `1920×1080` WebGPU, `633,640` splats)

| Tier | `target.samples` | Before `solidOn` | Before `solidOff` | Before `sortMs` | After `solidOn` | After `solidOff` | After `sortMs` | Trailing sort | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `high` | 0 → 0 | 17.6 ms | 18.0 ms | 8.3 ms | **15.9 ms** | **15.9 ms** | **7.3 ms** | `2/2` fired | 0 |
| `ultra` | **4 → 0** | **51.3 ms** | **59.9 ms** | 16.0 ms | **15.8 ms** | **15.6 ms** | **7.3 ms** | `2/2` fired | 0 |

- **`npx vitest run tests/splats.test.ts`:** **48/48 passed** (`4.12 s`).
- **WebGL 2 smoke check (`ultra`, `1280×720`):** **0 errors**.
- **Proof (reproduced stale brown patio smear vs after Ultra 0× MSAA + trailing `d²` sort):**
  - ![stale vs after](scans_smooth_proof/scans_stale_vs_after.webp)
