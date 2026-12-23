# Realism phases R0–R7 in detail

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

Scope, work items and "done when" for each realism phase. Status table and dependency graph: [ROADMAP.md](../../dms/ROADMAP.md). [← index](../../DMS.md)

## R0 — Measure realism first *(remaining)*

- **R0.3 follow-ups.** The score lacks the *phases used* in a get-up. **Done:** every scored reference range comes from a
  published source (sway, rise time, head impact, step onset / length, step / fall threshold, fall duration; see
  [DATA_SOURCES.md](../../dms/DATA_SOURCES.md)), and rise time is also reported split by supine / prone start (info, no range yet: no
  open source gives young-adult supine vs prone times).
- **R0.4 Reference clips.** Load BVH (three.js `BVHLoader`), retarget onto the 18-bone humanoid, and add a compare view to
  the Studio A/B mode: simulation vs clip with per-joint angle error over time. Start with fall-and-get-up and
  push-recovery clips.

  *Done (first cut, `feat/dms-bvh-compare`):* `src/physics/bvhRetarget.ts` (BVH parse, CMU / Mixamo / OpenSim bone mapping, limb rest alignment, time sampling, per-joint geodesic error + RMS) and a "Reference clip (BVH)" panel in Studio A/B compare (drop / pick a file, clip shown as A, live per-joint error for B). Not yet: error *over time* plots, root-position error, and clip-specific scenarios (fall-and-get-up, push recovery clips) that start the simulation from the clip.

## R1 — Delay and noise *(remaining)*

Done: `sense.stepDelay` 0.15 s, `voluntaryDelay` 0.05 s, `noise` 0.001 m, `shotArms.reachDelay` 0.2 s; step onset
0.05 → 0.21 s, score 50 → 80 % (60 % when the sway ranges were replaced with real data, back to 80 % with `sense.sway`). Pooled over seeds 1 / 1001 / 2001, shove + ledge are ≈ 0.8 run per suite below no-delay
(seed 1001: shove 83 %).

Not done: `voluntaryDelay` in the human 0.10–0.15 s range (waits for R3: the assist and foot placement need fresh state)
and `reflexDelay` (no reflex stiffening until R2's co-contraction). A forward model that extrapolates the delayed state
was tried and made shove success worse.

## R2 — Muscle model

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

*Done (first cut, `feat/dms-muscle-model`):* directional torque caps (ankle dorsiflexion 0.28× plantarflexion, knee,
hip, spine, shoulder, elbow), Hill-type torque-velocity scaling (concentric half-torque at 18 rad/s, eccentric up to
1.35×), `motor.coContraction` stiffness/damping separation, and asymmetric 4-direction elliptical swing cones
(`swingLimits`; Pose Studio follows automatically). Toggleable via `ArticulatedConfig.muscleModel`. Batch stability is
100 % across all 5 scenarios (shove assist 683 → 470 J, realism assist power 68.3 → 57.7 J/s, head impact speed
4.55 → 4.37 m/s now in range). Forward/backward step-threshold asymmetry (0.44 / 0.43 m/s) still waits on **R3** to
remove the external pelvis uprighting assist, and exact Anderson 2007 / Soucie 2011 tables remain a refinement.

## R3 — Remove the hand of god (learned motor core)

Uses the R0.2 results above and replaces manual zero-assist gain-tuning with direct optimization on our XPBD rig:

1. **R3.1 — Multi-core ARS trainer & zero-assist balance policy *(done, 7.18.0)*:** `scripts/dms-train.mjs` (`npm run dms:train`)
   + `src/physics/dmsBalancePolicy.ts` (`DmsLearnedBalanceController`, `36 -> 18` `tanh`, 2.95 KB, `< 0.01 ms`). Trained at
   `assist = 0` with R2 muscle caps; achieves **81.3 % survival** on unseen seeds `1001` and `2001` (`≤ 40 N·s` pushes,
   `0.00 J` assist vs 0 % for SIMBICON at `assist = 0`).
2. **R3.2 — Zero-assist contact-driven get-up policy** *(first cut, 7.21.0)*: `DmsLearnedGetUpController` (`3.9 KB`, `npm run dms:train:getup`) achieves 100 % squat-to-stand at `0.00 J` assist; full flat-floor prone/supine-to-stand at `0.00 J` needs a deeper PPO/AMP policy or capped residual assist (`≤ 0.2`).
3. **R3.3 — Hybrid `DmsSupervisor` integration** *(done, 7.22.0)*: `DmsSupervisorConfig.useLearnedBalance` / `setLearnedBalance()` wires `DmsLearnedBalanceController` as an opt-in zero-assist balance core (`0.00 J` assist) while procedural overlays (`shot`, `pointGun`, `headLook`, `grab`, `electrocute`, `onFire`, `carried`) compose on top via body-region masks, with a live toggle in Active Ragdoll Lab.

**Done when:** default assist work is ≥ 80 % lower than the R0 baseline (target ≈ 0 J); time to stand ≈ 2–4 s; success
within one run of baseline on unseen seeds (`1001`, `2001`).

## R4 — Rig fidelity *(done, 7.19.0)*

Toes (2 hinge bodies: heel-off, push-off, tiptoe teeter), hands (2 bodies, wrist swing-twist: palm bracing, push-ups,
grab targets), clavicles (2 bodies: shrug, overhead reach). Updated `ArticulatedHumanoid` (21 bodies / 20 joints,
topological solve order), `HumanoidRig` posing (`handL`/`handR` live), recipes, supervisor, balance defaults, inspector,
and retrained the R3.1 zero-assist balance policy on the 21-body rig. Passes all 16 DMS suites at `< 0.35 ms/frame`
isolated (well within the ≤ 1.4× budget).

## R5 — Persistent damage and fatigue

Per-region condition (head, torso, each arm, each leg) with health and fatigue in [0..1], owned by the supervisor and
surviving behavior changes. Damage lowers that region's torque caps and changes reactions (a leg hit buckles the knee and
biases steps to the good leg; an arm hit drops the arm and guards the wound). Fatigue accumulates from `motorLoad`
saturation and recovers at rest. Feed the same state into the hybrid tracker's `injury` / `fatigue` modifiers.

*Done (`7.22–7.32.0`):* `src/physics/dmsCondition.ts` (six regions, persistent damage, fatigue from
`motorLoad` > 0.7 with slow recovery, per-joint torque scale 0.25–1, `conditionRegionForBody()`, `toLocomotionModifiers()`), owned by
`DmsSupervisor.condition`, applied to motor strength, fed from optional `ShotMessage.damage`, driving `BalanceController.setLegDamage()` (healthy-leg stepping bias + injured-knee flexion), synced into `DmsHybridTracker.syncCondition()`, and showcased in the Active Ragdoll Lab with live `DMG` HUD readout.

## R6 — Anticipation and bracing

A `threat` input (position, velocity, kind). Responses scale with time to impact: co-contraction, wider stance, lower COM,
turn away, protect the head, step back from edges early (hooks: `blockStepsToward`, `addLean`, `addHipsOffset`, `addCrouch`). Unseen
hits get no bracing; the contrast is the point.

*Done (`7.25–7.32.0`):* `src/physics/dmsAnticipation.ts`. `send('threat', { pos, vel, kind, radius?, seen?, id?, ttl?, stop? })`;
TTI from the closest-approach solution against the body (radius + 0.35 m, vertical halved); seen = `seen` flag, else front
hemisphere of `balance.currentFacingYaw`; intensity `1 − smoothstep(TTI, 0, 1 s)`, smoothed. Drives co-contraction (torso
0.6, neck 0.8, legs 0.5 at full), defensive crouch (`BalanceController.addCrouch`, 0.10 m), lean 0.12 rad and hips shift 0.05 m away from the threat, `blockStepsToward` away from oncoming impacts/vehicles, and the arm head-guard (TTI < 0.45 s, impact / projectile / vehicle). Registered in `DmsSupervisor.tunables` (`anticipation.*`) and showcased in the Active Ragdoll Lab (seen vs blind incoming bumper scenarios + phone dock Threat button).

## R7 — Mocap as the motion source

Hybrid tracking of captured animation becomes the default for idle and locomotion; physics reactions deviate from it and
blend back. Recipes and get-up phases come from key poses extracted from clips. Only shippable-licence data goes into the
game ([DATA_SOURCES.md](../../dms/DATA_SOURCES.md)).

*Done (`7.24–7.27.0`):* BVH mocap imitation/style rewards (`computeBvhPoseReward`, `dms:train --bvh`), multi-core procedural auto-tuner (`npm run dms:optimize`), clean-room 21-bone reference clip (`docs/dms/references/athletic-stand.bvh`), and BVH-style-guided retrain of `DEFAULT_BALANCE_POLICY_B64`.
