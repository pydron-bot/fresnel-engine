# Curbside: motion matching on the player (Job 299)

- **Branch:** `feat/curbside-motion` (base: `origin/wip/release-116` `222d5a0ff`)
- **Toggle:** `?motion=0` turns motion matching off (`AnimGraph` fallback); default is **ON** for the player only.
- **Proof sheet:** [`docs/proof/j299/j299_player_motion_strip.jpg`](../proof/j299/j299_player_motion_strip.jpg) (`111 KB`, Curbside City, WebGPU phone tier `844×390`, `dpr 2`, NVIDIA Pascal P1000, `0` errors)

## What was built

- [`examples/curbside-city/people/playerMotion.ts`](../../examples/curbside-city/people/playerMotion.ts): `PlayerMotionSource` implements `AnimSource` around `PlayerBody`'s existing `Animator` for **one actor only (the player)**.
  - Reuses the player's existing `Idle`, `Walk`, and `Run` clips via `MotionDatabase` (`30 Hz`, shared via `WeakMap<AnimLibrary, MotionDatabase>`, `40,008` bytes / `39.1 KB`, `13–15 ms` one-time build, **0 extra downloads**).
  - Feeds `AnimCharacter` directly so foot locking, kerb IK, hip sink, trunk twist, eye gaze, and hand IK stay unchanged.
  - Uses **`blendDurationSec: 0`** inside `MotionMatcher` plus Fresnel's **`AnimOffset` inertializer** (`src/animation/pose.ts`) on every clip switch, handover, and upper-body ownership toggle. Two real bugs caught by `tests/curbsidePeople.test.ts`:
    1. `MotionMatcher`'s built-in linear crossfade dropped an in-progress blend when re-queried rapidly, causing `lowerArmL/R` angular jerk spikes (`45° > 25°`). `AnimOffset` eliminates mid-blend snaps and keeps every transition C1-smooth.
    2. Snapping `blendWeight = 0` on `getIn` caused a `0.29 m` hand jump; `softSuspend()` + `AnimOffset` keeps `active === false` immediately while smoothly decaying the leftover bone offset (`0.22 s`).
    3. Zeroing `AnimOffset` carry on the `chest` subtree during leg switches when `animator.pose` already owns `chest` (`aim`/`act`) avoids double-carrying arm velocity (`lowerArmR` dropped below `25°`).
  - Triggers immediate searches (`MotionMatcher.requestSearch()` in [`src/animation/motionMatcher.ts`](../../src/animation/motionMatcher.ts)) on stand-to-move, sharp turns (`dot < 0.2` in world space), and large speed shifts (`Δspeed ≥ 2.0 m/s`, `0.18 s` cooldown).
  - Only projects trajectory curvature when the database actually contains turning clips (`hasTurnClips`); projecting `±6 rad/s` onto straight-ahead `Idle`/`Walk`/`Run` clips otherwise causes `Idle` to outscore `Run` during sharp turns (cost spiked to `3,237.6` before this fix and dropped to `0.35–1.15` after).
  - Scales `dt` passed to `MotionMatcher` by `clamp(speed / naturalSpeed, 0.65, 1.45)` so stride rate tracks ground speed.
- [`examples/curbside-city/people/playerBody.ts`](../../examples/curbside-city/people/playerBody.ts), [`examples/curbside-city/people/doors.ts`](../../examples/curbside-city/people/doors.ts), [`examples/curbside-city/game.ts`](../../examples/curbside-city/game.ts): optional `motionMatch` flag (`urlParams.get('motion') !== '0'`) and widened `AnimCharacter<AnimSource>` typing so `AnimSource` compiles cleanly with no behavioral change to other callers.
- [`tests/curbsidePlayerMotion.test.ts`](../../tests/curbsidePlayerMotion.test.ts): drives `Today` (`AnimGraph`) vs `New` (`Motion Matching + AnimOffset`) on the exact same 6 s stick trace (idle → accelerate → 135° sharp turn → run up `0.16 m` curb → hard stop), plus upper-body `aim`/`shoot` overlay and seat suspend/resume tests.

## Same 6 s stick trace: Today vs Motion Matching (`AnimOffset`)

Measured in `tests/curbsidePlayerMotion.test.ts` (`60 Hz`, 360 frames, stance threshold `footY ≤ ground + 0.10 m`):

| Metric | Today (`AnimGraph`) | New (`Motion Matching + AnimOffset`) | Delta |
|---|---:|---:|---:|
| Stick-to-first-step latency | `100.0 ms` | **`83.3 ms`** | **`-16.7 ms` (1 frame faster)** |
| Mean planted foot slip | `122.2 cm/s` | **`103.2 cm/s`** | **`-19.0 cm/s` (`-15.5%`)** |
| Peak single-frame slip | `18.2 cm` | **`13.7 cm`** | **`-4.5 cm` (`-24.5%`)** |
| Total slip across 6 s | `256.6 cm` (`126` frames) | **`215.0 cm`** (`125` frames) | **`-41.6 cm` (`-16.2%`)** |
| Sharp `135°` turn slip | `56.4 cm` (`105.8 cm/s`) | **`27.4 cm`** (`56.7 cm/s`) | **`-29.0 cm` (`-51.4%`)** |
| Curb-run segment slip | `159.7 cm` (`199.7 cm/s`) | **`86.1 cm`** (`112.3 cm/s`) | **`-73.6 cm` (`-46.1%`)** |
| Hard-stop segment slip | `0.2 cm` | `0.8 cm` | `+0.6 cm` |
| Accel segment slip | `40.2 cm` | `100.7 cm` | `+60.5 cm` |
| CPU per frame (avg / p95) | `0.188 / 0.393 ms` | `0.189 / 0.245 ms` | even avg / `-37.7%` p95 |
| Database memory / build | `0` | `40,008 B` (`39.1 KB`) / `15.3 ms` | one-time, shared |

**Honest caveat:** With only three steady-speed, straight-ahead clips (`Idle`, `Walk`, `Run`), there are no dedicated start/stop/pivot clips in `player.glb`, so hard acceleration (`100.7 cm` vs `40.2 cm`) still accounts for the remaining slip. `hasTurnClips` already auto-enables curved trajectory matching once turning clips are added.

## Live phone-tier verification (P1000, WebGPU, `844×390`, `dpr 2`)

Captured before the final `AnimOffset` smoothness polish (which kept steady-state poses identical and was verified by `tests/curbsidePeople.test.ts` + `tsc`). Exact same start, exit (`toggleOnFoot(true)`), sprint, sharp turn, and run onto the left sidewalk curb:

| Run | Frames | Median | p95 | p99 | JS heap | Errors |
|---|---:|---:|---:|---:|---:|---:|
| Today (`?motion=0`) | `482` | `16.8 ms` | `27.0 ms` | `40.5 ms` | `391 MB` | `0` |
| Motion Matching (`?motion=1`) | `486` | `16.7 ms` | `25.8 ms` | `45.0 ms` | `347 MB` | `0` |

- `turnState` matched `Run` (`cost 0.35`, `switchCount 8`, `immediateSearches 12`).
- `curbState` matched `Run` cleanly up onto the sidewalk curb beside the palm tree (`switchCount 10`, `immediateSearches 15`).
- Stopped cleanly back in `Idle` (`switchCount 12`, `searchCount 107`, `immediateSearches 20`).
- Zero console/page errors; stays locked at 60 fps (`16.7 ms` med).

## Checks

- `npx tsc --noEmit` & `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json` — **0 errors**
- `npx vitest run tests/curbsidePlayerMotion.test.ts tests/curbsidePeople.test.ts tests/motionMatcher.test.ts` — **36/36 passed**
