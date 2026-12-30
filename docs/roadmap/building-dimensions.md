# Resize a building in metres

Open the [brick walk-up](../../examples/features/buildings/index.html?style=brick) and tap **Shape**. In Studio, choose **New → Building designer → Walk-up** and use **Whole building**.

1. Drag the width arrow toward its larger head. The walk-up starts at 14 m with five bays across. At 28 m it has ten. Each window is still 1.36 m wide.
2. Drag the diagonal arrow toward the back. Watch the side count rise while the front stays the same. Orbit to see which way to pull from a different angle. When looking almost straight down the depth axis, pull up to grow and down to shrink. A quick swipe counts all the way to finger lift.
3. Pull the vertical arrow to change floors. Width and depth snap in half metres, or tenths for cottages. Height snaps one storey at a time. The camera refits after release. Arrow keys also adjust a focused handle.
4. Choose **Windows across** for a denser or sparser arrangement. **Lock** that count and try the width again. The gaps now change. If the count cannot fit, the building uses the nearest count it can hold. A bay can contain a door on the ground floor.

The readout shows shell width × depth, front and side counts, and floors. A corner or L-shaped return counts its two wall segments separately. The factory has **Roof teeth** and **Docks**. Its yard, service buildings and chimneys extend beyond the hall dimensions. The garage uses **Columns across** to set structural bays, with an opening at the ramp.

## Phone walkthrough

Touch input in Chromium at 390 × 844. Each shot is taken with the pointer still down. The page starts looking from the left, Studio from the right.

| Where | Width | Depth |
| --- | --- | --- |
| Buildings page | [18 × 12 m](building-dimensions/page-width.jpg) | [18 × 24 m](building-dimensions/page-depth.jpg) |
| Studio | [17.5 × 12 m](building-dimensions/studio-width.jpg) | [17.5 × 21.5 m](building-dimensions/studio-depth.jpg) |

## Size limits

[Open the full sheet of 54 views](building-dimensions/sizes.jpg). Each view fits its own building. The sheet uses preset floor counts and the nearest available midpoint on each slider. The table gives the largest near mesh seen in the separate slider sweep.

| Kind | Width (m) | Depth (m) | Live triangles | Studio triangles |
| --- | ---: | ---: | ---: | ---: |
| Cottage | 6–14 | 4.8–11 | 11,586 | 11,586 |
| Key West | 8–18 | 7–16 | 10,502 | 10,502 |
| Corner shop | 8–24 | 7–18 | 2,380 | 5,588 |
| Walk-up | 6–30 | 6–24 | 10,048 | 10,048 |
| Factory | 30–84 | 20–54 | 5,834 | 9,998 |
| Stone tower | 22–42 | 22–40 | 12,038 | 12,038 |
| Apartments | 12–60 | 10–36 | 9,000 | 15,000 |
| Glass tower | 22–48 | 22–46 | 8,346 | 13,962 |
| Garage | 34–72 | 36–64 | 7,272 | 7,272 |

The sweep covers 2,320 builds. It varies one dimension through every step with the other at maximum, takes the two density extremes and tries each applicable footprint. It uses maximum floors, a cross-braced cottage and high equipment counts. This samples the design space. Other seeds can change the triangle totals. The live limits remain 15,000, 3,000, 300 and 2 triangles at the four distances. Studio adds complete groups of small details while they fit. The 60 × 36 m apartment building on the sheet reaches the 15,000 limit.

The walk-up uses the rear for the escape on narrow fronts where the stairs would cross the entrance. At 22 m it has two escapes. Apartments get another stair core at 32 m. Single-building views keep close detail. **Four distances** still shows the separate meshes. These are visual details. The upper floors remain inaccessible.

## Files and game compatibility

Studio keeps the seed and the requested spacing in the GLB recipe. Reopening an older design preserves its original layout until the first design edit. Undo in Studio can take it back to the previous rules. For a street created in code, omit `spacing` to keep the original ranges and layout. Set it to a positive centre distance in metres to opt in.

```ts
import { buildingDesign, buildStreetHouse } from 'fresnel-engine/experimental';

const base = buildingDesign({ kind: 'brick', spacing: 2.8 });
const wide = buildStreetHouse({ ...base, width: 28, depth: 12 });
// Front, right, back, left
const counts = wide.facades.map(wall => wall.bays); // [10, 4, 10, 4]
```

The town and game still use their existing generators. These comparison frames use software rendering. Animated water and traffic can differ between captures.

| Scene | Before | After |
| --- | --- | --- |
| Harbour town, noon | [Before](building-dimensions/town-before.jpg) | [After](building-dimensions/town-after.jpg) |
| Curbside, Glass Heights | [Before](building-dimensions/city-before.jpg) | [After](building-dimensions/city-after.jpg) |

## Reproduce locally

Run from the repository root. The last command captures the current checkout. Run it in a separate checkout of the starting commit with the same script for comparison.

```sh
npx vitest run tests/buildingDimensions.test.ts tests/buildingHandles.test.ts
npx vite-node scripts/building-range.ts
node scripts/building-dimensions.mjs /tmp/building-views
node scripts/building-dimensions.mjs /tmp/building-webgpu --touch --webgpu
node scripts/size-surroundings.mjs /tmp/streets
```

The projection test uses 16 camera positions with horizontal, vertical and diagonal motion. The touch check reads the direction of the rendered SVG, drags along it and checks both dimensions and the front count. It also checks that the page camera stays in place during a pull. These checks do not measure performance on an iPhone.
