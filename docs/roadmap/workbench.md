# DMS Workbench Evaluation Guide

The DMS Workbench (`scripts/dms-workbench/`) runs batch stability and realism evaluations off the HTTP event loop via `sim-worker.mjs`, using the same strict-zero, scenario selection, seed, assistance, and coverage rules as `scripts/dms-batch.ts`.

## Evaluation Options & CLI Parity

| Workbench UI / API field | Batch CLI equivalent | Notes |
|---|---|---|
| `scenarios` (`string[]` or comma-separated `string`, blank = all) | `--scenario a,b` / `--all` | Unknown scenario IDs are reported in `unknownScenarios` and mark the evaluation `failed` instead of being silently skipped. |
| `runs` (`1..96`, default `16` batch / `24` realism) | `--runs N` | Applied to both batch suites and realism probes. |
| `seed` (integer, default `1`) | `--seed S` | Applied to both batch suites and realism probes. |
| `seconds` (optional positive number, batch only) | `--seconds T` | Overrides per-scenario duration when provided. |
| `strictZero` (or `strict-zero`, boolean) | `--strict-zero` | Gates assistance work (`J`), linear impulse (`N·s`), angular impulse (`N·m·s`), and `invalidRuns` using tolerance `1e-9`. Batch checks both summaries and per-run results. |
| `allowSubset` (or `subset`, boolean, batch only) | `--subset` | Skips missing-scenario failures when comparing a subset against `docs/dms-baseline.json`. |
| `tune` (bare `{ key: value }` or `{ tunables: { ... } }`) | `--tune file.json` | Optional tunable overrides. |

## API Usage Examples

### Batch stability evaluation

```bash
curl -s -X POST http://127.0.0.1:4310/api/eval/batch \
  -H 'Content-Type: application/json' \
  -d '{
    "scenarios": ["shove", "knockdown"],
    "runs": 16,
    "seed": 1,
    "strictZero": true,
    "allowSubset": true
  }'
```

Existing fields (`id`, `kind`, `timestamp`, `runs`, `seed`, `hasTune`, `tuneCount`, `summaries`, `failures`, `regressions`) are preserved. Additional fields report outcome and assistance details:

- `status`: `"passed"` or `"failed"`
- `passed`: boolean
- `reasons`: list of gate failure reasons
- `unknownScenarios`: any requested scenario IDs not found in `DMS_SCENARIOS`
- `assistSummary`: mean, total, max-per-run work/linear impulse/angular impulse, and `invalidRuns`
- `strictZeroViolations`: formatted per-run/summary strict-zero failures
- `baselineWarnings` / `baselineError`: baseline protocol mismatches or read/schema errors

### Realism probe

```bash
curl -s -X POST http://127.0.0.1:4310/api/eval/realism \
  -H 'Content-Type: application/json' \
  -d '{
    "runs": 24,
    "seed": 1,
    "strictZero": true
  }'
```

Existing fields (`id`, `kind`, `timestamp`, `hasTune`, `tuneCount`, `report`, `formatted`, `regressions`) are preserved. Additional fields report strict-zero and coverage status:

- `status`: `"passed"`, `"failed"`, or `"exploratory"` (when required metric coverage is incomplete and no strict-zero/regression failure occurred)
- `passed`: boolean (`false` for both `"failed"` and `"exploratory"`)
- `coverage`: `{ complete, coveredMetrics, requiredMetrics, missingMetrics, label }`
- `assistCounters`: total and max-per-run assist counters plus `invalidRuns`
- `strictZeroViolations`: exact counter violations (or missing `assistCounters`)
- `baselineWarnings` / `baselineError`: protocol mismatch or pre-M2b coverage warnings

### Comparing with the CLI

```bash
npx vite-node scripts/dms-batch.ts -- --scenario shove --runs 1 --seed 1 --strict-zero
npx vite-node scripts/dms-batch.ts -- --realism --strict-zero --runs 1
```

### Verification Tests

```bash
npx vitest run tests/dmsWorkbenchEval.test.ts
```

## Limitations

- `sim-worker.mjs` loads `dist/kits/characters/index.js`; rebuild `dist/` if `src/physics/*.ts` changed.
- Completed evaluation HTTP responses still return status `200` with `status: "failed"` or `"exploratory"` in the JSON payload so existing clients and evaluation history records continue to store and display full reports.
- `docs/dms-baseline.json` and `docs/dms-realism-baseline.json` are read-only reference files; protocol mismatches (`runs`/`seed`) emit warnings rather than rewriting baselines.
- Realism `exploratory` status indicates incomplete required metric coverage (e.g., low `--runs`); it is not a passing release gate.
- Workbench evaluation endpoints do not support `--sweep` or `--write-baseline`.
