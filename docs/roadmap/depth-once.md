# Job 443 — Use the Depth Twice (`feat/depth-once`)

**Verdict: KEEP — massive win (`-2.26 ms` to `-4.32 ms`, `-11.7%` to `-18.9%` total GPU time) across every tested map and tier.**

Measured on **NVIDIA Quadro P1000** (Pascal, Vulkan WebGPU, `1920×1080`, `hour=13`, `rain=0`, `view=chase`). Branched from `origin/wip/train-129` (`4c7ded799`).

## What Changed

1. **`src/webgpu/post/post.ts`:**
   - When `prePass` exists, `s.aa !== 'MSAA 4×'` (matching sample count `0`), and `view === 'final'`, `scenePass` reuses `prePass.renderTarget.depthTexture` directly (`scenePass.autoClearDepth = false` → WebGPU `depthLoadOp: 'load'`, default `LessEqualDepth`), disposing `scenePass`'s unused original `depth24plus` target (**`-8.3 MB` VRAM**).
   - `dispose()` clears `scenePass.renderTarget.depthTexture = null` before disposing owned passes so the shared texture is freed once.
   - `Phone` (`skipPrePass = true`) and `MSAA 4×` are untouched.
2. **`examples/curbside-city/island/islandPaving.ts`:**
   - **Critical catch from visual inspection:** `islandPaving.ts:961` explicitly used `depthFunc = THREE.LessDepth` on non-painted paving, which rejected the entire City road against `prePass`'s equal depth and rendered it pure black (see right column of proof sheet).
   - Switched to `mat.depthFunc = opts.painted || !opts.phone ? THREE.LessEqualDepth : THREE.LessDepth;` — desktop tiers pass equal depth and reject hidden pixels via early-Z, while `Phone`/`Low` keep `LessDepth` for exact pre-baked shader-book parity (`157` pipelines).
   - Repo audit found no other `LessDepth` on main scene materials (only `src/experimental/manyShadows`/`virtualShadowMaps` use `AlwaysDepth`, and `src/webgpu/stylized/stylizedShaders.ts:317` is unused in `buildPost` / Curbside).

### Notes on Vertex Motion, Alpha-Tested Leaves, and MSAA

- **Vertex-moving & alpha-tested materials:** `prePass` runs with `overrideMaterial = null` on High/Ultra (`needNormal === true`), keeping the identical vertex shader and `alphaTest` discard as `scenePass`. `NO_DEPTH`, `TRANSMISSIVE`, transparents, `prePassCull.skip`, and distant grass (`> 18/24 m`) were omitted from `prePass` and pass `LessEqualDepth` cleanly.
- **Why `LessEqualDepth` instead of `EqualDepth`:** `EqualDepth` would reject `sky`, `water`, `NO_DEPTH`, `TRANSMISSIVE`, transparent meshes, `prePassCull.skip`, and grass beyond `prePass`'s cull distance.
- **MSAA:** guarded by `s.aa !== 'MSAA 4×'` because `prePass` is `samples: 0`.
- **No depth read-write hazard:** no Curbside material samples `prePass` depth *during* `scenePass` (soft particles run in `latePass`, and clouds/SSR/AO run after `scenePass`).

## Quadro P1000 WebGPU Results (Baseline → `depth-once`)

Proof sheet: [depth_once_sheet.jpg](../proof/j443/depth_once_sheet.jpg) (`0` console errors, `pf = false`, `newPipes = 0` during play on all 6 scenes + wet night City Ultra).

| Scene | Baseline Total | `depth-once` Total | **Δ Total** | Baseline `scene` | `depth-once` `scene` | **Δ `scene`** | `dOp` | Pipes |
|---|---:|---:|---:|---:|---:|---:|---|---:|
| **`city_high`** | `22.787 ms` | **`19.861 ms`** | **`-2.926 ms` (`-12.8%`)** | `11.071 ms` | **`8.105 ms`** | **`-2.966 ms` (`-26.8%`)** | `load/store` | `208 → 207` |
| **`city_ultra`** | `24.300 ms` | **`19.979 ms`** | **`-4.321 ms` (`-17.8%`)** | `11.831 ms` | **`7.935 ms`** | **`-3.896 ms` (`-32.9%`)** | `load/store` | `210 → 210` |
| **`palmera_high`** | `22.533 ms` | **`18.624 ms`** | **`-3.909 ms` (`-17.3%`)** | `10.718 ms` | **`7.565 ms`** | **`-3.153 ms` (`-29.4%`)** | `load/store` | `193 → 193` |
| **`palmera_ultra`** | `23.016 ms` | **`18.953 ms`** | **`-4.063 ms` (`-17.7%`)** | `10.793 ms` | **`7.673 ms`** | **`-3.120 ms` (`-28.9%`)** | `load/store` | `193 → 193` |
| **`northridge_high`** | `19.328 ms` | **`17.068 ms`** | **`-2.260 ms` (`-11.7%`)** | `8.273 ms` | **`6.470 ms`** | **`-1.803 ms` (`-21.8%`)** | `load/store` | `176 → 176` |
| **`northridge_ultra`** | `21.800 ms` | **`17.680 ms`** | **`-4.120 ms` (`-18.9%`)** | `9.361 ms` | **`6.460 ms`** | **`-2.901 ms` (`-31.0%`)** | `load/store` | `177 → 177` |

- **Wet night `city_ultra` check:** `210` pipes, `0` errors, `pf = false`, visually spotless (stars, neon, headlights, flares, reflections, TAAU).
- **`Phone` check (after guarding `opts.phone`):** `157` pipelines (exact parity vs baseline `157`).
- **Regional pixel checks:** `city_high` signed mean `[-0.34, -0.25, -0.08]`, bottom road abs diff `0.31/255`; `palmera_high` diff driven by foreground pink taxi entering frame; `northridge_high` showed a uniform warm exposure/cloud shift across walls, road, and HUD alike (`sky` identical, `0` geometry/depth artifacts).

## Verification

- `npx vitest run tests/j443DepthOnce.test.ts` → passed.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → passed.
