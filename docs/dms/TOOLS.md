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

## Automated training & procedural optimization (`dms:train`, `dms:train:walk`, `dms:optimize`)

- **Train R3 zero-assist neural balance** (with optional BVH style/imitation rewards):
  ```sh
  npm run dms:train -- --gens 50 --bvh docs/dms/references/athletic-stand.bvh --style-weight 0.35
  ```
- **Train R3 zero-assist learned get-up:**
  ```sh
  npm run dms:train:getup -- --gens 40
  ```
- **Train v2 zero-assist residual neural walk (`68 → 24 → 24`, `src/physics/dmsWalkPolicy.ts`):**
  ```sh
  # Scaffolded Raibert + residual MLP (default, 2.49 s / 2.76 m unseen, 0.00 J assist)
  npm run dms:train:walk -- --gens 100 --pairs 48 --elite 12 --max-sec 8 --curriculum --scaffold --write-default
  # Pure MLP without capture-point scaffold (1.64 s / 1.93 m unseen, 0.00 J assist)
  npm run dms:train:walk -- --gens 100 --pairs 48 --elite 12 --max-sec 8 --no-scaffold --out pure-walk.json
  # Resume from a checkpoint JSON
  npm run dms:train:walk -- --resume walk-ckpt.json --gens 60 --sigma 0.04 --lr 0.02 --out walk-v2.json
  ```
  Key options: `--bvh FILE`, `--start-sec`/`--end-sec`, `--hidden N` (`24`), `--sigma` (`0.08`), `--lr` (`0.06`), `--decay` (`0.004`), `--scaffold`/`--no-scaffold`, `--curriculum`/`--no-curriculum`, `--obs-norm` (opt-in; fixed physical scaling stays calmer), `--resume FILE`, `--out FILE`, `--write-default`.
- **Auto-tune any subset of `DmsSupervisor.tunables`** across all CPU cores (with automatic unseen-seed `1001` validation):
  ```sh
  npm run dms:optimize -- --groups balance,getUp --gens 20 --out tuned.json
  ```

## Self-hosted DMS Workbench (`npm run dms:workbench`)

A zero-dependency Node + SSE web UI (`scripts/dms-workbench/`) for iterating on BVH clips, neural policies, tunables, and evaluations from any desktop, iPad, or phone (including over Tailscale):

```sh
HOST=100.95.207.34 PORT=4310 npm run dms:workbench   # tailnet-only bind on hive1
```

| Tab | What it does |
|---|---|
| **Clips** | 60 fps orbitable 3D skeleton viewer (**Side by side**, **Ghost overlay**, **Physics only**, **BVH ref only**), foot contacts, CoM marker, scrubber, `0.25×–2×` speed, plus one-tap recording for the default neural walk, pure BVH baseline, or any DMS scenario by seed. |
| **BVH** | Upload custom `.bvh` files (iOS-safe picker, stored in gitignored `data/dms-workbench/bvh/`), verify 21/21 bone mapping, measure stride speed & loop-closure RMS, preview in 3D, and send directly to training. |
| **Train** | Start/stop `walk` (with **Raibert scaffold** & **Horizon curriculum** toggles), `balance`, `getup`, and `optimize` jobs with live SSE reward curves & logs. Finished walk runs automatically record 6 replay clips (`baseline`, `best-train`, and 4 unseen phases). |
| **Tune** | Search/edit all 213 tunables across 33 groups, save/load `fresnel-dms-tune` v1 presets, run batch eval, or watch a `shove` clip with your overrides. |
| **Eval** | Run batch stability (`shove`, `knockdown`, `shot`, `dropped`, `ledge`) with one-tap **Watch seed** buttons on failures, plus the realism scorecard and history. |
| **Runs** | CPU/RAM/dist-staleness status, **Rebuild `dist/`**, checkpoint JSON download, run delete, and **Promote** (backs up `src/physics/*.ts` to `data/dms-workbench/backups/`, updates weights/hidden/scaffold flags, never auto-commits). |

## Using trained walk policies in the engine

1. **Promote to built-in default:** Click **Promote** on a finished run in the Workbench **Runs** tab (or pass `--write-default` to `npm run dms:train:walk`), then click **Rebuild `dist/`** (or run `npm run build`). Both Studio A/B Compare (**▶ Neural walk**) and `createDefaultWalkPolicy()` pick up the new weights automatically.
2. **Load any custom checkpoint JSON at runtime** (for multiple gaits — walk, jog, injured limp, sneak — without changing defaults):
   ```ts
   import {
     ArticulatedHumanoid,
     DmsWalkPolicyController,
     bakeWalkReferenceCycle,
     decodePolicyBase64,
     parseBvhClip,
   } from 'fresnel-engine/characters';

   const rig = new ArticulatedHumanoid();
   const clip = parseBvhClip(bvhText, { facingYaw: 0, restHipsY: rig.dims.hipY });
   const cycle = bakeWalkReferenceCycle(clip, startSec, endSec);
   const policy = decodePolicyBase64(checkpoint.weightsB64);
   const ctrl = new DmsWalkPolicyController(cycle, policy, { enabled: checkpoint.useScaffold ?? true });

   ctrl.resetRigToStart(rig, 0, 0, 0, 0, 0);
   // Every fixed 60 Hz step (strictly internal joint motors, assistWork === 0):
   ctrl.update(rig, 1 / 60, desiredYaw, env.heightAt);
   rig.step(1 / 60, env);
   ```

*Current integration note:* `DmsWalkPolicyController` runs standalone, in Studio A/B Compare (**▶ Neural walk**), and in the DMS Workbench (`2.49 s / 2.76 m` mean on 8 unseen phases at `assist = 0.00 J`). It does not yet replace `DmsSupervisor`'s default procedural locomotion controller; once survival reaches 10–30+ s (e.g., via PPO or ES refinement), it can be wired directly as a `DmsSupervisor` locomotion mode.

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
