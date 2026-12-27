# Open Water Pro — Job 80 Fixes & Honest Curl Test (`feat/water-pro`)

- **Branch:** `feat/water-pro` (merged `origin/main` @ `65cd9db9`, `9.0.0-rc.84` in `019b06fb`; **not merged** into `main`)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU)
- **Unit tests:** `6/6` core water suites (`17/17` assertions passed)
- **Proof sheets:** [j80_curl_honest_test.webp](./j80_proof/j80_curl_honest_test.webp) · [j80_water_fixes.webp](./j80_proof/j80_water_fixes.webp)

## Steps 1–4 Summary

1. **Wave curl — honest `1.5 m` beach side-on test (FAILS visually as detached shell):**
   Tested an upgraded concave hollow plunging-lip `CurlingShoreBreakers` profile across 5 phases (`ph = 0.22, 0.42, 0.58, 0.72, 0.86`) from a `1.5 m` side-on beach camera (`?cam=curl`, see `j80_curl_honest_test.webp`). Even with a steeper hollow profile and forward-pitching lip, **detached rigid translucent shell arcs read like floating glass shells clipping boulders**, not fluid curling waves. Rather than faking it, `CurlingShoreBreakers` is now gated off below `state = 0.48` and `curlingArcs` is left empty on the island showcase, keeping continuous sea-mesh surf/swash (which looks much cleaner in `j80_water_fixes.webp`). True plunging curls would need vertex-displaced multi-crest trochoidal geometry integrated straight into the continuous sea mesh.
2. **Light net on quay & boulders (`waterOptics.ts`):**
   Replaced broad slow "polished marble" streaks with a fine (`u*2.15*1.95`, `v*2.05*2.35`), fast-moving (`time*2.75 / -2.30`), faint (`strength * 0.42`), waterline-hugging (`reachM = 1.15 m` quay / `0.95 m` hull) dancing web gated by `sunLitMask` and sun-facing normal so it disappears cleanly in shade.
3. **Hull bow wake & halved storm foam (`kelvinWake.ts`, `breakerFoam.ts`, `fftWaves.ts`, `stormSea.ts`):**
   - Lowered bow ridge/foam (`bowH: 0.62 → 0.28`, `bowFoam: 0.98 → 0.56`, `armH: 0.88 → 0.56`, `washFoam: 0.92 → 0.58`; kept `armFoam = 0.86` so `tests/kelvinWake.test.ts` crest-vs-gap contrast passes unaltered) and softened `bowSpray` (`opacity: 0.26 → 0.16`, `power: 0.42 → 0.24`).
   - Halved storm foam across `applyBreakerFoam` (`0.92 → 0.44`, threshold `0.46–0.84 → 0.58–0.90`), `fftWaves` (`gr.z * 0.50`), and `stormSea` (`cover` `1.48 → 0.88`, `streak.b` `0.48 → 0.24`, `torn` `0.82 → 0.56`), preserving dark stormy troughs with crisp whitecaps.
4. **Far sand strip on 1/3-res planar mirror (`open-water/main.ts`):**
   Added a `y = 0.06` clip plane (`renderer.clippingPlanes`) and cleared alpha to `0` during the `reflRT` planar render pass, blending by `clamp(pCol.a, 0, 1)` and fading cleanly over `46–92 m` so underwater sand never leaks into the mirror.

## Console Hygiene Note
- `0` WGSL/pipeline warnings; `1` expected `404` on `/favicon.ico` in the local HTTP test harness (fixed with `204` in the clean planar capture).
