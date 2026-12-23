# Fresnel Engine — Execution Progress Log

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Plan source:** `FRESNEL_ENGINE_AGENT_PLAN.md` (untracked reference in repo root)
**Base revision:** `688f70d` (`v7.45.1`)
**Environment:** Linux, Node `v20.20.2` (system default; Node 24 available at `~/.local/opt/node24/bin/node`), npm `10.8.2`
**Scope:** Engine, engine tests, tooling, and engine docs only (games and demos excluded).

## Milestone Status

| Milestone | Status | Commit | Notes |
|---|---|---|---|
| M0 — Reproducible baseline | **DONE** | `23473a6` | Exact match to historical `8a699c7` observations |
| M1 — Separate controller, state label & judge | **DONE** | `222f0fe` | Diagnosed yaw bug + sustained 26° lean + chatter; added hysteresis/dwell + live ICP telemetry + versioned `shoveMatchedYaw` |
| M2 — Assistance budgets, coverage & scoring | **DONE** | `4fed0b4` | Separate work/impulse/angular budgets, `--subset`, `--strict-zero`, coverage statuses, rise failures, passing-to-null guard |
| M3 — Shared support sensing & platform recovery | **DONE** | (this commit) | Non-allocating `dmsSupportAt` / `dmsSupportUnderBody`; auto get-up on raised box matches terrain 1:1; teeter stays 12/12 |
| M4 — Controlled behavior experiments | **DONE** | (this commit) | Held-out matrix (`30001..30024`) complete; honest negative results documented; defaults & weights preserved |
| S1 — SceneManager transition race fix | **DONE** | (this commit) | Identity check + abort on unregister + guarded queue drain; 16/16 `coreRuntime` tests pass |
| M5 — Locomotion, contact interactions, body variation, traces | **DONE** | (this commit) | Headless integration tests (`tests/dmsIntegrationM5.test.ts`, 4/4 passed) |
| E1–E3 — Benchmark, refactor extraction, API/pipeline checks | **DONE** | (this commit) | E1: `0.185–0.283 ms/rig`, 10k stress clean; E2: extracted `StatusBehavior`; E3: barrel/lifecycle audit complete |

## M0 — Reproducible Baseline (`688f70d` / `v7.45.1`)

### Commands & Exit Codes

Artifacts saved in `/home/dmw/.gemini/antigravity-cli/brain/f01a2f5a-2c6a-498f-8895-db613c9511e8/scratch/m0/`.

| Command | Exit | Result |
|---|---|---|
| `npm run typecheck` | 0 | Clean |
| `npm run dms:batch -- --scenario shove,knockdown --seed 8101 --runs 5 --json $out/default.json` | 0 | shove 5/5 (503 J, 110 N·s), knockdown 5/5 (1550 J, 1504 N·s, med stand 4.60 s) |
| `npm run dms:batch -- --scenario shove,knockdown --seed 8101 --runs 5 --set balance.assist=0 --set supervisor.getUpAssist=0 --json $out/no-assist.json` | 0 | shove 0/5 (fell 5/5, 0 J, 0 N·s), knockdown 0/5 (gave up 5/5, 0 J, 0 N·s) |
| `npm run dms:batch -- --all --runs 24 --seed 1 --baseline docs/dms-baseline.json` | 0 | All 5 scenarios 100%, no regressions vs baseline |
| `npm run dms:batch -- --realism --runs 24 --seed 1 --baseline docs/dms-realism-baseline.json` | 0 | 60% (6/10 in range), no regressions vs baseline |

### Findings
- CLI `--json` output already includes per-run `results[]` alongside `summary` for each scenario.
- Historical observations from `8a699c7` (~503 J shove, ~1550 J knockdown, 0/5 zero-assist) reproduced verbatim on `688f70d`.
- Notable minor baseline drift (all within tolerances) on `--realism` vs `docs/dms-realism-baseline.json`: `fallDuration` 1.25 → 1.24 s, `headImpactSpeed` 4.29 → 4.36 m/s, `riseTime` 3.08 → 3.03 s, `assistPower` 70.3 → 69.4 J/s.
- Known bug spotted during code review: `DMS_SCENARIOS.shove.setup` (`src/physics/dmsBatch.ts:75-76`) passes `rand() * Math.PI * 2` to `rig.resetStanding(...)` and `dms.balance.config.desiredYaw` (0) to `dms.reset(...)`, unlike `knockdown` which matches both.
- Known bug spotted during code review: `SceneManager.transitionTo` (`src/core/sceneManager.ts:90-104`) does not re-validate registered scene identity after `await next.load(...)`.

## M1 — Separate Controller, State Label & Scenario Judge

### M1a Reproduction (`npx vite-node scripts/dms-diag.ts`, seeds 8101–8105)
| Fixture | Mode | Pass | Upright | Fell | End State | pH | pUp | v² | Work (J) |
|---|---|---|---|---|---|---|---|---|---|
| `quiet_old_yaw` | `default` | 5/5 | 5/5 | 0/5 | standing | 0.96 | 0.998 | 0.0000 | 159 |
| `quiet_old_yaw` | `proc_zero` | 4/5 | 4/5 | 1/5 | stand/fall | 0.79 | 0.746 | 0.0126 | 0 |
| `quiet_old_yaw` | `learned_bal` / `learned_both` | 0/5 | 1/5 | 4/5 | stumb/fall | 0.28–0.35 | -0.05–0.22 | 0.17–0.45 | 0 |
| `quiet_matched_yaw` | `default` | 5/5 | 5/5 | 0/5 | standing | 0.96 | 0.998 | 0.0000 | 72 |
| `quiet_matched_yaw` | `proc_zero` | 5/5 | 5/5 | 0/5 | standing | 0.96 | 0.999 | 0.0185 | 0 |
| `quiet_matched_yaw` | `learned_bal` / `learned_both` | 0/5 | 5/5 | 0/5 | **stumbling** | **0.901** | **0.8982** | **0.0000** | 0 |
| `quiet_mismatch_yaw` | `learned_bal` / `learned_both` | 0/5 | 0/5 | 5/5 | fallen | 0.11–0.28 | -0.84–-0.04 | 0.00–0.26 | 0 |
| `shove_old_yaw` | `default` | 5/5 | 5/5 | 0/5 | standing | 0.95 | 0.998 | 0.0000 | 503 |
| `shove_matched_yaw` | `default` | 5/5 | 5/5 | 0/5 | standing | 0.94 | 0.998 | 0.0058 | 507 |
| `shove_*` | `proc_zero` / `learned_*` | 0/5 | 0/5 | 5/5 | fallen | 0.11–0.24 | <0 | — | 0 |
| `knockdown` | `default` | 5/5 | 5/5 | 0/5 | standing | 0.95 | 0.999 | 0.0000 | 1550 |
| `knockdown` | `proc_zero` / `learned_*` | 0/5 | 0/5 | 5/5 | fallen | 0.11–0.13 | <0.02 | 0.0000 | 0 |

Direct supervisor control (`autoGetUp: false`, 10 s, yaw 0/1/2 rad):
- `default`: standing, `pH = 0.957`, `pUp = 0.998`, `86–95 J`, 0 transitions.
- `proc_zero`: standing, `pH = 0.959`, `pUp = 1.000`, `0.0 J`, 0 transitions.
- `learned_bal` / `learned_both`: upright at `pH = 0.901`, `pUp = 0.8983`, `cUp = 0.9193`, `v² = 0.00000`, `0.0 J`, **13 chatter transitions** before M1b (`0.067 s` to `2.55 s`).

### Root Causes Found
1. **Fixture yaw mismatch:** `DMS_SCENARIOS.shove.setup` resets `rig` to a random yaw while resetting `dms` to `desiredYaw` (0). Learned balance interprets `sin(yawErr), cos(yawErr)-1` as a command to spin in place and falls 4/5 times even with zero shove!
2. **Real sustained lean + label chatter:** The embedded learned balance policy settles completely still (`v² = 0.0000`, `feet = LR`) at **`pelvisUp = 0.8982`** (~26.1° tilt, `chestUp = 0.9195` ≈ 23.1°). Because `BalanceBehavior.step` had a single hard threshold (`pelvisUp < 0.90 || speedSq > 0.25`) with no hysteresis or recovery dwell, it chattered 13 times before settling `'stumbling'` just `0.0018` below `0.90`.
3. **Stale learned telemetry:** `BalanceBehavior.step` bypassed `balance.update()` under `useLearnedBalance`, leaving `icpOffset` / `uprightDot` / `pelvisHeight` stale.

### M1b Changes (Minimal, No Threshold Weakening)
- `src/physics/balanceController.ts`: Added `syncExternalTelemetry(icpOffset, uprightDot, pelvisHeight)` (stores `NaN` for unavailable values).
- `src/physics/dmsSupervisor.ts`: Kept entry thresholds exact (`pelvisUp < 0.90 || speedSq > 0.25`) so the real 26° lean is **honestly preserved as `'stumbling'` for M4**. Added hysteresis exit (`pelvisUp >= 0.92 && speedSq <= 0.16`) with `0.15 s` fixed-step dwell, cleared on `onEnter`, `onExit`, `reset()`, and `setLearnedBalance()`. Synced live ICP/upright/pelvisHeight telemetry (`NaN` when airborne). Falls remain immediate.
- `src/physics/dmsBatch.ts`: Preserved legacy `DMS_SCENARIOS.shove` untouched for baseline compatibility; added `DMS_DIAGNOSTIC_SCENARIOS` (`quietStanding`, `shoveMatchedYaw`) resolved by `getDmsScenario()`. Guarded `maxIcp` against `NaN` when airborne.
- `scripts/dms-diag.ts`: Added reusable headless M1a/M1b diagnostic runner.
- `tests/dmsBalancePolicy.test.ts` & `tests/dmsRecorderBatch.test.ts`: Added M1b assertions (live ICP, chatter eliminated 13 → 1 while preserving lean label, velocity stumble trigger, immediate fall, reset clears history, 30/60/120 Hz equivalence within 1 tick, diagnostic scenarios).

### Verification
- Before → After on `quiet_matched_yaw` (`learned_bal`, seeds 8101–8105): chatter transitions **13 → 1** (`[{"t":0.067,"from":"standing","to":"stumbling"}]`), physical trace bit-identical (`pH = 0.901`, `pUp = 0.8982`, `v² = 0.0000`).
- `tests/dmsBalancePolicy.test.ts` (9/9), `tests/dmsRecorderBatch.test.ts` (9/9), `tests/dmsFixedStep.test.ts` (5/5), `tests/dmsTransitions.test.ts` (1/1, all ordered pairs).

## M2 — Make Regressions Visible

### Changes
- **M2a — Assistance budgets (`src/physics/dmsBatch.ts`, `scripts/dms-batch.ts`):**
  - Extended `compareDmsBaseline(current, baseline, slackOrOpts)` (backward compatible with bare numeric `slack`).
  - Added `DmsCompareOptions`: `allowSubset`, `strictZero`, separate `assistWorkAbs`/`Rel` (default `25 J` / `10%`), `assistImpulseAbs`/`Rel` (default `15 N·s` / `10%`), `assistAngImpulseAbs`/`Rel` (default `20 N·m·s` / `10%`).
  - Full comparisons fail on missing baseline scenarios (`metric: 'missingScenario'`); `--subset` opts into partial comparisons.
  - `--strict-zero` requires `<= 1e-9` across all three external assist counters (`work`, `linearImpulse`, `angularImpulse`).
  - **External force audit:** `applyGroundedBalanceAssist` (`articulatedBody.ts:1235`), `rollOver` torque (`dmsSupervisor.ts:1441`), `applyGetUpLift` (`dmsSupervisor.ts:1558-1559`), and `centerOverFeet` (`dmsSupervisor.ts:1591`) all call `recordAssistVelocityChange`. Scenario pushes (`applyImpulseAtBody`) do not, keeping scenario impulses separate from controller assistance. At `assist = 0`, `driveParentWorld = true` / `worldSpace = true` apply equal-and-opposite internal joint reaction torques.
- **M2b — Evidence coverage (`src/physics/dmsRealism.ts`):**
  - Added `DmsRealismMetricStatus` (`'measured' | 'insufficient_samples' | 'inapplicable' | 'censored'`), `minSamples` per metric, `complete`, `riseAttempts`, and `riseFailures`.
  - `compareDmsRealism` now catches passing-to-null regressions, required-metric degradation to `insufficient_samples` / `inapplicable`, and `coverage` regressions (`!current.complete`).
  - Legacy baselines missing coverage fields emit an explicit CLI warning.
- **M2c — Versioned diagnostic (`src/physics/dmsRealism.ts`):**
  - Preserved historical `score` and `scored` verbatim. Added `diagnostic` (`schemaVersion: 1`, `tickResolutionS: 1/60`, `requiredMetrics`, `coveredMetrics`, `missingMetrics`, trial weights) and per-metric `distanceToRange` (highlighting e.g. `stepOnset` miss is `-0.003 s`, smaller than one `0.0167 s` tick at 60 Hz).
- **Tests (`tests/dmsRealism.test.ts`, `tests/dmsRecorderBatch.test.ts`):** Added synthetic coverage for increased work, zero work with nonzero impulse, missing scenario vs explicit subset, passing-to-null (no falls), fewer samples, all rises failed, and unchanged baseline.

### Verification
- `npm test -- tests/dmsRealism.test.ts tests/dmsRecorderBatch.test.ts`: 20/20 passed.
- CLI exit codes: missing scenario → exit `1`; `--subset` → exit `0`; `--strict-zero` on default shove → exit `1` (flags all 3 counters); `--realism --baseline docs/dms-realism-baseline.json` → exit `0` (warns legacy baseline predates M2b coverage fields, prints `Rise attempts: 24/24 succeeded (0 failed)`).
- Baselines untouched (`docs/dms-baseline.json`, `docs/dms-realism-baseline.json`).

## M3 — Shared Support Sensing & Platform Recovery

### Before-State Reproduction (paired terrain vs 1.0 m box, identical local pose)
- `boxY = 0` supine: `sawGetUp = true` (`1.28 s`), `finalState = standing`, `heldSec = 10.72`
- `boxY = 1` supine: **`sawGetUp = false`**, stuck in `catchFall` forever at `relPelvisY = 0.11`
- `boxY = 0` prone: `sawGetUp = true` (`1.80 s`), `finalState = standing`, `heldSec = 10.87`
- `boxY = 1` prone: **`sawGetUp = false`**, stuck in `catchFall` forever at `relPelvisY = 0.11`
- Teeter baseline: `withTeeter = 12/12`, `withoutTeeter = 0/12`

### Changes
- `src/physics/dmsCore.ts`: Added non-allocating `DmsSupportHit` (`valid`, `height`, `normal`, `sourceKind`, `sourceIndex`, `velocity`), `createDmsSupportHit()`, `dmsSupportAt()`, `dmsSupportUnderBody()` (contacted feet first so overhanging pelvis uses platform, then pelvis fallback), and `dmsPelvisHeightAboveSupport()`. Reused `dmsSupportAt` inside `dmsGroundHeightAt`.
- `src/physics/dmsSupervisor.ts`: Migrated fall settling (`CatchFallBehavior.expectedPerformance` & `step`), rise readiness (`GetUpBehavior.canHandle`, `expectedPerformance`, `onEnter`, including box-aware `groundAt` for `learnedGetUp.isReadyForBalance`), and learned-balance fall height check to `dmsPelvisHeightAboveSupport(ctx)`. Kept `ctx.sensors.pelvisHeight` terrain-relative so `BalanceController`, `teeter`, and training observation conventions are unchanged.
- `src/physics/dmsExtendedBehaviors.ts`: Migrated `settledOnGround()` to `dmsPelvisHeightAboveSupport(ctx)`.
- `src/kits/characters/index.ts`: Exported `createDmsSupportHit`, `dmsSupportAt`, `dmsSupportUnderBody`, `dmsPelvisHeightAboveSupport`, `DmsSupportHit`, `DmsSupportSourceKind`.
- `tests/dmsSupport.test.ts`: Added 4 tests (stacked boxes, rotated box, overhead roof exclusion, output reuse, pelvis-over-empty-space with supported feet, supine/prone terrain vs raised-box recovery ≥ 2 s hold, no airborne rise).

### After-State Verification
- `boxY = 1` supine: `sawGetUp = true` (`1.28 s`), `finalState = standing`, `relPelvisY = 0.950`, `heldSec = 10.50`
- `boxY = 1` prone: `sawGetUp = true` (`1.80 s`), `finalState = standing`, `relPelvisY = 0.957`, `heldSec = 10.87`
- Teeter saves: `withTeeter = 12/12`, `withoutTeeter = 0/12` (zero regression).
- `tests/dmsSupport.test.ts` (4/4), `tests/dmsExtendedBehaviors.test.ts` (29/29), `tests/dmsTransitions.test.ts` (1/1).

## S1 — SceneManager Transition Race Fix

### Changes
- `src/core/sceneManager.ts`:
  - Tracked `loadTarget` alongside `loadAbort`; `unregister(id)` aborts the pending load when the target scene matches.
  - Guarded `loadAbort` clearing by identity (`if (this.loadAbort === abort)`) so stale completions or rejections never clear a newer transition.
  - Re-validated `this.scenes.get(id) === next` after `await next.load(...)` and before queue drain (capturing the target `GameScene` instance in `Pending`).
  - Stale transitions resolve to `null` without exiting the active scene or touching history; genuine load errors still reject and leave the active scene running.
- `tests/coreRuntime.test.ts`: Added tests for unregister during load, unregister + re-register under same id, unrelated unregister, dispose during load, genuine load rejection, history correctness, and queued switch replacement before drain.

### Verification
- `npm test -- tests/coreRuntime.test.ts`: 16/16 passed.

## M4 — Controlled Behavior Experiments (Held-Out Seeds `30001..30024`)

Harness: `scripts/dms-eval-m4.ts` (zero overlap with training seed `42`, baseline seeds `1..48`, or diagnostic seeds `8101..8105`).
Existing weights and defaults were **preserved unchanged** because no candidate beat defaults on held-out cases.

### Experiment 1 — Balance (`250 N × 0.2 s = 50 N·s`, matched yaw, `n = 24/dir/mode`)
| Profile | Dir | Survival (95% CI) | Upright | End pUp | Slide (m) | Sat % | Work med (J) |
|---|---|---|---|---|---|---|---|
| `assisted` | fwd | 24/24 (100%±7%) | 24/24 | 0.999 | 0.82 | 11.4 | 525 |
| `assisted` | back | 24/24 (100%±7%) | 24/24 | 0.998 | 0.24 | 9.1 | 363 |
| `assisted` | latL | 24/24 (100%±7%) | 24/24 | 0.999 | 0.69 | 17.1 | 567 |
| `assisted` | latR | 24/24 (100%±7%) | 24/24 | 0.999 | 0.25 | 3.3 | 297 |
| `reduced_0.5` | fwd / latL / latR | 24/24 / 24/24 / 23/24 | same | 0.993–0.995 | 2.04–2.40 | 39–51 | **801–1104** |
| `reduced_0.5` | back | **7/24 (29%±17%)** | 7/24 | -0.072 | 1.24 | 37.3 | 896 |
| `strict_proc` | all 4 | 0/24 (0%±7%) | 0/24 | -0.07 | 0.63–1.62 | 16–23 | 0 |
| `strict_learned` | fwd / back / latL | **0/24 (0%±7%)** | 0/24 | -0.07–0.14 | 0.87–1.56 | 35–82 | 0 |
| `strict_learned` | **latR** | **21/24 (88%±13%)** | 21/24 | 0.866 | 0.20 | 85.1 | 0 |

**Key negative findings:**
- Simply halving `assist = 0.5` **increases** external work (525 → 801 J fwd, 297 → 1065 J latR), triples sliding, and drops backward survival to 29%. Not shipped as a recommended profile.
- `DEFAULT_BALANCE_POLICY_B64` exhibits severe lateral asymmetry (`latR` 88% vs `latL` 0%) and fails all `fwd`/`back` `50 N·s` pushes.

### Experiment 2 — Falling (`100–140 N·s`, `n = 24/mode`)
| Profile | Fell | Push→Impact med / p90 (s) | LOB→Impact med (s) | Head p90 (m/s) | Min pelvis Y | Work med (J) |
|---|---|---|---|---|---|---|
| `assisted` | 18/24 | 0.967 / 1.983 | 0.283 | 4.98 | 0.110 | 437 |
| `reduced_0.5` | 22/24 | 1.150 / 1.483 | 0.350 | 4.11 | 0.110 | 595 |
| `strict_proc` | 24/24 | 1.217 / 1.650 | 0.600 | 6.50 | 0.110 | 0 |
| `strict_learned` | 24/24 | 0.867 / 1.150 | 0.283 | 6.63 | 0.110 | 0 |

Zero floor tunneling across all 96 runs (`minY = 0.110 m`). Under extreme `100–140 N·s` pushes, head impact p90 exceeds 4.5 m/s in `assisted` (4.98), `strict_proc` (6.50), and `strict_learned` (6.63).

### Experiment 3 — Recovery Ladder *(SUPERSEDED — malformed upright `setupStartPose` with headY=1.64 m, anchor residual 0.862 m; see Follow-up Sec 1 below)*
- `assisted`: `12/12` `init` / `rose` / `handoff` / `hold2s` across all 5 poses (`squat 836 J`, `supine 1604 J`, `kneel 2366 J`, `sideL 3065 J`, `prone 3249 J`).
- `reduced_0.5`: `12/12` only on `kneel` (`1610 J`); `0/12 hold2s` on `squat/sideL/prone/supine` (burns `3589–5253 J`).
- `strict_proc`: `0/12 handoff`, `0/12 hold2s` across all 5 poses (`0 J`).
- `strict_learned`: `12/12 handoff` on `squat`, `kneel`, and `supine` (`0/12` on `sideL`/`prone`) at `0 J`, but **`0/12 hold2s`** — post-handoff state exits the learned balance controller's basin within 2 s. *(INVALIDATED for `kneel`/`supine`: corrected valid poses give `0/24` handoff on both.)*

## M5 — Longer-Term DMS Integration Checks (`2d64e3e`)

Added `tests/dmsIntegrationM5.test.ts` (4/4 passed):
- **M5.1 Locomotion handoff:** `DmsWalkPolicyController` (`DEFAULT_WALK_POLICY_B64`) walks `> 0.5 m` with strictly `0.00 J` assist across a `6 N·s` sideways disturbance, then hands off directly into `DmsSupervisor` balance with finite state.
- **M5.2 Contact interactions:** Reachable grab + `stopAll` and unreachable grab (`10 m` away) both leave zero lingering hand pins (`pins[0]`, `pins[1]`) and `grabbing === false`.
- **M5.3 Body/parameter variation:** Independent `sense.stepDelay` / `sense.voluntaryDelay` and `balance.stepTriggerDist` variations remain finite and upright vs the reference body.
- **M5.4 Replayable traces:** `DmsRecorder` captures deterministic `toJSON()` series and `spans()` identical across repeated runs.

## E1–E3 — Engine Consolidation

### E1 — Headless Performance Benchmark & 10,000-Step Stress (`scripts/dms-bench.ts`)
Host: Linux x64, 6 cores (`Intel(R) Core(TM) i5-8500T @ 2.10 GHz`), Node `v20.20.2`, fixedStep `1/60 s`, warmup 60 ticks, measured 240 ticks (physics only, no rendering):

| Rigs | Total med (ms) | Total p95 (ms) | Per-rig med (ms) | Per-rig p95 (ms) | `< 0.35 ms` |
|---|---|---|---|---|---|
| 1 | 0.283 | 0.569 | 0.283 | 0.569 | PASS |
| 4 | 0.889 | 1.240 | 0.222 | 0.310 | PASS |
| 8 | 1.535 | 2.023 | 0.192 | 0.253 | PASS |
| 16 | 2.965 | 3.258 | 0.185 | 0.204 | PASS |

10,000-step randomized stress test (`1.81 s`, ~5,525 ticks/s): `nans = 0`, `explosions = 0`, `tunnels = 0`, `minY = 0.034 m`, `maxSpeed = 10.25 m/s`.

### E2 — Mechanical Behavior Extraction
- Extracted self-contained `StatusBehavior` (`electrocute`, `onFire`, `writhe`) + `StatusMessage` from `src/physics/dmsSupervisor.ts` into `src/physics/dmsStatusBehavior.ts` (`dmsSupervisor.ts` reduced by 136 lines).
- Preserved all public imports (`export { type StatusMessage }`), priority (`40`), mask, motor targets, and exit semantics.
- Classified `physics/dmsStatusBehavior.ts` in `tests/dependencyRules.test.ts` and `scripts/codemod-7.0/layers.mjs`.
- Strengthened `tests/dmsSupervisor.test.ts:222` to verify M3's automatic platform get-up (no manual `send('getUp')` needed).
- Verified `dms:batch --all` and `--realism` match baselines identically (`0` regressions).

### E3 — Public API & Rendering Lifecycle Inventory
- Export surface audited: `src/index.ts` (646 lines), `src/kits/characters/index.ts` (370 lines), `src/webgpu/index.ts` (99 lines). Zero existing imports removed.
- `GamePipeline` lifecycle already covered in Node by `tests/gamePipelineEffects.test.ts` (`PostEffectStack`, `stats` retention). Real WebGPU / WebGL 2 hardware tests remain unavailable in headless Node vitest (browser smoke tests handle SwiftShader).

## Unresolved Issues & Recommended Next Tasks
1. **Learned balance policy (`DEFAULT_BALANCE_POLICY_B64`):** Retrain with symmetric left/right + forward/backward `50 N·s` pushes and stronger upright penalty to remove the `26°` steady lean (`pelvisUp = 0.8982`) and `latR 88% / latL 0%` asymmetry.
2. **Learned get-up → balance handoff:** Expand `dmsGetUpPolicy` training/handoff so `squat`/`kneel`/`supine` hold `>= 2 s` post-handoff (currently `12/12` handoff, `0/12 hold2s`), and extend training to `sideL`/`prone`.
3. **Reduced-assist profile:** Do not expose naive `assist = 0.5` as a default/recommended profile; revisit only after gain retuning improves backward survival (`29%`) and external work (`801–1104 J`).
4. **Head impact under extreme pushes (`100–140 N·s`):** `headImpactSpeed` p90 is `4.98 m/s` (assisted) / `6.50–6.63 m/s` (zero assist); refine protective arm/chin-tuck response.
5. **Baseline refresh (optional, reviewed migration):** `docs/dms-realism-baseline.json` predates M2b coverage fields (`complete`, `diagnostic`, `status`, `riseAttempts`/`riseFailures`).
6. **Hardware GPU tests (E3):** Run `GamePipeline` rapid settings / context-loss / repeated create-release checks on real WebGPU and iOS Safari WebGL 2 hardware.

---

## Independent Review Follow-Up (`fix/dms-followup`, base `d148122`)

### Section 1 — Rebuilt Recovery Experiment (`scripts/dms-recovery-eval.ts`)
- **Confirmed reviewer finding:** Old `setupStartPose` left the head at `1.640 m` with `0.862 m` joint-anchor residual and fell `-0.301` to `-0.316 m` on tick 1 (`validateStartPose` rejects all 5 legacy poses in `tests/dmsRecoveryEval.test.ts`).
- **Corrected protocol (`n = 24/pose/mode`, seeds `30001..30024`, 864 records saved to scratch `followup/sec1-recovery.json`):** Uses `resetToGetUpPose` + flexion diversity + genuine `settledFall` cohort; verifies finite state, anchor residual `<= 0.06 m`, probe clearance, contacts, and pose orientation *after* `dms.reset(pelvisHeadingYaw)` and before command. Separates `forced` vs `auto`, first handoff (`hOff1`), unbroken immediate 2 s hold (`hold2s_1`), eventual recovery (`later2s`), attempts, re-falls, timeouts, and failures.
- **Corrected findings (weights & defaults unchanged):**
  - `assisted`: `24/24` `hOff1` / `hold2s_1` / `later2s` across all 7 forced poses (`1360–1656 J` med — roughly half the old malformed fixture's `3065–3249 J`!) and all 5 auto cohorts (`1303–1717 J` med; `sideL` auto had 1 retry/refall; `supine` forced had 5 upright timeouts; `settledFall` forced had 3 upright timeouts, auto had 1).
  - `strict_proc`: `0/24` `hOff1` / `hold2s_1` on every forced (`24/24` fail) and auto (`72/72` fail) cohort (`0 J`).
  - `strict_learned`: **ONLY `squat` forced achieved handoff (`24/24 hOff1`, `0/24 hold2s_1`, `0` fail, `0 J`).** `kneel`, `sideL`, `sideR`, `prone`, `supine`, and `settledFall` all scored **`0/24 hOff1` (`24/24` fail forced, `72/72` fail auto)**. Prior M4 `12/12 handoff` claims on `kneel` and `supine` were **artifacts of the malformed upright fixture**.
- Repro: `npx vite-node scripts/dms-recovery-eval.ts` and `npm test -- tests/dmsRecoveryEval.test.ts` (2/2 passed).

### Section 2 — Enforced Assistance & Comparison Contracts
- **Confirmed reviewer findings:** `npm run dms:batch -- --realism --strict-zero --runs 1` previously returned exit `0` despite `33.1 J/s` assist power and `1/10` required metric coverage; `--sweep` bypassed gates; `compareDmsBaseline` used `?? 0` for missing strict counters and didn't gate per run or reject unknown subset scenarios.
- **Changes:**
  - `src/physics/dmsRealism.ts`: Added `assistCounters` (`work`, `linearImpulse`, `angularImpulse`, per-run maxima, `invalidRuns`) across all quiet/push/rise probes.
  - `src/physics/dmsBatch.ts`: Added `DmsBatchProtocol` + `dmsTuneFingerprint`; removed `?? 0` coercion in `strictZero`; rejected missing/`NaN`/`Infinity`/negative counters (`invalidCounter`); added per-run gating (`perRunByScenario`), `unknownScenario` rejection under subset comparisons, non-empty match requirement, and `strictProtocol` checks.
  - `scripts/dms-batch.ts`: Rejected `--sweep` combined with `--strict-zero`/`--baseline`/`--write-baseline` before simulation (exit `2`); enforced `--strict-zero` across all 3 counters per run on `--realism` (exit `1`); labeled incomplete realism reports `EXPLORATORY`.
  - `tests/dmsBatchCli.test.ts` (4/4) & `tests/dmsRecorderBatch.test.ts` (11/11): Real CLI exit-code integration tests plus unit tests for invalid counters, per-run hiding, unknown subset scenarios, empty compares, and protocol mismatches.

### Section 3 — Repaired Physical Metrics & Stress Workload
- **Confirmed reviewer findings:** Old `dms-eval-m4.ts` counted `stumbling` as stepping, labeled net pelvis travel as slide, computed invalid Wilson endpoints (`p ± half`), mixed non-contact falls as `0` head speed, checked pelvis center height instead of per-shape probes, and `dms-bench.ts` shadowed `f % 360 === 240` behind `f % 180 === 60` (`0` shots fired!).
- **Corrected Balance (`250 N × 0.2 s`, `n = 24/dir`, seeds `30001..30024`, scratch `followup/sec3-m4.json`):**
  - Proper Wilson 95% intervals: `24/24 → [86–100%]`, `21/24 → [69–96%]`, `7/24 → [15–49%]`, `0/24 → [0–14%]`.
  - Post-push foot-off/touchdown stepping: `24/24` except `strict_learned latL` (`23/24`).
  - Pelvis travel vs tangential planted foot slip: `assisted` `0.24–0.82 m` pelvis / `0.19–0.59 m` slip; `reduced_0.5` `1.24–2.40 m` / `1.12–1.92 m`; `strict_learned latR` `0.20 m` / `0.48 m`.
- **Corrected Falling (`100–140 N·s`, `n = 24/mode`, `0/24` pre-push falls across all profiles):**
  - `assisted`: `18/24` post-push falls, `11/18` head contact, conditional `head_prevTick_p90 = 4.98 m/s`, `minShapeY = -0.0073 m`.
  - `reduced_0.5`: `22/24`, `11/22` head contact, `4.21 m/s` (was `4.11` with zero-biased misses), `minShapeY = -0.0084 m`.
  - `strict_proc`: `24/24`, `19/24` head contact, `6.51 m/s`, `minShapeY = -0.0127 m`.
  - `strict_learned`: `24/24`, `22/24` head contact, `6.63 m/s`, `minShapeY = -0.0162 m`.
- **Corrected E1 10,000-step stress (`scripts/dms-bench.ts`):** Moved shots to `f % 360 === 150`; asserted nonzero counts: **`pushCount = 56`, `shotCount = 28`**, `nans = 0`, `explosions = 0`, `shapeTunnels = 0`, `minCenterY = 0.034 m`, `minShapeY = -0.0066 m`, `maxSpeed = 22.95 m/s` (1.80 s).
- **Tests:** `tests/dmsMetricsSec3.test.ts` (2/2) verifies Wilson CI bounds in `[0, 1]` and catches non-pelvis (`HEAD`) floor penetration.

### Section 4 — Meaningful Walking & Balance Handoff Assertions (`scripts/dms-walk-handoff-diag.ts`)
- **Confirmed reviewer finding:** Old M5.1 test checked `0 J` only during walking, then handed off to default assisted supervisor and checked only `Number.isFinite(pos.y)` (masking `~537 J` of recovery assist).
- **Phase-separated diagnostic (`90 ticks` walk at `0.00 J` → `120 ticks` handoff, `autoGetUp: false`):**
  - `assisted`: `stop` fell (`300.7 J`), `turn` stayed up stumbling (`788.0 J`, `109/120` ticks), `lateral` fell (`294.0 J`), `trip` fell (`571.6 J`).
  - `strict_learned` (`0 J` / `0 N·s` / `0 N·m·s`): **all 4 (`stop`, `turn`, `lateral`, `trip`) fell** (`heldTicks = 0–15/120`, ended in `catchFall`).
- **Updated `tests/dmsIntegrationM5.test.ts` (5/5):** Kept the assisted control explicitly labeled with separate walk/handoff assist counters, and added an unrelaxed strict zero-assist research gate via `it.fails` (requiring `0` on all 3 counters, balance ownership, upright trunk, support, zero falls for all 120 ticks).

### Section 5 — Closed API Edge Cases
- **`src/core/sceneManager.ts`:** Inside `catch (err)` of `transitionTo`, cancelled / superseded / disposed / unregistered / replaced loads that reject with `AbortError` / `signal.reason` now return `null` instead of rejecting; genuine unaborted load errors still reject with active scene preserved. Verified in `tests/coreRuntime.test.ts` (17/17).
- **`src/physics/dmsCore.ts`:** `dmsSupportAt` now honors `maxY` on terrain as well as boxes (and documents constant up normal `(0, 1, 0)` and zero velocity for static geometry). `dmsGroundHeightAt` preserves legacy terrain-height fallback when terrain sits above `maxY` and no box matches. `dmsSupportUnderBody` now queries the contacted **toe** position when only a toe touches at an edge. Verified in `tests/dmsSupport.test.ts` (5/5) and `tests/articulatedBody.test.ts` (21/21).
- **E3 consumer API (`tests/engineApiE3.test.ts`, 2/2):** Verified representative stable exports across `src/index.ts`, `src/kits/characters/index.ts`, and `src/webgpu/index.ts`, plus a mock lifecycle test. Real `GamePipeline.create()` GPU loss, teardown during async compile, and WebGPU/WebGL 2 checks remain hardware-dependent (covered partially in Node by `tests/gamePipelineEffects.test.ts`, full GPU check pending browser harness).

### Section 6 — Symmetry Audit, Training Pilot & Decision
- **Symmetry audit (`scripts/dms-balance-symmetry-check.ts`):**
  - Observation, action mapping, and physics are symmetric: `createBalancePolicyTemplate(0)` produces exact mirrored falls (`latL endX = -0.8504`, `latR endX = +0.7888`), neutral `obs = [0, 1, 0, ...]`, and `0` action bias.
  - **Root cause of `latR 88% / latL 0%` asymmetry is strictly in `DEFAULT_BALANCE_POLICY_B64` weights:** at exact neutral standing the policy outputs `spineRoll = +0.984`, `spinePitch = -0.943`, `chestPitch = -0.724`, `chestRoll = +0.339`, `hipX_diff = -1.523`, `knee_diff = -1.029`, `shZ_sum = +1.003`.
  - **Root cause of `strict_learned squat` (`24/24 hOff1`, `0` fail, `0/24 hold2s_1`):** `resetToGetUpPose('squat')` starts at `pelvisHeight = 0.736 m >= 0.72 m`, so `getUp` hands off on frame 0 and `DmsLearnedBalanceController` falls into `catchFall` by frame 60 (`h = 0.274 m → 0.110 m`).
- **Bounded training pilot (separate candidate file, NOT promoted):**
  - Command: `node scripts/dms-train.mjs --gens 20 --pairs 32 --elite 10 --episodes 8 --max-impulse 50 --seed 101 --out <scratch>/followup/balance-pilot-candidate.json` (`66.3 s`, 6 workers, `0.00 J`).
  - Result: reward rose `1.52 → 4.16`, tilt improved to `11.0°–15.3°` (vs default `26.1°`), but unseen `≤ 50 N·s` survival was **`0.0%`** on both `1001` and `2001`.
- **Decision:** **Do NOT promote the pilot; keep `DEFAULT_BALANCE_POLICY_B64` and `DEFAULT_GETUP_POLICY_B64` unchanged.** Retraining *is* justified by the weight asymmetry, but needs a longer curriculum run (e.g., 120+ gens ramping `0 → 20 → 35 → 50 N·s` with stronger upright reward and L/R mirror augmentation) evaluated against disjoint held-out seeds `30001..30024`. Rollback is trivial since default constants were never modified.
