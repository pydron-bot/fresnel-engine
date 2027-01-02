# Storm Rescue: Traveling Gust (`?squall=1`, Job 489 Step 1)

Branch: `feat/storm-gust` (base `c2168d6ee`). Step 1 implements the pure traveling wind gust front behind `?squall=1`, leaving default gameplay, `handling.ts`, `weather.ts`, and Curbside completely untouched. Step 2 (hollow-cone single-searchlight rain scatter behind `?squall=1` + contrast check on the survivor's jacket) is separate and not yet started.

## Implementation
- `external/storm-rescue/src/wind.ts`: pure `gust(time, x, z, sea)` traveling at `8 m/s` along `WIND`, Gaussian pulse half-width `1.6 s`, quiet lead `12 s`, non-metronomic intervals `21..37 s` (all within `20..40 s`), smoothly gated above `sea > 0.4`.
- Wired behind `?squall=1` to **visual effects only**: rain slant/spindrift/flares (`effects.ts`), gulls (`gulls.ts` via `life.ts`), tree sway (`world.ts`), and with `?next=1` flags and ropes (`rigging.ts`). `handling.ts` boat physics wind is untouched (verified by unit tests and exact 30 s parity below).
- Packed build: `Storm Rescue 1.5.0: 23 files, 6.7 MB`.
- Automated checks: `71/71` unit tests + `typecheck` exit 0.

## Quadro P1000 WebGPU Verification (packed `1.5.0` build, `governor=0`)

### Exact Deterministic 30 s `?pilot=1` Parity
Stopping the animation loop synchronously before calling `game.begin()` + `pilot(true)` + `advance(30)` yields bit-for-bit identical boat state (`elapsed = 30.016667 s`, `stage = "ida"`, `hull = 1`, `x = 171.572493`, `z = 446.276559`):

| Pair | Elapsed Diff | Stage Match | Hull Diff | Position Diff |
|---|---:|---|---:|---:|
| OFF vs `?squall=1` | `0.000000 s` | `true` | `0` | **`0.0000 cm`** |
| OFF vs `?squall=1&next=1` | `0.000000 s` | `true` | `0` | **`0.0000 cm`** |

*(An earlier asynchronous run that stopped the RAF loop after clicking "Cast off" had a `0.10 s` `elapsed` race at `~2.3 m/s`, producing `23.6 cm` on High and `23.8 cm` on Phone; matching `elapsed` eliminates it completely.)*

### GPU Render-Pass Timestamps (`1280×720` High, `844×390` Phone, `0` console/page errors)

| Run | Mode | `gpu30` med (min–max) | Storm / Peak Gust (`g`) | Storm / Peak med (min–max) | After Gust (`+6 s`, `g=0`) | Draws / Tris (30 s) |
|---|---|---:|---:|---:|---:|---:|
| High OFF | default | `15.016 ms` (`14.11–17.78`) | — | `12.155 ms` (`11.05–12.95`) | — | `162 / 851,073` |
| High `?squall=1` | gust | `13.242 ms` (`11.49–17.71`) | `0.688` | `14.179 ms` (`13.65–17.21`) | `14.876 ms` (`14.39–15.07`) | `162 / 851,073` |
| High `?squall=1&next=1` | gust + rigging | `16.145 ms` (`13.49–19.42`) | `0.735` | `14.518 ms` (`13.91–17.20`) | `14.590 ms` (`14.49–15.12`) | `174 / 881,927` |
| Phone OFF | default | `2.148 ms` (`2.05–2.61`) | — | `1.844 ms` (`1.81–2.25`) | — | `86 / 244,520` |
| Phone `?squall=1` | gust | `2.166 ms` (`2.08–2.61`) | `0.655` | `2.134 ms` (`2.08–2.68`) | `2.181 ms` (`2.09–2.20`) | `86 / 244,520` |

- Phone at 30 s (`g=0`): **`+0.018 ms`** (within `+0.15 ms` gate); zero extra draws or triangles.
- High title-screen idle check also showed `11.821/11.767 ms` OFF vs `11.746/11.795 ms` ON (`0` errors, `163` draws).
- Storm-time High/Phone figures above are single-pass snapshots sampled at slightly different boat headings/positions along the pilot run (`12.16–14.88 ms` High, `1.84–2.18 ms` Phone); no shader compile or console error occurred during gust onset or decay.
- Proof sheet: [storm_gust_sheet.jpg](../proof/j489/storm_gust_sheet.jpg) — shows the boat flag streaming cleanly horizontally in `?squall=1&next=1` at peak gust (`g=0.735`).

## Remaining (Step 2)
- Hollow-cone single-lamp searchlight scatter in `src/vfx/weather.ts` and `src/webgpu/materials/roadExtras.ts` (off by default, leaving Curbside's lit-rain shader/pipeline identical), plus survivor jacket contrast verification (drop the lamp if contrast falls).
