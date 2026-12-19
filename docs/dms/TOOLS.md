# DMS tools: tune it, prove it, measure it

Tunables, the lab (Tuner, Studio, Inspector), the batch runner, the realism score, sensorimotor delay, baselines and the verification checklist. [← index](../DMS.md)

## Find and change a setting

Every feel constant is a named setting with range, unit and description:

```ts
dms.tunables.keys();                  // 'getUp.timeout', 'shot.torsoCurl', 'balance.stepTriggerDist', 'sense.stepDelay' ...
dms.tunables.spec('getUp.timeout');   // { label, min, max, unit, description }
dms.tunables.set('getUp.timeout', 4); // clamped, applies on the next step
dms.tunables.reset('getUp');          // a key, a group, or everything
dms.tunables.toJSON();                // only what you changed
```

`npm run dms:batch -- --list` prints every key. Groups: the behavior settings (`general`, `windmill`, `arms`, `lean`,
`headLook`, `shot`, `catchFall`, `electrocute`, `onFire`, `writhe`, `getUp`, `rollUp`, `relax`, `smartFall`, `teeter`,
`collision`, `fallOverWall`, `grab`, `carried`, `underwater`), plus `supervisor`, `balance`, `bullets`, `bulletsExtra`,
`shotArms`, `injuredArm`, `pointGun`, `fallOverWallConfig`, `collisionReaction`, `anticipation`, `sense` and `blend.<behavior>`.
Changed settings survive `resetCharacterState()`.

## Live, in the lab (`examples/features/active-ragdoll`)

- **Simplified phone view** (`📱 Simple` / `⚙ Full` pill, `?view=simple|full`, auto-enabled on touch phones): compact 2-row
  bottom dock with preset picker, Run/Reset, Shove, Shot, Threat, Stairs, R3 0-Assist, and Stick toggles.
- **Tuner** (pill or `T`): sliders for every setting (hover for the description, double-click to reset, `•` = changed,
  JSON export / import, *Copy batch command*); timeline **graphs** (active behaviors, balance state, capture point vs
  step trigger, pelvis height, joint heatmap of target error or torque load); the **event log**
  (`end getUp — timed out upright after 3.2 s, handed over unsettled (capture point 0.31 m, 1 foot down)`).
- **Studio** (mode pill, `?mode=`), each on an empty stage:
  - **Character view** `character`: presets with auto-repeat and speed, joint markers by torque load or error, the
    running behaviors' settings, pose snapshot.
  - **Pose studio** `pose`: held by the hips; joint-by-joint pitch / yaw / roll limited to each joint's real range
    (locked axes disabled), smoothed targets, mirror, named library with JSON export.
  - **Recipe builder** `recipe`: phases of pose / duration / tone / blend / "until grounded · airborne · settled", an
    optional start push, play / loop, *Copy code* for `dms.send('playRecipe', { recipe, poses })`.
  - **A/B compare** `compare`: two characters, same preset at the same moment, A pinned and B current, differences listed.
- **Fine Motor Inspector:** pick a doll, adjust every motor and limit constant, drag limbs, rotate gizmo.

Two-finger drag (right-drag on desktop) pans and stops the camera following; **◎ Recentre** resumes.

## Prove it at scale: the batch runner

One run proves nothing; these characters are chaotic. The batch runner plays seeded variations and scores each run.

```sh
npm run dms:batch -- --scenario knockdown --runs 48
npm run dms:batch -- --all --runs 24 --set getUp.timeout=4        # or --tune file.json from the Tuner
npm run dms:batch -- --scenario knockdown --sweep getUp.timeout=2.4,3.2,4.5
npm run dms:batch -- --scenario dropped --failures                # each failed seed and why
npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json   # exit 1 on regressions
```

Scenarios: `shove` (10–60 N·s, stay up), `knockdown` (get up and stay up), `shot`, `dropped`, `ledge` (8–28 N·s toward
a 1 m drop, stay on it), `preset:<id>` for any DMS preset. Columns: success, fell, re-fell, time to stand (median / p90),
get-up timeouts, gave up, max capture-point offset, end jitter (≈ 0 at rest, thrash ≫ 1), leg saturation, **assist work
(J) and impulse (N·s)**.

A baseline fails when success, re-fall or give-up rates move by more than one run, median time to stand grows by 15 %,
or end jitter by 50 %. Rewrite with `--write-baseline` and commit it with the change.

**Recorder:** `new DmsRecorder(seconds * 60).attach(dms)` records every step without allocating (`value`, `mask`,
`jointError`, `jointLoad`, `spans`, `toCSV`).

## Measure realism: `--realism`

Success says a character copes; it doesn't say it moves like a person. `--realism` runs three probes (quiet standing, a
0–150 N·s chest push in a random direction, the knockdown scenario) and compares each metric with a human range:

```sh
npm run dms:batch -- --realism                                   # ~8 s
npm run dms:batch -- --realism --baseline docs/dms-realism-baseline.json
npm run dms:batch -- --realism --write-baseline docs/dms-realism-baseline.json
```

| Metric | Measured |
|---|---|
| quiet sway RMS / speed | horizontal COM sway after 2 s of standing |
| step onset / first step length | push start to first foot-off / that foot's travel |
| step / fall threshold | push Δv that best separates runs that did / didn't step (fall); also forward vs backward |
| fall duration, head impact speed | push start to first torso contact (falls only); p90 head speed at first ground contact |
| rise time (also from supine / prone) | get-up start to standing; split by how the body lay when that get-up started |
| assist power | external assist work per simulated second |

**Every scored range in `DMS_REALISM_REFERENCES` (`src/physics/dmsRealism.ts`) comes from a cited published source**;
figures and conversions are in [DATA_SOURCES.md](DATA_SOURCES.md).

## Reference clips (BVH)

`parseBvhClip(text)` (`src/physics/bvhRetarget.ts`) loads a BVH clip and retargets it onto the 21 bodies / 20 joints.
`clip.sampleJointQuats(t, out)` gives joint-local quaternions (the same quantity as `captureDmsPose`), `clip.samplePose(t)`
a `DmsPose`, and `clip.compare(rig, reference)` the per-joint geodesic angle error (rad) and RMS of a live rig.
In the lab, Studio → A/B compare → "Reference clip (BVH)": drop or pick a `.bvh`; it plays as A, and B's per-joint error
against it is listed live. Use "facing" if the clip walks off the wrong way; `clip.missing` lists bodies with no bone.

## Automated training & procedural optimization (`dms:train`, `dms:optimize`)

- **Train R3 zero-assist neural balance** (with optional BVH style/imitation rewards):
  ```sh
  npm run dms:train -- --gens 50 --bvh docs/dms/references/athletic-stand.bvh --style-weight 0.35
  ```
- **Train R3 zero-assist learned get-up:**
  ```sh
  npm run dms:train:getup -- --gens 40
  ```
- **Auto-tune any subset of `DmsSupervisor.tunables`** across all CPU cores (with automatic unseen-seed `1001` validation):
  ```sh
  npm run dms:optimize -- --groups balance,getUp --gens 20 --out tuned.json
  ```

## Sensorimotor delay (`sense.*`)

Balance acts on what it sensed a moment ago. A ring buffer of COM, velocity, capture point and support centre feeds the
step decision and corrective control a delayed, seeded-noisy view. Foot contacts and fall detection are never delayed.

| Tunable | Default | Delays |
|---|---|---|
| `sense.stepDelay` | 0.15 s | the protective-step decision (human ≈ 0.2–0.3 s to foot-off) |
| `sense.voluntaryDelay` | 0.05 s | stepping decisions, foot placement, standing correction (human ≈ 0.1–0.15 s) |
| `sense.noise` | 0.001 m | sensed COM (velocity 4× per second); deterministic |
| `sense.sway` | 0.003 m | not a delay: RMS of a seeded random wander of the standing COM target, so quiet standing sways like a person (2.7 mm RMS vs human median 2.8 mm); `0` = perfectly still |
| `sense.swayTime` | 2 s | how slowly that wander drifts (correlation time) |
| `shotArms.reachDelay` | 0.2 s | the hand reaching for a wound |

All `sense.*` at `0` is bit-identical to the old instant sensing. `voluntaryDelay` of 0.1 s costs too many shoves (88 %),
because the pelvis assist and foot placement need fresh state; raising it to the human range waits for R3.

## Baselines in the repo

| File | Holds |
|---|---|
| `docs/dms-baseline.json` | success and recovery numbers, 24 runs × 5 scenarios, seed 1 |
| `docs/dms-realism-baseline.json` | the 10 realism metrics, 24 runs, seed 1 |
| `docs/dms-assist0-baseline.json` | the assist-off collapse, seeds 1–48 and 1001–1048 |

## Verification checklist (every change)

`npm run typecheck` · the DMS vitest suites + `dependencyRules` + `codemod70` · `npm run build` and `build:demo` ·
`dms:batch --all --baseline` (no regressions) · `dms:batch --realism --baseline` · browser smoke of
`feature-active-ragdoll` on WebGPU and WebGL 2 (use a free `--port`). Tune on seeds 1–48 and **validate on unseen seeds**
(`--seed 1001`, `2001`).
