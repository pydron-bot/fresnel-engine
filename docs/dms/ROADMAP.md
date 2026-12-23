# DMS experiments and acceptance targets

[Engine priorities](../../plan.md) · [Remaining experiments](#other-open-work-not-in-the-realism-plan) · [Workbench evaluation](../roadmap/workbench.md)

Gaps, realism phase status, other open work, targets and open questions. Per-phase detail is in [REALISM_PHASES.md](../archive/dms/REALISM_PHASES.md). [← index](../DMS.md)

## Gaps the realism work closes

| # | Gap | What you see |
|---|---|---|
| G1 | **External "hand of god" forces:** pelvis uprighting torque (kp 1600, cap 520 N·m), height support up to 950 N, horizontal COM pull up to 180 N; get-up lift up to 2100 N plus direct `angVel` writes | holds impossible lean angles, shrugs off shoves, rises as if on a wire |
| G2 | ~~Symmetric constant torque caps~~ — **closed in R2** (directional caps, Hill-type torque-velocity, co-contraction; Anderson 2007 fits next) | |
| G3 | ~~Symmetric joint limits~~ — **closed in R2** (elliptical 4-direction swing cones; Soucie 2011 refinement next) | |
| G4 | ~~Zero-latency feedback~~ — **closed in R1** (voluntary delay still below human range) | |
| G5 | ~~Coarse rig~~ — **closed in R4 (`7.19.0`)** (21 bodies / 20 joints: hands, toes, clavicles) | |
| G6 | ~~No persistent damage or fatigue~~ — **closed in R5 (`7.22–7.32.0`)** (`DmsCondition` per-region health/fatigue, shot damage, healthy-leg stepping bias & injured-knee flexion, hybrid tracker sync) | |
| G7 | ~~No anticipation~~ — **closed in R6 (`7.25–7.32.0`)** (`threat` message, TTI ramp, co-contraction, defensive crouch, lean/hips shift, step-blocking away from threats, arm head-guard, Tuner tunables) | |
| G8 | ~~Hand-authored poses~~ — **R7 pipeline landed (`7.24–7.27.0`)** (`dms:train --bvh` style rewards, clean-room `athletic-stand.bvh`, `dms:optimize`) | |
| G9 | ~~No realism metric~~ — **closed in R0 (`7.20.0`)** (all 10 ranges sourced from published literature) | |

## Completed motor control and tuning work

All 5 steps of the hybrid learned/procedural architecture are landed:

1. **Step 1 — ES trainer & zero-assist balance PoC (`R3.1`) — DONE (`7.18.0`):** Multi-core Node.js ARS trainer (`scripts/dms-train.mjs`, `npm run dms:train`) + `DmsLearnedBalanceController` (`src/physics/dmsBalancePolicy.ts`, 2.95 KB) achieving **81.3 % survival** on unseen seeds (`1001`, `2001`, `≤ 40 N·s` pushes) at `0.00 J` assist.
2. **Step 2 — Lock rig fidelity (`R4`) — DONE (`7.19.0`):** Upgraded to 21 bodies / 20 joints (+hands, +toes, +clavicles) and retrained the zero-assist balance policy on the 21-body rig (**81.3 % survival** on unseen `1001` at `0.00 J` assist).
3. **Step 3 — Zero-assist contact-driven get-up (`R3.2`) — DONE (`7.21.0`, wired `7.28.0`):** `DmsLearnedGetUpController` (`src/physics/dmsGetUpPolicy.ts`, 3.9 KB) + `npm run dms:train:getup` achieves 100 % squat-to-stand at `0.00 J` assist and is wired into `DmsSupervisor` (`useLearnedGetUp`, strictly `0.00 J` from squat/kneel and capped `≤ 0.25` off flat prone/supine).
4. **Step 4 — Hybrid `DmsSupervisor` integration (`R3.3`) — DONE (`7.22.0` + `7.28.0`):** Wired both `DmsLearnedBalanceController` (`useLearnedBalance`) and `DmsLearnedGetUpController` (`useLearnedGetUp`) into `DmsSupervisor` + live toggle in Active Ragdoll Lab & Simplified phone view, while keeping `DmsSupervisor` as the procedural director for game events and upper-body overlays.
5. **Step 5 — Mocap style rewards & procedural auto-tuning (`R0.4` + `R7`) — DONE (`7.24.0` + `7.27.0`):** Wired `computeBvhPoseReward()` + `--bvh <clip.bvh>` DeepMimic-style imitation rewards into `dms:train`, added `npm run dms:optimize`, authored clean-room `docs/dms/references/athletic-stand.bvh`, and retrained `DEFAULT_BALANCE_POLICY_B64` (75 % survival on unseen seeds `1001` & `2001` at `0.00 J`).

## Realism phases

| Phase | Gap | Status |
|---|---|---|
| **R0** [Measure](../archive/dms/REALISM_PHASES.md#r0--measure-realism-first-remaining) | G9, sizes G1 | **done (`7.20.0` — all 10 ranges sourced + BVH Studio compare)** |
| **R1** Delay and noise | G4 | **done (`7.16.0`)** |
| **R2** Muscle model | G2, G3 | **done (`7.17.0`)** |
| **R3** Remove the hand of god (learned balance + get-up) | G1 | **done (`7.18–7.28.0`: R3.1–R3.3 balance + get-up wired into supervisor & Lab)** |
| **R4** Rig fidelity | G5 | **done (`7.19.0`, 21 bodies / 20 joints)** |
| **R5** Damage and fatigue | G6 | **done (`7.22–7.32.0`: `DmsCondition`, shot damage, healthy-leg stepping bias & injured-knee flexion, hybrid sync, Lab showcase)** |
| **R6** Anticipation | G7 | **done (`7.25–7.32.0`: `threat` message, TTI ramp, co-contraction, defensive crouch, lean/hips shift, step-blocking, arm guard, Tuner tunables, Lab showcase)** |
| **R7** Mocap as source (imitation rewards + hybrid tracking) | G8 | **done (`7.24–7.27.0`: `dms:train --bvh`, `athletic-stand.bvh`, `dms:optimize`)** |

```
R0 ─┬─> R1
    ├─> R2 ──> R3.1 (ES balance PoC) ──> R4 decision ──> R3.2 (ES get-up) ──> R3.3 (Supervisor) ──> R7
    └─> R0.4 (BVH) ───────────────────────────────────────────────────────────────────────────────────┘
          R5 & R6 (can layer via R2 caps/co-contraction and policy conditioning)
```

## Other open work (not in the realism plan)

- **Original-plan testbed scenarios not yet built as batch scenarios:** car bumper and hood roll at 15 / 30 / 50 km/h,
  crowd domino (10 characters under `RagdollBudgetPool`, tier caps, XPBD → Verlet fallback, CPU budget), 2 m / 5 m ledge
  drops, gunshot anatomy while walking.
- **Learned policies:** rollout-trained (RL / AMP / DeepMimic-style) policies beyond the current distilled residuals, if
  ever needed for acrobatics that are tedious as state machines. Gated on < 100 KB weights, deterministic playback and
  artist-tunable style.
- **Curbside integration:** multi-character, vehicle impacts, LOD hand-off between XPBD and Verlet ragdolls.
- **Parked items** in [STATUS.md](STATUS.md): box-aware pelvis height + teeter retune, carried-preset time source,
  contact transform caching.

## Targets that must keep holding

| Metric | Target |
|---|---|
| CPU per full XPBD DMS character | < 0.35 ms |
| Phone tier (Curbside `bench:ci`) | ≤ 165 draws, ≤ 310k tris, 0 mid-game compiles |
| Max recoverable push (standing / walking) | ≥ 250 N for 0.2 s without falling |
| 10,000 randomized stress steps | 0 NaNs, 0 joint explosions, 0 floor tunneling |

## Open questions

1. Will a game built on this be sold? That decides whether LAFAN1 / AMASS can be more than validation references.
2. Per-character cost budget for the 21-body rig (crowds in Curbside?).
3. Should assist stay as an "arcade" profile per game, or be removed outright once R3 lands?
