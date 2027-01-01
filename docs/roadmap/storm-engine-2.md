# Job 387 — Storm Rescue `?next=1` Mend (`feat/storm-engine-2`)

**Branch:** `feat/storm-engine-2` (from `origin/feat/storm-engine` @ `6b3e6a3e8`)  
**Default:** `?next=1` stays strictly **OFF** by default.  
**Hardware GPU verified:** NVIDIA Quadro P1000 (`vendor: "nvidia", architecture: "pascal", isFallbackAdapter: false`, WebGPU Chrome 153, driver `580.196.11`).

## What is seen in the pictures & film

1. **No painted-on ribbons, exact ocean & gale waves:** In [`j387_high_compare.jpg`](../proof/j387/j387_high_compare.jpg) and [`j387_underway_compare.webm`](../proof/j387/j387_underway_compare.webm), the hard-edged dark-teal and pale-green ribbons from Job 362 are completely gone. Underway at 28–29 knots and in the gale (`sea = 0.72`), the water on `?next=1` has the exact same waves, small chop, color, sky reflection, and white prop wash as `OFF`, on both High desktop and Phone ([`phone_next_underway.png`](../proof/j387/phone_next_underway.png)).
2. **Invented Rescue Seven pennant:** On the cabin-roof mast at berth, underway, in the gale, and on Phone, the Nordic cross flag from Job 362 is replaced by an invented coastal pennant (`colours: [0xf26a1e, 0x183044, 0xf4efe4], pattern: 'bands', count: 3` — orange, navy, and cream horizontal bands).
3. **Mooring lines, festoon ropes, and shore spray kept:** At berth (`j387_high_compare.jpg`, top right), mooring ropes from the hull and festoon lines along the pier remain intact.
4. **Capture notes:** On the top-left `Harbour Berth — OFF` still, the title overlay scrim was caught mid-fade despite `transition-duration: 0s`, whereas `Harbour Berth — ?next=1` rendered bright; all underway and gale comparison frames match cleanly. The side-by-side film is encoded as VP8 WebM (`1920×540`, `10 fps`, `4.0 s`, `994 KB`) because Playwright's bundled `ffmpeg-linux` includes `libvpx` only (no `libx264`).

## Honest decision on the Kelvin wake overlay

We first rebuilt the wake locally in `external/storm-rescue/src/wake.ts` (`StormWakeField`, `88 m` span, `128×128`, short zero-mean en-echelon crests fading to exact `0` by `31 m` astern, gentle `0.85×` slope, zero dark trough ribbon, zero color tint). Visually inspecting the rebuilt wake at 29 knots showed:

- The painted teal/green bands and gale flattening were fixed, and distant sea pixels matched `OFF`.
- However, in normal chase view **without** an 8× amplified diff map, the rebuilt wake was barely distinguishable from `OFF`'s existing `FoamField` prop wash + `StormSea` chop.
- Under 8× amplification, the wavelet crest foam peaks read as discrete round dots along the two arms rather than long wind-torn foam streaks.

Following Job 387 item 5 (*"If the wake doesn't clearly win, take it out and keep ropes, flags and spray"*), `StormWakeField` and its `world.ts` / `boat.ts` hooks were removed cleanly. `?next=1` now keeps:

1. Mooring lines, tow line, and pier festoon ropes (`RopeSim`/`RopeView`).
2. Invented Rescue Seven orange/navy/cream pennant + coastal flags (`ClothSim`/`ClothView`).
3. Breakwater and sea-stack shore spray (`ShoreSprayEmitter`).

Shared `src/webgpu/water/kelvinWake.ts` and `open-water` were not modified.

## Measurements (Quadro P1000, WebGPU High, `1280×720`)

### Frame times (5 s live run after 1 s warm-up, also closes Job 364's Storm Rescue `OFF` P1000 timing)

| Mode | Median | p95 | Console errors | `pipeline creation failed` |
| --- | ---: | ---: | ---: | ---: |
| `OFF` (`?next=0`) | `16.7 ms` | `33.3 ms` | `0` | `0` |
| `?next=1` (ropes + pennant + spray, no wake overlay) | `16.7 ms` | `16.7 ms` | `0` | `0` |

### Pixel diff (`OFF` vs `?next=1`, `0..255` max channel delta)

| Frame | `leftFar` (`20..320, 420..660`) | `rightFar` (`960..1260, 420..660`) | `horizonSea` (`40..420, 380..460`) | `wakeZone` (`420..860, 560..710`) |
| --- | --- | --- | --- | --- |
| Underway `f020` (same-second film frame) | `max 0, mean 0, >2: 0%` | `max 0, mean 0, >2: 0%` | `max 0, mean 0, >2: 0%` | `max 0, mean 0, >2: 0%` |
| Gale (`sea = 0.72`) | `max 1, mean 0, >2: 0%` | `max 0, mean 0, >2: 0%` | `max 1, mean 0, >2: 0%` | `max 1, mean 0, >2: 0%` |

*(The initial still pair `underway` differed by `10–13` brightness levels across sky and sea due to auto-exposure lagging the title fade on `OFF`, which did not recur in `f020` or `gale`.)*

## Files changed

- `external/storm-rescue/src/rigging.ts`: replaced Nordic cross mast flag with Rescue Seven 3-band pennant (`[0xf26a1e, 0x183044, 0xf4efe4]`, `'bands'`, `count: 3`).
- `external/storm-rescue/src/world.ts`: removed `KelvinWakeField` / `StormWakeField` hook and `kelvinWake` field.
- `external/storm-rescue/src/boat.ts`: removed `world.kelvinWake.update` / `rest` call.
- `docs/proof/j387/`: `j387_high_compare.jpg`, `j387_underway_compare.webm`, `phone_next_underway.png`.
- `docs/roadmap/storm-engine-2.md`: this report.

## Checks

- `npm run -s typecheck` (`tsc --noEmit && tsc -p tsconfig.examples.json && tsc -p tools/editor`): **PASS**.
- `npm run -s build && npm run -s test:learning`: **PASS** (`4,297` exports; offline navigation, filters, tutorial, keyboard and deep links passed).
- `./node_modules/.bin/vitest run --maxWorkers=4 --testTimeout=15000`: **`710/711` files passed (`7,201` passed, `2` skipped, `1` failed)**. Sole failure is `tests/tethered/landing.test.ts > the shared server` (`ERR_UNKNOWN_FILE_EXTENSION: ".ts"` on local Node `v20.20.2`; passes on GitHub Node 22.18+).
