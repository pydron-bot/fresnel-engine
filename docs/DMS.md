# Dynamic Motion Synthesis (DMS)

See the [engine plan](../plan.md#the-fourteen-engine-projects) for priorities and [Workbench evaluation](roadmap/workbench.md) for strict-zero controls, per-run diagnostics, baseline comparisons and the evaluation-only preview.

Index for Fresnel Engine's physical character system. **Read this page, then open only the page you need**; each is
self-contained.

**Implementation history through v7.40.1.** **DMS workstream complete (R0–R7 landed) + review hardening + zero-wrench standing mode + Neural Walk v2 + DMS Workbench.** All 5 steps of the learned motor core + automated training plan and all realism phases are in place: **R0** (all 10 realism ranges sourced from published literature; **14 real CMU + synthetic BVH reference clips** + Studio A/B compare with one-tap bundled clip picker & iOS-safe file picker), **R1** (sensorimotor delay & noise), **R2** (directional torque caps, Hill torque-velocity, co-contraction, asymmetric swing cones), **R3** (zero-assist learned balance `2.95 KB` + learned get-up `3.9 KB` + zero-wrench `assist = 0` `driveParentWorld` internal-torque standing mode + **Neural Walk v2 `68→24→24`, `9,568 B`, `2.49 s / 2.76 m` unseen at `0.00 J` assist**), **R4** (21-body / 20-joint rig `< 0.35 ms`/frame, `HAND_L/R` pins, inter-rig pair collision), **R5** (`DmsCondition` per-region damage & fatigue, shot damage + proportional `health` collapse, healthy-leg stepping bias & injured-knee flexion, hybrid tracker sync), **R6** (`dmsAnticipation.ts` TTI threat bracing, defensive crouch, step-blocking away from threats, arm head-guard, unseen-threat contrast, Tuner tunables), and **R7** (`dms:train --bvh` style rewards + `dms:train:walk` + clean-room `athletic-stand.bvh` + multi-core `npm run dms:optimize --groups` + `dms.registerBehavior()` + **self-hosted `npm run dms:workbench` web UI**).

**Architecture:** Low-level zero-assist motor skills (`DmsLearnedBalanceController`, `DmsLearnedGetUpController`) run as tiny deterministic `TinyMlpPolicy` networks (`< 4 KB`, `< 0.01 ms`), while `DmsSupervisor` remains the procedural director for high-level behaviors, damage/anticipation, and upper-body overlays. See [ROADMAP.md](dms/ROADMAP.md) and [REALISM_PHASES.md](archive/dms/REALISM_PHASES.md).

**What it is:** a 21-body / 20-joint XPBD articulated humanoid (`ArticulatedHumanoid`) with force-limited, implicitly damped joint
motors; a Faloutsos-style supervisor (`DmsSupervisor`) arbitrating 25 behaviors over body-region masks (213+ tunables across 58 groups); SIMBICON balance
with capture-point stepping and sensorimotor delay; hybrid clip tracking; tiny learned policies; poses and recipes as
data. GTA IV / V / RDR2-class reactions inside zero-allocation, zero-mid-game-compile tier budgets.

**Phase names.** Three numberings appear in history; these prefixes keep them apart:

| Prefix | Meaning | State |
|---|---|---|
| **B0–B4** | build stages: solver → balance → supervisor → hybrid → learned | done |
| **A1–A4** | audit hardening phases (7.11.0) | done |
| **R0–R7** | realism phases | R0–R7 landed (optional future refinements in [ROADMAP.md](dms/ROADMAP.md)) |

## Which page do I need?

| I want to… | Read | Size |
|---|---|---|
| **set up DMS, author/automate animations & behaviors, and get good results** | [GUIDE.md](dms/GUIDE.md) | ~615 lines |
| understand how it fits together: files, supervisor rules, pin slots | [ARCHITECTURE.md](dms/ARCHITECTURE.md) | ~63 |
| tune a setting, run the batch runner, optimize/train policies, use the lab | [TOOLS.md](dms/TOOLS.md) | ~142 |
| see the v7.37 baseline and the "hand of god" finding | [STATUS.md](dms/STATUS.md) | ~46 |
| know what is left, and in what order | [ROADMAP.md](dms/ROADMAP.md) | ~74 |
| review the original R0–R7 acceptance criteria | [REALISM_PHASES.md](archive/dms/REALISM_PHASES.md) | ~100 |
| know what was built and when | [HISTORY.md](dms/HISTORY.md) | ~61 |
| find mocap, measurement or muscle data and its licence | [DATA_SOURCES.md](dms/DATA_SOURCES.md) | ~64 |
| follow the project rules (branches, file classification, clean-room) | [CONVENTIONS.md](dms/CONVENTIONS.md) | ~14 |
| look up the source papers and the behavior taxonomy | [REFERENCE.md](dms/REFERENCE.md) | ~31 |

## Quick commands

```sh
npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json   # stability, exit 1 on regressions
npm run dms:batch -- --realism --baseline docs/dms-realism-baseline.json # realism score
npm run dms:batch -- --list                                              # every tunable key
```

Baselines: `docs/dms-baseline.json`, `docs/dms-realism-baseline.json`, `docs/dms-assist0-baseline.json`.
Lab: `examples/features/active-ragdoll` (Tuner `T`, Studio modes via `?mode=`).

## Before you change anything

1. Read [CONVENTIONS.md](dms/CONVENTIONS.md) (14 lines) and the verification checklist in [TOOLS.md](dms/TOOLS.md#verification-checklist-every-change).
2. New `src/` files must be classified in `tests/dependencyRules.test.ts` and `scripts/codemod-7.0/layers.mjs`.
3. Update the docs you touched: record dated measurements in STATUS.md and move completed work from ROADMAP.md to HISTORY.md. Keep the archived phase definitions unchanged.
