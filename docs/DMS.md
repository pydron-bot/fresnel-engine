# Dynamic Motion Synthesis (DMS)

The single reference for Fresnel Engine's physical character system: what it is, what has been built, how to tune and
measure it, and what is left. It replaces `DMS_TUNING.md`, `DMS_REVIEW_AND_FIX_PLAN.md`, `DMS_REALISM_PLAN.md` and the
original research plan.

**Status:** `main` @ v7.16.0. Stable, tunable and measurable. Realism score **80 %** (8 of 10 metrics in range). Not yet
realistic: every scenario collapses with the external "assist" forces switched off, so Realism Phases 2–7 are open.

Contents: [1 Overview](#1-overview) · [2 Architecture](#2-architecture) · [3 What has been built](#3-what-has-been-built) ·
[4 Tools](#4-tools-tune-it-prove-it-measure-it) · [5 Where it stands](#5-where-it-stands-today) ·
[6 What is left](#6-what-is-left) · [7 Open data](#7-open-data) · [8 Rules of the road](#8-rules-of-the-road) ·
[9 Reference](#9-reference-research-and-taxonomy)

---

## 1. Overview

**Goal:** GTA IV / V / RDR2-class physical characters in real time: they fight to stay upright, step to catch
themselves, reach for wounds, grab ledges, tumble down stairs, and get back up, while staying inside the engine's
zero-allocation, zero-mid-game-compile, per-tier CPU budgets.

**How it is built:** a 15-body XPBD articulated rigid-body humanoid (`ArticulatedHumanoid`) driven by force-limited joint
motors. A Faloutsos-style supervisor (`DmsSupervisor`) arbitrates 36+ behaviors over body-region masks. SIMBICON
balance and capture-point stepping keep the character up; hybrid tracking blends physics into keyframe animation;
a tiny learned policy handles a few acrobatic maneuvers.

**Three phase numberings appear in history.** To keep them apart this document calls them:

| Prefix | Meaning | Source plan | State |
|---|---|---|---|
| **B0–B4** | the *build* stages (solver → balance → supervisor → hybrid → learned) | original research plan | done |
| **A1–A4** | the *audit* hardening phases | review & fix plan (7.11.0) | done |
| **R0–R7** | the *realism* phases | realism plan | R0, R1 done; R2–R7 open |

---

## 2. Architecture

```mermaid
flowchart TD
    ENV["Environment and spatial probes<br/>(heightfield, boxes/stairs, cylinders, water, grab edges)"] --> SENS["Body sensors<br/>COM, momentum L, foot contacts, capture point"]
    SENS --> DELAY["Sensorimotor delay and noise<br/>(sense.*)"]
    DELAY --> SUP["DmsSupervisor<br/>priority arbitration, body-region masks, transition table"]
    SUP --> BAL["Balance and stumble<br/>SIMBICON + capture point"]
    SUP --> REACT["Reactions<br/>shot, catchFall, smartFall, teeter, grab, writhe, get-up ..."]
    SUP --> REC["Recipes<br/>poses as data"]
    SUP --> HYB["Hybrid tracking<br/>clip + low-gain FEL, learned policy"]
    BAL & REACT & REC & HYB --> BLEND["Joint hand-over blending"]
    BLEND --> MOT["Force-limited, implicitly damped PD motors"]
    MOT --> SOLV["XPBD solver<br/>15 bodies, 14 joints, friction contacts"]
    SOLV --> POSE["18-bone HumanoidRig<br/>interpolated between fixed steps"]
```

### Files

| Layer | File | Role |
|---|---|---|
| Solver | `src/physics/articulatedBody.ts` | 15 bodies, 14 joints (swing-twist / hinge), force-limited motors, Coulomb + static friction, box / cylinder / heightfield contacts, pins, water, `assistStats`, `motorLoad` |
| Balance | `src/physics/balanceController.ts` | SIMBICON 4-state stepping, capture point, lean / hips / block requests, sensorimotor delay |
| Supervisor | `src/physics/dmsSupervisor.ts`, `dmsCore.ts` | behavior arbitration, transition table (`DMS_BEHAVIOR_RULES`), fixed timestep, joint blending (`dmsMotorBlend.ts`), pin ownership |
| Behaviors | `src/physics/dmsExtendedBehaviors.ts` | lean, headLook, pointArm/Gun, teeter, collision reaction, windmill, fallOverWall, smartFall, rollUp, relax, grab, carried, underwater, status effects |
| Data | `dmsRecipe.ts`, `dmsPresets.ts` | poses and recipes (`playRecipe`); the preset library |
| Tracking | `dmsHybridTracking.ts`, `dmsLearnedPolicy.ts` | clip tracking + FEL + locomotion modifiers; tiny MLP residual policy |
| Tools | `dmsTune.ts`, `dmsEvents.ts`, `dmsRecorder.ts`, `dmsBatch.ts`, `dmsRealism.ts`, `scripts/dms-batch.ts` | see [§4](#4-tools-tune-it-prove-it-measure-it) |
| World | `environmentReaction.ts`, `character.ts` | walk-up-stairs, hand-out-at-wall, hop-over-low-things, stand-up |
| Lab | `examples/features/active-ragdoll/` (`main.ts`, `fineMotorInspector.ts`, `dmsTuner.ts`, `studio.ts`) | sandbox, Fine Motor Inspector, Tuner, Studio |

### Supervisor rules worth knowing

- **Roles.** Every behavior is a `base`, `overlay`, `balanceModifier` or `request`. Exactly one base behavior runs at
  a time; the supervisor derives all transitions from the table, not per-message exit lists.
  `tests/dmsTransitions.test.ts` sends every ordered pair of 24 messages and checks the invariants each frame.
- **Order.** A `prepare()` pre-pass issues balance modifiers (lean, hips, block) before `balance.update()`, so they act
  the same frame. Every motor's `worldSpace` / `driveParentWorld` is reset at the start of each step.
- **Fixed timestep.** `DmsSupervisor.step(frameDt)` runs whole fixed steps (1/60 s, at most 4 per frame). The same
  reaction plays out identically at 30, 60 or 144 fps. Render between steps with `interpolationAlpha`.
- **Joint blending.** When a different behavior takes over a joint, its target eases over from the last value instead
  of jumping (reflexes fast, balance within 0.06 s). `motorBlend: 0` turns it off.
- **Motors.** `solveJointMotor` is an implicitly damped PD constraint (`MOTOR_DAMPING_TAU`) capped at
  `maxTorque·h²`; `motorLoad` reports the share of the cap used (≥ 1 = saturated).

### XPBD pin slots (`ARTICULATED_PIN_SLOTS = 10`)

| Slot | Owner |
|---|---|
| 0–1 | `GrabBehavior` left / right hand |
| 2 | `DmsLearnedTracker` vault hand-plant |
| 3 | Fine Motor Inspector drag / tether |
| 4–5 | hand restraints (`configureConstraints`) |
| 6–7 | `CarriedBehavior` pelvis / chest |
| 8–9 | ankle restraints |

`clearSupervisorPins()` clears only 0, 1 and 4–9. `resetCharacterState()` restores `fallingReaction`, `autoTeeter` and
`autoCollisionReaction` to the values the supervisor was created with.

---

## 3. What has been built

### Build stages (B0–B4)

| Stage | Release | What it delivered |
|---|---|---|
| **B0** Solver | 7.4.0 | 15-body XPBD rigid-body humanoid: anthropometric masses (de Leva), 3-DOF swing-twist and hinge joints, force-limited motors, friction contacts, 8-step staircase tumble. Under the 0.35 ms/character budget. |
| **B1** Balance | 7.5.0 | SIMBICON 3D balance, capture-point protective stepping, stumbling; fails over to `catchFall` through `expectedPerformance`. |
| **B2** Supervisor | 7.6.0 | Composable behavior supervisor with per-region masks: shot + wound reach, catchFall + windmill, grab / pin latch, physical get-up, taser, fire, writhe. |
| **B3** Hybrid | 7.7.0 | `DmsHybridTracker`: low-gain clip tracking with Feedback Error Learning, partial-body physics (legs kinematic, upper body live), locomotion modifiers (injury, fatigue, surface, slope), zero-pop pose blending. |
| **B4** Learned | 7.8.0 | Tiny MLP residual policy and latent motion manifolds for vault, dive roll and similar maneuvers; deterministic, under 100 KB. |

Then: 7.9.x lab presets, manual control, two-handed grabs and long-run stability; 7.10.0 the rest of the Euphoria set
(**36 behaviors**), environment reactions, Fine Motor Inspector.

### Audit hardening (A1–A4, 7.11.0)

Three parallel audits found 55 issues (19 high, 25 medium, 11 low) and all were fixed with 39 regression tests.

- **A1 Solver and balance:** rotated-box yaw sign, per-foot stair height, swing-twist limit angle, hinge 180° case,
  cylinder caps, contact-point refresh before friction, angular-momentum-conserving damping, kinematic-body guards,
  `resetStanding()` leaks, plant-phase stall, commanded-yaw hold.
- **A2 Supervisor and behaviors:** same-frame balance modifiers, clean message transitions, get-up on boxes and stairs,
  `SmartFall` settle, `PointGun` look-at, bounded `FallOverWall` assist (replacing a velocity overwrite), grab aiming,
  4-slot shot queue, scoped pin clearing, complete `resetCharacterState()`.
- **A3 Tracking and presets:** pelvis-local learned-policy observations, clamped residuals, hardened deserialization,
  hybrid root / hips sync, finite-difference angular velocity, FEL filter bias, preset lifecycle fixes, prop visuals.
- **A4 Lab and inspector:** staircase no-hop, platform collision, 4.5 m fall height, `KeyP` double fire, mode cleanup,
  inspector pin release and gizmo safety.

### After the audit (7.12–7.16)

| Release | What |
|---|---|
| 7.12.0 | Declarative transition table, joint hand-over blending, get-up rise centring, fixed timestep |
| 7.13.0 | Tuning tools: ~120 named tunables, event log, history recorder, batch runner, live Tuner |
| 7.14.0 | Batch-validated balance / teeter tuning, wall-climb and auto-grab fixes, fixed-step trackers, aim correction; **poses and recipes**; **Studio** (Character view, Pose studio, Recipe builder, A/B compare); phone layouts |
| 7.14.1 | Implicit XPBD PD motor damping: no more bounce or resonance on fast target changes (hip step residual energy 4.0 J → 0.03 J) |
| 7.15.0 | Assist work and impulse telemetry (R0.1); Pose Studio limit-aware sliders and smoothing; smoke-test port guard |
| 7.16.0 | Realism score (R0.3, R0.5); sensorimotor delay and noise (R1); assist-off baseline (R0.2) |

---

## 4. Tools: tune it, prove it, measure it

### 4.1 Find and change a setting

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
`shotArms`, `injuredArm`, `pointGun`, `fallOverWallConfig`, `collisionReaction`, `sense` and `blend.<behavior>`.
Changed settings survive `resetCharacterState()`.

### 4.2 Live, in the lab (`examples/features/active-ragdoll`)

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

### 4.3 Prove it at scale: the batch runner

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

### 4.4 Measure realism: `--realism`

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
| fall duration, head impact speed | reaction start to first torso contact; p90 head speed at first ground contact |
| rise time | get-up start to standing |
| assist power | external assist work per simulated second |

**The ranges in `DMS_REALISM_REFERENCES` (`src/physics/dmsRealism.ts`) are approximate literature values.** Each names
the source to take the real figures from; replace them before tuning against that metric.

### 4.5 Sensorimotor delay (`sense.*`)

Balance acts on what it sensed a moment ago. A ring buffer of COM, velocity, capture point and support centre feeds the
step decision and corrective control a delayed, seeded-noisy view. Foot contacts and fall detection are never delayed.

| Tunable | Default | Delays |
|---|---|---|
| `sense.stepDelay` | 0.15 s | the protective-step decision (human ≈ 0.2–0.3 s to foot-off) |
| `sense.voluntaryDelay` | 0.05 s | stepping decisions, foot placement, standing correction (human ≈ 0.1–0.15 s) |
| `sense.noise` | 0.001 m | sensed COM (velocity 4× per second); deterministic |
| `shotArms.reachDelay` | 0.2 s | the hand reaching for a wound |

All `sense.*` at `0` is bit-identical to the old instant sensing. `voluntaryDelay` of 0.1 s costs too many shoves (88 %),
because the pelvis assist and foot placement need fresh state; raising it to the human range waits for R3.

### 4.6 Baselines in the repo

| File | Holds |
|---|---|
| `docs/dms-baseline.json` | success and recovery numbers, 24 runs × 5 scenarios, seed 1 |
| `docs/dms-realism-baseline.json` | the 10 realism metrics, 24 runs, seed 1 |
| `docs/dms-assist0-baseline.json` | the assist-off collapse, seeds 1–48 and 1001–1048 |

### 4.7 Verification checklist (every change)

`npm run typecheck` · the DMS vitest suites + `dependencyRules` + `codemod70` · `npm run build` and `build:demo` ·
`dms:batch --all --baseline` (no regressions) · `dms:batch --realism --baseline` · browser smoke of
`feature-active-ragdoll` on WebGPU and WebGL 2 (use a free `--port`). Tune on seeds 1–48 and **validate on unseen seeds**
(`--seed 1001`, `2001`).

---

## 5. Where it stands today

**Stability** (`dms:batch --all`, 24 runs, seed 1, default assists): shove 96 %, knockdown / shot / dropped / ledge 100 %,
no re-falls. Median time to stand 4–5 s; 17–42 % of get-ups hand over by timeout rather than settling.

**Realism score 80 %, 8 of 10 in range** (50 % before R1; `dms:batch --realism`, seed 1):

| Metric | Value | Human range | |
|---|---|---|---|
| quiet sway RMS / speed | 1.5 mm / 2.2 mm/s | 1.5–6 / 2–8 | in |
| step onset | 0.21 s | 0.2–0.4 | in |
| first step length | 0.36 m | 0.2–0.7 | in |
| step / fall threshold | 0.38 / 1.37 m/s | 0.2–0.5 / 1–2 | in |
| fall duration | 0.74 s | 0.6–1.2 | in |
| rise time | 3.20 s | 1.5–3.5 | in |
| **head impact speed (p90)** | **4.20 m/s** | 0–3 | **out** (no head protection) |
| **assist power** | **66.9 J/s** | 0–10 | **out** (the hand of god) |

The forward / backward step thresholds (0.44 / 0.43 m/s) show no asymmetry yet; a person is far more sensitive to
backward pushes. That is what R2 should change.

**The central gap — the "hand of god".** Characters stand and get up only because external forces help:

| Scenario | Success (default) | Assist work / impulse | With `assist=0` |
|---|---|---|---|
| shove | 98 % | 556 J, 87 N·s | 0 %, fell 100 % |
| knockdown | 100 % (5.0 s to stand) | 1651 J, 1872 N·s | 0 %, gave up 100 % |
| shot | 100 % (4.4 s) | 1029 J, 608 N·s | 0 %, gave up 100 % |
| dropped | 100 % (4.8 s) | 1566 J, 1741 N·s | 0 %, gave up 100 % |
| ledge | 98 % | 173 J, 44 N·s | 0 %, fell 100 % |

(48 runs.) Why: with `balance.assist=0` the character cannot stand still (leaves balance after a median 3.2 s with no
push at all), so shove and ledge failures are not push failures. With `supervisor.getUpAssist=0` no get-up ever finishes:
every attempt times out in the `rise` stage and the supervisor gives up after three. Balance assist off with get-up
assist on stands the character up repeatedly but it falls again, for 2.5–5.5× the assist work.

**Known limits and parked items**

- Auto get-up on a raised platform needs `send('getUp')`: `sensors.pelvisHeight` ignores boxes, and making it box-aware
  cuts `teeter` saves from 11 to 7 until teeter is retuned with it.
- `carried` preset advances its circle with `t += 1/60` inside the getter (no public `time` on the supervisor yet).
- `solveBodyContacts()` recomputes per-probe transforms and box `cos`/`sin` each substep (optional caching).
- Falls are validated against staged-fall clips only; real unplanned-fall kinematics are essentially unavailable.

---

## 6. What is left

### 6.1 Gaps the realism work closes

| # | Gap | What you see |
|---|---|---|
| G1 | **External "hand of god" forces:** pelvis uprighting torque (kp 1600, cap 520 N·m), height support up to 950 N, horizontal COM pull up to 180 N; get-up lift up to 2100 N plus direct `angVel` writes | holds impossible lean angles, shrugs off shoves, rises as if on a wire |
| G2 | **Symmetric constant torque caps:** one `maxTorque` per joint, same both ways, any angle or speed | ankle resists backward pushes as well as forward (real dorsiflexion ≈ ¼ of plantarflexion); fast moves as strong as slow |
| G3 | **Symmetric joint limits:** hip and shoulder are circular cones | hip hyperextension, arm behind the back |
| G4 | ~~Zero-latency feedback~~ — **closed in R1** (voluntary delay still below human range) | |
| G5 | **Coarse rig:** 15 bodies, no toes, hands or clavicles | no heel-off or push-off, no palm bracing, no push-up in get-up, no shrug |
| G6 | **No persistent damage or fatigue** in reactions | a leg shot leaves no weak leg; exertion never tires |
| G7 | **No anticipation** | car hits and ledge approaches look like surprises |
| G8 | **Hand-authored poses** as the motion source | plausible but stylised |
| G9 | ~~No realism metric~~ — **closed in R0** (ranges still approximate) | |

### 6.2 Realism phases

| Phase | Gap | Status |
|---|---|---|
| **R0** Measure | G9, sizes G1 | **0.1, 0.2, 0.3 (first cut), 0.5 done · 0.4 open** |
| **R1** Delay and noise | G4 | **done (first cut)** |
| **R2** Muscle model | G2, G3 | open |
| **R3** Remove the hand of god | G1 | open (needs R2) |
| **R4** Rig fidelity | G5 | open |
| **R5** Damage and fatigue | G6 | open (needs R2) |
| **R6** Anticipation | G7 | open (needs R2 co-contraction) |
| **R7** Mocap as source | G8 | open (needs R3) |

```
R0 ─┬─> R1
    ├─> R2 ──> R3 ──> R7
    └─> R4 ───┘  │
          R5 ────┘   R6 (needs R2 co-contraction)
```

#### R0 — Measure realism first *(remaining)*

- **R0.3 follow-ups.** The score lacks the *phases used* in a get-up and does not split supine from prone. Replace the
  approximate reference ranges with figures from the cited sources (Moore 2015, Santos & Duarte 2016, reactive-stepping
  and floor-rise studies).
- **R0.4 Reference clips.** Load BVH (three.js `BVHLoader`), retarget onto the 18-bone humanoid, and add a compare view to
  the Studio A/B mode: simulation vs clip with per-joint angle error over time. Start with fall-and-get-up and
  push-recovery clips.

#### R1 — Delay and noise *(remaining)*

Done: `sense.stepDelay` 0.15 s, `voluntaryDelay` 0.05 s, `noise` 0.001 m, `shotArms.reachDelay` 0.2 s; step onset
0.05 → 0.21 s, score 50 → 80 %. Pooled over seeds 1 / 1001 / 2001, shove + ledge are ≈ 0.8 run per suite below no-delay
(seed 1001: shove 83 %).

Not done: `voluntaryDelay` in the human 0.10–0.15 s range (waits for R3: the assist and foot placement need fresh state)
and `reflexDelay` (no reflex stiffening until R2's co-contraction). A forward model that extrapolates the delayed state
was tried and made shove success worse.

#### R2 — Muscle model

In `solveJointMotor` and the joint table:

- **Per-axis, per-direction torque caps** (adult male peak isometric, approximate): ankle plantarflexion 150–200 /
  dorsiflexion 40–50 N·m; knee extension ≈ 250 / flexion ≈ 120; hip extension ≈ 250 / flexion ≈ 180; shoulder and elbow
  similarly split. Replace with Anderson et al. 2007 fits.
- **Torque-angle and torque-velocity scaling** (Hill-type): torque falls toward zero at high shortening speed and rises
  ≈ 1.3–1.5× when lengthening. Cheap closed form per joint direction.
- **Co-contraction:** separate activation (net torque) from co-contraction (stiffness), so anticipation and fear stiffen
  without moving the joint. Unlocks `reflexDelay` and R6.
- **Asymmetric joint limits:** elliptical swing cones (hip flexion ≈ 2.1 rad, extension ≈ 0.35, abduction ≈ 0.8) from
  normative ROM (Soucie 2011) and OpenSim. The Pose Studio already reads each joint's limits, so it will follow.
- `motorLoad` keeps meaning "share of the cap available in that direction at that speed".

**Done when:** the realism push thresholds show the forward / backward asymmetry; no regression in stability suites.

#### R3 — Remove the hand of god

Uses the R0.2 results above.

1. **Standing strategies from joint torques only:** ankle strategy (small sway), hip strategy (larger), stepping (existing
   capture-point stepping), then arm windmill / grab / brace. Ankle torque must respect R2's weak dorsiflexion, which
   naturally triggers earlier backward steps.
2. **Contact-driven get-up** as a phase machine chosen by body orientation: prone (push-up → hands and knees → kneel →
   half-kneel → stand), supine (roll to side, or sit-up → hand plant → squat → stand), side (elbow / hand push → kneel →
   stand). Each phase is a recipe with hand and knee contacts carrying load. R4's hands make this far easier.
3. **Assist becomes a capped residual:** `balance.assist` ≤ 0.2 and get-up assist ≤ 0.2, kept as a tunable for arcade
   feel. Report assist work in every run (already done).

**Done when:** default assist work is ≥ 80 % lower than the R0 baseline; time to stand ≈ 2–3 s; success within one run of
baseline.

#### R4 — Rig fidelity

Toes (2 hinge bodies: heel-off, push-off, tiptoe teeter), hands (2 bodies, wrist swing-twist: palm bracing, push-ups,
grab targets), clavicles (2 bodies: shrug, overhead reach). Update `HumanoidRig` posing, presets, recipes, pin slots,
the learned-policy observation size (retrain / distil) and the inspector. **Done when:** the 21-body rig passes all DMS
suites at ≤ 1.4× today's per-character frame cost.

#### R5 — Persistent damage and fatigue

Per-region condition (head, torso, each arm, each leg) with health and fatigue in [0..1], owned by the supervisor and
surviving behavior changes. Damage lowers that region's torque caps and changes reactions (a leg hit buckles the knee and
biases steps to the good leg; an arm hit drops the arm and guards the wound). Fatigue accumulates from `motorLoad`
saturation and recovers at rest. Feed the same state into the hybrid tracker's `injury` / `fatigue` modifiers.

#### R6 — Anticipation and bracing

A `threat` input (position, velocity, kind). Responses scale with time to impact: co-contraction, wider stance, lower COM,
turn away, protect the head, step back from edges early (hooks: `blockStepsToward`, `addLean`, `addHipsOffset`). Unseen
hits get no bracing; the contrast is the point.

#### R7 — Mocap as the motion source

Hybrid tracking of captured animation becomes the default for idle and locomotion; physics reactions deviate from it and
blend back. Recipes and get-up phases come from key poses extracted from clips. Only shippable-licence data goes into the
game ([§7](#7-open-data)).

### 6.3 Other open work (not in the realism plan)

- **Original-plan testbed scenarios not yet built as batch scenarios:** car bumper and hood roll at 15 / 30 / 50 km/h,
  crowd domino (10 characters under `RagdollBudgetPool`, tier caps, XPBD → Verlet fallback, CPU budget), 2 m / 5 m ledge
  drops, gunshot anatomy while walking.
- **Learned policies:** rollout-trained (RL / AMP / DeepMimic-style) policies beyond the current distilled residuals, if
  ever needed for acrobatics that are tedious as state machines. Gated on < 100 KB weights, deterministic playback and
  artist-tunable style.
- **Curbside integration:** multi-character, vehicle impacts, LOD hand-off between XPBD and Verlet ragdolls.
- **Parked items** in [§5](#5-where-it-stands-today): box-aware pelvis height + teeter retune, carried-preset time source,
  contact transform caching.

### 6.4 Targets that must keep holding

| Metric | Target |
|---|---|
| CPU per full XPBD DMS character | < 0.35 ms |
| Phone tier (Curbside `bench:ci`) | ≤ 165 draws, ≤ 310k tris, 0 mid-game compiles |
| Max recoverable push (standing / walking) | ≥ 250 N for 0.2 s without falling |
| 10,000 randomized stress steps | 0 NaNs, 0 joint explosions, 0 floor tunneling |

### 6.5 Open questions

1. Will a game built on this be sold? That decides whether LAFAN1 / AMASS can be more than validation references.
2. Per-character cost budget for the 21-body rig (crowds in Curbside?).
3. Should assist stay as an "arcade" profile per game, or be removed outright once R3 lands?

---

## 7. Open data

Licences must be re-read before use; entries marked *verify* are from memory.

### Motion capture

| Source | Use | Licence |
|---|---|---|
| CMU Graphics Lab Motion Capture Database (BVH conversions) | locomotion, jumps, some stumbles / falls; shippable reactions | free incl. commercial; raw data may not be resold |
| Ubisoft La Forge LAFAN1 | fall-and-get-up and high-quality clips; **get-up reference** | CC BY-NC-ND 4.0: validation only unless non-commercial |
| Mixamo (Adobe) | falls, hit reactions, get-ups, stumbles | free in projects; no redistribution of raw files |
| 100STYLE | locomotion styles (tired, injured, crouched) for R5 gaits | CC BY 4.0 (*verify*) |
| AMASS, Bandai Namco Research Motion Dataset | large variety | non-commercial / research only |

### Human measurement data (realism score)

| Source | Use | Licence |
|---|---|---|
| Moore, Hnat & van den Bogert 2015 (PeerJ): gait with mechanical perturbations | push response, step onset, step length | CC0 (*verify*) |
| Santos & Duarte 2016 (PeerJ): public data set of human balance evaluations | quiet-standing sway | CC BY 4.0 (*verify*) |
| Fukuchi et al. 2018 (PeerJ): overground and treadmill walking | normal gait reference | CC BY 4.0 (*verify*) |
| Published reactive-stepping and floor-rise studies | push thresholds, latencies, time to stand, fall duration, head impact speed | facts usable with citation |

### Muscle and joint parameters

| Source | Use | Licence |
|---|---|---|
| Anderson et al. 2007: joint torque-angle-velocity surfaces | R2 cap curves | published, cite |
| OpenSim models (e.g. Rajagopal 2016) | strength, ROM, segment data | software Apache 2.0; models mostly CC BY (*verify*) |
| Soucie et al. 2011: normative joint ROM | R2 asymmetric limits | published, cite |
| de Leva 1996 | segment masses / inertia (already used) | published |
| MyoSuite, LocoMuJoCo | musculoskeletal models and mocap-driven tasks to compare against | Apache 2.0 / MIT (*verify*) |

---

## 8. Rules of the road

- **Branches and releases.** One branch per piece of work; each release gets a version bump (`npm run version:sync`),
  a CHANGELOG entry and a tag. Run big phases one at a time.
- **New `src/` files** must be classified in both `tests/dependencyRules.test.ts` and `scripts/codemod-7.0/layers.mjs`.
- **No mid-game shader compiles:** prewarm every mesh and material before `pipeline.prewarm({ includeHidden: true })`.
- **Never edit** `/home/dmw/dev/curbside`, `src/webgpu/sky/clouds.ts` or `examples/cloud-lab`.
- **Smoke tests** use a free port (`--port=4218`); `scripts/smoke.mjs` now fails fast or picks a free port itself.
- **Clean room.** Expired prior art (e.g. NaturalMotion `EP 1 392 556 B1`) and peer-reviewed papers are fair game. Active
  studio patents (e.g. Take-Two `US11620781B1`, active NaturalMotion / Zynga claims) must not be copied or reverse
  engineered; all DMS code is original, derived from the published literature below.
- **Every realism phase:** tune with `dms:batch --sweep` on seeds 1–48, validate on unseen seeds, update the baselines.

---

## 9. Reference: research and taxonomy

### Papers

| Source | Technique | Used for |
|---|---|---|
| Faloutsos, van de Panne, Terzopoulos, *Composable Controllers* (SIGGRAPH 2001) | specialist controllers + supervisor with pre/post-conditions and expected performance | supervisor architecture |
| Yin, Loken, van de Panne, *SIMBICON* (SIGGRAPH 2007) | world-frame torso / swing-hip PD, internal stance-hip cancellation, COM-feedback foot placement, Feedback Error Learning | balance, stepping, hybrid tracking |
| Liu & Popović (SIGGRAPH 2002) | momentum invariants, contact-phase detection | momentum-aware sensors, windmill |
| NaturalMotion DMS white paper (2005), patent `EP 1 392 556 B1` | passive dynamics, force-limited velocity-constraint actuators | force-limited motors, passive lower-limb swing |
| Ye & Liu (Eurographics 2010) | low-dimensional latent dynamics with external-force pose deformation | learned-policy / manifold inspiration |
| Müller et al. (2020) XPBD | unconditionally stable constraint solver | the solver |
| Rockstar RAGE + Euphoria (GTA IV → VI, RDR2) | layered reflex behaviors on an articulated ragdoll | product target |

The ACM paper `10.1145/3450508.3464604` could not be resolved automatically; fold it in if you have the PDF.

### Behavior taxonomy (the ~83 RAGE primitives factor into six families)

| Family | Reference primitives | DMS equivalent |
|---|---|---|
| 1 Solver, limits, forces | `setStiffness`, `setCharacterStrength`, `configureLimits`, `applyImpulse`, `bodyRelax`, `stopAllBehaviours` … | solver, tunables, per-region stiffness |
| 2 Balance, lean, stumble | `bodyBalance`, `teeter`, `staggerFall`, `lean*`, `hipsLean*`, `forceLean*` | balance + lean requests, teeter |
| 3 Falling, airborne, rolling | `catchFall`, `smartFall`, `fallOverWall`, `braceForImpact`, `armsWindmill*`, `bodyRollUp`, `rollDownStairs` | fall reactions |
| 4 Gunshot, trauma, status | `shot*`, `configureBullets*`, `bodyWrithe`, `electrocute`, `onFire` | shot reactions, status behaviors |
| 5 Grasping, attachment, water | `grab`, `dangle`, `yanked`, `carried`, `buoyancy` | pins, carried, underwater |
| 6 Pose tracking, partial body | `incomingTransforms`, `activePose`, `headLook`, `pointArm`, `pointGun*`, `upperBodyFlinch` | hybrid tracking, aiming |

Design rule: a typed behavior message bus (`dms.send('shot', {...})`, `dms.stopAll()`) so behaviors compose on disjoint
or blended body masks and each is independently testable and tunable.
