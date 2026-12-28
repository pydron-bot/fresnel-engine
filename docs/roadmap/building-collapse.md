# Removing piers one at a time

Open **Buildings from rules**, choose **Brick** or **Garage**, then **Collapse**. This exercise uses the fixed-bay version of the building and keeps the selected seed. Exit returns to the regular viewer. No saved building or project changes.

1. Tap **Cut pier**. The yellow band marks the selected support. One missing corner is tolerated.
2. Cut the next front pier. The unsupported span and the part above it come down. Drag to orbit, pinch to zoom and tap an amber band to choose another support. To select one at the back, orbit behind the building.
3. Tap **Walk**, drag to turn and hold **Forward**. On a keyboard hold W or ↑. Walk starts in front of the first failed span. The height shown is the top of the debris underfoot.
4. Tap **Orbit** to inspect the remaining structure or **Rebuild** to restore the same seed. Repeat the same cuts to reproduce the pile.

From the local site root try these paths.

- `features/buildings/index.html?style=brick&collapse&seed=17`
- `features/buildings/index.html?style=garage&collapse&seed=17`

## How it works

`src/experimental/buildings/collapse.ts` builds a support graph from the design. A bay rests on the corner piers and the span below it. One corner can fail. The garage driveway has one fewer corner. A shared upper pier can stand on either neighbouring slab. In this model walls, doors, escape stairs and the roof follow their bay. The normal garage and collapse view share post locations.

```ts
import { design } from '../../src/experimental/buildings/parcel';
import { collapseFrame } from '../../src/experimental/buildings/collapse';
import { fallAt, rubbleFor } from '../../src/experimental/buildings/rubble';

const recipe = design({ kind: 'brick', seed: 17 });
const frame = collapseFrame(recipe);
const breakUp = rubbleFor(recipe.seed, true);
const first = frame.cut('post:0:0:1');
const second = frame.cut('post:0:1:1');
const atImpact = second.filter(part => fallAt(part, 3).broken).flatMap(breakUp);
```

These are experimental source imports. `cut` reports each failed part once. Post IDs encode floor, column and side (+1 front, −1 rear). The viewer cuts the near mesh along deck and column lines, interpolating the original paint coordinates. Each story releases 190 ms after the one below it. After a gravity-driven drop, the surface switches to seeded pieces cut by the engine's fracture module. Walk casts down onto the rendered triangles.

The pile uses compacted slab layers and outward-folded masonry. Shards can overlap. There is no structural stress solver, individual rigid body simulation, or simulation of the cars. Walk treats intact bays as solid and does not simulate a character capsule. This first exercise covers only the two fixed layouts.

## Local checks

```sh
npm test -- tests/buildingCollapse.test.ts tests/buildingSpans.test.ts tests/street.test.ts
node scripts/studio-collapse-smoke.mjs /tmp/ruin-gpu
node scripts/studio-collapse-smoke.mjs /tmp/ruin-gl --webgl
```

The browser test uses a 390 × 844 touch viewport. For each building it checks the first and second cuts, climbs the pile, then rebuilds. It writes the three views to the supplied directory.

## Touch views on software WebGPU

| Before | Two cuts | On the pile |
|---|---|---|
| ![Walk-up](collapse/brick-whole.jpg) | ![Five floors open](collapse/brick-cut.jpg) | ![Walking up masonry](collapse/brick-walk.jpg) |
| ![Garage](collapse/garage-whole.jpg) | ![Three decks open](collapse/garage-cut.jpg) | ![Walking up concrete](collapse/garage-walk.jpg) |
