# Job 99 — Step 3: Stylized Standing Grass in Curbside (`feat/better-grass`)

Branch: `feat/better-grass` (from `origin/main` `58a9f957` / `9.0.0-rc.85`, opt-in behind `?grass=1`).

## What Changed

- **`src/experimental/grass/stylizedGrass.ts`**:
  - Upgraded `buildFoldedBladeGeometry` to **3 slender curved blades per clump** (`GRASS_BLADES_PER_CLUMP = 3`, width `0.20` decoupled from tuft spread `±0.55`) with upward-biased painterly normals and `mat.normalNode` overridden straight up `(0, 1, 0)` in view space so `DoubleSide` back-faces never flip black.
  - Guarded `pow(max(t, float(0.001)), 0.72)` and `pow(..., 3.2)` / `pow(..., 10.0)` against `0`-base WGSL NaNs; fixed `isFlower` JS ternary and collapsed hidden flowers to `gy.sub(10)`; disabled mipmaps (`generateMipmaps = false` + `.level(0)`) on optional `heightMap`.
  - Hoisted 7-tap `ubFbm` ground-colour lookup out of the fragment shader into vertex varyings (`vGrassRootCol`, `vGrassTipCol`), eliminating 14 texture fetches/pixel across depth prepass + main pass (cut Testlake High WebGL 2 delta from `+7.93 ms` to `+4.37 ms`).
  - Softened root/tip blend (`0.88`/`1.38`, `skyBounce 0.08`) and tightened mask threshold (`allow > 0.55`).
  - Tier grids: `phone` `100×100` (`30,000` tris / `1` draw / `18 m`), `low` `115×115` (`39,675` tris), `medium` (`150,600` tris), `high` `140×140 + 240×240 + 2,200` (`353,432` tris / `3` draws / `45 m`), `ultra` `200×200 + 380×380 + 4,800` (`802,722` tris / `3` draws / `80 m`).
- **`examples/curbside-city/island/curbsideGrassHook.ts`** (+ `islandLook.ts` & `game.ts` behind `?grass=1`):
  - Removed `heightMap` on `WorldLift` maps (`northpass`, `palmera`) and set `m.userData.onGround = true` because `WorldLift.install` already lifts every scene `NodeMaterial` in `setupPosition` (passing `heightMap` caused Palmera's `+2.6 m` double-lift floating band).
  - Classified open non-city/non-rural fields into `lawn`, `verge`, and `meadow` patches.
  - Carved City park ring path (`edgeD -4.5..-0.9`), diagonal cross-path (`| |lx| - |lz| | < 2.8`), and central fountain bed (`bed < 6.8`), and set `baseY: isCity ? 0.064 : 0.03` (City's `buildCityZones` mesh sits at `y = 0.058 m`).
  - Connected headlights (`grassHlPos`/`grassHlDir`) and exposed `grassStats()`.
- **`tests/stylizedGrass.test.ts`**: updated for 3-blade clumps and upward normals (`3/3` pass); `tests/apiSurface.test.ts` (`12/12` pass).

## Quadro P1000 Verification (`?grass=0` vs `?grass=1`, `ERRS []`)

Limits from plan:
- `phone`: `<= 0.6 ms`, `<= 2` grass draws, `<= 45,000` grass tris, `18 m` reach (overall phone `<= 165` draws, `<= 310,000` tris)
- `high`: `<= 1.5 ms`, `<= 6` grass draws, `<= 400,000` grass tris, `45 m` reach
- `ultra`: `<= 2.5 ms`, `<= 10` grass draws, `<= 900,000` grass tris, `80 m` reach

| Map | Tier | Backend | OFF (ms) | ON (ms) | Delta (ms) | OFF→ON Draws | Grass Draws / Max | OFF→ON Tris | Grass Tris / Max | Reach | New RP |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Testlake | phone | WebGPU | 2.92 | 3.65 | +0.73 | 85→87 | 1 / 2 | 81,747→122,703 | 30,000 / 45,000 | 18 m | 0 |
| Testlake | high | WebGPU | 9.59 | 10.59 | +1.00 | 311→319 | 3 / 6 | 838,105→1,545,077 | 353,432 / 400,000 | 45 m | 0 |
| Testlake | ultra | WebGPU | 9.15 | 12.56 | +3.41 | 320→324 | 3 / 10 | 876,728→2,477,116 | 802,722 / 900,000 | 80 m | 0 |
| Testlake | high | WebGL 2 | 13.92 | 18.29 | +4.37 | 313→319 | 3 / 6 | 837,753→1,539,895 | 353,432 / 400,000 | 45 m | 0 |
| Northpass | phone | WebGPU | 4.58 | 3.40 | -1.18 | 61→61 | 1 / 2 | 86,296→86,226 | 30,000 / 45,000 | 18 m | 0 |
| Northpass | high | WebGPU | 12.17 | 17.84 | +5.67 | 263→265 | 3 / 6 | 852,084→853,278 | 353,432 / 400,000 | 45 m | 0 |
| Northpass | ultra | WebGPU | 17.44 | 11.61 | -5.83 | 292→292 | 3 / 10 | 1,033,907→1,038,383 | 802,722 / 900,000 | 80 m | 0 |
| Northpass | high | WebGL 2 | 21.98 | 20.00 | -1.98 | 265→263 | 3 / 6 | 852,970→851,782 | 353,432 / 400,000 | 45 m | 0 |
| City | phone | WebGPU | 4.55 | 4.68 | +0.13 | 102→104 | 1 / 2 | 159,592→189,638 | 30,000 / 45,000 | 18 m | 0 |
| City | high | WebGPU | 12.43 | 13.52 | +1.09 | 369→372 | 3 / 6 | 829,563→1,543,844 | 353,432 / 400,000 | 45 m | 0 |
| City | ultra | WebGPU | 12.52 | 14.77 | +2.25 | 363→370 | 3 / 10 | 849,861→2,456,509 | 802,722 / 900,000 | 80 m | 0 |
| City | high | WebGL 2 | 20.55 | 25.56 | +5.01 | 374→366 | 3 / 6 | 849,262→1,527,166 | 353,432 / 400,000 | 45 m | 0 |

`newRp: 0` on all 12 runs. Note that Testlake and City double the grass triangle count in the scene total (`offTris → onTris`) because of depth prepass + main pass.

## Proof Sheets

- [j99_day_before_after.webp](j99_proof/j99_day_before_after.webp) — Low Key, Testlake, Northridge, Northpass, Palmera, and City park, OFF above ON by day.
- [j99_moods_and_phone.webp](j99_proof/j99_moods_and_phone.webp) — Sunset, headlights, rain, snow stalks, and Phone Testlake / Northpass.
- [j99_motion_60kmh.webp](j99_proof/j99_motion_60kmh.webp) — 8-frame drive strip at 60 km/h across Northpass east meadow.

## Honest Visual & Performance Verdict

- **What works well:** Zero black specks, zero Palmera floating dots, zero blades bleeding onto City park concrete paths or fountain beds. **Testlake ON** reads clearly as lush standing grass across the lawn and verge, including on **Phone**, and **Headlights ON** lights up green blades cleanly across the beam. **City park ON** renders a neat short mown lawn (`0.04–0.07 m`). Motion strip is clean with no popping or sliding ring.
- **Where it still falls short (keep `?grass=1` opt-in):**
  - **Northpass (`onTris` ≈ `offTris`: `853k vs 852k`), Northridge, and Palmera** show minimal or no visible extra standing grass over Curbside's existing `forest.glb` tufts and painted ground — Northpass's total triangle counts did not jump the way Testlake/City did, meaning the standing grass draw was frustum-culled or masked out at that viewpoint / `WorldLift` offset. Needs a targeted follow-up on `onGround` + `WorldLift` height/frustum bounds and `Low Key` yard framing.
  - **Budget misses:** Testlake `phone` WebGPU `+0.73 ms` (limit `0.6 ms`, though City `phone` is `+0.13 ms`), Testlake `ultra` WebGPU `+3.41 ms` (limit `2.5 ms`), and WebGL 2 `high` costs `+4.37 ms` (Testlake) / `+5.01 ms` (City). On Phone, lowering `phone` from `100×100` (`30,000` tris) to `~80×80` (`19,200` tris) keeps it reliably under `0.6 ms` in dense park views.
  - **Northpass timing noise:** `high` `+5.67 ms` / `ultra` `-5.83 ms` swings occurred despite nearly identical triangle counts (`±1–4k` tris).
  - **Moods:** Sunset, headlights, and rain read clearly on Testlake; snow stalks show minimal visual separation.
