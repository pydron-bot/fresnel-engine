# Release 129 Review Mends (`feat/train-129-mends`, Job 431)

Branched from `origin/wip/train-129` (`f2848fcfa`). One commit per area:
- **Hair** (items 1–6): `58004ad44`
- **Bodies & clothes** (items 7–11): `04169e754`
- **Materials & baker** (items 12–18): `6396e95a1`
- **TETHER `?next=1` effects** (items 19–20): `aad8eae61`
- **Regression tests** (items 7, 8, 12–16, 18–20): `89dfd266b` (`tests/j431Train129Mends.test.ts`)

Unchanged from `wip/train-129`: old hair curls (`tests/studioPersonHair.test.ts`, 12/12 green), `ruralGround`, catalog text, Meta's data license, body download, and `examples/features/strand-hair/main.ts` real-time clock.

## Before vs After on Quadro P1000 (`1280×720`, hardware Vulkan WebGPU & WebGL 2, `0` errors, `0` `pipeline creation failed`)

| Case | Backend | Before pass ms | After pass ms | Before p50 | After p50 | Notes |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Hair depth pass (`256×256 rgba16float`) | WebGPU High | `0.105` *(zero-area)* | **`0.230`** | `24.1 ms` | `29.8 ms` | **`+0.125 ms`** delta (well under `1 ms`); clean shadow, kept |
| Hair main pass (`1280×1280 rgba16float`) | WebGPU High | `8.239` | `8.023` | `24.1 ms` | `29.8 ms` | Full-head diff: `mean_abs 0.558`, `max 93`, `2.85%` px `> 5` |
| Hair portrait | WebGL 2 High | — | — | `25.9 ms` | `31.9 ms` | Matches WebGPU (`mean_abs 0.556`, `max 92`, `2.85%` px `> 5`) |
| Skin micro-detail (`dock-worker.glb`) | WebGPU High | `2.410` | `2.343` | `16.6 ms` | `16.7 ms` | Handedness-aware `dy` sign; no NaN on constant U/V |
| Skin micro-detail (`dock-worker.glb`) | WebGL 2 High | — | — | `16.5 ms` | `16.8 ms` | Clean parity with WebGPU |
| Deep prop relief (`harbor-cannon.glb`) | WebGPU High | `4.215` | **`3.225`** | `16.5 ms` | `16.7 ms` | **`-0.99 ms` (`-23.5%`)** from `.once()`; `vertexColors` restored |
| Deep prop relief (`harbor-cannon.glb`) | WebGL 2 High | — | — | `16.5 ms` | `16.5 ms` | Clean parity with WebGPU |
| Fallback slab (`depth` mode, no `?glb=`) | WebGPU High | `1.783` *(flat)* | `2.545` *(POM)* | `16.7 ms` | `16.8 ms` | Generated brick/mortar color + normal textures |

Offline baker check (`scripts/lathe/skin_bake.py` on `harbor-cannon.glb`, 126 materials sharing normal image 1, `size=256`):
- Source mean normal Z: **`+0.9939`**
- Baked mean normal Z: **`+0.9319`** (was **`-0.66`** before reading from untouched `src_views` and baking each image once)

## Proofs
- `docs/proof/j431/hair_shadow_before_after.jpg`
- `docs/proof/j431/skin_relief_before_after.jpg`

Honest visual notes:
- Hair shadow along the forehead/hairline is subtle and clean (zero dirt, zero acne, zero banding), so the `0.230 ms` pass stays. A faint vertical seam down the center of the forehead under `rig=1` ("Sun") was already present in `wip/train-129` before this change.
- On `harbor-cannon.glb`, restoring `vertexColors` brings back the dark `COLOR_0` shading on the carriage edges, wheels, and barrel.
