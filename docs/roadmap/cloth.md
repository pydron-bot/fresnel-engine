# Cloth

Flags, washing, awnings, sails and a tarpaulin that wave in the wind, lean on what they touch, and can be taken hold of.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](../../examples/features/cloth/index.html): a quay on a windy day.

## Hang one up

```ts
import { type Object3D, type PerspectiveCamera, type Scene } from 'three/webgpu';
import { ClothSim, ClothView } from 'fresnel-engine/experimental';

declare const scene: Scene, camera: PerspectiveCamera, truck: Object3D;

const cloths = new ClothSim({ capacity: 6, columns: 12, rows: 8 });
const view = new ClothView(cloths);
scene.add(view.mesh);

// `place` says where each spot is at the start: 0 to 1 across, 0 to 1 down. The pole is something to lean on.
const flag = cloths.add({ kind: 'flag', size: [3, 1.9], pins: 'left', place: (u, v) => [0.1 + u * 3, 8 - v * 1.9, 0] });
cloths.addBody({ kind: 'post', from: [0, 0, 0], to: [0, 8, 0], radius: 0.05 });
view.dress(flag, { colours: [0x1f4e8c, 0xf2efe6], pattern: 'cross' });

// On something that moves: places are in its own frame, and it follows by itself.
cloths.add({ kind: 'washing', on: truck, size: [1.6, 1.2], pins: 'top', place: (u, v) => [u * 1.6, 2.4 - v * 1.2, 1] });
cloths.settle(); // behind the loading screen

export function frame(dt: number): void {
  cloths.setWind(6, 2);
  cloths.update(dt);
  view.update(dt, camera);
}
```

The truck's `position` and `quaternion` are read as they are, so it must stand directly in the scene. Move it before `cloths.update`.

| Option of `add` | What it does |
| --- | --- |
| `kind` | `'flag'`, `'washing'`, `'awning'`, `'sail'` or `'tarp'`: how heavy, stiff and open to the wind it is. `weight`, `stiff` and `open` change that |
| `size` | How much cloth there is, in meters. A little more than the way between its pins makes it belly |
| `pins` | `'left'`, `'top'`, `'corners'`, `'edges'`, a list of them, or a question asked of each point |
| `place` | Where it hangs at the start. Its pins stay there |
| `on` | What it is fastened to, if that moves |
| `cut` | For what isn't a rectangle, such as a sail: where each spot lies on the table it is cut out on |

## Wind, and what goes by

`setWind` is the same everywhere. For the engine's own weather, or less wind behind a house, give a function. It is asked once an update for each cloth.

```ts
import { type Object3D } from 'three/webgpu';
import { ClothSim } from 'fresnel-engine/experimental';

declare const weather: { windX: number; windZ: number }, car: Object3D, person: Object3D;
declare function groundHeight(x: number, z: number): number;

export const cloths = new ClothSim({
  ground: groundHeight,
  wind: (x, y, z, out) => {
    const lee = z < -12 ? 0.3 : 1;
    out.x = weather.windX * lee;
    out.y = 0;
    out.z = weather.windZ * lee;
  },
});
// They push what they touch, and drag the air about them along.
cloths.addBody({ kind: 'box', on: car, size: [1.8, 1.5, 4.4], at: [0, 0.75, 0] });
cloths.addBody({ kind: 'post', on: person, from: [0, 0.3, 0], to: [0, 1.6, 0], radius: 0.25 });
```

## Take hold of one

```ts
import { type Ray } from 'three/webgpu';
import { type ClothHit, type ClothSim } from 'fresnel-engine/experimental';

declare const cloths: ClothSim;
let held: ClothHit | null = null;

export function press(ray: Ray): void {
  held = cloths.pick(ray.origin, ray.direction, 30);
}
/** Every frame while the finger is down. */
export function drag(ray: Ray): void {
  if (!held) return;
  const { x, y, z } = ray.at(held.far, ray.origin.clone());
  cloths.hold(held.id, held.point, x, y, z);
}
export function release(): void {
  if (held) cloths.letGo(held.id);
  held = null;
}
```

| Call | What it does |
| --- | --- |
| `loose(id, where)` | Takes pins out: all, or those `where` names. A sheet falls off its line |
| `wake(id)` | After the ground or something else changed under one that sleeps |
| `asleep(id)`, `awake` | Whether one is still, and how many are not |
| `moving(id)` | How many of its points move now: all, about a third, or none |
| `save()`, `restore(save)` | Where each point is and how fast. The same cloths must be there. Which pins were let go of is not in it |
| `remove(id)`, `removeBody(id)` | Takes it away. The view follows by itself |
| `view.dress(id, look)` | Colours, a pattern of bands, bars, checks or a cross, a piece of a picture, and how much light comes through |

`view.dispose()` frees what the view holds. A number that is not finite is refused with an error that says which one.

## How it works

- A cloth is a net of points that keep their distance, in steps of 1/60 s with four small ones in each. Only + − × ÷ and √ are used and no random numbers, so the same steps give the same cloth on every machine and at every frame rate.
- The wind presses on what stands across it and slides along the rest. Eddies about as long as the cloth run down the wind, and that makes a flag flap.
- No spot gets further from its nearest pin than there is cloth between, so nothing stretches like rubber in a storm.
- Against a pole the threads are kept out, not only the knots. Against a box the middles of the squares are too.
- One that hangs still for 0.4 s sleeps. A gust, somebody close by, a hand or a move of what it hangs on wakes it. What is behind the camera is not worked out, and beyond 60 m only the graphics chip lets it ripple.
- With a view, only the three nearest cloths move with all their points (`full`). The others, and any beyond 18 m (`near`), move about a third of them with half the passes. The points between lie on a smooth curve, and what holds the cloth stays where it is. At most 24 move at the same time (`most`). Nets with fewer than 16 columns or rows keep all of them that way.
- What is put somewhere else at once, such as a truck back at its start, takes its cloth along at the pace it had.
- All cloths are one draw. The points go to the graphics chip as a small table. After a lost device a new renderer draws the same picture, because everything is kept on the page.

## What it costs

Measured on the page, on a desktop with a Quadro P1000.

| What | Cost |
| --- | --- |
| Processor, 6 cloths of 12 × 8 points, all awake | 0.32 ms a frame |
| The same in the page's first view, 3 of them in sight | 0.22 ms a frame |
| Processor, 20 cloths of 24 × 16 points, 19 awake | 1.4 ms a frame, and 0.27 ms to hand them to the graphics chip |
| The same with all points for all of them (`full: 20`, `near: 500`) | 3.0 ms a frame, and 0.15 ms |
| Draws | 1, and 1 more in the shadow map |

A net of 24 × 16 is four times as many points as 12 × 8, and costs about three times as much for each cloth. Use it where somebody stands beside it.

## Limits

- Cloths go through each other and through themselves. They touch posts, boxes and the ground you give them, and nothing else of the scene.
- All cloths of one `ClothSim` have the same number of points. Make a second one for finer cloths; that is a second draw.
- A tarpaulin with a hundredth more cloth than its load needs is pushed back a foot by the wind of a fast drive. Cut it tight.
- A cloth does not hold what it is tied to and does not push a boat. Nothing tears.
- `npx vitest run tests/cloth.test.ts` checks how cloth hangs, waves, sleeps and touches. `node scripts/smoke.mjs --only=feature-cloth` opens the built page on both backends.
