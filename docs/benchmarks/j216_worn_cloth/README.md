# Job 216 · Worn Cloth Follow-Ups (Quadro P1000 Proof)

Engine-only `WornClothRig` and `createFabricMaterial` upgrades on `feat/worn-cloth`, preserving **`WornPanelSpec` 100% unchanged** for external callers (including `mo-game` `origin/feat/child-model` @ `b852825`).

## What Changed

1. **Full-width hip-wrapping panels (`addPanel`):** Wide waist/hip panels (`cols >= 5`, `widthTop >= 0.16`, `|offset.z| >= 0.04`) wrap 180° around the hips using true flat-pattern arc length (`rX = width / π`), meeting cleanly at the side seams without poking out past the waist. Narrow collars and hair guide strips remain flat.
2. **Closed 360° pleated wrap-around skirts (`addSkirt` + `WornSkirtSpec` + `recommendSkirtGrid`):** Seamless elliptical ring with optional pleats, hoop bracing at `segments >= 12`, radial out-bias, duplicated UV seam column (`u: 0 → 1`), and shared capsule/teleport/hitstop/slow-motion handling.
3. **Weighted braid, ribbon, and loose hair guide strands (`addStrand` + `WornStrandSpec` + `WornStrandHandle`):** 2–16 link Verlet chain with tip weight multiplier (`1..5`), skip-1 bend constraints, `'tube'` (optional helical braid relief) and `'ribbon'` cross-sections, optional twin-tail bow mesh at the strand tip (zero extra physics vertices), optional `driveBones` helper, and shared world-capsule collision / teleport rigid carry / hitstop `0×` / noticing `0.5×`.
4. **Closed-wrap drawn material (`fabricMaterial.ts`):** Added optional `closedWrap?: boolean` to suppress the vertical `edgeX` seam ink border on closed 360° skirts while retaining the crisp ink hem border along `edgeY`.

## Verification

- `npx tsc --noEmit`: exit `0`
- `tsconfig.examples.json --noEmit`: exit `0`
- `npx vitest run tests/wornCloth.test.ts`: **5/5 PASS** (`2.09 s`)
  - Phone Ella (`dress 12×4 + 9-link braid + 2 hat ribbons` together): **`0.235 ms/frame`** (budget `<= 0.5 ms`)
  - Phone Ella + `5` loose hair guide strands (`6` links each): **`0.140 ms/frame`** (budget `<= 0.5 ms`)
  - Close Ella (`dress 24×8 + 9-link braid + 2 hat ribbons + 5 loose hair guides`): **`0.358 ms/frame`** (budget `<= 1.5 ms`)
  - Zero penetration (`minClearance >= -1e-4`), seamless wrap seam, determinism, `20 m` teleport safety, hitstop `0×`, noticing `0.5×`.
- **Compatibility with `mo-game` `origin/feat/child-model` (`b852825`):** `tests/moChild.test.ts` **12/12 PASS**, `npm run typecheck` exit `0`.

## Real GPU Captures (NVIDIA Quadro P1000 · Vulkan WebGPU + WebGL 2)

| Shot | Backend | Cloth Step (EMA) | Min Clearance | Console Errors |
| --- | --- | ---: | ---: | ---: |
| `dress-realistic-webgpu.png` (20×6 skirt + braid + 2 ribbons, Run) | WebGPU | 0.405 ms | 0.0 mm | 0 |
| `dress-drawn-back-webgpu.png` (20×6 skirt + braid + bow + 2 ribbons, Idle back) | WebGPU | 0.336 ms | 0.0 mm | 0 |
| `tunic-drawn-webgpu.png` (10×8 wide panels + 5 loose strands, Spin) | WebGPU | 0.406 ms | 0.0 mm | 0 |
| `hoodie-realistic-webgpu.png` (10×8 hoodie + braid, Dash) | WebGPU | 0.303 ms | 0.0 mm | 0 |
| `dress-drawn-webgl.png` (20×6 skirt + braid + 2 ribbons, Run) | WebGL 2 | 0.276 ms | 0.0 mm | 0 |
| `real-ella-dream-front.png` (`mo-game` `child-model` `dream` outfit) | WebGPU | 0.600 ms | 0.0 mm | 0 |
| `real-ella-plaid-wrap-skirt-front.png` (`mo-game` `child-model` + engine `addSkirt`) | WebGPU | 0.200 ms | 0.0 mm | 0 |
| `real-ella-santa-wrap-braid-back.png` (`mo-game` `child-model` + engine `addSkirt` & `addStrand` braid/bow) | WebGPU | 0.300 ms | 0.0 mm | 0 |

The three `real-ella-*.png` captures render `mo-game`'s `origin/feat/child-model` (`b852825`) against this engine branch in a temporary harness; no `mo-game` source files are copied into `fresnel-engine`.
