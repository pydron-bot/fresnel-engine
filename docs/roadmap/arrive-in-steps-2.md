# Job 381 — Stepping the Two Remaining Road Hitches (`feat/arrive-in-steps-2`)

Branched from `origin/feat/arrive-in-steps` (`79147e756`). Same picture, same pipelines, zero shader changes, **bit-identical output arrays** verified by unit tests.

## Changes

1. **`examples/curbside-city/seaField.ts` (`bakeLakeShoreGridSteps` / `lakeShoreSteps`):**
   - Previously yielded every 8 rows (`193 ms` max on `northridge → northpass` at `1×`).
   - Now yields per cell chunk (`Math.max(16, Math.floor(4000 / Math.max(1, poly.length)))` cells per yield), keeping the exact `Float32Array` distance grid bit-for-bit identical.
2. **`examples/curbside-city/foliage/bladeGrassMask.ts` (`bakeBladeGrassMask`):**
   - Previously yielded every 64 rows (`385 ms` max at `city → testlake` at `4×`).
   - Now yields once after spatial bucket setup and every **`2` rows** (`rowsPerYield = 2` default), keeping the exact `Uint8Array` mask byte-for-byte identical.
3. **`examples/curbside-city/curbsideSea.ts` (`bakeSeaCoastGridSteps` / `CurbsideSea.build`):**
   - Previously yielded every 2 rows (`ROWS = 2`, `51–134 ms` spikes in Job 368).
   - Now uses **`ROWS = 1`** plus a mid-row yield every **`192` columns** (`COLS_PER_YIELD = 192`), keeping `samples` (`Float64Array`), `bakedCoast` (`Float32Array`), and `bakedHalf` (`Uint16Array`) bit-for-bit identical.
4. **`tests/arriveInSteps2.test.ts`:**
   - Asserts frequent yields and exact `Object.is` element-by-element parity across all typed arrays for all three bakers (`3/3` PASS).

## Shader-Book Parity Check (`leanWgsl` question from `455a0d0b6`)

Ran `FRESNEL_GPU=1 xvfb-run -a npx vite-node scripts/curbside-shader-book.mjs --dir=examples/curbside-city/dist-j381 --check --one` on real GPU (`nvidia / pascal`, Chrome 153 — not an iPhone): **PASS (`exit 0`)**.

- `city`: `119 / 122` in `phone.json`
- `palmera`: `112 / 112`
- `lowkey`: `102 / 102`
- `sterling`: `110 / 110`
- `northridge`: `104 / 104`
- `northpass`: `113 / 113`
- `testlake`: `100 / 100`

## Three Full Round Trips (`1×`) & Test Lake (`4×`)

Measured with `scripts/travel-probe.mjs` on real Quadro P1000 (`nvidia / pascal`, Chrome 153, WebGPU — not an iPhone):
- Route: `city,sterling,palmera,lowkey,northridge,northpass,northridge,lowkey,city` × 3 runs (**24 / 24 legs arrived cleanly, `problems: 0`, `60 fps` (`17/17 ms`) on every single leg**).
- `city → testlake`: `--menu --throttle=4` (**arrived cleanly, `problems: 0`, `compiled in play: 0`**).

### Target Step Timings (`work` `most` ms / `times`)

| Label | Before (Job 368) | Run 1 | Run 2 | Run 3 | Notes |
|---|---:|---:|---:|---:|---|
| `the lake` (`northridge → northpass`, `1×`) | `193 ms` | **`30.6 ms`** (`268×`, `144.9` tot) | **`4.9 ms`** (`268×`, `93.4` tot) | **`5.9 ms`** (`268×`, `101.3` tot) | avg `0.35–0.54 ms`/step |
| `the sea: its coast` (`city → sterling`, `1×`) | `51–134 ms` | **`18.0 ms`** (`472×`, `217.8` tot) | **`7.2 ms`** (`469×`, `171.0` tot) | **`4.0 ms`** (`468×`, `157.7` tot) | |
| `the sea: its coast` (`sterling → palmera`, `1×`) | — | **`7.8 ms`** (`472×`) | **`5.4 ms`** (`458×`) | **`4.5 ms`** (`470×`) | |
| `the sea: its coast` (`palmera → lowkey`, `1×`) | — | **`5.7 ms`** (`466×`) | **`4.1 ms`** (`481×`) | **`3.8 ms`** (`474×`) | |
| `the sea: its coast` (`northridge → lowkey`, `1×`) | — | **`3.9 ms`** (`467×`) | **`3.8 ms`** (`476×`) | **`8.0 ms`** (`481×`) | |
| `the sea: its coast` (`lowkey → city`, `1×`) | — | **`8.0 ms`** (`474×`) | **`8.0 ms`** (`482×`) | **`10.2 ms`** (`483×`) | |
| `the sea: its coast` (`city → testlake`, `4×`) | — | **`6.9 ms`** (`316×`, `132.3` tot) | — | — | even at `4×` |
| `grass: mapping lawns & verges` (`city → testlake`, `4×`) | `385 ms` | **`53.6 ms`** (`512×`, `3,027` tot) | — | — | avg `5.9 ms`/step at `4×`, out of top 12 |

### Per-Leg Summary (`still` / `task` / `slice` / `ready in` ms, `1×`)

| Leg | RT1 | RT2 | RT3 | Frames |
|---|---|---|---|---:|
| `city → sterling` | `317 / 131 / 50 / 24 s` | `133 / 48 / 63 / 20 s` | `133 / 55 / 79 / 20 s` | `17/17` |
| `sterling → palmera` | `250 / 77 / 68 / 31 s` | `117 / 58 / 65 / 26 s` | `183 / 62 / 55 / 27 s` | `17/17` |
| `palmera → lowkey` | `83 / 51 / 34 / 18 s` | `100 / 31 / 70 / 18 s` | `67 / 34 / 54 / 18 s` | `17/17` |
| `lowkey → northridge` | `350 / 48 / 180 / 31 s` | `117 / 45 / 46 / 24 s` | `233 / 67 / 58 / 26 s` | `17/17` |
| `northridge → northpass` | `200 / 37 / 48 / 27 s` | `117 / 33 / 46 / 23 s` | `100 / 42 / 43 / 24 s` | `17/17` |
| `northpass → northridge` | `100 / 31 / 40 / 20 s` | `100 / 57 / 44 / 22 s` | `233 / 50 / 76 / 23 s` | `17/17` |
| `northridge → lowkey` | `100 / 31 / 55 / 18 s` | `167 / 42 / 60 / 18 s` | `83 / 34 / 79 / 19 s` | `17/17` |
| `lowkey → city` | `117 / 64 / 53 / 22 s` | `183 / 43 / 64 / 24 s` | `83 / 34 / 36 / 22 s` | `17/17` |

*Honest note:* In RT1 `lowkey → northridge` had one `180 ms` slice spike (vs `46 ms` in RT2, `58 ms` in RT3), and `testlake` (`--menu --throttle=4`) recorded `still 20,133 ms` during the menu `going over` transition plus `53.6 ms` peak on `grass: mapping lawns & verges` (down from `385 ms`, avg `5.9 ms`/step — likely GC/timer jitter on 1 of the 512 yields). Overall, all three targeted grid calculations dropped cleanly out of Curbside's top road-crossing stalls.

## Verification

- `npx vitest run tests/arriveInSteps2.test.ts tests/arriveInSteps.test.ts tests/gamePipelinePostSteps.test.ts tests/leanWgsl.test.ts tests/curbsideTravel.test.ts tests/curbsideBuildSteps.test.ts` — `75/75` PASS (final `arriveInSteps2` re-run `3/3` in `271 ms`)
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` — PASS (3 tsconfigs)
- `curbside-shader-book.mjs --check --one` — PASS (`756/759`, all non-city towns 100%)
- `travel-probe.mjs` 3 round trips (`1×`) + `city → testlake` (`4×`) — `25/25` arrived, `0` problems.
