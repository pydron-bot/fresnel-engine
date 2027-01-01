# Job 319 · Unified Everyday Clothing (`feat/clothes-one`)

Brings together the best of three prior branches into one small engine module (`src/experimental/cloth/dress.ts`, exported from `fresnel-engine/experimental` via `src/experimental/cloth/index.ts`):

| Prior branch | What was good | Status here |
| --- | --- | --- |
| `feat/clothes` (`src/experimental/people/{clothes,garments}.ts`) | Body-measured waist/collar fitting & thickness clearance | **Replaced** by `fitGarment()` & `createTailoredClothColliders()` (zero dependency on `MeasuredBody`/`human.body`). Not present on `feat/people-3`. |
| `feat/person-wardrobe` (`examples/person-wardrobe/*`) | Woven fabric shaders (`jersey`/`denim`/`twill`/`knit`/`coating`) & everyday silhouettes | **Replaced** by `EVERYDAY_OUTFITS` + existing `createFabricMaterial()` (no duplicate XPBD solver or shader). Not present on `feat/people-3`. |
| `feat/worn-cloth` (`src/experimental/cloth/{worn,fabricMaterial}.ts`) | Deterministic Verlet hanging cloth, closed pleated skirts, capsule collision, teleport carry | **Reused directly** by `dressPerson()`. Exposed `syncMesh()` for live seated lap-drape clamping. |

## API (one way to put clothes on)

```ts
import { dressPerson } from 'fresnel-engine/experimental';

const dressed = dressPerson(
  { root: rig.root, bones: rig.bones, heightScale, widthScale, depthScale, hipScale },
  'pleated-skirt', // 'none' | 'cardigan' | 'pleated-skirt' | 'wool-coat'
  { tier: 'high' }, // 'phone' | 'high'
);
dressed.update(dt, [windX, windY, windZ]);
```

- **Everyday outfits:** `'cardigan'` (longline knit cardigan wrap + belt), `'pleated-skirt'` (closed 360° pleated midi skirt + waistband), `'wool-coat'` (continuous belted coat skirt + collar loop + weighted knit scarf).
- **Face, neck, and hair untouched:** `examples/studio-person/{head,hair,skinLook,cast,diffuse.jpg}` were not modified, and `body.ts` was not modified. Default `'none'` verified via `node scripts/studio-walk.mjs` (`bob-high` & `bob-phone` pass identically).
- **Seated `SkinnedMesh` lockstep fix:** `examples/studio-person/street.ts` now calls `skeleton.update()` and flags `skeleton.boneTexture.needsUpdate = true` when switching poses synchronously (e.g. `Walk` → `Sit`).
- **Seated lap drape:** `dressPerson()` extends `thighL/R` capsules down to the kneecap (`-0.42`) and clamps front skirt vertices above `thighTopY` while seated.

## Proof & P1000 Cost (`docs/proof/j319/j319_clothes_one_proof.jpg`)

> Hardware note: measured on **NVIDIA Quadro P1000** (Vulkan WebGPU + WebGL 2, headless Chrome). **A Quadro P1000 is not an iPhone.**

- Console/page errors: **`0` on WebGPU**, **`0` on WebGL 2**.
- Unit tests: `npx vitest run tests/clothesOne.test.ts` → **`2/2` PASS** (`phone` strictly lighter than `high`, zero capsule penetration across Walk/Turn/Sit).
- Regression: `node scripts/studio-walk.mjs` → **PASS** (`bob-high` 144,093 / 126,069 tris, `bob-phone` 11,937 / 11,891 tris).

| Backend | Outfit | View / Tier | Total Tris | Draws | Cloth Tris | Cloth Pts | Step (ms) | Min Clear (mm) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| WebGPU | `cardigan` | Walk (high) | 144,333 | 12 | 240 | 110 | 0.4 | 9.0 |
| WebGPU | `cardigan` | Turn (high) | 144,333 | 12 | 240 | 110 | 0.2 | 8.7 |
| WebGPU | `cardigan` | Sit (high) | 144,333 | 12 | 240 | 110 | 0.2 | 8.1 |
| WebGPU | `cardigan` | Walk (phone) | 12,025 | 12 | 88 | 42 | 0.1 | 13.9 |
| WebGPU | `pleated-skirt` | Walk (high) | 144,581 | 12 | 488 | 234 | 0.4 | 8.2 |
| WebGPU | `pleated-skirt` | Turn (high) | 144,581 | 12 | 488 | 234 | 0.4 | 12.5 |
| WebGPU | `pleated-skirt` | Sit (high) | 144,581 | 12 | 488 | 234 | 0.3 | 8.1 |
| WebGPU | `pleated-skirt` | Walk (phone) | 12,133 | 12 | 196 | 96 | 1.0 | 9.4 |
| WebGPU | `wool-coat` | Walk (high) | 144,655 | 14 | 562 | 244 | 2.0 | 8.8 |
| WebGPU | `wool-coat` | Turn (high) | 144,655 | 14 | 562 | 244 | 0.7 | 14.0 |
| WebGPU | `wool-coat` | Sit (high) | 144,655 | 14 | 562 | 244 | 0.3 | 8.1 |
| WebGPU | `wool-coat` | Walk (phone) | 12,177 | 14 | 240 | 103 | 0.1 | 10.7 |
| WebGL 2 | `pleated-skirt` | Walk (high) | 144,581 | 12 | 488 | 234 | 0.6 | 8.2 |
| WebGL 2 | `pleated-skirt` | Sit (high) | 144,581 | 12 | 488 | 234 | 0.7 | 8.1 |
| WebGL 2 | `pleated-skirt` | Walk (phone) | 12,133 | 12 | 196 | 96 | 0.2 | 9.4 |
| WebGL 2 | `pleated-skirt` | Turn (high) | 144,581 | 12 | 488 | 234 | 0.5 | 12.5 |

## Honest visual note

- `cardigan` and `pleated-skirt` look clean across Walk, Turn, Sit, phone and high, WebGPU and WebGL 2, with zero cloth poke-through at the hips/waist.
- In `wool-coat · Turn (high)`, a narrow stripe of the jeans beneath the coat skirt peeks through the tightest front stride crease (cloth vertices clear the capsule by `+14.0 mm`, but the jeans mesh sits proud of the capsule between rows). Replacing jeans with bare/tights legs inside a dedicated coat-upper body garment (instead of layering over `street.ts`'s fixed sweater + jeans) will eliminate that completely when integrated into a game.
- Phone triangle totals sit just over `12,000` (`12,025–12,177`) because the underlying `street.ts` `5 m`/`2 m` body already consumes `11,937` triangles (`+88..240` for the swinging cloth).
