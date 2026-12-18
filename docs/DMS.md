# Dynamic Motion Synthesis (DMS)

Index for Fresnel Engine's physical character system. **Read this page, then open only the page you need**; each is
self-contained.

**Status:** `main` @ v7.25.0. All 5 steps of the learned motor core + automated training plan and first cuts of R0–R7 are landed. **R0.3 & R0.4 closed** (all 10 realism ranges sourced from published literature; BVH reference clips + Studio A/B compare). **R4 21-body rig landed** (+hands, +toes, +clavicles, 20 joints, `< 0.35 ms`/frame isolated; 0 % get-up timeouts). **R3.1–R3.3** landed: zero-assist learned balance policy (`2.95 KB`, **81.3 % survival** at `0.00 J` assist) wired as an opt-in core inside `DmsSupervisor` (`useLearnedBalance` + Active Ragdoll Lab & Simplified phone view toggle) with procedural overlays composing on top, plus `DmsLearnedGetUpController` (`3.9 KB`, 100 % squat-to-stand at `0.00 J`). **R5 & R6 first cuts** landed (`DmsCondition` per-region damage & fatigue; `dmsAnticipation.ts` TTI threat bracing & arm guard). **Step 5 / R7 tooling landed**: BVH mocap imitation/style rewards in `dms:train --bvh` + standalone multi-core procedural auto-tuner (`npm run dms:optimize`).

**Strategy for R3+:** Instead of hand-tuning brittle zero-assist state machines, low-level motor skills (zero-assist standing/push-recovery and contact-driven get-up) will be trained directly on our XPBD rig via multi-core Evolution Strategies into small deterministic `TinyMlpPolicy` networks (`< 100 KB`, `< 0.05 ms`), while `DmsSupervisor` remains the procedural director for high-level behaviors and upper-body overlays. See [ROADMAP.md](dms/ROADMAP.md) and [REALISM_PHASES.md](dms/REALISM_PHASES.md).

**What it is:** a 21-body XPBD articulated humanoid (`ArticulatedHumanoid`) with force-limited, implicitly damped joint
motors; a Faloutsos-style supervisor (`DmsSupervisor`) arbitrating 36+ behaviors over body-region masks; SIMBICON balance
with capture-point stepping and sensorimotor delay; hybrid clip tracking; a tiny learned policy; poses and recipes as
data. GTA IV / V / RDR2-class reactions inside zero-allocation, zero-mid-game-compile tier budgets.

**Phase names.** Three numberings appear in history; these prefixes keep them apart:

| Prefix | Meaning | State |
|---|---|---|
| **B0–B4** | build stages: solver → balance → supervisor → hybrid → learned | done |
| **A1–A4** | audit hardening phases (7.11.0) | done |
| **R0–R7** | realism phases | R0, R1, R2 done; R3–R7 open |

## Which page do I need?

| I want to… | Read | Size |
|---|---|---|
| understand how it fits together: files, supervisor rules, pin slots | [ARCHITECTURE.md](dms/ARCHITECTURE.md) | 60 lines |
| tune a setting, run the batch runner, read the realism score, use the lab | [TOOLS.md](dms/TOOLS.md) | 115 |
| see the current numbers and the "hand of god" finding | [STATUS.md](dms/STATUS.md) | 45 |
| know what is left, and in what order | [ROADMAP.md](dms/ROADMAP.md) | 64 |
| work on a realism phase (R0–R7): scope and "done when" | [REALISM_PHASES.md](dms/REALISM_PHASES.md) | 82 |
| know what was built and when | [HISTORY.md](dms/HISTORY.md) | 42 |
| find mocap, measurement or muscle data and its licence | [DATA_SOURCES.md](dms/DATA_SOURCES.md) | 34 |
| follow the project rules (branches, file classification, clean-room) | [CONVENTIONS.md](dms/CONVENTIONS.md) | 14 |
| look up the source papers and the behavior taxonomy | [REFERENCE.md](dms/REFERENCE.md) | 31 |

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
3. Update the docs you touched: numbers go in STATUS.md, finished work moves from ROADMAP.md / REALISM_PHASES.md to HISTORY.md.
