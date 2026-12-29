# Job 204 Second Pass — Denim Jacket & Hair Color Fidelity

Focused second pass on **`denim-jacket` only** (over the Breton striped shirt and trousers) plus **hair lighting fidelity** (`wardrobeHair.ts`), per `2026-12-29 14:45 UTC` review. `knit-cardigan` and `wool-coat` await owner sign-off on this jacket before applying the same method.

## Root Causes Fixed

1. **Cold-shoulder gap & white tee peek:** at `yTop = 1.396 m`, `torsoSection(1.396).hw` is only `0.092 m` (versus her `0.164 m` shoulder bone), leaving ~6 cm open across both shoulders where the tee showed through. Widened the jacket's upper shoulder across the collarbone, added solid sewn shoulder yoke caps (`jacket_shoulderL/R`) bridging front to back, and made the covered inner tee sleeveless (`noSleeves: true`).
2. **Balloon biceps / pinched elbows / pointed shoulder shelf:** removed the discontinuous `if (isInner)` jump in `wrapSleevePanel`, removed the `shellPad` step cliff at the short-sleeve edge (`0.012 → 0.004`), rounded the outer deltoid curve continuously (`roundDrop` + smooth `tIn ∈ [0, 1]`), and dropped upper-sleeve pinning (`noPinBelowTop: true`) so arms hang straight from shoulder to cuff.
3. **Collar, placket, hem & cuffs:** folded denim collar hugs the neck and upper yoke cleanly; front placket is held straight vertically (`straightPlacket: true`) with 5 aligned brass buttons; cuffs sit cleanly above the wrists (`cuffEase: 0.009`).
4. **Hair gray patches & back-view light-brown shift (`wardrobeHair.ts`):** removed diffuse wrap lifting and broad `R`/`TT`/`TRT` sheen patches; kept exact base chestnut albedo (`texSample * aCol`) with only a tight strand-aligned glint (`width: 0.13`) gated to front key-lit surfaces. Delicate 3D parting hairline wisps remain unchanged.

## Checklist Review (Quadro P1000, WebGPU + WebGL 2)

| Check | Status | Picture |
| --- | --- | --- |
| Shoulder (follows bone, rounded, no puff) | Fixed | [front](./webgpu-jacket-high-front.png) · [back](./webgpu-jacket-high-back.png) · [phone](./webgpu-jacket-phone-front.png) |
| Armpit (closed, no tee peek) | Fixed | [side](./webgpu-jacket-high-side.png) · [3⁄4](./webgpu-jacket-high-three.png) · [walk](./webgpu-jacket-phone-walk.png) |
| Collar lying down | Improved (subtle front tips) | [front](./webgpu-jacket-high-front.png) · [side](./webgpu-jacket-high-side.png) |
| Straight front edge & buttons | Clean | [front](./webgpu-jacket-high-front.png) · [3⁄4](./webgpu-jacket-high-three.png) |
| Clean hem & cuffs | Clean | [front](./webgpu-jacket-high-front.png) · [side](./webgpu-jacket-high-side.png) |
| Arms hanging without balloon | Fixed | [front](./webgpu-jacket-high-front.png) · [back](./webgpu-jacket-high-back.png) |
| Hair color & glint (no back shift) | Fixed | [back](./webgpu-jacket-high-back.png) · [0.5 m head](./webgpu-jacket-high-head.png) |

## Real Hardware Numbers (Quadro P1000 Vulkan)

| Config | Backend | Draws | Tris | Render ms | Compiled in Play | Errors / Warnings |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `denim-jacket` High rest | WebGPU | 12 | 114,635 | 18.7–22.3 ms | 0 | 0 / 0 |
| `denim-jacket` High rest | WebGL 2 | 12 | 114,635 | 11.0 ms | 0 | 0 / 0 |
| `denim-jacket` Phone rest | WebGPU | **12** | **23,887** | **5.4 ms** | **0** | 0 / 0 |
| `denim-jacket` Phone walk (evening) | WebGPU | **12** | **23,887** | **8.4 ms** | **0** | 0 / 0 |

## Honest Remaining Notes
- **Collar points:** folded collar now hugs the neckline smoothly without flaring, though front collar points remain narrower/subtler than a classic wide Type-III spread collar.
- **Outer shoulder seam (`walk`):** minor slight crease where `jacket_shoulderL` (`torso` weights) meets `jacket_sleeveL` (`upperArmL` weights) during arm swing; invisible from standing views and small in motion.
- **`knit-cardigan` & `wool-coat`:** unchanged in this pass per review; waiting for owner verdict on the denim jacket before applying the same shoulder/sleeve method to both.
