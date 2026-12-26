# Job 72 — The Small Lights: Close-Ups, Moving Frames & Night Haze Audit (`feat/small-lights`)

All captures: Quadro P1000, Chrome 153 Vulkan WebGPU `high` (`1280×720`), `0` console/page errors across all 36 runs.

## Proof Sheets
- **`docs/benchmarks/j72_proof/j72_before_after.webp`** — Same-view close-ups & moving-frame strips for all 5 features:
  1. **Rooms behind windows (day, Low Key, ~5 m):** `?rooms=0` (flat pale blue striped glass) vs `?rooms=1` (recessed 3D rooms, floor, ceiling, walls, shelves, cabinet).
  2. **Rooms behind windows (night, Low Key, ~5 m):** `?rooms=0` (flat pink-white rectangle) vs `?rooms=1` vs `?rooms=1` shifted `2.6 m` right (`-51.1 → -48.5`), showing true interior perspective parallax relative to the mullions.
  3. **Rainbow opposite the low sun (Low Key, `hour = 18.5`, `dir = [0.93, 0.25, 0.27]`):** `?rainbow=0` vs `?rainbow=1` showing the full 42° primary bow, 51° reversed secondary bow, and Alexander's dark band arcing above the palms.
  4. **Sky dithering (The City, `hour = 23.2`):** `5×` contrast-stretched dark indigo sky patch (`x = 930..1090, y = 90..200`) comparing `?skydither=0`, `?skydither=1`, and 4 consecutive moving frames (`move f0..f3`, gentle right pan).
  5. **Snow sparkle (Northridge, snow, sunlit, low view):** zoomed foreground snow crop (`x = 120..440, y = 450..690`) comparing `?snowsparkle=0`, `?snowsparkle=1`, and 5 consecutive moving frames (`move f0..f4`, strafing right via `KeyD`).
- **`docs/benchmarks/j72_proof/j72_night_haze_comparison.webp`** — The City night street haze audit comparing `origin/wip/rc80` (`5721b1f1`, without small-lights) directly beside `feat/small-lights`.

## Night Street Haze Finding & Fix (`src/vfx/lampHalos.ts`)
Luminance measured over the central street viewport (`x: 15–85%, y: 10–80%`, excluding radar/HUD corners):

| Condition | Variant | Mean | p10 | p50 | p90 | Finding |
|---|---|---:|---:|---:|---:|---|
| Clear night (`22:00, rain=0`) | `origin/wip/rc80` (`5721b1f1`) | `159.9` | `108.3` | `154.9` | `228.5` | Baseline night street glow from `rc80` itself |
| Clear night (`22:00, rain=0`) | `feat/small-lights` `?halos=1` (Phase A / B) | `159.8` / `160.3` | `108.2` / `109.1` | `154.7` / `155.3` | `228.5` / `228.5` | Zero halos emitted (`morningMist(22) === 0, rain === 0`) |
| Clear night (`22:00, rain=0`) | `feat/small-lights` `?rooms=0&halos=0` | `159.7` | `108.2` | `154.7` | `228.3` | Identical to `rc80` |
| Rain night (`22:00, rain=1`) | `origin/wip/rc80` (`5721b1f1`) | `158.3` | `101.7` | `157.7` | `227.1` | Baseline rainy night |
| Rain night (`22:00, rain=1`) | `feat/small-lights` `?halos=0` | `158.4` | `102.4` | `157.7` | `226.9` | Matches `rc80` |
| Rain night (`22:00, rain=1`) | Job 70 halos (`outerGain=0.34, r=7.2+5.2·air`) | `167.4` | `103.1` | `168.4` | `229.4` | **`+9.1` mean / `+10.7` p50 yellow veil** over palms & distant road |
| Rain night (`22:00, rain=1`) | **Job 72 tuned (`outerGain=0.13, r=4.2+2.6·air`)** | **`159.7`** | **`102.2`** | **`159.6`** | **`227.8`** | **`+1.4` mean** — dark street preserved, tight halos remain |
| Pre-dawn mist (`05:39, rain=0`) | `feat/small-lights` `?halos=0` vs tuned `?halos=1` | `137.6 → 138.9` | `83.7 → 84.5` | `131.9 → 133.5` | `207.8 → 208.8` | `+1.3` gentle localized halo in dark mist |

- **What changed:** Reduced `outerSize` (`7.2 + 5.2·air → 4.2 + 2.6·air`), `outerGain` (`0.34 → 0.13`), `innerSize` (`2.4 + 1.2·air → 1.9 + 0.9·air`), and `innerGain` (`0.52 → 0.30`) in `src/vfx/lampHalos.ts`. Approved `LensFlares` strength was not modified.
- **Root cause split:** Clear-night brightness in The City comes from `origin/wip/rc80` itself (headlights, shopfronts, streetlamps, flares, sky grade). In rain, Job 70's wide overlapping additive discs *did* add a `+9.1` luma warm wash — dialing them down restored dark asphalt and shadows while preserving localized halos in rain and mist.

## Verification & Honest Notes
- `vitest run tests/lampHalos.test.ts`: `2/2` passed; `npm run typecheck` passed; `vite build` clean (`46.40 s`).
- All 5 feature commits remain cleanly separated on `feat/small-lights` (un-squashed). `origin/main` is still `9.0.0-rc.80` (`d52d4d99`), so `origin/main` has not been merged yet (waiting for `rc.81`).
- **Shopfront rooms honest note:** Adjacent bays of the same Low Key `shop` building share identical shelf seed hash (`idx`), and the ceiling glow inside ground-floor lit shops at night is slightly bright along the top mullion (`lampGain: 1.35`).
- **Sky dithering honest note:** TPDF IGN grain is intentionally subtle (±0.5–1 LSB); at `1×` it is nearly invisible, and at `5×` contrast stretch it cleanly breaks up the faint gradient steps across static and moving frames (with clouds entering `move f2..f3`).
