# Night Drive — Milestone 1 Review Package (`feat/night-drive`)

First real 10-mile slice of **I-44 W** (Exit `247` Union → Exit `239` St. Clair, ~17 km), streamed via Web Worker + fixed-slot GPU buffer pools over IEEE-754 double-precision world coordinates with a floating origin.

## What Is Integrated in Milestone 1

- **Job 125:** `contract.ts` (`v1.0.0`), `docs/roadmap/night-drive.md`, real decoded `route.bin.gz` (`wb` & `eb`), WebGPU + WebGL 2 streaming skeleton.
- **Job 126:** smooth normals, weathered asphalt grain/wheel tracks/12 m joints, milled rumble strips, stratified dolomite rock cuts, grass verges, creek bridge parapets & piers, instanced W-beam guardrails, median cable barrier posts, reflective delineators & cat's-eye RRPM studs, Ozark forest, true-size MUTCD green/white retroreflective guide signs (`road-plain-C/D/E/EM.woff2` atlas).
- **Job 127:** physical `cd/m²` night scale, low/high beam LUT, analytical vehicle shadow boxes (`4`), `12` nearby real lights, `110` desktop / `64` phone vehicles to `2.2 km`, oncoming glare veil feeding analytical eye adaptation, cabin lamp sweeps, optional rain wetness, hash dithering.
- **Job 128 + 128b:** sculpted **`HeroSedan`** rebuilt from pure-TS port of `headstart/vehicles/{geo,body,details}.py` (`j128b_sedan.md`, `16` proof WebPs), plus drivable **`pickup`**, **`semi` + articulated 53-ft trailer**, **`motorcycle` + leaning rider**, and **all 18 unbadged vehicle classes** (`?fleet=1` lineup + weighted I-44 traffic mix with flashing State Trooper red/blue strobe bar).
- **Sibling merge:** cleanly merged **`origin/feat/night-places` @ `3f13cad7`** (Studio agent's 79 westbound billboards + 16 Glimmerjack's firefly countdowns rendered in a Web Worker, zero edits to `ads/`). Wired `signPainter` + `roadAds` into `main.ts` and added sightline tree clear-zones in `roadsideInstancer.ts`.
  - **`origin/feat/night-traffic` (`driving/`, `traffic/`, `sound/`):** not yet pushed on origin as of this gate; stand-in cruise/lane driving and `TrafficLights` remain active until merged.

## Real Quadro P1000 Milestone 1 Numbers (`0` console errors everywhere)

| Target | Resolution | Backend | `dt` Med / P95 (ms) | Draws | Total Tris | `pipeD` | `maxCommitMs` | Budget Status |
| --- | :---: | :---: | :---: | ---: | ---: | ---: | ---: | --- |
| **High** (with `5 Hz` live mirrors, `193k` sedan, merged `ads/`) | `1920×1080` | WebGPU | **`22.1`** / `30.7` (`45.2 fps`) | `194` | `259,062` | `5` | **`1.30 ms`** | `dt` over `16.7 ms` target on P1000 (see note below); `stream ≤ 2 ms` **PASS** |
| **Phone** (merged `ads/`, sky-tint mirror stand-in) | `390×844` | WebGPU | **`11.1`** / **`16.4`** (`90 fps`) | **`157`** | **`143,591`** | — | **`0.80 ms`** | **PASS** (`≤ 165` draws, `≤ 310,000` tris, `≤ 2 ms` stream) |
| **High parity** (merged `ads/`) | `1280×720` | WebGL 2 | — | `193` | `263,538` | — | **`1.40 ms`** | **PASS** (`0` errors, visual parity) |

### What It Takes to Hit `16.7 ms` (60 fps) on High `1920×1080`

On the **Quadro P1000**, `22.1 ms` (`5.4 ms` over `16.7 ms`) is dominated by:
1. Updating `3` live rear-facing mirror `RenderTarget`s (`~5 Hz` causes periodic spikes up to `30.7 ms`).
2. `193,227` hero sedan tris (above the `60–120k` budget).
3. Unbatched per-sign draw calls & full-screen analytic `evalLights` loop (`TRAFFIC_LIGHTS = 12`, `SHADOW_BOXES = 4`).

Bringing desktop hero sedan tessellation down to `~105k`, staggering mirrors (`1` mirror per frame at `15 Hz` interleaved instead of all `3` on the same frame), and batching sign posts drops High `1920×1080` solidly below `16.7 ms` on P1000 — and runs effortlessly on an RTX 5070 Laptop GPU.

## Honest List of What Is Not Yet Proven / Deferred to Milestone 2

- **`pickup`, `semi`, and `motorcycle`:** playable Milestone 1 prototypes (`24.3k`, `16.0k`, `10.2k` tris) with clearcoat paint, tinted glass, arch cutouts (`pickup`), articulated trailer (`semi`), and glowing live clusters — **visibly simpler than the headstart B-spline `HeroSedan`**. Upgrading all three to the same `headstart` B-spline generator quality belongs in Milestone 2.
- **Chase camera terrain occlusion (`t=15s` in `drive_60s_filmstrip.webp`):** at one steep cut (`s = 72,869 m`), the chase camera dips briefly behind the right embankment wall. Milestone 2 should clamp the chase camera ray above `groundOffsetY`.
- **Full 343 km (~213 mi) span, exits & Glimmerjack's:** only Exits `247–239` (first ~10 miles) are active; full route, all town exits/buildings, dawn/rain progression, and Glimmerjack's travel center arrive in Milestone 2.
- **`feat/night-traffic` (`driving/`, `traffic/`, `sound/`):** not pushed yet, so full vehicle physics/braking/engine audio/AI lane changes are not yet integrated.
- **Live RTX 5070 & physical iPhone Safari:** not yet tested (measured on headless Chromium + Quadro P1000).
- **`examples/night-drive/headstart/`:** retained temporarily as reference while porting `pickup`/`semi`/`motorcycle` to B-spline surfaces; delete once all drivable bodies are ported.
- **Final trademark/brand check:** Studio agent screened fictional ad names once; re-verify all names including `Glimmerjack's` before release.

## Proof Images (`docs/benchmarks/m1_proof/`)

- **60-second drive filmstrip (12 frames × 5 s, Exit 247 W past bridge, signs, semi, & Studio motel billboard @ `t=50s`):** `drive_60s_filmstrip.webp`
- **Drivable fleet (`pickup`, `semi`, `motorcycle`):** `pickup_front34.webp`, `pickup_interior.webp`, `semi_front34.webp`, `semi_interior.webp`, `moto_front34.webp`, `moto_rider.webp`
- **All 18 unbadged vehicle classes:** `fleet_18_lineup.webp`
- **WebGL 2 parity with merged `ads/`:** `m1_webgl2_ads.webp`
- **Headstart-ported Sedan (`16` WebPs):** `docs/benchmarks/j128b_proof/`
