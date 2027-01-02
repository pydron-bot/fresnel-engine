# Depth-Once 2 (`feat/depth-once-2`, Job 458) — Honest Stop: Not Worth It on P1000

Based on `origin/wip/train-131` (`01cab6c07`). Implementation commit: `89222bb42`.

## Verdict

**Stop here — not worth shipping.** With all six safety mends from `NOTES.md` in place (separate live `scenePass` depth texture + `copyTextureToTexture` + `autoClearDepth = false` + `context({ invariant: true })` + `islandGround` `maskNode` + `islandPaving` `applyPavingDepthFunc`), depth-once **is slower or flat on every tested town** on NVIDIA Quadro P1000 (WebGPU, `1920 × 1080`, 3 interleaved rounds each, `0` errors, `pf=false`, `newPipes=0`).

## 3-Round Interleaved P1000 Results (`?depthOnce=0` vs Default ON)

Every ON run confirmed `dOp = clear/store -> load/store` and `1` `depth-copy` per frame.

| Place / Tier | `OFF` Total (ms) | `ON` Total (ms) | Net Delta (ms) | `depth-copy` (ms) | `pre` `OFF → ON` (ms) | `scene` `OFF → ON` (ms) | Pipes (`new`) |
|---|---:|---:|---:|---:|---|---|---|
| City / High | `22.384` | `23.915` | **`+1.531`** | `0.247` | `2.622 → 2.624` | `10.786 → 11.969` (`+1.183`) | `208` (`0`) |
| City / Ultra | `22.603` | `23.737` | **`+1.134`** | `0.200` | `2.836 → 2.836` | `10.635 → 11.586` (`+0.951`) | `211` (`0`) |
| Palmera / High | `19.732` | `19.692` | `-0.040` | `0.245` | `2.060 → 2.078` | `8.889 → 8.506` (`-0.383`) | `193` (`0`) |
| Palmera / Ultra | `20.363` | `20.217` | `-0.146` | `0.199` | `2.377 → 2.398` | `9.035 → 8.625` (`-0.410`) | `193` (`0`) |
| Port Sterling / High | `16.784` | `17.202` | **`+0.418`** | `0.244` | `1.778 → 1.794` | `6.462 → 6.624` (`+0.162`) | `188` (`0`) |
| Northridge / High | `18.093` | `18.048` | `-0.045` | `0.245` | `2.102 → 2.116` | `7.483 → 7.232` (`-0.251`) | `176` (`0`) |

- Standalone Phone probe: `pipes=158`, `new=0`, `copies=0`, `err=0`, `pf=false` (depth-once disabled on Phone; 1 extra pipeline vs historic `157` comes from `origin/wip/train-131` base, not depth-once — `tests/curbsideShaderBook.test.ts` `8/8`).
- Visual spot-check (`city_high`, `palmera_high` WebGPU): clean, zero holes or black streets. Because the gain falls well under the `>= 1 ms` gate (in fact `+1.53 ms` slower in City High), we stopped before running the redundant WebGL 2 / Settings-swap visual sweep.

## Why It Lost (vs Job 443's Earlier Win)

1. **`copyTextureToTexture` overhead:** Copying `1920 × 1080` depth between `prePass` and `scenePass` costs **`0.200–0.248 ms`**, plus `WebGPUBackend.copyTextureToTexture` (`three.webgpu.js`) opens and submits a standalone `GPUCommandEncoder` between passes.
2. **Dense urban `scenePass` regression (`+0.95` to `+1.18 ms` in City!):** Loading a copied depth buffer (`depthLoadOp: 'load'`) combined with `LessEqualDepth` and `invariant` vertex shaders regressed `scene` heavily in City (while open towns like Palmera and Northridge saved only `0.25–0.41 ms` in `scene`, barely paying for the `0.245 ms` copy).
3. **Standalone VRAM:** Keeping `scenePass`'s own `DepthTexture` preserves `~8.3 MB` at 1080p (unlike Job 443, which aliased a single depth buffer and broke `getTextureNode('depth')` and water-free AO/SSR).

## All 11 `prePassSkipColor` Sites Audited

1. `examples/curbside-city/island/cityGround.ts:195` — safe (no discard, no vertex move, opaque)
2. `examples/curbside-city/island/islandBuildings.ts:677` — safe
3. `examples/curbside-city/island/islandBuildings.ts:749` — safe
4. `examples/curbside-city/island/islandBuildings.ts:817` — safe
5. `examples/curbside-city/island/islandGround.ts:248` — **had `TSL.Discard()` in `colorNode` (fixed → `mat.maskNode` on `89222bb42`)**
6. `examples/curbside-city/island/islandPaving.ts:959` — **`LessDepth` when `!painted` (fixed → `applyPavingDepthFunc` in `applyTier`)**
7. `examples/curbside-city/island/mountainLand.ts:325` — safe (deterministic `positionNode`, `invariant: true`)
8. `src/ai/traffic.ts:1434` — safe (`CarPartMaterial` steer/roll identical in both passes)
9. `src/assets/vehicleGlb.ts:412` — safe
10. `src/assets/vehicleGlb.ts:612` — safe
11. `src/webgpu/water/stormSea.ts:888` — safe (only when `pro?.behind && !pro.hullCutout`, opaque)

## Verification

- All 6 mends verified on CPU (`tests/j458DepthOnce2.test.ts` `5/5`, `webgpuCore` `19/19`, `postPasses6210` `7/7`, `curbsideGradeWiring` `8/8`, `j438FewerPasses` `8/8`, `gamePipelinePostSteps` `3/3`, `curbsidePavingLayers` `16/16`, `curbsideShaderBook` `8/8`, 3-project `typecheck` exit 0).
- Recommend **not** enabling depth-once on `train-131` (only the standalone `islandGround.ts` `maskNode` cleanup is worth cherry-picking separately if desired).
