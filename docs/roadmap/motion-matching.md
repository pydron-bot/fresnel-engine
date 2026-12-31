# Motion Matching Beside `AnimGraph` (Job 264)

- **Branch:** `feat/motion-matching` (from `origin/main` @ `de41734d`, `9.0.0-rc.108`)
- **Module:** `src/animation/motionMatcher.ts` (exported from `src/animation/index.ts`)
- **Tests:** `tests/motionMatcher.test.ts` (`2/2` passing) + existing `tests/animation.test.ts` (`46/46` passing)
- **Motion data license:** **100% first-party Fresnel procedural clips** from `src/assets/humanoid/clips.ts` (`buildHumanoidClips`). Zero third-party or copyrighted mocap datasets are bundled.

## What Was Built

`MotionDatabase` and `MotionMatcher` sit cleanly beside `AnimGraph` / `Animator` (`src/animation/animator.ts`) and `AnimationStateMachine` (`src/animation/stateMachine.ts`) with zero renderer dependency and zero allocations inside `update()`:

- **Shared feature index (`MotionDatabase`):** samples any `AnimLibrary` at `30 Hz` into flat normalized `Float32Array` rows containing:
  - Future ground trajectory at `[+0.2 s, +0.4 s, +0.6 s]` in character-local space `(x, z, dirX, dirZ)` (`12` floats),
  - Current bone positions + finite-difference velocities for tracked bones (`['hips', 'footL', 'footR', 'handL', 'handR']`, `30` floats).
  - Group-balanced RMS normalization (dividing each group's weight by `sqrt(groupDimCount)`) prevents pose dims from drowning out trajectory steering intent.
- **Per-character runtime (`MotionMatcher`):**
  - Steps current clip forward, queries `database.findBest()` at `10 Hz` by default (`searchIntervalSec = 0.10`) with early-reject L2 scan, `continuationBias = 0.85`, and a `-0.02` floor discount inside `±0.12 s` of the current cursor so near-zero idle poses stay steady (`switchCount = 0` at rest).
  - Smoothly crossfades (`blendDurationSec = 0.16`, `quatNlerp`) whenever switching clips or jumping beyond `minJumpSec = 0.15`.
  - Helper `buildDesiredTrajectory(vx, vz, turnRate, out)` converts velocity + turn rate into local probe points.

![MotionMatcher sequence strip](../proof/j264/j264_motion_matching_strip.jpg)

*Proof strip (`j264_motion_matching_strip.jpg`, `50 KB`, `0` console errors): `MotionMatcher` picks `Idle → Walk → Run → TurnRight → Idle` purely from future trajectory + current bone pose/velocity across `258` indexed frames.*

## CPU Cost Comparison (`1` vs `50` People, 300 Frames @ 60 Hz)

Database: `Idle` + `Walk` + `Run` (`228` frames @ `30 Hz`, `42` dims, **`39.1 KB`**, build **`13.0 ms`**). Measured in Node 20 (`tests/motionMatcher.test.ts`).

| Runtime | `1` person (ms/frame) | `50` people (ms/frame) | Share of `16.7 ms` frame (`50` people) |
| --- | ---: | ---: | ---: |
| `AnimGraph` / `Animator` (baseline) | `0.0150` | **`0.1630`** | `1.0%` |
| `MotionMatcher` (`10 Hz` search, default) | `0.0109` | **`0.3435`** | `2.1%` |
| `MotionMatcher` (`60 Hz` search, every frame) | `0.0296` | `1.5037` | `9.0%` |

*Takeaway:* At ~`200–600` indexed frames, brute-force `Float32Array` search at `10 Hz` costs **`2.1×` `AnimGraph`** (`0.34 ms` total for 50 people) and needs **no KD-tree / PCA acceleration** until databases grow into thousands of mocap frames (`> 5,000–10,000` frames). For large crowds on phones, keep `AnimGraph` / `AnimationStateMachine` on distant NPCs and run `MotionMatcher` on the player and nearby heroes.

## Honest Limits & Next Steps

1. **Procedural clip pool only:** `buildHumanoidClips` currently provides `Idle`, `Walk`, `Run`, and action clips (not full curved start/stop/pivot mocap). `TurnLeft`/`TurnRight` clip-name yaw inference is a placeholder until clips carry real curved root `path` tracks (`travel: 'path'`).
2. **External mocap:** Only import CC0 / MIT / permissively licensed captures (e.g. converted via `retargetClip`), never restricted scan/game datasets.
3. **Not yet wired to `AnimCharacter` / inertialization:** Today `MotionMatcher` uses a `0.16 s` smoothstep crossfade; plugging `AnimOffset` inertialization and root-motion extraction (`travelOf`) in is the natural follow-up once real multi-clip locomotion assets are chosen.
