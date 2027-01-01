# Job 384 — Zero Shader-Book Drift When `?shimmer` and `?beamRain` Are Off (`feat/road-extras-5`)

Based on `origin/feat/road-extras-4` (`8ad6a3751`) merged cleanly with `origin/main` (`ff3d88782`, `9.0.0-rc.121`).

## 1. Root Cause & Fix
- In `examples/curbside-city/island/islandPaving.ts`, `const cloudShade = ubCloudShade(w).toVar();` ran unconditionally on both `roads` and `walks` (ground) even when `roadShimmerOn === 0`, changing the compiled WGSL shader signature across every town and forcing phones to recompile two pipelines.
- Hoisted `const shimmerOn = wantRoads && islandEnv.roadShimmerOn.value > 0.5;` at material build time so `ubCloudShade(w).toVar()`, `roadHeat`, `roadShimmerOn`, `miragePos`, and `mirageCol` are **omitted entirely from the node graph** when off (returning `vec4(out.mul(ubCloudShade(w)), 1)` directly, AST-identical to `origin/main`).
- Dropped the redundant `.mul(islandEnv.roadShimmerOn)` when `shimmerOn` is enabled.

## 2. Cleanup & Full-Suite Fixes
- Removed unused `BeamLitRain`: deleted `src/vfx/beamLitRain.ts` and `tests/beamLitRain.test.ts`, removed the export from `src/index.ts`, and removed `BeamLitRain`, `BeamLitRainOptions`, and `BeamPairInput` from `scripts/api/api.json`. Zero remaining code or test references.
- Full `vitest run` also caught two drift files from `feat/road-extras-4` / `BeamLitRain` removal:
  - Updated `scripts/codemod-7.0/symbol-map.json` via `node scripts/codemod-7.0/build-map.mjs` (`+21` lines for headlight scatter & road shimmer exports).
  - Updated `docs/reference/import-paths.md` via `npm run docs:sync`.

## 3. Shader-Book Parity (`curbside-shader-book.mjs --check --one`)
Built with `npx vite build --config vite.curbside.config.ts --outDir dist-j384` (`39.01 s`), checked on desktop **Quadro P1000 (`nvidia / pascal`, Chrome 153)** — exact match to `origin/main` (`exit 0`):

| Town | In Shader Book |
|---|---:|
| `city` | **`119 / 122`** |
| `palmera` | **`112 / 112`** |
| `lowkey` | **`102 / 102`** |
| `sterling` | **`110 / 110`** |
| `northridge` | **`104 / 104`** |
| `northpass` | **`113 / 113`** |
| `testlake` | **`100 / 100`** |

## 4. Tests
- `tests/roadExtras.test.ts` (**`9/9` PASS**): includes a real `compileNodeMaterial` WGSL compilation test naming `roadHeat`, `roadShimmerOn`, `miragePos[0..1]`, and `mirageCol[0..1]` and asserting none appear in WGSL when off, none appear on `walks` when on, and `roads` include them when on.
- `tests/apiSurface.test.ts`: **`12/12` PASS**.
- Full `vitest run --maxWorkers=3` (`711` files, `7,212` tests): **`704/711` files passed (`7,203/7,212` tests)** initially. The 7 failures were:
  - `tests/codemod70.test.ts` & `tests/docsEntryPoints.test.ts` — fixed above and re-verified.
  - `tests/dmsRealism.test.ts`, `tests/nightTraffic.test.ts`, `tests/studioStand.test.ts`, `tests/vehicleRules.test.ts` — 5 s default timeout under 3-worker CPU load; re-verified with `--testTimeout=30000`.
  - `tests/tethered/landing.test.ts` — environment failure (`ERR_UNKNOWN_FILE_EXTENSION` for `.ts` under local Node `v20.20.2`, unrelated to this branch).
