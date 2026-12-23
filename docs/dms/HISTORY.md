# DMS history: what has been built

Build stages B0–B4, audit hardening A1–A4 and the releases since. [← index](../DMS.md)

## Build stages (B0–B4)

| Stage | Release | What it delivered |
|---|---|---|
| **B0** Solver | 7.4.0 | 15-body XPBD rigid-body humanoid: anthropometric masses (de Leva), 3-DOF swing-twist and hinge joints, force-limited motors, friction contacts, 8-step staircase tumble. Under the 0.35 ms/character budget. |
| **B1** Balance | 7.5.0 | SIMBICON 3D balance, capture-point protective stepping, stumbling; fails over to `catchFall` through `expectedPerformance`. |
| **B2** Supervisor | 7.6.0 | Composable behavior supervisor with per-region masks: shot + wound reach, catchFall + windmill, grab / pin latch, physical get-up, taser, fire, writhe. |
| **B3** Hybrid | 7.7.0 | `DmsHybridTracker`: low-gain clip tracking with Feedback Error Learning, partial-body physics (legs kinematic, upper body live), locomotion modifiers (injury, fatigue, surface, slope), zero-pop pose blending. |
| **B4** Learned | 7.8.0 | Tiny MLP residual policy and latent motion manifolds for vault, dive roll and similar maneuvers; deterministic, under 100 KB. |

Then: 7.9.x lab presets, manual control, two-handed grabs and long-run stability; 7.10.0 the rest of the Euphoria set
(**36 behaviors**), environment reactions, Fine Motor Inspector.

## Audit hardening (A1–A4, 7.11.0)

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

## After the audit (7.12–7.17)

| Release | What |
|---|---|
| 7.12.0 | Declarative transition table, joint hand-over blending, get-up rise centring, fixed timestep |
| 7.13.0 | Tuning tools: ~120 named tunables, event log, history recorder, batch runner, live Tuner |
| 7.14.0 | Batch-validated balance / teeter tuning, wall-climb and auto-grab fixes, fixed-step trackers, aim correction; **poses and recipes**; **Studio** (Character view, Pose studio, Recipe builder, A/B compare); phone layouts |
| 7.14.1 | Implicit XPBD PD motor damping: no more bounce or resonance on fast target changes (hip step residual energy 4.0 J → 0.03 J) |
| 7.15.0 | Assist work and impulse telemetry (R0.1); Pose Studio limit-aware sliders and smoothing; smoke-test port guard |
| 7.16.0 | Realism score (R0.3, R0.5); sensorimotor delay and noise (R1); assist-off baseline (R0.2) |
| 7.17.0 | R2 muscle model (directional torque caps, Hill torque-velocity curve, co-contraction, asymmetric 4-direction swing cones); real literature references for sway, rise time, head impact, step onset and first step length |
| 7.18.0 | R3.1 multi-core Node.js ARS trainer (`npm run dms:train`) + zero-assist learned balance policy (`dmsBalancePolicy.ts`, 2.95 KB, 81.3 % survival on unseen `≤ 40 N·s` pushes at `0.00 J` assist) |
| 7.19.0 | R4 21-body / 20-joint rig fidelity (+hands/wrists, +toes, +clavicles; topological joint solve; 0 % get-up timeouts; retrained zero-assist balance policy on 21-body rig at 81.3 % unseen-seed survival) |
| 7.20.0 | R0.3 & R0.4 closed: BVH reference clips & Studio A/B compare (`bvhRetarget.ts`, 21-body / 20-joint); all 10 realism ranges sourced from published literature + supine/prone rise-time split |
| 7.21.0 | R3.2 zero-assist learned get-up controller & ARS trainer (`dmsGetUpPolicy.ts`, 3.9 KB, 100 % squat-to-stand at `0.00 J` assist; full flat-floor prone/supine-to-stand needs residual assist or PPO) |
| 7.22.0 | R3.3 hybrid zero-assist learned balance wired into `DmsSupervisor` (`useLearnedBalance` + Active Ragdoll Lab toggle) + R5 persistent per-region damage & fatigue (`dmsCondition.ts`, `DmsSupervisor.condition`) |
| 7.23.0 | Active Ragdoll / DMS Lab simplified phone view (`?view=simple`, auto on phones, 2-row bottom dock with R3 0-Assist and Stick toggles) |
| 7.24.0 | Step 5 / R7 tooling: BVH mocap imitation/style rewards (`computeBvhPoseReward`, `dms:train --bvh`) + multi-core procedural auto-tuner (`npm run dms:optimize`) |
| 7.25.0 | R6 anticipation & bracing first cut (`dmsAnticipation.ts`: `threat` message, TTI ramp, co-contraction, lean/hips shift, arm head-guard, unseen-threat contrast) |
| 7.26.0 | Active Ragdoll / DMS Lab R5 damage & R6 anticipation visual showcase (prewarmed incoming bumper prop, seen vs blind threats, leg injury, phone dock Threat button) |
| 7.27.0 | Clean-room 21-bone reference clip (`docs/dms/references/athletic-stand.bvh`) + BVH-style-guided retrain of `DEFAULT_BALANCE_POLICY_B64` (`styleRms` 0.50→0.47 rad, 75 % on both unseen seeds `1001` & `2001` at `0.00 J`) |
| 7.28.0 | Learned get-up wired into `DmsSupervisor` (`useLearnedGetUp`), implicit vertical damping + inelastic XPBD ground rebound clamp, and touch-only auto-activation for Simplified phone view (fixing `640×360` CI smoke) |
| 7.28.1 | Tightened XPBD ground rebound clamp threshold (`-0.4 m/s`) so resting micro-contacts in `fallOverWall` stay unaffected |
| 7.29.0 | Reduced springiness: doubled implicit vertical pelvis damping `kdHeight` (`32→64` standing, `28→56` stepping) and increased Verlet `ActiveRagdoll` muscle & soft-limit damping |
| 7.30.0 | R6 defensive crouch (`BalanceController.addCrouch` + `AnticipationBehavior.config.crouch`) and R5 per-body shot damage (`conditionRegionForBody` + `ShotMessage.damage`) |
| 7.31.0 | R5 injured-leg stepping bias & knee flexion (`BalanceController.setLegDamage`), `DmsHybridTracker.syncCondition()`, `anticipation.*` Tuner tunables, and merged `docs/archive/curbside/PEDESTRIAN_AI_TODO.md` |
| 7.32.0 | **DMS closeout:** R6 `blockStepsToward` away from oncoming threats, Lab hybrid-condition sync & `DMG %` HUD badge, refreshed stability & realism baselines, and updated DMS docs |
| 7.32.1–7.32.4 | Illustrated junior-dev Practical Guide (`docs/dms/GUIDE.md`, 12 live Lab screenshots, 4 end-to-end worked examples, Realism Playbook) + CI timing flake fix |
| 7.33.0 | **Biomechanical realism push:** APA weight-shift unloading (`balance.apaDuration`), stronger `catchFall` protective chin-tuck + neck co-contraction, and deliberate human get-up pacing — doubling realism score **30 % → 60 % (6/10 in range)** and lifting stability to **100 % across all 5 scenarios** (`shove` 92 → 100 %, jitter `0.36 → 0.03`) |
