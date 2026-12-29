# Mơ · B in three dimensions

[Movement book and films](moves.md) · [Study B and the clothing references](README.md#b--the-ripples--chosen) · [Game plan](../mo.md) · [Source](../../../examples/mo-person)

Run `npm run dev` and open `/mo-person/index.html` on the development server. Tap **Night**, **Full** and **Turn**. Tap **Turn** again to stop or drag across the model. **Front** resets the angle. **Game** checks readability from above. **Close** switches to the kitchen detail level. Add `?night&game&webgl` to open directly in the night outfit from above on WebGL 2.

| Day | Night |
| --- | --- |
| ![Morning clothes](turn/gpu-day-full-1.jpg) | ![Tunic, staff and hat](turn/gpu-night-full-1.jpg) |
| ![Front](turn/gpu-day-full-0.jpg) | ![Front](turn/gpu-night-full-0.jpg) |
| ![Ponytail and hood](turn/gpu-day-full-4.jpg) | ![Staff and split hem](turn/gpu-night-full-2.jpg) |
| ![Back](turn/gpu-day-full-3.jpg) | ![Plain back](turn/gpu-night-full-3.jpg) |
| ![Kitchen detail](turn/gpu-day-close-0.jpg) | ![Grip](turn/gpu-night-close-1.jpg) |
| ![Phone morning](turn/phone-day-game-0.jpg) | ![Phone dream](turn/phone-night-game-0.jpg) |

The face and hair are built from sections and tapered strokes. No part of a concept drawing is sampled in play. The raised tie and two side locks break up the outline when viewed from above. Three pale waves follow the front panel. The short diagonal seam conceals the closure. The hat’s apex points away from the body.

## Second fit

[First fit](https://github.com/pydron-bot/fresnel-engine/blob/ca3958ee/docs/roadmap/mo/turn.md) for comparison. The sleeves now slope into the chest. Four tapered locks part over a raised brow. Freckles and a tilted smile carry her expression. A 768 × 1024 ink texture puts dark lines on the jaw, hair, folds and seams. The two outfits occupy separate halves. The ink follows the cloth during posing. Projecting onto the pattern also repeats some fold lines on the back.

For a small figure from above, Game and Full use a 12% larger head and hands. Close keeps the kitchen proportions. The grip and eye anchors stay fixed. There are still no movement clips.

## Use in a scene

```ts
import { createMoGirl } from './model';

const actor = createMoGirl(false); // true selects kitchen detail
scene.add(actor.group);
const cost = actor.dress(true); // night, with both props
console.log(cost.triangles, cost.draws);
actor.group.rotation.y = -0.67;
// When leaving the scene
scene.remove(actor.group);
actor.dispose();
```

Both outfits share one Fresnel humanoid skeleton at each detail level. The staff and hat are rigidly weighted to the hand bones. The viewer rotates the whole group about the feet. The elbows and wrists hold a fixed pose. The hair and panels have no secondary motion yet. The viewer has its own study lights and an empty background. Gameplay animations and final room lighting await review.

| Detail | Day triangles | Night triangles | Day / night model draws |
| --- | ---: | ---: | ---: |
| Game and Full | 4,730 | 5,910 | 1 / 2 |
| Close | 10,786 | 13,014 | 1 / 2 |

The browser check measures the renderer on an empty scene first to exclude its single fullscreen output triangle and draw. Both software backends agreed. There are no device timings yet.

```sh
npm test -- tests/moPerson.test.ts
ROADMAP_SHOTS=$(mktemp -d) node scripts/mo-person-views.mjs --webgl
ROADMAP_SHOTS=$(mktemp -d) node scripts/mo-person-views.mjs
```

The tests check binding, bounds, repeated outfit changes and budget. The browser script taps through both outfits, five whole-body angles, two close views, two overhead views, a portrait resize and the turn control.
