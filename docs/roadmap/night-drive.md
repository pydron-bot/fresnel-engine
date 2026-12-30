# Night Drive Roadmap — I-44 St. Louis to Springfield (`feat/night-drive`)

Driving the real Interstate 44 at night from downtown St. Louis to **Glimmerjack's** travel center on the northeast edge of Springfield (~343 km / ~213 miles), streamed seamlessly after one short startup load with zero in-drive loading screens.

## 1. Ownership & Shared Contract

Fixed interfaces live in [`examples/night-drive/contract.ts`](../../examples/night-drive/contract.ts) (`CONTRACT_VERSION = '1.0.0'`, pushed first at `9a2d734f`).

| Branch | Owner | Directories under `examples/night-drive/` |
| --- | --- | --- |
| `feat/night-drive` | Lead (rendering/GPU) | `contract.ts`, `route/`, `world/`, `light/`, `vehicles/`, `signs/`, `ui/`, `main.ts`, `index.html` |
| `feat/night-traffic` | Engine agent | `driving/`, `traffic/`, `sound/` |
| `feat/night-places` | Studio agent | `exits/`, `ads/` |

Nobody edits another owner's directory. Branches merge into `feat/night-drive` at each milestone.

## 2. Real-World Route & Data Format

- **Source:** Overture Maps 2026-12-16.0 (ODbL: `© OpenStreetMap contributors, Overture Maps Foundation`) + USGS lidar elevations (public domain).
- **Binary format (`route/route.bin.gz`, 0.9 MB gzipped -> 4.8 MB unpacked, `route/route.json` manifest):**
  - Little-endian `int32` delta-encoded arrays scaled by `scale` (`value = runningSum / scale`):
    - `wb.*` and `eb.*`: `34,300` stations at `10 m` spacing (`343 km` total).
    - `xy` (`[N, 2]`, Lambert plane meters, scale `100`), `h` (smoothed elevation, scale `100`), `bank` (cross-slope, scale `10000`), `lanes`, `bridge`, `speed`.
    - `ground` (`[N/2, 21]`, every `20 m`, 21 lateral samples from `-80 m` to `+80 m` at `8 m` step, scale `20`).
  - Both carriageways are indexed `s = 0` (downtown St. Louis) -> `343,000` (past Springfield).
- **Precision:** `RouteService.sample(place)` returns **IEEE-754 double-precision** world coordinates (`Vec3d`). Every frame chooses a floating origin (snapped near the camera every ~256 m or each frame) and subtracts it before uploading to float32 GPU buffers so coordinates at `343 km` remain jitter-free to sub-millimeter accuracy.
- **Milestone 1 corridor (ten real miles):** Exit `247` (Union / US 50, mile ~45) west past `242` (`MO AH`), `240` (`MO 47`), and `239` (`MO 30 / AB / WW`, St. Clair, mile ~54) — roughly `s = 71,600 m` to `88,600 m` (`~17 km`), featuring grades up to `6%`, curves down to `493 m` radius, rock cuts up to `10.9 m`, fills to `-13 m`, bridges, and full service interchanges.

## 3. Physically-Based Night Light Scale

Single linear unit scale across every shader and light (`light/units.ts`, carried from head start):
- Every lamp emits in **candela (`cd`)**; every surface reflects luminance in **`cd/m²`**; sky/ground ambient uses **`lx`**; shaders pre-expose by `uExposure` (`BASE_EXPOSURE = 0.16`) so moonlit ground (`0.005 cd/m²`) and oncoming high beams (`50,000+ cd/m²` in one pixel) fit inside RGBA16F without clipping.
- Clear-air extinction: `AIR = 3.912 / 16000` (`16 km` meteorological range).
- Dark sky floor: `DARK_SKY = 1.71e-4 cd/m²`, `DARK_GROUND = 8e-4 lx`; towns lift local sky glow via Walker's formula capped at `60× DARK_SKY`.
- Headlamps: shared `256×128` HalfFloat directional LUT (`light/beams.ts`, low beam cut-off with right-shoulder rise + hotspot; high beam punch) used simultaneously for road/terrain illumination, sign retroreflection, and glare sprites seen by oncoming drivers.
- Adaptation: analytical `exposureFor(adaptation(roadAhead, streetLight, veil))` clamped to `±1.3 stops` — zero GPU readback stalls.
- Tone mapping: AgX + dithering in the final pass so dark gradients stay band-free.

## 4. Streaming Architecture (Zero Gaps at 100 mph / 45 m/s)

Generalized from `headstart/engine/src/ribbonStream.ts` (promoted to shared engine module under `src/` once Milestone 1 proves it out for Curbside town-to-town streaming):
- **Piece size:** `100 m` longitudinal chunks (`160–180` pieces cover Milestone 1; `3,430` cover full I-44).
- **LOD rings (behind factor `1.0` so U-turns load nothing):**
  - `L0` (near, `0–450 m`): full lane striping, joint grooves, milled rumble strips, guard rails, median cable, detailed rock cuts, roadside markers, full Ozark trees & verge grass.
  - `L1` (mid, `450–1,400 m`): simpler ribbon, simplified shoulders/cuts, billboarded tree silhouettes, bridges.
  - `L2` (far, `1,400–3,200 m`): continuous coarse embankment + tree horizon ribbon so hills never pop.
- **Worker + fixed-slot buffer pools:** All geometry vertex/index generation runs in a Web Worker into recycled `ArrayBuffer` pools. Each LOD owns a fixed pre-allocated pool of GPU vertex/index buffers (`slots = 2 * ceil(span / piece) + 6`). Old LOD stays visible until its replacement commits into a slot — **never a hole, never double-drawn.**
- **Hard streaming limits:**
  - `0` shader/pipeline compiles while driving (every material pre-created & prewarmed behind startup loader).
  - Main-thread streaming commit budget **`<= 2.0 ms / frame`** (one arrived chunk always permitted; remaining queued for next frame).
  - Worker lead time `>= 4 s` ahead of current speed (`~180 m` extra lead at 100 mph).

## 5. Budgets

| Target | Resolution | Frame Time | Draws | Triangles | Main-thread Stream | In-drive Compiles |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Desktop High (Quadro P1000 baseline / RTX 5070 target) | `1920×1080` | `<= 16.7 ms` (report exact P1000 limit if higher) | `<= 250` | `<= 1.2M` | `<= 2.0 ms` | `0` |
| Phone (iPhone / WebGPU or WebGL 2) | `390×844` | `<= 33.3 ms` (`<= 16.7 ms` goal) | **`<= 165`** | **`<= 310,000`** | `<= 2.0 ms` | `0` |

**Vehicle triangle budgets:**
- Driven hero vehicle (interior + exterior): `60,000–120,000` tris desktop (`~15–25k` simplified phone).
- Near traffic (`<= 90 m`): `~12,000` tris.
- Far traffic (`90–450 m`): `~1,500` tris.
- Distant traffic (`> 450 m`): headlamp/taillight point sprites only (zero vehicle mesh tris).

## 6. Milestones & Verification

| Milestone | Scope | Exit Gate |
| --- | --- | --- |
| **Job 125 (Skeleton)** | `contract.ts` pushed first, `docs/roadmap/night-drive.md`, real decoded `route.bin.gz`, 10-mile (`247–239`) streaming ribbon with worker & fixed slots, driver's eye + chase cam, WebGPU + WebGL 2 | Runs end-to-end with `0` console errors on both renderers; screenshots pushed |
| **Job 126 (10 miles full quality)** | Asphalt joints, striping, rumble strips, guard rail, median cable, rock cuts, verges, Ozark forest, creek bridges, reference markers, true-size federal-font retroreflective signs, exits 242/240 stand-ins/merges | `0` in-drive compiles, main-thread stream `<= 2.0 ms`, zero gaps at 100 mph |
| **Job 127 (Night light)** | Low/high cut-off beams + shadows, 60–150 traffic lights/points, oncoming glare, cabin lamp sweeps across dash & hands, rear/side mirrors, town glow, lit windows, optional rain | Dark reads cleanly without banding across rural + exit town shots |
| **Job 128 (Vehicles)** | Sedan interior & exterior first (**push pics early!**), then pickup, semi+trailer, motorcycle+rider, then 14 traffic classes (18 total, all unbadged & invented) | Exterior + interior screenshots, budgets met |
| **Milestone 1 Review Gate** | Merge `feat/night-traffic` + `feat/night-places` first parts; 60-second drive filmstrip; P1000 High + Phone timings | Stop for review before expanding to full 213 miles & Glimmerjack's |
| **Milestone 2 (Full I-44)** | Entire 343 km route, all towns & exits, all 18 vehicle models, Glimmerjack's travel center, rain & dawn transitions | End-to-end start-anywhere test & release checks (brand search + ODbL/font credits) |
