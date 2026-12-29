# Job 216 — Worn Cloth & Shared Fabric Material (`feat/worn-cloth`)

Skeleton-agnostic hanging cloth panels (`WornClothRig`) and dual-style fabric material (`createFabricMaterial`: `realistic` woven PBR and `drawn` two-tone + ink rim) graduated into `src/experimental/cloth/` for reuse across Mơ and Studio without any `MeasuredBody` / `human.body` dependency.

## Files Added / Changed

- `src/experimental/cloth/worn.ts` — `WornClothRig`, `createHumanoidClothColliders`, `recommendPanelGrid`
  - Works with any `THREE.Object3D` skeleton / `HumanoidRig`.
  - Verlet + distance + cross-column brace (at `cols >= 8`) + mild bend constraints.
  - Bone-attached capsule colliders with Y-range broadphase, bone-local outward thigh/knee bias on early iterations, and an over-relaxed final settle pass for strict zero penetration in tight overlapping dash crouches.
  - Exact determinism (no `Math.random()`, no wall clock inside solver).
  - Rigid carry on teleport (`jumpDist > teleportThreshold`), velocity clamping, hitstop (`timeScale = 0`), and noticing slow-motion (`timeScale = 0.5`).
- `src/experimental/cloth/fabricMaterial.ts` — graduated from `examples/person-wardrobe/fabricShader.ts`
  - `style: 'realistic'` (`jersey`, `denim`, `twill`, `knit`, `coating`).
  - `style: 'drawn'` (two-tone cel + ink border + rim highlight).
- `src/experimental/cloth/index.ts` — re-exports `worn.ts` and `fabricMaterial.ts` alongside unchanged `ClothSim` and `ClothView`.
- `examples/features/worn-cloth/{index.html,main.ts}` — standalone demo page (tunic/hoodie, realistic/drawn, idle/run/spin/dash/land, hitstop, noticing, 20 m teleport).
- `tests/wornCloth.test.ts` — 4 automated checks.

## Verification

- `npx tsc --noEmit`: exit `0`.
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json --noEmit`: exit `0`.
- `npx vitest run tests/wornCloth.test.ts`: **4/4 pass**:
  - `run`, `spin`, `dash`, `land`: zero penetration (`minClearance >= -1e-4`), all coordinates finite.
  - Determinism: identical 60-frame traces produce bit-identical positions; 20 m teleport carries cloth cleanly without ripping or NaN.
  - Hitstop (`timeScale = 0`) freezes cloth exactly; noticing (`timeScale = 0.5`) advances smoothly with zero penetration.
  - CPU budgets (average over 120 frames, 2 people × 2 panels each):
    - Phone `6×5`: **0.321 ms/frame** (budget `<= 0.5 ms`).
    - Close `12×10`: **0.482 ms/frame** (budget `<= 1.5 ms`).
  - `recommendPanelGrid` scales grid size down smoothly when step time exceeds budget (never freezes cloth).

## Quadro P1000 Captures

All 4 captures completed with `0` console errors and `minClr = 0.0 mm`:

| Shot | Backend | Motion | Step ms | Notes |
| --- | --- | --- | --- | --- |
| `tunic-realistic-webgpu.png` | WebGPU | Run | 0.200 | Pink woven jersey tunic over denim legs; clean waist seam, drapes outside thighs |
| `tunic-drawn-webgpu.png` | WebGPU | Spin | 0.200 | Two-tone ink border; panels flare cleanly outward during spin |
| `hoodie-realistic-webgpu.png` | WebGPU | Dash | 0.400 | Blue knit hoodie hem lifts cleanly over raised dash thigh without clipping |
| `tunic-drawn-webgl.png` | WebGL 2 | Run | 0.400 | Matches WebGPU drawn appearance and ink border |
