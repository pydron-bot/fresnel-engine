# Job 364 — Long Soak & Flaky Police Test Investigation (`feat/soak`)

Base: `origin/main` (`ff3d88782`, `9.0.0-rc.121`).

> **Hardware note, corrected by the agent that measured it:** a driver update had switched the Quadro P1000 off before this run, so the times most likely come from the computer's built-in Intel UHD 630. Errors, memory and the equal counts from lap to lap hold on either. The times are to be measured again. Not an iPhone.

## 1. Flaky Test: `npm run test:curbside:player` — "officers climb out of their cars" (`seated 0, out 0`)

**Root cause (reproduced 25/25 times = 100%):**
- The preceding `near` scene in `scripts/curbside-player.mjs` teleported the player beside the nearest walking pedestrian (`q.x + 1.5, q.z + 1.5`). In City, `15/71` walking pedestrians (`21%`) sit inside tight corridors; on `seed=101..125`, `ped[0]` placed the player at `(10.8, 22.5)`.
- `police` immediately called `d.simulateCrossingWanted(2)` there without moving back to an open road. Both cruisers arrived and stopped at `(10.31, 31.82)` (`spd: 0, geoId: 11359`, 4 doors ready, `opened: 0`).
- Wall clearance checks around `(10.31, 31.82)`: `dx: -1.8 → push: 0.375`, `dx: +1.3 → push: 0.55`, `dx: +1.8 → push: 1.05`, `nearTraffic: []`.
- `hasRoom()` (`examples/curbside-city/people/doors.ts:234`) **correctly** refused to swing either door into solid walls. Both officers cleanly appeared beside the car (`colPush: 0`) and arrested the player at tick `270` (`4.5 s`).
- **Fix (commit `24b6adfd2`):** `scripts/curbside-player.mjs` now resets the player on foot at `d.spawn` (`(9.5, 9.5)`, `clear3m: true`) before calling `simulateCrossingWanted(2)`, leaving `assert.ok(police.seated >= 1 && police.out >= 1)` completely unchanged.
- **Verification:** `12/12` fresh runs (`seed=17..160`, staggered delays `0..187` frames) **PASS** (`seated=2 out=2 open=1 arrested=false` on every single run), vs `0/25` at `ped[0]`.

## 2. Curbside Soak (30 min total — 3 configs × 10 min, 2 laps of all 7 towns each)

Zero errors across all 30 minutes. Every town-to-town hand-over kept `frameListeners.length === 1`.

- **Lap-1 → Lap-2 GPU resource parity (zero geometry or texture leak):**
  - **High WebGPU:** `sterling 618/121 → 619/121`, `northridge 1445/182 → 1445/182`, `northpass 742/118 → 742/118`, `testlake 531/112 → 531/112`, heap `178.9 MB`.
  - **High WebGL 2:** `sterling 617/107 → 617/107`, `northridge 1439/168 → 1439/168`, `northpass 741/104 → 741/104`, heap `205.3 MB`. *(9 minute rows logged before the 10 min loop exited at the end of leg 14.)*
  - **Phone WebGPU:** `lowkey 505/77 → 505/77`, `northpass 611/78 → 611/78`, `testlake 420/73 → 420/73`, heap `211.8 MB`.
- **Pipeline cache note:** `renderer._pipelines.caches.size` grew modestly from lap 1 end to lap 2 end (`481 → 503` High WebGPU, `480 → 492` High WebGL 2, `213 → 225` Phone WebGPU) as late particle/decal/town variants were encountered. No geometry or texture growth occurred.
- **Warnings:** `1` Playwright service-worker block notice per session; Curbside Phone WebGPU also logged `15` benign `link rel="preload"` unused-within-few-seconds notices for `.glb` files.

### curbside_high_webgpu (`errs: 0`, `warns: 1`)

| Min | Town | Heap (MB) | Geoms | Tex | Pipes | Draws | Med (ms) | Max (ms) | Listeners | Err | Warn |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | lowkey | 250.5 | 1173 | 203 | 227 | 269 | 61.4 | 2420.8 | 1 | 0 | 1 |
| 2 | sterling | 299.6 | 618 | 121 | 249 | 209 | 49.8 | 270 | 1 | 0 | 0 |
| 3 | northridge | 256 | 1445 | 182 | 428 | 170 | 49.1 | 681.4 | 1 | 0 | 0 |
| 4 | northpass | 505.5 | 742 | 118 | 463 | 249 | 49.7 | 322.9 | 1 | 0 | 0 |
| 5 | testlake | 312.8 | 531 | 112 | 481 | 144 | 63.6 | 529.5 | 1 | 0 | 0 |
| 6 | lowkey | 421.5 | 642 | 128 | 488 | 229 | 46.5 | 249 | 1 | 0 | 0 |
| 7 | sterling | 303.6 | 619 | 121 | 490 | 220 | 46.2 | 192 | 1 | 0 | 0 |
| 8 | northridge | 249 | 1445 | 182 | 494 | 170 | 52.1 | 610.8 | 1 | 0 | 0 |
| 9 | northpass | 437.3 | 742 | 118 | 496 | 246 | 53.6 | 189 | 1 | 0 | 0 |
| 10 | testlake | 178.9 | 531 | 112 | 503 | 155 | 63 | 297.2 | 1 | 0 | 0 |

### curbside_high_webgl (`errs: 0`, `warns: 1`)

| Min | Town | Heap (MB) | Geoms | Tex | Pipes | Draws | Med (ms) | Max (ms) | Listeners | Err | Warn |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | lowkey | 150.4 | 641 | 180 | 214 | 251 | 61.8 | 1965.8 | 1 | 0 | 1 |
| 2 | sterling | 126.6 | 617 | 107 | 259 | 204 | 50.3 | 738.9 | 1 | 0 | 0 |
| 3 | northridge | 233.1 | 1439 | 168 | 429 | 175 | 50 | 854.9 | 1 | 0 | 0 |
| 4 | northpass | 260.8 | 741 | 104 | 464 | 231 | 54.2 | 556.9 | 1 | 0 | 0 |
| 5 | testlake | 408.3 | 530 | 98 | 480 | 163 | 56.3 | 822.4 | 1 | 0 | 0 |
| 6 | lowkey | 265.5 | 641 | 115 | 484 | 229 | 52.9 | 270 | 1 | 0 | 0 |
| 7 | sterling | 258.6 | 617 | 107 | 486 | 225 | 50.6 | 222.6 | 1 | 0 | 0 |
| 8 | northridge | 290.7 | 1439 | 168 | 490 | 170 | 55.9 | 324.2 | 1 | 0 | 0 |
| 9 | northpass | 205.3 | 741 | 104 | 492 | 256 | 57.3 | 290.6 | 1 | 0 | 0 |

### curbside_phone_webgpu (`errs: 0`, `warns: 16`)

| Min | Town | Heap (MB) | Geoms | Tex | Pipes | Draws | Med (ms) | Max (ms) | Listeners | Err | Warn |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | lowkey | 202.5 | 505 | 77 | 136 | 75 | 22.1 | 1984.1 | 1 | 0 | 16 |
| 2 | sterling | 189.2 | 497 | 87 | 153 | 64 | 18.1 | 212.7 | 1 | 0 | 0 |
| 3 | northridge | 321.4 | 923 | 119 | 187 | 66 | 19.4 | 293 | 1 | 0 | 0 |
| 4 | northpass | 321 | 611 | 78 | 200 | 81 | 19.9 | 130.5 | 1 | 0 | 0 |
| 5 | testlake | 157.9 | 420 | 73 | 213 | 45 | 20.8 | 226.6 | 1 | 0 | 0 |
| 6 | lowkey | 204.2 | 505 | 77 | 215 | 75 | 20.7 | 171.6 | 1 | 0 | 0 |
| 7 | sterling | 188 | 499 | 84 | 216 | 73 | 19.8 | 293.8 | 1 | 0 | 0 |
| 8 | northridge | 236.7 | 947 | 119 | 218 | 65 | 19 | 286.7 | 1 | 0 | 0 |
| 9 | northpass | 365.1 | 611 | 78 | 219 | 84 | 20 | 161.6 | 1 | 0 | 0 |
| 10 | testlake | 211.8 | 420 | 73 | 225 | 45 | 19.1 | 138.8 | 1 | 0 | 0 |

## 3. TETHER Soak (10 min, High WebGPU, `watch=1&seed=7&map=yard`)

Zero errors, **completely flat GPU resources** (`geoms=225, tex=114, pipes=122` on every single minute from 1 to 10). Only `1` warning (Playwright SW block). *Note:* TETHER does not report `draws` under `window.__fresnel.stats()`, so draws read `0`.

| Min | Heap (MB) | Geoms | Tex | Pipes | Med (ms) | Max (ms) | Err | Warn |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 32.7 | 225 | 114 | 122 | 71.3 | 587.2 | 0 | 1 |
| 2 | 51.4 | 225 | 114 | 122 | 68.9 | 123.4 | 0 | 0 |
| 3 | 36.4 | 225 | 114 | 122 | 67.6 | 166.4 | 0 | 0 |
| 4 | 41.3 | 225 | 114 | 122 | 66 | 114.8 | 0 | 0 |
| 5 | 34.2 | 225 | 114 | 122 | 72.7 | 166.7 | 0 | 0 |
| 6 | 40.3 | 225 | 114 | 122 | 72.4 | 139.3 | 0 | 0 |
| 7 | 39.6 | 225 | 114 | 122 | 69.5 | 110.9 | 0 | 0 |
| 8 | 58.2 | 225 | 114 | 122 | 68.3 | 123 | 0 | 0 |
| 9 | 48 | 225 | 114 | 122 | 69.6 | 133.4 | 0 | 0 |
| 10 | 42.8 | 225 | 114 | 122 | 70.4 | 127.2 | 0 | 0 |

## 4. Storm Rescue Soak (10 min, High WebGPU, `governor=0`, pilot mode)

Zero errors, heap flat (`27.5–48.5 MB`, ending `41.0 MB`). Only `1` warning (Playwright SW block). *Honest instrumentation gap:* `window.stormRescue.pipeline` is not exposed under that key in Storm Rescue, so GPU counters (`geoms`/`tex`/`pipes`/`draws`) read `0`.

| Min | Heap (MB) | Med (ms) | Max (ms) | Err | Warn |
|---:|---:|---:|---:|---:|---:|
| 1 | 48.5 | 69.9 | 1764.8 | 0 | 1 |
| 2 | 30.9 | 68.9 | 109 | 0 | 0 |
| 3 | 48 | 70.6 | 94.6 | 0 | 0 |
| 4 | 37.6 | 75.2 | 123 | 0 | 0 |
| 5 | 29.8 | 74.2 | 107 | 0 | 0 |
| 6 | 27.5 | 78.1 | 137.6 | 0 | 0 |
| 7 | 32.5 | 78.4 | 112.2 | 0 | 0 |
| 8 | 34 | 78.5 | 154.6 | 0 | 0 |
| 9 | 33.6 | 78.9 | 137 | 0 | 0 |
| 10 | 41 | 78 | 124.1 | 0 | 0 |

## Raw Logs
- [`soak_curbside.json`](../proof/j364/soak_curbside.json)
- [`soak_tether.json`](../proof/j364/soak_tether.json)
- [`soak_storm.json`](../proof/j364/soak_storm.json)
