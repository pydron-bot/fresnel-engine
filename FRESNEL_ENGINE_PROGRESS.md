# Fresnel Engine — Execution Progress Log

**Plan source:** `FRESNEL_ENGINE_AGENT_PLAN.md` (untracked reference in repo root)
**Base revision:** `688f70d` (`v7.45.1`)
**Environment:** Linux, Node `v20.20.2` (system default; Node 24 available at `~/.local/opt/node24/bin/node`), npm `10.8.2`
**Scope:** Engine, engine tests, tooling, and engine docs only (games and demos excluded).

## Milestone Status

| Milestone | Status | Commit | Notes |
|---|---|---|---|
| M0 — Reproducible baseline | **DONE** | (this commit) | Exact match to historical `8a699c7` observations |
| M1 — Separate controller, state label & judge | pending | — | Starting M1a diagnostic reproduction |
| M2 — Assistance budgets, coverage & scoring | pending | — | — |
| M3 — Shared support sensing & platform recovery | pending | — | — |
| M4 — Controlled behavior experiments | pending | — | — |
| S1 — SceneManager transition race fix | pending | — | Independent fix |
| M5 — Locomotion, contact interactions, body variation, traces | pending | — | — |
| E1–E3 — Benchmark, refactor extraction, API/pipeline checks | pending | — | — |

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

## Next Step
- M1a: Reproduce quiet standing, shove (old vs matched vs mismatched yaw), knockdown, and direct supervisor standing (yaw 0/1/2) across all 4 modes without changing behavior.
